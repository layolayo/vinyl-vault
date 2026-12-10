package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

type ItemPhoto struct {
	ID          string    `json:"id"`
	ItemID      string    `json:"item_id"`
	URL         string    `json:"url"`
	Caption     string    `json:"caption"`
	IsSignature bool      `json:"is_signature"`
	CreatedAt   time.Time `json:"created_at"`
}

type UserPhotoSummary struct {
	ID          string    `json:"id"`
	ItemID      string    `json:"item_id"`
	URL         string    `json:"url"`
	Caption     string    `json:"caption"`
	IsSignature bool      `json:"is_signature"`
	CreatedAt   time.Time `json:"created_at"`
	Artist      string    `json:"artist"`
	Title       string    `json:"title"`
	ReleaseYear *int      `json:"release_year,omitempty"`
	MediaType   string    `json:"media_type"`
}

func (a *App) handleListAllPhotos(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	rows, err := a.db.Query(r.Context(), `
		SELECT p.id, p.item_id, COALESCE(p.caption,''), p.is_signature, p.created_at,
		       c.artist, c.title, c.release_year, c.media_type
		FROM item_photos p
		JOIN collection_items c ON c.id = p.item_id
		WHERE p.user_id = $1
		ORDER BY p.created_at DESC
	`, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load photos")
		return
	}
	defer rows.Close()

	photos := make([]UserPhotoSummary, 0)
	for rows.Next() {
		var p UserPhotoSummary
		if rows.Scan(&p.ID, &p.ItemID, &p.Caption, &p.IsSignature, &p.CreatedAt,
			&p.Artist, &p.Title, &p.ReleaseYear, &p.MediaType) == nil {
			p.URL = "/api/photos/" + p.ID
			photos = append(photos, p)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"photos": photos})
}

func (a *App) handleListPhotos(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	itemID := r.PathValue("id")

	rows, err := a.db.Query(r.Context(), `
		SELECT id, item_id, COALESCE(caption,''), is_signature, created_at
		FROM item_photos
		WHERE item_id = $1 AND user_id = $2
		ORDER BY created_at ASC
	`, itemID, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load photos")
		return
	}
	defer rows.Close()

	photos := make([]ItemPhoto, 0)
	for rows.Next() {
		var p ItemPhoto
		if rows.Scan(&p.ID, &p.ItemID, &p.Caption, &p.IsSignature, &p.CreatedAt) == nil {
			p.URL = "/api/photos/" + p.ID
			photos = append(photos, p)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"photos": photos})
}

