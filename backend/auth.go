package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strings"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"golang.org/x/crypto/bcrypt"
)

type ctxKey string

const ctxUserID ctxKey = "user_id"

const authCookieName = "vv_token"

type Claims struct {
	UserID string `json:"uid"`
	jwt.RegisteredClaims
}

func (a *App) generateJWT(userID string) (string, error) {
	now := time.Now()
	claims := Claims{
		UserID: userID,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   userID,
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(30 * 24 * time.Hour)),
		},
	}
	token := jwt.NewWithClaims(jwt.SigningMethodHS256, claims)
	return token.SignedString(a.cfg.JWTSecret)
}

func (a *App) parseJWT(tokenStr string) (string, error) {
	token, err := jwt.ParseWithClaims(tokenStr, &Claims{}, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, errors.New("unexpected signing method")
		}
		return a.cfg.JWTSecret, nil
	})
	if err != nil || !token.Valid {
		return "", errors.New("invalid token")
	}
	claims, ok := token.Claims.(*Claims)
	if !ok || claims.UserID == "" {
		return "", errors.New("invalid claims")
	}
	return claims.UserID, nil
}

func (a *App) setAuthCookie(w http.ResponseWriter, r *http.Request, token string) {
	secure := strings.HasPrefix(a.cfg.AppBaseURL, "https://") || r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https"
	http.SetCookie(w, &http.Cookie{
		Name:     authCookieName,
		Value:    token,
		Path:     "/",
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   30 * 24 * 3600,
	})
}

func (a *App) clearAuthCookie(w http.ResponseWriter, r *http.Request) {
	secure := strings.HasPrefix(a.cfg.AppBaseURL, "https://") || r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https"
	http.SetCookie(w, &http.Cookie{
		Name:     authCookieName,
		Value:    "",
		Path:     "/",
		HttpOnly: true,
		Secure:   secure,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   -1,
	})
}

func (a *App) extractToken(r *http.Request) string {
	auth := strings.TrimSpace(r.Header.Get("Authorization"))
	if strings.HasPrefix(strings.ToLower(auth), "bearer ") {
		return strings.TrimSpace(auth[7:])
	}
	if c, err := r.Cookie(authCookieName); err == nil && c.Value != "" {
		return c.Value
	}
	if q := strings.TrimSpace(r.URL.Query().Get("token")); q != "" {
		return q
	}
	return ""
}

func (a *App) requireAuth(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		token := a.extractToken(r)
		if token == "" {
			writeError(w, http.StatusUnauthorized, "Authentication required")
			return
		}
		uid, err := a.parseJWT(token)
		if err != nil {
			writeError(w, http.StatusUnauthorized, "Session expired or invalid")
			return
		}
		ctx := context.WithValue(r.Context(), ctxUserID, uid)
		next(w, r.WithContext(ctx))
	}
}

func getUserID(r *http.Request) string {
	v, _ := r.Context().Value(ctxUserID).(string)
	return v
}

func (a *App) loadUser(ctx context.Context, userID string) (*User, error) {
	var u User
	var oauthTokenEnc, personalTokenEnc string
	var foldersJSON, locationsJSON []byte
	err := a.db.QueryRow(ctx, `
		SELECT id, email, COALESCE(email_verified, TRUE), username, currency, COALESCE(is_admin, FALSE), COALESCE(discogs_username, ''),
		       COALESCE(discogs_oauth_token_enc, ''), COALESCE(discogs_personal_token_enc, ''),
		       discogs_connected_at, COALESCE(public_share_enabled, FALSE), COALESCE(public_for_sale_enabled, FALSE), COALESCE(public_share_slug, ''),
		       COALESCE(custom_folders, '[]'::jsonb), COALESCE(custom_locations, '[]'::jsonb), COALESCE(default_folder, ''),
		       created_at
		FROM users WHERE id = $1
	`, userID).Scan(
		&u.ID, &u.Email, &u.EmailVerified, &u.Username, &u.Currency, &u.IsAdmin, &u.DiscogsUsername,
		&oauthTokenEnc, &personalTokenEnc, &u.DiscogsConnectedAt,
		&u.PublicShareEnabled, &u.PublicForSaleEnabled, &u.PublicShareSlug, &foldersJSON, &locationsJSON, &u.DefaultFolder, &u.CreatedAt,
	)
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal(foldersJSON, &u.CustomFolders)
	if u.CustomFolders == nil {
		u.CustomFolders = []string{}
	}
	_ = json.Unmarshal(locationsJSON, &u.CustomLocations)
	if u.CustomLocations == nil {
		u.CustomLocations = []string{}
	}
	u.DiscogsConnected = oauthTokenEnc != "" || personalTokenEnc != ""
	u.HasPersonalToken = personalTokenEnc != ""
	return &u, nil
}

