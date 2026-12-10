package main

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"golang.org/x/crypto/bcrypt"
)

type AdminUserSummary struct {
	ID               string     `json:"id"`
	Email            string     `json:"email"`
	Username         string     `json:"username"`
	Currency         string     `json:"currency"`
	IsAdmin          bool       `json:"is_admin"`
	DiscogsUsername  string     `json:"discogs_username"`
	DiscogsConnected bool       `json:"discogs_connected"`
	ItemCount        int        `json:"item_count"`
	PhotoCount       int        `json:"photo_count"`
	CreatedAt        time.Time  `json:"created_at"`
	UpdatedAt        time.Time  `json:"updated_at"`
}

func (a *App) requireAdmin(next http.HandlerFunc) http.HandlerFunc {
	return a.requireAuth(func(w http.ResponseWriter, r *http.Request) {
		uid := getUserID(r)
		var isAdmin bool
		err := a.db.QueryRow(r.Context(), `SELECT COALESCE(is_admin, FALSE) FROM users WHERE id = $1`, uid).Scan(&isAdmin)
		if err != nil || !isAdmin {
			writeError(w, http.StatusForbidden, "Admin access required")
			return
		}
		next(w, r)
	})
}

func (a *App) handleAdminListUsers(w http.ResponseWriter, r *http.Request) {
	rows, err := a.db.Query(r.Context(), `
		SELECT u.id, u.email, u.username, u.currency, COALESCE(u.is_admin, FALSE),
		       COALESCE(u.discogs_username, ''),
		       (COALESCE(u.discogs_oauth_token_enc, '') <> '' OR COALESCE(u.discogs_personal_token_enc, '') <> '') AS discogs_connected,
		       (SELECT COUNT(*) FROM collection_items c WHERE c.user_id = u.id) AS item_count,
		       (SELECT COUNT(*) FROM item_photos p WHERE p.user_id = u.id) AS photo_count,
		       u.created_at, u.updated_at
		FROM users u
		ORDER BY u.created_at DESC
	`)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load users")
		return
	}
	defer rows.Close()

	users := make([]AdminUserSummary, 0)
	totalItems, totalPhotos, discogsConnected := 0, 0, 0
	for rows.Next() {
		var u AdminUserSummary
		if err := rows.Scan(
			&u.ID, &u.Email, &u.Username, &u.Currency, &u.IsAdmin,
			&u.DiscogsUsername, &u.DiscogsConnected,
			&u.ItemCount, &u.PhotoCount,
			&u.CreatedAt, &u.UpdatedAt,
		); err != nil {
			continue
		}
		users = append(users, u)
		totalItems += u.ItemCount
		totalPhotos += u.PhotoCount
		if u.DiscogsConnected {
			discogsConnected++
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"summary": map[string]int{
			"total_users":       len(users),
			"total_items":       totalItems,
			"total_photos":      totalPhotos,
			"discogs_connected": discogsConnected,
		},
		"users": users,
	})
}

func (a *App) handleAdminResetPassword(w http.ResponseWriter, r *http.Request) {
	targetID := r.PathValue("id")
	var req struct {
		NewPassword string `json:"new_password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || len(req.NewPassword) < 8 {
		writeError(w, http.StatusBadRequest, "New password must be at least 8 characters")
		return
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(req.NewPassword), bcrypt.DefaultCost)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to hash password")
		return
	}

	tag, err := a.db.Exec(r.Context(), `UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2`, string(hash), targetID)
	if err != nil || tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "User not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (a *App) handleAdminDisconnectDiscogs(w http.ResponseWriter, r *http.Request) {
	targetID := r.PathValue("id")
	tag, err := a.db.Exec(r.Context(), `
		UPDATE users
		SET discogs_oauth_token_enc = '', discogs_oauth_secret_enc = '',
		    discogs_personal_token_enc = '', discogs_username = '',
		    discogs_connected_at = NULL, updated_at = NOW()
		WHERE id = $1
	`, targetID)
	if err != nil || tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "User not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (a *App) handleAdminSetRole(w http.ResponseWriter, r *http.Request) {
	adminID := getUserID(r)
	targetID := r.PathValue("id")
	var req struct {
		IsAdmin bool `json:"is_admin"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	if targetID == adminID && !req.IsAdmin {
		writeError(w, http.StatusBadRequest, "You cannot remove your own admin access")
		return
	}
	tag, err := a.db.Exec(r.Context(), `UPDATE users SET is_admin = $1, updated_at = NOW() WHERE id = $2`, req.IsAdmin, targetID)
	if err != nil || tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "User not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "is_admin": req.IsAdmin})
}

func (a *App) handleAdminDeleteUser(w http.ResponseWriter, r *http.Request) {
	adminID := getUserID(r)
	targetID := r.PathValue("id")
	if targetID == adminID {
		writeError(w, http.StatusBadRequest, "You cannot delete your own admin account from here")
		return
	}
	tag, err := a.db.Exec(r.Context(), `DELETE FROM users WHERE id = $1`, targetID)
	if err != nil || tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "User not found")
		return
	}
	// Clean up user's uploaded photos on disk
	_ = os.RemoveAll(filepath.Join(a.cfg.UploadsDir, filepath.Clean(targetID)))
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}