func (a *App) handleUploadPhoto(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	itemID := r.PathValue("id")

	// Verify ownership of the record
	var exists bool
	if err := a.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM collection_items WHERE id = $1 AND user_id = $2)`, itemID, uid).Scan(&exists); err != nil || !exists {
		writeError(w, http.StatusNotFound, "Record not found")
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, 10<<20) // 10 MB cap
	if err := r.ParseMultipartForm(10 << 20); err != nil {
		writeError(w, http.StatusBadRequest, "Photo too large (max 10 MB)")
		return
	}

	file, _, err := r.FormFile("photo")
	if err != nil {
		writeError(w, http.StatusBadRequest, "Missing photo file")
		return
	}
	defer file.Close()

	data, err := io.ReadAll(io.LimitReader(file, 10<<20))
	if err != nil || len(data) == 0 {
		writeError(w, http.StatusBadRequest, "Empty photo file")
		return
	}

	mimeType := http.DetectContentType(data)
	var ext string
	switch mimeType {
	case "image/jpeg":
		ext = ".jpg"
	case "image/png":
		ext = ".png"
	case "image/webp":
		ext = ".webp"
	default:
		writeError(w, http.StatusBadRequest, "Unsupported image format (use JPEG, PNG, or WebP)")
		return
	}

	caption := strings.TrimSpace(r.FormValue("caption"))
	if len(caption) > 200 {
		caption = caption[:200]
	}
	isSig := r.FormValue("is_signature") == "true" || r.FormValue("is_signature") == "1"

	var photoID string
	var createdAt time.Time
	err = a.db.QueryRow(r.Context(), `
		INSERT INTO item_photos (item_id, user_id, filename, caption, is_signature)
		VALUES ($1, $2, '', $3, $4)
		RETURNING id, created_at
	`, itemID, uid, caption, isSig).Scan(&photoID, &createdAt)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to create photo record")
		return
	}

	relName := filepath.Join(uid, photoID+ext)
	fullPath := filepath.Join(a.cfg.UploadsDir, relName)
	if err := os.MkdirAll(filepath.Dir(fullPath), 0750); err != nil {
		_, _ = a.db.Exec(r.Context(), `DELETE FROM item_photos WHERE id = $1`, photoID)
		writeError(w, http.StatusInternalServerError, "Failed to prepare upload directory")
		return
	}
	if err := os.WriteFile(fullPath, data, 0640); err != nil {
		_, _ = a.db.Exec(r.Context(), `DELETE FROM item_photos WHERE id = $1`, photoID)
		writeError(w, http.StatusInternalServerError, "Failed to save photo")
		return
	}

	_, _ = a.db.Exec(r.Context(), `UPDATE item_photos SET filename = $1 WHERE id = $2`, relName, photoID)

	writeJSON(w, http.StatusCreated, ItemPhoto{
		ID:          photoID,
		ItemID:      itemID,
		URL:         "/api/photos/" + photoID,
		Caption:     caption,
		IsSignature: isSig,
		CreatedAt:   createdAt,
	})
}

func (a *App) handleServePhoto(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	photoID := r.PathValue("photoId")

	var relName string
	err := a.db.QueryRow(r.Context(), `SELECT filename FROM item_photos WHERE id = $1 AND user_id = $2`, photoID, uid).Scan(&relName)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			http.NotFound(w, r)
			return
		}
		writeError(w, http.StatusInternalServerError, "Failed to load photo")
		return
	}
	fullPath := filepath.Join(a.cfg.UploadsDir, filepath.Clean(relName))
	w.Header().Set("Cache-Control", "private, max-age=86400")
	http.ServeFile(w, r, fullPath)
}

func (a *App) handleUpdatePhoto(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	photoID := r.PathValue("photoId")

	var req struct {
		Caption     *string `json:"caption"`
		IsSignature *bool   `json:"is_signature"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	var caption *string
	if req.Caption != nil {
		c := strings.TrimSpace(*req.Caption)
		if len(c) > 200 {
			c = c[:200]
		}
		caption = &c
	}

	var p ItemPhoto
	err := a.db.QueryRow(r.Context(), `
		UPDATE item_photos
		SET caption = COALESCE($1, caption),
		    is_signature = COALESCE($2, is_signature)
		WHERE id = $3 AND user_id = $4
		RETURNING id, item_id, COALESCE(caption,''), is_signature, created_at
	`, caption, req.IsSignature, photoID, uid).Scan(&p.ID, &p.ItemID, &p.Caption, &p.IsSignature, &p.CreatedAt)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "Photo not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "Failed to update photo")
		return
	}
	p.URL = "/api/photos/" + p.ID
	writeJSON(w, http.StatusOK, p)
}

func (a *App) handleDeletePhoto(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	photoID := r.PathValue("photoId")

	var relName string
	err := a.db.QueryRow(r.Context(), `DELETE FROM item_photos WHERE id = $1 AND user_id = $2 RETURNING filename`, photoID, uid).Scan(&relName)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "Photo not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "Failed to delete photo")
		return
	}
	if relName != "" {
		_ = os.Remove(filepath.Join(a.cfg.UploadsDir, filepath.Clean(relName)))
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (a *App) handleImageProxy(w http.ResponseWriter, r *http.Request) {
	rawURL := strings.TrimSpace(r.URL.Query().Get("url"))
	parsed, err := url.Parse(rawURL)
	if err != nil || parsed.Scheme != "https" {
		writeError(w, http.StatusBadRequest, "Invalid image URL")
		return
	}
	host := strings.ToLower(parsed.Hostname())
	allowed := host == "i.discogs.com" ||
		host == "st.discogs.com" ||
		host == "coverartarchive.org" ||
		strings.HasSuffix(host, ".archive.org")
	if !allowed {
		writeError(w, http.StatusForbidden, "Image host not allowed")
		return
	}

	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, parsed.String(), nil)
	if err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request")
		return
	}
	req.Header.Set("User-Agent", a.cfg.DiscogsUserAgent)
	resp, err := a.httpClient.Do(req)
	if err != nil {
		writeError(w, http.StatusBadGateway, "Could not fetch image")
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		w.WriteHeader(resp.StatusCode)
		return
	}
	ct := resp.Header.Get("Content-Type")
	if !strings.HasPrefix(strings.ToLower(ct), "image/") {
		writeError(w, http.StatusBadGateway, "Upstream did not return an image")
		return
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Cache-Control", "private, max-age=86400")
	_, _ = io.Copy(w, io.LimitReader(resp.Body, 8<<20))
}