func normalizeCurrency(c string) string {
	switch strings.ToUpper(strings.TrimSpace(c)) {
	case "USD":
		return "USD"
	case "EUR":
		return "EUR"
	default:
		return "GBP"
	}
}

func (a *App) handleRegister(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email    string `json:"email"`
		Username string `json:"username"`
		Password string `json:"password"`
		Currency string `json:"currency"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	username := strings.TrimSpace(req.Username)
	if email == "" || !strings.Contains(email, "@") {
		writeError(w, http.StatusBadRequest, "Valid email address is required")
		return
	}
	if username == "" {
		username = strings.Split(email, "@")[0]
	}
	if len(req.Password) < 8 {
		writeError(w, http.StatusBadRequest, "Password must be at least 8 characters")
		return
	}
	currency := normalizeCurrency(req.Currency)

	hash, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to secure password")
		return
	}

	var userID string
	err = a.db.QueryRow(r.Context(), `
		INSERT INTO users (email, email_verified, username, password_hash, currency)
		VALUES ($1, FALSE, $2, $3, $4)
		RETURNING id
	`, email, username, string(hash), currency).Scan(&userID)
	if err != nil {
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			writeError(w, http.StatusConflict, "An account with that email already exists")
			return
		}
		writeError(w, http.StatusInternalServerError, "Could not create account")
		return
	}

	a.sendWelcomeEmailAsync(userID, email, username)

	token, err := a.generateJWT(userID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to issue session token")
		return
	}
	a.setAuthCookie(w, r, token)
	user, _ := a.loadUser(r.Context(), userID)
	writeJSON(w, http.StatusCreated, map[string]any{
		"token": token,
		"user":  user,
	})
}

func (a *App) handleLogin(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	if email == "" || req.Password == "" {
		writeError(w, http.StatusBadRequest, "Email and password are required")
		return
	}

	var userID, hash string
	err := a.db.QueryRow(r.Context(), `SELECT id, password_hash FROM users WHERE email = $1`, email).Scan(&userID, &hash)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusUnauthorized, "Invalid email or password")
			return
		}
		writeError(w, http.StatusInternalServerError, "Login failed")
		return
	}

	if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(req.Password)); err != nil {
		writeError(w, http.StatusUnauthorized, "Invalid email or password")
		return
	}

	token, err := a.generateJWT(userID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to issue session token")
		return
	}
	a.setAuthCookie(w, r, token)
	user, _ := a.loadUser(r.Context(), userID)
	writeJSON(w, http.StatusOK, map[string]any{
		"token": token,
		"user":  user,
	})
}

func (a *App) handleLogout(w http.ResponseWriter, r *http.Request) {
	a.clearAuthCookie(w, r)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (a *App) handleMe(w http.ResponseWriter, r *http.Request) {
	user, err := a.loadUser(r.Context(), getUserID(r))
	if err != nil {
		writeError(w, http.StatusUnauthorized, "User not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"user": user,
		"discogs_oauth_configured": a.cfg.DiscogsConsumerKey != "" && a.cfg.DiscogsConsumerSecret != "",
	})
}

func (a *App) handleUpdateProfile(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	var req struct {
		Username                  *string   `json:"username"`
		Currency                  *string   `json:"currency"`
		DiscogsPersonalToken      *string   `json:"discogs_personal_token"`
		CustomFolders             *[]string `json:"custom_folders"`
		DefaultFolder             *string   `json:"default_folder"`
		AssignUnassignedToDefault *bool     `json:"assign_unassigned_to_default"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}

	if req.Username != nil {
		name := strings.TrimSpace(*req.Username)
		if name == "" {
			writeError(w, http.StatusBadRequest, "Username cannot be empty")
			return
		}
		_, err := a.db.Exec(r.Context(), `UPDATE users SET username = $1, updated_at = NOW() WHERE id = $2`, name, uid)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "Failed to update username")
			return
		}
	}

	if req.Currency != nil {
		cur := normalizeCurrency(*req.Currency)
		_, err := a.db.Exec(r.Context(), `UPDATE users SET currency = $1, updated_at = NOW() WHERE id = $2`, cur, uid)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "Failed to update currency")
			return
		}
	}

	if req.DiscogsPersonalToken != nil {
		tok := strings.TrimSpace(*req.DiscogsPersonalToken)
		if tok == "" {
			_, _ = a.db.Exec(r.Context(), `UPDATE users SET discogs_personal_token_enc = '', updated_at = NOW() WHERE id = $1`, uid)
		} else {
			// Verify personal token against Discogs /oauth/identity
			username, err := a.verifyDiscogsPersonalToken(r.Context(), tok)
			if err != nil {
				writeError(w, http.StatusBadRequest, "Discogs token could not be verified: "+err.Error())
				return
			}
			enc, err := a.cfg.EncryptString(tok)
			if err != nil {
				writeError(w, http.StatusInternalServerError, "Failed to encrypt token")
				return
			}
			_, err = a.db.Exec(r.Context(), `
				UPDATE users
				SET discogs_personal_token_enc = $1,
				    discogs_username = COALESCE(NULLIF($2, ''), discogs_username),
				    discogs_connected_at = NOW(),
				    updated_at = NOW()
				WHERE id = $3
			`, enc, username, uid)
			if err != nil {
				writeError(w, http.StatusInternalServerError, "Failed to save Discogs token")
				return
			}
		}
	}

	if req.CustomFolders != nil {
		cleaned := make([]string, 0, len(*req.CustomFolders))
		seen := map[string]bool{}
		for _, f := range *req.CustomFolders {
			name := strings.TrimSpace(f)
			if name == "" {
				continue
			}
			if len(name) > 40 {
				name = name[:40]
			}
			key := strings.ToLower(name)
			if seen[key] {
				continue
			}
			seen[key] = true
			cleaned = append(cleaned, name)
		}
		fJSON, _ := json.Marshal(cleaned)
		if _, err := a.db.Exec(r.Context(), `UPDATE users SET custom_folders = $1::jsonb, updated_at = NOW() WHERE id = $2`, fJSON, uid); err != nil {
			writeError(w, http.StatusInternalServerError, "Failed to save categories")
			return
		}
	}

	if req.DefaultFolder != nil {
		def := strings.TrimSpace(*req.DefaultFolder)
		if len(def) > 40 {
			def = def[:40]
		}
		if _, err := a.db.Exec(r.Context(), `UPDATE users SET default_folder = $1, updated_at = NOW() WHERE id = $2`, def, uid); err != nil {
			writeError(w, http.StatusInternalServerError, "Failed to save default category")
			return
		}
	}

	if req.AssignUnassignedToDefault != nil && *req.AssignUnassignedToDefault {
		curUser, _ := a.loadUser(r.Context(), uid)
		if curUser != nil && curUser.DefaultFolder != "" {
			defJSON, _ := json.Marshal([]string{curUser.DefaultFolder})
			_, _ = a.db.Exec(r.Context(), `UPDATE collection_items SET folders = $1::jsonb, updated_at = NOW() WHERE user_id = $2 AND jsonb_array_length(COALESCE(folders, '[]'::jsonb)) = 0`, defJSON, uid)
		}
	}

	user, err := a.loadUser(r.Context(), uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to reload profile")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"user": user})
}

