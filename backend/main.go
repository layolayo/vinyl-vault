package main

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

type App struct {
	cfg        *Config
	db         *pgxpool.Pool
	httpClient *http.Client
}

func writeJSON(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}

func writeError(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func corsMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if origin != "" {
			// Allow Capacitor Android webview origins & local dev & production domain
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Set("Access-Control-Allow-Credentials", "true")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (a *App) spaHandler(staticDir string) http.Handler {
	fs := http.FileServer(http.Dir(staticDir))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			writeError(w, http.StatusNotFound, "API endpoint not found")
			return
		}
		clean := filepath.Clean(r.URL.Path)
		fullPath := filepath.Join(staticDir, clean)
		if info, err := os.Stat(fullPath); err == nil && !info.IsDir() {
			if strings.HasPrefix(r.URL.Path, "/assets/") {
				w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			} else if r.URL.Path == "/sw.js" || r.URL.Path == "/index.html" || r.URL.Path == "/" {
				w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
			}
			fs.ServeHTTP(w, r)
			return
		}
		// Never serve index.html for missing static assets (JS/CSS/images)
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-cache, no-store, must-revalidate")
		http.ServeFile(w, r, filepath.Join(staticDir, "index.html"))
	})
}

func main() {
	cfg, err := LoadConfig()
	if err != nil {
		log.Fatalf("Config error: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	db, err := InitDB(ctx, cfg.DatabaseURL)
	cancel()
	if err != nil {
		log.Fatalf("Database init error: %v", err)
	}
	defer db.Close()

	app := &App{
		cfg: cfg,
		db:  db,
		httpClient: &http.Client{
			Timeout: 15 * time.Second,
		},
	}

	mux := http.NewServeMux()

	// Health
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"status":  "ok",
			"service": "vinyl-vault",
			"time":    time.Now().UTC().Format(time.RFC3339),
		})
	})

	// Per-IP rate limiters (auth brute-force protection + public scraper protection)
	authLimiter := newIPRateLimiter(10, 10)          // 10 req/min, burst 10
	publicLimiter := newIPRateLimiter(60, 30)        // 60 req/min, burst 30
	publicPhotoLimiter := newIPRateLimiter(180, 60)  // 180 req/min, burst 60

	// Auth & Account
	mux.HandleFunc("POST /api/auth/register", authLimiter.wrap(app.handleRegister))
	mux.HandleFunc("POST /api/auth/login", authLimiter.wrap(app.handleLogin))
	mux.HandleFunc("POST /api/auth/logout", app.handleLogout)
	mux.HandleFunc("POST /api/auth/forgot-password", authLimiter.wrap(app.handleForgotPassword))
	mux.HandleFunc("POST /api/auth/reset-password", authLimiter.wrap(app.handleResetPassword))
	mux.HandleFunc("GET /api/auth/verify-email", app.handleVerifyEmail)
	mux.HandleFunc("POST /api/auth/resend-verification", app.requireAuth(app.handleResendVerification))
	mux.HandleFunc("POST /api/auth/request-email-change", app.requireAuth(app.handleRequestEmailChange))
	mux.HandleFunc("GET /api/auth/confirm-email-change", app.handleConfirmEmailChange)
	mux.HandleFunc("GET /api/auth/me", app.requireAuth(app.handleMe))
	mux.HandleFunc("PUT /api/auth/profile", app.requireAuth(app.handleUpdateProfile))
	mux.HandleFunc("PUT /api/auth/share", app.requireAuth(app.handleUpdateShareSettings))
	mux.HandleFunc("PUT /api/auth/password", app.requireAuth(app.handleChangePassword))
	mux.HandleFunc("DELETE /api/auth/account", app.requireAuth(app.handleDeleteAccount))

	// Public Read-Only Shared Collection & For Sale Showcase
	mux.HandleFunc("GET /api/public/{slug}", publicLimiter.wrap(app.handlePublicCollection))
	mux.HandleFunc("GET /api/public/{slug}/for-sale", publicLimiter.wrap(app.handlePublicForSale))
	mux.HandleFunc("GET /api/public/{slug}/photos/{photoId}", publicPhotoLimiter.wrap(app.handlePublicForSalePhoto))

	// Collection & Portfolio Stats
	mux.HandleFunc("GET /api/collection", app.requireAuth(app.handleListCollection))
	mux.HandleFunc("POST /api/collection", app.requireAuth(app.handleCreateItem))
	mux.HandleFunc("GET /api/collection/artists", app.requireAuth(app.handleListArtists))
	mux.HandleFunc("PUT /api/collection/artist-sort", app.requireAuth(app.handleSetArtistSort))
	mux.HandleFunc("GET /api/collection/locations", app.requireAuth(app.handleListLocations))
	mux.HandleFunc("POST /api/collection/locations", app.requireAuth(app.handleAddLocation))
	mux.HandleFunc("PUT /api/collection/locations/rename", app.requireAuth(app.handleRenameLocation))
	mux.HandleFunc("POST /api/collection/auto-detect-surnames", app.requireAuth(app.handleAutoDetectSurnames))
	mux.HandleFunc("GET /api/collection/auto-detect-surnames-status", app.requireAuth(app.handleAutoDetectSurnamesStatus))
	mux.HandleFunc("GET /api/collection/export", app.requireAuth(app.handleExportCollection))
	mux.HandleFunc("GET /api/collection/{id}", app.requireAuth(app.handleGetItem))
	mux.HandleFunc("PUT /api/collection/{id}", app.requireAuth(app.handleUpdateItem))
	mux.HandleFunc("DELETE /api/collection/{id}", app.requireAuth(app.handleDeleteItem))
	mux.HandleFunc("POST /api/collection/{id}/refresh-value", app.requireAuth(app.handleRefreshItemValue))
	mux.HandleFunc("POST /api/collection/{id}/relink", app.requireAuth(app.handleRelinkItem))
	mux.HandleFunc("POST /api/collection/{id}/spin", app.requireAuth(app.handleLogSpin))
	mux.HandleFunc("POST /api/collection/{id}/discogs-listing", app.requireAuth(app.handleUpsertDiscogsListing))
	mux.HandleFunc("DELETE /api/collection/{id}/discogs-listing", app.requireAuth(app.handleDeleteDiscogsListing))
	mux.HandleFunc("GET /api/collection/{id}/photos", app.requireAuth(app.handleListPhotos))
	mux.HandleFunc("POST /api/collection/{id}/photos", app.requireAuth(app.handleUploadPhoto))
	mux.HandleFunc("GET /api/photos", app.requireAuth(app.handleListAllPhotos))
	mux.HandleFunc("GET /api/photos/{photoId}", app.requireAuth(app.handleServePhoto))
	mux.HandleFunc("PUT /api/photos/{photoId}", app.requireAuth(app.handleUpdatePhoto))
	mux.HandleFunc("DELETE /api/photos/{photoId}", app.requireAuth(app.handleDeletePhoto))
	mux.HandleFunc("GET /api/image-proxy", app.requireAuth(app.handleImageProxy))
	mux.HandleFunc("GET /api/stats", app.requireAuth(app.handlePortfolioStats))

	// Wantlist
	mux.HandleFunc("GET /api/wantlist", app.requireAuth(app.handleListWantlist))
	mux.HandleFunc("POST /api/wantlist", app.requireAuth(app.handleCreateWantlistItem))
	mux.HandleFunc("PUT /api/wantlist/{id}", app.requireAuth(app.handleUpdateWantlistItem))
	mux.HandleFunc("DELETE /api/wantlist/{id}", app.requireAuth(app.handleDeleteWantlistItem))
	mux.HandleFunc("POST /api/wantlist/{id}/refresh-value", app.requireAuth(app.handleRefreshWantlistValue))
	mux.HandleFunc("POST /api/wantlist/{id}/move-to-vault", app.requireAuth(app.handleMoveWantToVault))
	mux.HandleFunc("POST /api/discogs/import-wantlist", app.requireAuth(app.handleDiscogsImportWantlist))

	// Discogs OAuth & Collection Import
	mux.HandleFunc("GET /api/discogs/connect", app.requireAuth(app.handleDiscogsConnect))
	mux.HandleFunc("GET /api/discogs/callback", app.handleDiscogsCallback)
	mux.HandleFunc("POST /api/discogs/disconnect", app.requireAuth(app.handleDiscogsDisconnect))
	mux.HandleFunc("POST /api/discogs/import", app.requireAuth(app.handleDiscogsImport))
	mux.HandleFunc("GET /api/discogs/push-preview", app.requireAuth(app.handleDiscogsPushPreview))
	mux.HandleFunc("POST /api/discogs/push", app.requireAuth(app.handleDiscogsPush))
	mux.HandleFunc("GET /api/discogs/push-status", app.requireAuth(app.handleDiscogsPushStatus))
	mux.HandleFunc("POST /api/discogs/sync-conditions", app.requireAuth(app.handleDiscogsSyncConditions))
	mux.HandleFunc("GET /api/discogs/sync-conditions-status", app.requireAuth(app.handleDiscogsSyncConditionsStatus))
	mux.HandleFunc("POST /api/discogs/refresh-all", app.requireAuth(app.handleDiscogsRefreshAll))
	mux.HandleFunc("GET /api/discogs/refresh-status", app.requireAuth(app.handleDiscogsRefreshStatus))
	mux.HandleFunc("GET /api/discogs/collection-value", app.requireAuth(app.handleDiscogsCollectionValue))
	mux.HandleFunc("GET /api/discogs/audit", app.requireAuth(app.handleDiscogsAudit))

	// Barcode / Catalog / Matrix / Title Lookup
	mux.HandleFunc("GET /api/lookup/search", app.requireAuth(app.handleLookupSearch))
	mux.HandleFunc("GET /api/lookup/discogs/{id}", app.requireAuth(app.handleLookupDiscogsRelease))
	mux.HandleFunc("GET /api/lookup/musicbrainz/{mbid}", app.requireAuth(app.handleLookupMusicBrainzRelease))

	// Admin Panel (strictly requires is_admin = TRUE)
	mux.HandleFunc("GET /api/admin/users", app.requireAdmin(app.handleAdminListUsers))
	mux.HandleFunc("POST /api/admin/users/{id}/reset-password", app.requireAdmin(app.handleAdminResetPassword))
	mux.HandleFunc("POST /api/admin/users/{id}/disconnect-discogs", app.requireAdmin(app.handleAdminDisconnectDiscogs))
	mux.HandleFunc("PUT /api/admin/users/{id}/role", app.requireAdmin(app.handleAdminSetRole))
	mux.HandleFunc("DELETE /api/admin/users/{id}", app.requireAdmin(app.handleAdminDeleteUser))

	// Serve SPA static files if built
	if cfg.StaticDir != "" {
		log.Printf("Serving static frontend from %s", cfg.StaticDir)
		mux.Handle("/", app.spaHandler(cfg.StaticDir))
	}

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           corsMiddleware(mux),
		ReadHeaderTimeout: 10 * time.Second,
	}

	log.Printf("VinylVault API listening on :%s", cfg.Port)
	if err := srv.ListenAndServe(); err != nil {
		log.Fatalf("Server stopped: %v", err)
	}
}