func (a *App) handleChangePassword(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	var req struct {
		CurrentPassword string `json:"current_password"`
		NewPassword     string `json:"new_password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	if len(req.NewPassword) < 8 {
		writeError(w, http.StatusBadRequest, "New password must be at least 8 characters")
		return
	}

	var hash string
	if err := a.db.QueryRow(r.Context(), `SELECT password_hash FROM users WHERE id = $1`, uid).Scan(&hash); err != nil {
		writeError(w, http.StatusNotFound, "Account not found")
		return
	}
	if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(req.CurrentPassword)); err != nil {
		writeError(w, http.StatusUnauthorized, "Current password is incorrect")
		return
	}

	newHash, err := bcrypt.GenerateFromPassword([]byte(req.NewPassword), bcrypt.DefaultCost)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to hash new password")
		return
	}
	_, err = a.db.Exec(r.Context(), `UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2`, string(newHash), uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to update password")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (a *App) handleDeleteAccount(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	var req struct {
		Password string `json:"password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Password confirmation required")
		return
	}

	var hash string
	if err := a.db.QueryRow(r.Context(), `SELECT password_hash FROM users WHERE id = $1`, uid).Scan(&hash); err != nil {
		writeError(w, http.StatusNotFound, "Account not found")
		return
	}
	if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(req.Password)); err != nil {
		writeError(w, http.StatusUnauthorized, "Password is incorrect")
		return
	}

	if _, err := a.db.Exec(r.Context(), `DELETE FROM users WHERE id = $1`, uid); err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to delete account")
		return
	}
	a.clearAuthCookie(w, r)
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (a *App) handleForgotPassword(w http.ResponseWriter, r *http.Request) {
	if !a.mailConfigured() {
		writeError(w, http.StatusServiceUnavailable, "Email service is not configured on this server")
		return
	}
	var req struct {
		Email string `json:"email"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	email := strings.ToLower(strings.TrimSpace(req.Email))
	if email == "" || !strings.Contains(email, "@") {
		writeError(w, http.StatusBadRequest, "Enter a valid email address")
		return
	}

	var userID, username string
	err := a.db.QueryRow(r.Context(), `SELECT id, username FROM users WHERE LOWER(email) = $1`, email).Scan(&userID, &username)
	if err == nil && userID != "" {
		tok, tokErr := a.createEmailToken(r.Context(), userID, "password_reset", email, 1*time.Hour)
		if tokErr == nil {
			resetURL := a.cfg.AppBaseURL + "/?reset_token=" + tok
			text := fmt.Sprintf("Hi %s,\n\nWe received a request to reset your VinylVault password. Open this link within 1 hour:\n%s\n\nIf you did not request this, you can safely ignore this email.\n", username, resetURL)
			htmlBody := renderBrandedEmail(
				"Reset your VinylVault password",
				fmt.Sprintf("Hi %s, tap the button below to choose a new password for your VinylVault account.", username),
				"Reset Password",
				resetURL,
				"This link expires in 1 hour. If you didn't request a password reset, you can safely ignore this email.",
			)
			go func() {
				if sendErr := a.sendEmail(email, "VinylVault — Password Reset", text, htmlBody); sendErr != nil {
					log.Printf("Password reset email failed for %s: %v", email, sendErr)
				}
			}()
		}
	}

	// Always return 200 OK to prevent email enumeration
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"message": "If an account exists for that email, a password reset link has been sent.",
	})
}

func (a *App) handleResetPassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token       string `json:"token"`
		NewPassword string `json:"new_password"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	tok := strings.TrimSpace(req.Token)
	if tok == "" {
		writeError(w, http.StatusBadRequest, "Reset token is required")
		return
	}
	if len(req.NewPassword) < 8 {
		writeError(w, http.StatusBadRequest, "Password must be at least 8 characters")
		return
	}

	h := hashToken(tok)
	var userID string
	var expiresAt time.Time
	err := a.db.QueryRow(r.Context(), `
		SELECT user_id, expires_at
		FROM email_tokens
		WHERE token_hash = $1 AND purpose = 'password_reset'
	`, h).Scan(&userID, &expiresAt)
	if err != nil || time.Now().After(expiresAt) {
		writeError(w, http.StatusBadRequest, "This password reset link is invalid or has expired")
		return
	}

	newHash, err := bcrypt.GenerateFromPassword([]byte(req.NewPassword), bcrypt.DefaultCost)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to secure new password")
		return
	}
	_, err = a.db.Exec(r.Context(), `UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2`, string(newHash), userID)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to update password")
		return
	}
	_, _ = a.db.Exec(r.Context(), `DELETE FROM email_tokens WHERE user_id = $1 AND purpose = 'password_reset'`, userID)

	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (a *App) handleVerifyEmail(w http.ResponseWriter, r *http.Request) {
	tok := strings.TrimSpace(r.URL.Query().Get("token"))
	if tok == "" {
		http.Redirect(w, r, "/?notice=invalid_link", http.StatusFound)
		return
	}
	h := hashToken(tok)
	var userID string
	var expiresAt time.Time
	err := a.db.QueryRow(r.Context(), `
		SELECT user_id, expires_at FROM email_tokens
		WHERE token_hash = $1 AND purpose = 'email_verify'
	`, h).Scan(&userID, &expiresAt)
	if err != nil || time.Now().After(expiresAt) {
		http.Redirect(w, r, "/?notice=invalid_link", http.StatusFound)
		return
	}
	_, _ = a.db.Exec(r.Context(), `UPDATE users SET email_verified = TRUE, updated_at = NOW() WHERE id = $1`, userID)
	_, _ = a.db.Exec(r.Context(), `DELETE FROM email_tokens WHERE token_hash = $1`, h)
	http.Redirect(w, r, "/?notice=email_verified", http.StatusFound)
}

func (a *App) handleResendVerification(w http.ResponseWriter, r *http.Request) {
	if !a.mailConfigured() {
		writeError(w, http.StatusServiceUnavailable, "Email service is not configured")
		return
	}
	user, err := a.loadUser(r.Context(), getUserID(r))
	if err != nil {
		writeError(w, http.StatusNotFound, "Account not found")
		return
	}
	a.sendWelcomeEmailAsync(user.ID, user.Email, user.Username)
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (a *App) handleRequestEmailChange(w http.ResponseWriter, r *http.Request) {
	if !a.mailConfigured() {
		writeError(w, http.StatusServiceUnavailable, "Email service is not configured")
		return
	}
	uid := getUserID(r)
	var req struct {
		CurrentPassword string `json:"current_password"`
		NewEmail        string `json:"new_email"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}
	newEmail := strings.ToLower(strings.TrimSpace(req.NewEmail))
	if newEmail == "" || !strings.Contains(newEmail, "@") {
		writeError(w, http.StatusBadRequest, "Enter a valid new email address")
		return
	}

	var hash, username, curEmail string
	if err := a.db.QueryRow(r.Context(), `SELECT password_hash, username, email FROM users WHERE id = $1`, uid).Scan(&hash, &username, &curEmail); err != nil {
		writeError(w, http.StatusNotFound, "Account not found")
		return
	}
	if strings.EqualFold(curEmail, newEmail) {
		writeError(w, http.StatusBadRequest, "That is already your current email address")
		return
	}
	if err := bcrypt.CompareHashAndPassword([]byte(hash), []byte(req.CurrentPassword)); err != nil {
		writeError(w, http.StatusUnauthorized, "Current password is incorrect")
		return
	}

	var exists bool
	_ = a.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM users WHERE LOWER(email) = $1)`, newEmail).Scan(&exists)
	if exists {
		writeError(w, http.StatusConflict, "That email address is already registered to another account")
		return
	}

	tok, err := a.createEmailToken(r.Context(), uid, "email_change", newEmail, 1*time.Hour)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Could not create confirmation token")
		return
	}

	confirmURL := a.cfg.AppBaseURL + "/api/auth/confirm-email-change?token=" + tok
	text := fmt.Sprintf("Hi %s,\n\nPlease confirm changing your VinylVault email address to %s by visiting:\n%s\n\nThis link expires in 1 hour.\n", username, newEmail, confirmURL)
	htmlBody := renderBrandedEmail(
		"Confirm your new email address",
		fmt.Sprintf("Hi %s, tap the button below to confirm switching your VinylVault email address to %s.", username, newEmail),
		"Confirm New Email",
		confirmURL,
		"This link expires in 1 hour. If you didn't request this change, ignore this email and your account won't change.",
	)

	if err := a.sendEmail(newEmail, "VinylVault — Confirm Your New Email Address", text, htmlBody); err != nil {
		log.Printf("Email change confirmation failed to %s: %v", newEmail, err)
		writeError(w, http.StatusBadGateway, "Could not send confirmation email: "+err.Error())
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"message": "Confirmation link sent to " + newEmail,
	})
}

func (a *App) handleConfirmEmailChange(w http.ResponseWriter, r *http.Request) {
	tok := strings.TrimSpace(r.URL.Query().Get("token"))
	if tok == "" {
		http.Redirect(w, r, "/?notice=invalid_link", http.StatusFound)
		return
	}
	h := hashToken(tok)
	var userID, targetEmail string
	var expiresAt time.Time
	err := a.db.QueryRow(r.Context(), `
		SELECT user_id, target_email, expires_at FROM email_tokens
		WHERE token_hash = $1 AND purpose = 'email_change'
	`, h).Scan(&userID, &targetEmail, &expiresAt)
	if err != nil || targetEmail == "" || time.Now().After(expiresAt) {
		http.Redirect(w, r, "/?notice=invalid_link", http.StatusFound)
		return
	}

	_, err = a.db.Exec(r.Context(), `
		UPDATE users SET email = $1, email_verified = TRUE, updated_at = NOW()
		WHERE id = $2
	`, targetEmail, userID)
	if err != nil {
		http.Redirect(w, r, "/?notice=email_taken", http.StatusFound)
		return
	}
	_, _ = a.db.Exec(r.Context(), `DELETE FROM email_tokens WHERE user_id = $1 AND purpose = 'email_change'`, userID)
	http.Redirect(w, r, "/?notice=email_changed", http.StatusFound)
}
