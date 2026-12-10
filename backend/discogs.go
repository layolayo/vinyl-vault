package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

type RefreshJobStatus struct {
	Running   bool   `json:"running"`
	Total     int    `json:"total"`
	Processed int    `json:"processed"`
	Updated   int    `json:"updated"`
	Failed    int    `json:"failed"`
	LastItem  string `json:"last_item,omitempty"`
	Error     string `json:"error,omitempty"`
}

type PushJobStatus struct {
	Running          bool   `json:"running"`
	Total            int    `json:"total"`
	Processed        int    `json:"processed"`
	Pushed           int    `json:"pushed"`
	AlreadyOnDiscogs int    `json:"already_on_discogs"`
	SkippedNoID      int    `json:"skipped_no_id"`
	Failed           int    `json:"failed"`
	LastItem         string `json:"last_item,omitempty"`
}

var (
	refreshMu   sync.Mutex
	refreshJobs = map[string]*RefreshJobStatus{}
	pushMu      sync.Mutex
	pushJobs    = map[string]*PushJobStatus{}
)

type discogsAuth struct {
	Mode           string // "oauth", "user_token", "app_token", "app_key", "none"
	OAuthToken     string
	OAuthSecret    string
	PersonalToken  string
	DiscogsUser    string
	UserCurrency   string
}

func randomNonce() string {
	b := make([]byte, 12)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func (a *App) getDiscogsAuth(ctx context.Context, userID string) discogsAuth {
	res := discogsAuth{Mode: "none", UserCurrency: "GBP"}
	if userID != "" {
		var oauthTokEnc, oauthSecEnc, personalTokEnc, dUser, cur string
		err := a.db.QueryRow(ctx, `
			SELECT COALESCE(discogs_oauth_token_enc,''), COALESCE(discogs_oauth_secret_enc,''),
			       COALESCE(discogs_personal_token_enc,''), COALESCE(discogs_username,''), COALESCE(currency,'GBP')
			FROM users WHERE id = $1
		`, userID).Scan(&oauthTokEnc, &oauthSecEnc, &personalTokEnc, &dUser, &cur)
		if err == nil {
			res.DiscogsUser = dUser
			res.UserCurrency = normalizeCurrency(cur)
			if oauthTokEnc != "" && oauthSecEnc != "" && a.cfg.DiscogsConsumerKey != "" && a.cfg.DiscogsConsumerSecret != "" {
				tok, err1 := a.cfg.DecryptString(oauthTokEnc)
				sec, err2 := a.cfg.DecryptString(oauthSecEnc)
				if err1 == nil && err2 == nil && tok != "" && sec != "" {
					res.Mode = "oauth"
					res.OAuthToken = tok
					res.OAuthSecret = sec
					return res
				}
			}
			if personalTokEnc != "" {
				tok, err1 := a.cfg.DecryptString(personalTokEnc)
				if err1 == nil && tok != "" {
					res.Mode = "user_token"
					res.PersonalToken = tok
					return res
				}
			}
		}
	}
	if a.cfg.DiscogsPersonalToken != "" {
		res.Mode = "app_token"
		res.PersonalToken = a.cfg.DiscogsPersonalToken
		return res
	}
	if a.cfg.DiscogsConsumerKey != "" && a.cfg.DiscogsConsumerSecret != "" {
		res.Mode = "app_key"
		return res
	}
	return res
}

func (a *App) buildDiscogsAuthHeader(da discogsAuth) string {
	switch da.Mode {
	case "oauth":
		ts := strconv.FormatInt(time.Now().Unix(), 10)
		sig := url.QueryEscape(a.cfg.DiscogsConsumerSecret) + "&" + url.QueryEscape(da.OAuthSecret)
		return fmt.Sprintf(
			`OAuth oauth_consumer_key="%s", oauth_nonce="%s", oauth_token="%s", oauth_signature="%s", oauth_signature_method="PLAINTEXT", oauth_timestamp="%s"`,
			a.cfg.DiscogsConsumerKey, randomNonce(), da.OAuthToken, sig, ts,
		)
	case "user_token", "app_token":
		return "Discogs token=" + da.PersonalToken
	case "app_key":
		return fmt.Sprintf("Discogs key=%s, secret=%s", a.cfg.DiscogsConsumerKey, a.cfg.DiscogsConsumerSecret)
	default:
		return ""
	}
}

func (a *App) discogsRequest(ctx context.Context, method, endpoint string, da discogsAuth) ([]byte, int, error) {
	req, err := http.NewRequestWithContext(ctx, method, endpoint, nil)
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("User-Agent", a.cfg.DiscogsUserAgent)
	req.Header.Set("Accept", "application/json")
	if authHdr := a.buildDiscogsAuthHeader(da); authHdr != "" {
		req.Header.Set("Authorization", authHdr)
	}
	resp, err := a.httpClient.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 4*1024*1024))
	return body, resp.StatusCode, err
}

func (a *App) discogsRequestJSON(ctx context.Context, method, endpoint string, payload any, da discogsAuth) ([]byte, int, error) {
	b, err := json.Marshal(payload)
	if err != nil {
		return nil, 0, err
	}
	req, err := http.NewRequestWithContext(ctx, method, endpoint, strings.NewReader(string(b)))
	if err != nil {
		return nil, 0, err
	}
	req.Header.Set("User-Agent", a.cfg.DiscogsUserAgent)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Type", "application/json")
	if authHdr := a.buildDiscogsAuthHeader(da); authHdr != "" {
		req.Header.Set("Authorization", authHdr)
	}
	resp, err := a.httpClient.Do(req)
	if err != nil {
		return nil, 0, err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 4*1024*1024))
	return body, resp.StatusCode, err
}

func discogsConditionString(cond string) string {
	switch strings.ToUpper(strings.TrimSpace(cond)) {
	case "M":
		return "Mint (M)"
	case "NM":
		return "Near Mint (NM or M-)"
	case "VG+":
		return "Very Good Plus (VG+)"
	case "VG":
		return "Very Good (VG)"
	case "G+":
		return "Good Plus (G+)"
	case "G":
		return "Good (G)"
	case "F":
		return "Fair (F)"
	case "P":
		return "Poor (P)"
	default:
		return ""
	}
}

func (a *App) verifyDiscogsPersonalToken(ctx context.Context, token string) (string, error) {
	da := discogsAuth{Mode: "user_token", PersonalToken: token}
	body, code, err := a.discogsRequest(ctx, http.MethodGet, "https://api.discogs.com/oauth/identity", da)
	if err != nil {
		return "", err
	}
	if code != http.StatusOK {
		return "", fmt.Errorf("Discogs returned HTTP %d", code)
	}
	var ident struct {
		Username string `json:"username"`
	}
	if err := json.Unmarshal(body, &ident); err != nil {
		return "", err
	}
	return ident.Username, nil
}

// --- OAuth 1.0a Flow ---

func (a *App) handleDiscogsConnect(w http.ResponseWriter, r *http.Request) {
	if a.cfg.DiscogsConsumerKey == "" || a.cfg.DiscogsConsumerSecret == "" {
		writeError(w, http.StatusServiceUnavailable, "Discogs OAuth consumer keys are not configured on the server yet. You can add DISCOGS_CONSUMER_KEY and DISCOGS_CONSUMER_SECRET to .env, or paste a personal Discogs token in Settings.")
		return
	}
	uid := getUserID(r)
	callbackURL := a.cfg.AppBaseURL + "/api/discogs/callback"
	ts := strconv.FormatInt(time.Now().Unix(), 10)
	sig := url.QueryEscape(a.cfg.DiscogsConsumerSecret) + "&"

	authHeader := fmt.Sprintf(
		`OAuth oauth_consumer_key="%s", oauth_nonce="%s", oauth_signature="%s", oauth_signature_method="PLAINTEXT", oauth_timestamp="%s", oauth_callback="%s"`,
		a.cfg.DiscogsConsumerKey, randomNonce(), sig, ts, url.QueryEscape(callbackURL),
	)

	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, "https://api.discogs.com/oauth/request_token", nil)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to build OAuth request")
		return
	}
	req.Header.Set("User-Agent", a.cfg.DiscogsUserAgent)
	req.Header.Set("Authorization", authHeader)

	resp, err := a.httpClient.Do(req)
	if err != nil {
		writeError(w, http.StatusBadGateway, "Could not reach Discogs: "+err.Error())
		return
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		writeError(w, http.StatusBadGateway, fmt.Sprintf("Discogs request_token failed (%d): %s", resp.StatusCode, string(body)))
		return
	}

	vals, err := url.ParseQuery(string(body))
	if err != nil || vals.Get("oauth_token") == "" || vals.Get("oauth_token_secret") == "" {
		writeError(w, http.StatusBadGateway, "Invalid OAuth response from Discogs")
		return
	}

	reqToken := vals.Get("oauth_token")
	reqSecretEnc, err := a.cfg.EncryptString(vals.Get("oauth_token_secret"))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Encryption error")
		return
	}

	// Prune old states & store new state
	_, _ = a.db.Exec(r.Context(), `DELETE FROM discogs_oauth_states WHERE created_at < NOW() - INTERVAL '30 minutes'`)
	_, err = a.db.Exec(r.Context(), `
		INSERT INTO discogs_oauth_states (request_token, request_secret_enc, user_id)
		VALUES ($1, $2, $3)
		ON CONFLICT (request_token) DO UPDATE SET request_secret_enc = EXCLUDED.request_secret_enc, user_id = EXCLUDED.user_id, created_at = NOW()
	`, reqToken, reqSecretEnc, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to save OAuth state")
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"authorize_url": "https://www.discogs.com/oauth/authorize?oauth_token=" + url.QueryEscape(reqToken),
	})
}

func (a *App) handleDiscogsCallback(w http.ResponseWriter, r *http.Request) {
	reqToken := r.URL.Query().Get("oauth_token")
	verifier := r.URL.Query().Get("oauth_verifier")
	if reqToken == "" || verifier == "" {
		http.Redirect(w, r, "/?discogs=cancelled", http.StatusFound)
		return
	}

	var reqSecretEnc, uid string
	err := a.db.QueryRow(r.Context(), `SELECT request_secret_enc, user_id FROM discogs_oauth_states WHERE request_token = $1`, reqToken).Scan(&reqSecretEnc, &uid)
	if err != nil {
		http.Redirect(w, r, "/?discogs=expired", http.StatusFound)
		return
	}
	_, _ = a.db.Exec(r.Context(), `DELETE FROM discogs_oauth_states WHERE request_token = $1`, reqToken)

	reqSecret, err := a.cfg.DecryptString(reqSecretEnc)
	if err != nil {
		http.Redirect(w, r, "/?discogs=error", http.StatusFound)
		return
	}

	ts := strconv.FormatInt(time.Now().Unix(), 10)
	sig := url.QueryEscape(a.cfg.DiscogsConsumerSecret) + "&" + url.QueryEscape(reqSecret)
	authHeader := fmt.Sprintf(
		`OAuth oauth_consumer_key="%s", oauth_nonce="%s", oauth_token="%s", oauth_signature="%s", oauth_signature_method="PLAINTEXT", oauth_timestamp="%s", oauth_verifier="%s"`,
		a.cfg.DiscogsConsumerKey, randomNonce(), reqToken, sig, ts, url.QueryEscape(verifier),
	)

	req, err := http.NewRequestWithContext(r.Context(), http.MethodPost, "https://api.discogs.com/oauth/access_token", nil)
	if err != nil {
		http.Redirect(w, r, "/?discogs=error", http.StatusFound)
		return
	}
	req.Header.Set("User-Agent", a.cfg.DiscogsUserAgent)
	req.Header.Set("Authorization", authHeader)

	resp, err := a.httpClient.Do(req)
	if err != nil {
		http.Redirect(w, r, "/?discogs=error", http.StatusFound)
		return
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		http.Redirect(w, r, "/?discogs=error", http.StatusFound)
		return
	}

	vals, err := url.ParseQuery(string(body))
	accessToken := vals.Get("oauth_token")
	accessSecret := vals.Get("oauth_token_secret")
	if err != nil || accessToken == "" || accessSecret == "" {
		http.Redirect(w, r, "/?discogs=error", http.StatusFound)
		return
	}

	// Fetch Discogs identity
	da := discogsAuth{Mode: "oauth", OAuthToken: accessToken, OAuthSecret: accessSecret}
	idBody, code, _ := a.discogsRequest(r.Context(), http.MethodGet, "https://api.discogs.com/oauth/identity", da)
	discogsUsername := ""
	if code == http.StatusOK {
		var ident struct {
			Username string `json:"username"`
		}
		if json.Unmarshal(idBody, &ident) == nil {
			discogsUsername = ident.Username
		}
	}

	tokEnc, _ := a.cfg.EncryptString(accessToken)
	secEnc, _ := a.cfg.EncryptString(accessSecret)
	_, _ = a.db.Exec(r.Context(), `
		UPDATE users
		SET discogs_oauth_token_enc = $1, discogs_oauth_secret_enc = $2,
		    discogs_username = $3, discogs_connected_at = NOW(), updated_at = NOW()
		WHERE id = $4
	`, tokEnc, secEnc, discogsUsername, uid)

	http.Redirect(w, r, "/?discogs=connected", http.StatusFound)
}

func (a *App) handleDiscogsDisconnect(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	_, err := a.db.Exec(r.Context(), `
		UPDATE users
		SET discogs_oauth_token_enc = '', discogs_oauth_secret_enc = '',
		    discogs_personal_token_enc = '', discogs_username = '',
		    discogs_connected_at = NULL, updated_at = NOW()
		WHERE id = $1
	`, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to disconnect Discogs")
		return
	}
	user, _ := a.loadUser(r.Context(), uid)
	writeJSON(w, http.StatusOK, map[string]any{"user": user})
}

// --- Search & Lookup ---

func inferMediaTypeFromFormats(formats []string) string {
	joined := strings.ToLower(strings.Join(formats, " "))
	switch {
	case strings.Contains(joined, "vinyl") || strings.Contains(joined, "flexi-disc") || strings.Contains(joined, "shellac") || strings.Contains(joined, "lathe cut") || strings.Contains(joined, "lp") || strings.Contains(joined, "12\"") || strings.Contains(joined, "7\"") || strings.Contains(joined, "10\""):
		return "vinyl"
	case strings.Contains(joined, "cd") || strings.Contains(joined, "compact disc") || strings.Contains(joined, "sacd"):
		return "cd"
	case strings.Contains(joined, "cassette") || strings.Contains(joined, "tape"):
		return "cassette"
	case strings.TrimSpace(joined) == "":
		return "vinyl"
	default:
		return "other"
	}
}

type discogsFormat struct {
	Name         string   `json:"name"`
	Qty          string   `json:"qty"`
	Descriptions []string `json:"descriptions"`
	Text         string   `json:"text"`
}

func parseDiscogsFormats(formats []discogsFormat) (mediaType string, discCount int, vinylSize, releaseFormat, rpm, details string) {
	var fmtNames, fmtParts []string
	discCount = 0
	hasBoxSet := false
	hasLP := false
	hasEP := false
	hasSingle := false
	hasMini := false
	hasAlbum := false

	for _, f := range formats {
		fmtNames = append(fmtNames, f.Name)
		q, _ := strconv.Atoi(strings.TrimSpace(f.Qty))
		if q <= 0 {
			q = 1
		}
		nameLower := strings.ToLower(strings.TrimSpace(f.Name))
		if nameLower == "box set" {
			hasBoxSet = true
		} else if nameLower == "all media" {
			// Discogs uses "All Media" as a summary container for multi-format releases, not a physical disc
		} else {
			discCount += q
		}

		for _, d := range f.Descriptions {
			dl := strings.ToLower(strings.TrimSpace(d))
			switch {
			case dl == `7"`:
				vinylSize = `7"`
			case dl == `10"`:
				vinylSize = `10"`
			case dl == `12"`:
				vinylSize = `12"`
			case dl == "lp":
				hasLP = true
			case dl == "ep":
				hasEP = true
			case dl == "single":
				hasSingle = true
			case dl == "mini-album":
				hasMini = true
			case dl == "album":
				hasAlbum = true
			case strings.Contains(dl, "45 rpm"):
				rpm = "45"
			case strings.Contains(dl, "78 rpm"):
				rpm = "78"
			case strings.Contains(dl, "33"):
				rpm = "33"
			case dl == "box set":
				hasBoxSet = true
			}
		}

		p := f.Name
		if f.Qty != "" && f.Qty != "1" {
			p = f.Qty + "x" + p
		}
		if len(f.Descriptions) > 0 {
			p += " (" + strings.Join(f.Descriptions, ", ") + ")"
		}
		if f.Text != "" {
			p += " - " + f.Text
		}
		fmtParts = append(fmtParts, p)
	}

	mediaType = inferMediaTypeFromFormats(fmtNames)
	if discCount < 1 {
		discCount = 1
	}

	switch {
	case hasBoxSet:
		releaseFormat = "Box Set"
	case hasLP:
		releaseFormat = "LP"
	case hasEP:
		releaseFormat = "EP"
	case hasSingle:
		releaseFormat = "Single"
	case hasMini:
		releaseFormat = "Mini-Album"
	case hasAlbum:
		releaseFormat = "Album"
	}

	if mediaType == "vinyl" {
		if vinylSize == "" && releaseFormat == "LP" {
			vinylSize = `12"`
		}
		if rpm == "" && releaseFormat == "LP" {
			rpm = "33"
		}
		if rpm == "" && vinylSize == `7"` {
			rpm = "45"
		}
	} else {
		vinylSize = ""
		rpm = ""
	}

	details = strings.Join(fmtParts, "; ")
	return
}

var discogsArtistNumRe = regexp.MustCompile(`\s+\(\d+\)$`)

func cleanDiscogsArtist(name string) string {
	return strings.TrimSpace(discogsArtistNumRe.ReplaceAllString(strings.TrimSpace(name), ""))
}

func splitDiscogsTitle(full string) (artist, title string) {
	parts := strings.SplitN(full, " - ", 2)
	if len(parts) == 2 {
		return cleanDiscogsArtist(parts[0]), strings.TrimSpace(parts[1])
	}
	return "Unknown Artist", strings.TrimSpace(full)
}

var (
	discogsURLIDRe    = regexp.MustCompile(`discogs\.com/(?:[a-z]{2}/)?release/(\d+)`)
	discogsDirectIDRe = regexp.MustCompile(`^[#rR]?(\d{5,9})$`)
)

func extractDiscogsReleaseID(s string) int64 {
	s = strings.TrimSpace(s)
	if s == "" {
		return 0
	}
	if m := discogsURLIDRe.FindStringSubmatch(s); len(m) == 2 {
		if id, err := strconv.ParseInt(m[1], 10, 64); err == nil && id > 0 {
			return id
		}
	}
	if m := discogsDirectIDRe.FindStringSubmatch(s); len(m) == 2 {
		if id, err := strconv.ParseInt(m[1], 10, 64); err == nil && id > 0 {
			return id
		}
	}
	return 0
}

func (a *App) handleLookupSearch(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	barcode := strings.TrimSpace(r.URL.Query().Get("barcode"))
	catno := strings.TrimSpace(r.URL.Query().Get("catno"))
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	mediaFilter := strings.TrimSpace(r.URL.Query().Get("media_type"))

	if barcode == "" && catno == "" && q == "" {
		writeError(w, http.StatusBadRequest, "Provide a barcode, catalog/matrix code, or search query")
		return
	}

	da := a.getDiscogsAuth(r.Context(), uid)

	// Direct Discogs Release ID or URL lookup (e.g. "31900660", "#31900660", "r31900660", or Discogs release URL)
	if directID := extractDiscogsReleaseID(q); directID > 0 || extractDiscogsReleaseID(catno) > 0 {
		if directID == 0 {
			directID = extractDiscogsReleaseID(catno)
		}
		if detail, err := a.fetchDiscogsReleaseDetail(r.Context(), directID, da); err == nil && detail != nil {
			yr := ""
			if detail.ReleaseYear != nil && *detail.ReleaseYear > 0 {
				yr = strconv.Itoa(*detail.ReleaseYear)
			}
			writeJSON(w, http.StatusOK, map[string]any{
				"source": "discogs",
				"results": []LookupResult{{
					Source:           "discogs",
					DiscogsReleaseID: detail.DiscogsReleaseID,
					DiscogsMasterID:  detail.DiscogsMasterID,
					Artist:           detail.Artist,
					Title:            detail.Title,
					Year:             yr,
					Country:          detail.Country,
					Label:            detail.Label,
					CatalogNumber:    detail.CatalogNumber,
					Barcode:          detail.Barcode,
					Format:           detail.FormatDetails,
					MediaType:        detail.MediaType,
					ThumbURL:         detail.ThumbURL,
					CoverURL:         detail.CoverURL,
				}},
			})
			return
		}
	}

	// Always try Discogs first (works unauthenticated for barcode/catalog/matrix lookup;
	// connecting Discogs adds cover art, higher rate limits, and condition-based valuations)
	{
		params := url.Values{}
		params.Set("type", "release")
		params.Set("per_page", "100")
		if barcode != "" {
			cleanBC := strings.ReplaceAll(strings.ReplaceAll(barcode, " ", ""), "-", "")
			params.Set("barcode", cleanBC)
		}
		if catno != "" {
			params.Set("catno", catno)
		}
		if q != "" {
			var bareTerms []string
			for _, term := range parseCompoundQuery(q) {
				switch term.Field {
				case "artist":
					params.Set("artist", term.Value)
				case "label":
					params.Set("label", term.Value)
				case "title":
					params.Set("release_title", term.Value)
				case "cat":
					params.Set("catno", term.Value)
				case "year":
					params.Set("year", term.Value)
				case "country":
					params.Set("country", term.Value)
				default:
					bareTerms = append(bareTerms, term.Value)
				}
			}
			if len(bareTerms) > 0 {
				params.Set("q", strings.Join(bareTerms, " "))
			}
		}
		switch mediaFilter {
		case "vinyl":
			params.Set("format", "vinyl")
		case "cd":
			params.Set("format", "cd")
		case "cassette":
			params.Set("format", "cassette")
		}

		endpoint := "https://api.discogs.com/database/search?" + params.Encode()
		body, code, err := a.discogsRequest(r.Context(), http.MethodGet, endpoint, da)
		if err == nil && code == http.StatusOK {
			var dr struct {
				Results []struct {
					ID        int64    `json:"id"`
					MasterID  int64    `json:"master_id"`
					Title     string   `json:"title"`
					Year      string   `json:"year"`
					Country   string   `json:"country"`
					Label     []string `json:"label"`
					Catno     string   `json:"catno"`
					Barcode   []string        `json:"barcode"`
					Format    []string        `json:"format"`
					Formats   []discogsFormat `json:"formats"`
					Thumb     string          `json:"thumb"`
					CoverImg  string   `json:"cover_image"`
					Community struct {
						Have int `json:"have"`
						Want int `json:"want"`
					} `json:"community"`
				} `json:"results"`
			}
			if json.Unmarshal(body, &dr) == nil {
				// If catno search yielded 0 results (e.g. user entered a matrix/runout code), retry as general query `q`
				if len(dr.Results) == 0 && catno != "" && q == "" {
					p2 := url.Values{}
					p2.Set("type", "release")
					p2.Set("per_page", "100")
					p2.Set("q", catno)
					if b2, c2, e2 := a.discogsRequest(r.Context(), http.MethodGet, "https://api.discogs.com/database/search?"+p2.Encode(), da); e2 == nil && c2 == http.StatusOK {
						_ = json.Unmarshal(b2, &dr)
					}
				}

				results := make([]LookupResult, 0, len(dr.Results))
				for _, r := range dr.Results {
					artist, title := splitDiscogsTitle(r.Title)
					rid := r.ID
					var mid *int64
					if r.MasterID > 0 {
						m := r.MasterID
						mid = &m
					}
					label := ""
					if len(r.Label) > 0 {
						label = cleanDiscogsArtist(r.Label[0])
					}
					bc := ""
					if len(r.Barcode) > 0 {
						bc = r.Barcode[0]
					}
					var pressParts []string
					for _, f := range r.Formats {
						t := strings.TrimRight(strings.TrimSpace(f.Text), ",;")
						if t != "" {
							pressParts = append(pressParts, t)
						}
					}
					fmtSummary := strings.Join(r.Format, ", ")
					if len(r.Formats) > 0 {
						_, dc, vs, rf, rpm, _ := parseDiscogsFormats(r.Formats)
						var tags []string
						if dc > 1 {
							tags = append(tags, fmt.Sprintf("%dx", dc)+rf)
						} else if rf != "" {
							tags = append(tags, rf)
						}
						if vs != "" {
							tags = append(tags, vs)
						}
						if rpm != "" {
							tags = append(tags, rpm+" RPM")
						}
						if len(tags) > 0 {
							fmtSummary = strings.Join(tags, ", ")
						}
					}
					results = append(results, LookupResult{
						Source:           "discogs",
						DiscogsReleaseID: &rid,
						DiscogsMasterID:  mid,
						Artist:           artist,
						Title:            title,
						Year:             r.Year,
						Country:          r.Country,
						Label:            label,
						CatalogNumber:    r.Catno,
						Barcode:          bc,
						Format:           fmtSummary,
						PressingText:     strings.Join(pressParts, " · "),
						MediaType:        inferMediaTypeFromFormats(r.Format),
						ThumbURL:         r.Thumb,
						CoverURL:         r.CoverImg,
						CommunityHave:    r.Community.Have,
						CommunityWant:    r.Community.Want,
					})
				}
				sort.SliceStable(results, func(i, j int) bool {
					hi := results[i].PressingText != ""
					hj := results[j].PressingText != ""
					if hi != hj {
						return hi
					}
					return results[i].CommunityHave > results[j].CommunityHave
				})
				writeJSON(w, http.StatusOK, map[string]any{
					"source":       "discogs",
					"discogs_hint": da.Mode == "none",
					"results":      results,
				})
				return
			}
		}
	}

	// Fallback: MusicBrainz public search (works with zero API keys!)
	results, err := a.searchMusicBrainz(r.Context(), barcode, catno, q)
	if err != nil {
		writeError(w, http.StatusBadGateway, "Lookup failed: "+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"source":        "musicbrainz",
		"discogs_hint":  da.Mode == "none",
		"results":       results,
	})
}

func (a *App) searchMusicBrainz(ctx context.Context, barcode, catno, q string) ([]LookupResult, error) {
	var parts []string
	if barcode != "" {
		clean := strings.ReplaceAll(strings.ReplaceAll(barcode, "-", ""), " ", "")
		parts = append(parts, fmt.Sprintf("barcode:%s", clean))
	}
	if catno != "" {
		parts = append(parts, fmt.Sprintf(`catno:"%s"`, strings.ReplaceAll(catno, `"`, "")))
	}
	if q != "" {
		parts = append(parts, q)
	}
	query := strings.Join(parts, " AND ")

	endpoint := "https://musicbrainz.org/ws/2/release/?fmt=json&limit=15&query=" + url.QueryEscape(query)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", a.cfg.DiscogsUserAgent)
	req.Header.Set("Accept", "application/json")

	resp, err := a.httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024))
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("MusicBrainz returned HTTP %d", resp.StatusCode)
	}

	var mb struct {
		Releases []struct {
			ID           string `json:"id"`
			Title        string `json:"title"`
			Date         string `json:"date"`
			Country      string `json:"country"`
			Barcode      string `json:"barcode"`
			ArtistCredit []struct {
				Name string `json:"name"`
			} `json:"artist-credit"`
			LabelInfo []struct {
				CatalogNumber string `json:"catalog-number"`
				Label         *struct {
					Name string `json:"name"`
				} `json:"label"`
			} `json:"label-info"`
			Media []struct {
				Format string `json:"format"`
			} `json:"media"`
		} `json:"releases"`
	}
	if err := json.Unmarshal(body, &mb); err != nil {
		return nil, err
	}

	out := make([]LookupResult, 0, len(mb.Releases))
	for _, rel := range mb.Releases {
		var artists []string
		for _, ac := range rel.ArtistCredit {
			if ac.Name != "" {
				artists = append(artists, ac.Name)
			}
		}
		artist := strings.Join(artists, ", ")
		if artist == "" {
			artist = "Unknown Artist"
		}
		label, cn := "", ""
		if len(rel.LabelInfo) > 0 {
			cn = rel.LabelInfo[0].CatalogNumber
			if rel.LabelInfo[0].Label != nil {
				label = rel.LabelInfo[0].Label.Name
			}
		}
		var fmts []string
		for _, m := range rel.Media {
			if m.Format != "" {
				fmts = append(fmts, m.Format)
			}
		}
		year := ""
		if len(rel.Date) >= 4 {
			year = rel.Date[:4]
		}
		cover := fmt.Sprintf("https://coverartarchive.org/release/%s/front-250", rel.ID)
		out = append(out, LookupResult{
			Source:        "musicbrainz",
			MBID:          rel.ID,
			Artist:        artist,
			Title:         rel.Title,
			Year:          year,
			Country:       rel.Country,
			Label:         label,
			CatalogNumber: cn,
			Barcode:       rel.Barcode,
			Format:        strings.Join(fmts, ", "),
			MediaType:     inferMediaTypeFromFormats(fmts),
			ThumbURL:      cover,
			CoverURL:      fmt.Sprintf("https://coverartarchive.org/release/%s/front-500", rel.ID),
		})
	}
	return out, nil
}

func (a *App) fetchDiscogsReleaseDetail(ctx context.Context, releaseID int64, da discogsAuth) (*ReleaseDetail, error) {
	endpoint := fmt.Sprintf("https://api.discogs.com/releases/%d?curr_abbr=%s", releaseID, da.UserCurrency)
	body, code, err := a.discogsRequest(ctx, http.MethodGet, endpoint, da)
	if err != nil {
		return nil, err
	}
	if code != http.StatusOK {
		return nil, fmt.Errorf("Discogs release fetch failed (HTTP %d)", code)
	}

	var dr struct {
		ID           int64    `json:"id"`
		MasterID     int64    `json:"master_id"`
		URI          string   `json:"uri"`
		Title        string   `json:"title"`
		Year         int      `json:"year"`
		Released     string   `json:"released_formatted"`
		Country      string   `json:"country"`
		Notes        string   `json:"notes"`
		Genres       []string `json:"genres"`
		Styles       []string `json:"styles"`
		LowestPrice  *float64 `json:"lowest_price"`
		NumForSale   int      `json:"num_for_sale"`
		Community    struct {
			Have int `json:"have"`
			Want int `json:"want"`
		} `json:"community"`
		Artists      []struct {
			Name string `json:"name"`
		} `json:"artists"`
		Labels []struct {
			Name  string `json:"name"`
			Catno string `json:"catno"`
		} `json:"labels"`
		Companies []struct {
			Name           string `json:"name"`
			EntityTypeName string `json:"entity_type_name"`
		} `json:"companies"`
		Formats []discogsFormat `json:"formats"`
		Identifiers []struct {
			Type        string `json:"type"`
			Value       string `json:"value"`
			Description string `json:"description"`
		} `json:"identifiers"`
		Tracklist []struct {
			Position  string `json:"position"`
			Title     string `json:"title"`
			Duration  string `json:"duration"`
			Type      string `json:"type_"`
			SubTracks []struct {
				Position string `json:"position"`
				Title    string `json:"title"`
				Duration string `json:"duration"`
				Type     string `json:"type_"`
			} `json:"sub_tracks"`
		} `json:"tracklist"`
		Images []struct {
			Type    string `json:"type"`
			URI     string `json:"uri"`
			URI150  string `json:"uri150"`
		} `json:"images"`
	}
	if err := json.Unmarshal(body, &dr); err != nil {
		return nil, err
	}

	var artistNames []string
	for _, ar := range dr.Artists {
		if n := cleanDiscogsArtist(ar.Name); n != "" {
			artistNames = append(artistNames, n)
		}
	}
	artist := strings.Join(artistNames, ", ")
	if artist == "" {
		artist = "Unknown Artist"
	}

	label, catno := "", ""
	if len(dr.Labels) > 0 {
		label = cleanDiscogsArtist(dr.Labels[0].Name)
		catno = dr.Labels[0].Catno
	}

	mediaType, discCount, vinylSize, releaseFmt, rpm, formatDetails := parseDiscogsFormats(dr.Formats)

	barcode, matrix := "", ""
	var runouts []string
	var identifiers []ReleaseIdentifier
	for _, ident := range dr.Identifiers {
		val := strings.TrimSpace(ident.Value)
		if val == "" {
			continue
		}
		identifiers = append(identifiers, ReleaseIdentifier{
			Type:        strings.TrimSpace(ident.Type),
			Value:       val,
			Description: strings.TrimSpace(ident.Description),
		})
		t := strings.ToLower(ident.Type)
		if barcode == "" && strings.Contains(t, "barcode") {
			v := strings.TrimSpace(ident.Value)
			digits := 0
			for _, r := range v {
				if r >= '0' && r <= '9' {
					digits++
				}
			}
			if digits >= 4 {
				barcode = v
			}
		}
		if strings.Contains(t, "matrix") || strings.Contains(t, "runout") {
			if matrix == "" {
				matrix = ident.Value
			}
			entry := ident.Value
			if strings.TrimSpace(ident.Description) != "" {
				entry = ident.Description + ": " + ident.Value
			}
			runouts = append(runouts, entry)
		}
	}

	tracks := make([]Track, 0, len(dr.Tracklist))
	currentSection := ""
	for _, tr := range dr.Tracklist {
		if tr.Type == "heading" {
			if s := strings.TrimSpace(tr.Title); s != "" {
				currentSection = s
			}
			continue
		}
		if len(tr.SubTracks) > 0 {
			if tr.Position != "" && tr.Title != "" {
				tracks = append(tracks, Track{
					Position: tr.Position,
					Title:    tr.Title,
					Duration: tr.Duration,
					Section:  currentSection,
				})
			}
			startIdx := len(tracks)
			anySubDuration := false
			for _, st := range tr.SubTracks {
				if st.Title == "" || st.Type == "heading" {
					continue
				}
				pos := st.Position
				if pos == "" {
					pos = "•"
				}
				if st.Duration != "" {
					anySubDuration = true
				}
				tracks = append(tracks, Track{
					Position: pos,
					Title:    st.Title,
					Duration: st.Duration,
					Section:  currentSection,
				})
			}
			// If Discogs stored the combined suite duration on the parent index track
			// rather than on individual sub-tracks, display it on the final sub-track.
			if tr.Position == "" && tr.Duration != "" && !anySubDuration && len(tracks) > startIdx {
				tracks[len(tracks)-1].Duration = tr.Duration
			}
			continue
		}
		if tr.Title == "" {
			continue
		}
		tracks = append(tracks, Track{
			Position: tr.Position,
			Title:    tr.Title,
			Duration: tr.Duration,
			Section:  currentSection,
		})
	}

	coverURL, thumbURL := "", ""
	var images []string
	for _, img := range dr.Images {
		if img.URI != "" && len(images) < 12 {
			images = append(images, img.URI)
		}
		if coverURL == "" || img.Type == "primary" {
			coverURL = img.URI
			thumbURL = img.URI150
		}
	}

	var companies []ReleaseCompany
	seenComp := make(map[string]bool)
	for _, c := range dr.Companies {
		role := strings.TrimSpace(c.EntityTypeName)
		name := cleanDiscogsArtist(c.Name)
		if role == "" || name == "" {
			continue
		}
		k := role + "::" + name
		if seenComp[k] {
			continue
		}
		seenComp[k] = true
		companies = append(companies, ReleaseCompany{Role: role, Name: name})
	}

	cleanNotes := strings.TrimSpace(dr.Notes)
	if cleanNotes != "" {
		// Clean Discogs BBCode like [url=...]text[/url], [a=Name], [l=Label], [b]text[/b]
		cleanNotes = regexp.MustCompile(`\[url=[^\]]*\](.*?)\[/url\]`).ReplaceAllString(cleanNotes, "$1")
		cleanNotes = regexp.MustCompile(`\[/?[biu]\]`).ReplaceAllString(cleanNotes, "")
		cleanNotes = regexp.MustCompile(`\[[almr]=([^\]]+)\]`).ReplaceAllString(cleanNotes, "$1")
	}

	var yearPtr *int
	if dr.Year > 0 {
		y := dr.Year
		yearPtr = &y
	}
	rid := dr.ID
	var mid *int64
	if dr.MasterID > 0 {
		m := dr.MasterID
		mid = &m
	}

	detail := &ReleaseDetail{
		Source:           "discogs",
		DiscogsReleaseID: &rid,
		DiscogsMasterID:  mid,
		DiscogsURL:       dr.URI,
		Artist:           artist,
		Title:            dr.Title,
		ReleaseYear:      yearPtr,
		OriginalYear:     a.fetchDiscogsMasterYear(ctx, dr.MasterID, da),
		Released:         strings.TrimSpace(dr.Released),
		Label:            label,
		CatalogNumber:    catno,
		MatrixRunout:     matrix,
		Runouts:          runouts,
		Identifiers:      identifiers,
		Companies:        companies,
		Notes:            cleanNotes,
		Barcode:          barcode,
		Country:          dr.Country,
		MediaType:        mediaType,
		DiscCount:        discCount,
		VinylSize:        vinylSize,
		ReleaseFormat:    releaseFmt,
		RPM:              rpm,
		FormatDetails:    formatDetails,
		Genres:           dr.Genres,
		Styles:           dr.Styles,
		Tracklist:        tracks,
		CoverURL:         coverURL,
		ThumbURL:         thumbURL,
		Images:           images,
		CommunityHave:    dr.Community.Have,
		CommunityWant:    dr.Community.Want,
		LowestPrice:      dr.LowestPrice,
		NumForSale:       dr.NumForSale,
		Currency:         da.UserCurrency,
		PriceSuggestions: map[string]PriceSuggestion{},
	}

	// Fetch condition-based price suggestions if user has OAuth or Personal Token
	if da.Mode == "oauth" || da.Mode == "user_token" || da.Mode == "app_token" {
		psURL := fmt.Sprintf("https://api.discogs.com/marketplace/price_suggestions/%d", releaseID)
		if psBody, psCode, psErr := a.discogsRequest(ctx, http.MethodGet, psURL, da); psErr == nil && psCode == http.StatusOK {
			var raw map[string]struct {
				Currency string  `json:"currency"`
				Value    float64 `json:"value"`
			}
			if json.Unmarshal(psBody, &raw) == nil {
				for condName, val := range raw {
					shortCond := normalizeCondition(condName)
					detail.PriceSuggestions[shortCond] = PriceSuggestion{
						Condition: shortCond,
						Currency:  val.Currency,
						Value:     math.Round(val.Value*100) / 100,
					}
					if val.Currency != "" {
						detail.Currency = val.Currency
					}
				}
			}
		} else {
			log.Printf("Discogs price_suggestions(%d) mode=%s status=%d err=%v body=%s", releaseID, da.Mode, psCode, psErr, string(psBody))
		}
	}

	return detail, nil
}

func (a *App) handleLookupDiscogsRelease(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	rid, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || rid <= 0 {
		writeError(w, http.StatusBadRequest, "Invalid Discogs release ID")
		return
	}
	da := a.getDiscogsAuth(r.Context(), uid)
	detail, err := a.fetchDiscogsReleaseDetail(r.Context(), rid, da)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, detail)
}

func (a *App) handleLookupMusicBrainzRelease(w http.ResponseWriter, r *http.Request) {
	mbid := strings.TrimSpace(r.PathValue("mbid"))
	if mbid == "" {
		writeError(w, http.StatusBadRequest, "Invalid MusicBrainz ID")
		return
	}
	endpoint := fmt.Sprintf("https://musicbrainz.org/ws/2/release/%s?fmt=json&inc=artists+labels+recordings", url.PathEscape(mbid))
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, endpoint, nil)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Request error")
		return
	}
	req.Header.Set("User-Agent", a.cfg.DiscogsUserAgent)
	req.Header.Set("Accept", "application/json")
	resp, err := a.httpClient.Do(req)
	if err != nil {
		writeError(w, http.StatusBadGateway, "MusicBrainz unreachable")
		return
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024))
	if resp.StatusCode != http.StatusOK {
		writeError(w, http.StatusBadGateway, fmt.Sprintf("MusicBrainz returned HTTP %d", resp.StatusCode))
		return
	}

	var rel struct {
		ID           string `json:"id"`
		Title        string `json:"title"`
		Date         string `json:"date"`
		Country      string `json:"country"`
		Barcode      string `json:"barcode"`
		ArtistCredit []struct {
			Name string `json:"name"`
		} `json:"artist-credit"`
		LabelInfo []struct {
			CatalogNumber string `json:"catalog-number"`
			Label         *struct {
				Name string `json:"name"`
			} `json:"label"`
		} `json:"label-info"`
		Media []struct {
			Format   string `json:"format"`
			Position int    `json:"position"`
			Tracks   []struct {
				Number string `json:"number"`
				Title  string `json:"title"`
				Length *int   `json:"length"`
			} `json:"tracks"`
		} `json:"media"`
	}
	if err := json.Unmarshal(body, &rel); err != nil {
		writeError(w, http.StatusBadGateway, "Failed to parse MusicBrainz release")
		return
	}

	var artists []string
	for _, ac := range rel.ArtistCredit {
		if ac.Name != "" {
			artists = append(artists, ac.Name)
		}
	}
	artist := strings.Join(artists, ", ")
	if artist == "" {
		artist = "Unknown Artist"
	}

	label, catno := "", ""
	if len(rel.LabelInfo) > 0 {
		catno = rel.LabelInfo[0].CatalogNumber
		if rel.LabelInfo[0].Label != nil {
			label = rel.LabelInfo[0].Label.Name
		}
	}

	var fmts []string
	tracks := make([]Track, 0)
	for _, m := range rel.Media {
		if m.Format != "" {
			fmts = append(fmts, m.Format)
		}
		for _, tr := range m.Tracks {
			dur := ""
			if tr.Length != nil && *tr.Length > 0 {
				sec := *tr.Length / 1000
				dur = fmt.Sprintf("%d:%02d", sec/60, sec%60)
			}
			tracks = append(tracks, Track{
				Position: tr.Number,
				Title:    tr.Title,
				Duration: dur,
			})
		}
	}

	var yearPtr *int
	if len(rel.Date) >= 4 {
		if y, err := strconv.Atoi(rel.Date[:4]); err == nil && y > 0 {
			yearPtr = &y
		}
	}

	detail := ReleaseDetail{
		Source:        "musicbrainz",
		Artist:        artist,
		Title:         rel.Title,
		ReleaseYear:   yearPtr,
		Label:         label,
		CatalogNumber: catno,
		Barcode:       rel.Barcode,
		Country:       rel.Country,
		MediaType:     inferMediaTypeFromFormats(fmts),
		FormatDetails: strings.Join(fmts, ", "),
		Genres:        []string{},
		Styles:        []string{},
		Tracklist:     tracks,
		CoverURL:      fmt.Sprintf("https://coverartarchive.org/release/%s/front-500", rel.ID),
		ThumbURL:      fmt.Sprintf("https://coverartarchive.org/release/%s/front-250", rel.ID),
		Currency:      "GBP",
	}
	writeJSON(w, http.StatusOK, detail)
}

func resolveDiscogsValuation(detail *ReleaseDetail, mediaCondition, fallbackCur string) (est, low, med, high *float64, currency, source string) {
	source = "discogs_stats"
	currency = detail.Currency
	if currency == "" {
		currency = fallbackCur
	}

	if len(detail.PriceSuggestions) > 0 {
		source = "discogs_suggestion"
		if s, ok := detail.PriceSuggestions[mediaCondition]; ok {
			v := s.Value
			est = &v
		}
		var vals []float64
		for _, s := range detail.PriceSuggestions {
			vals = append(vals, s.Value)
		}
		if len(vals) > 0 {
			minV, maxV := vals[0], vals[0]
			for _, v := range vals {
				if v < minV {
					minV = v
				}
				if v > maxV {
					maxV = v
				}
			}
			low = &minV
			high = &maxV
			if vg, ok := detail.PriceSuggestions["VG+"]; ok {
				v := vg.Value
				med = &v
				if est == nil {
					est = &v
				}
			} else if est == nil {
				m := math.Round(((minV+maxV)/2)*100) / 100
				med = &m
				est = &m
			}
		}
	}

	// Fallback & Floor: if Discogs has live marketplace listings (lowest_price),
	// use it when sales-history suggestions are missing OR when a Mint/NM copy's
	// sales-history suggestion is unrealistically below the cheapest live listing.
	if detail.LowestPrice != nil && *detail.LowestPrice > 0 {
		lp := math.Round(*detail.LowestPrice*100) / 100
		if est == nil {
			est = &lp
			low = &lp
			source = "discogs_stats"
		} else if (mediaCondition == "M" || mediaCondition == "NM" || mediaCondition == "VG+") && detail.NumForSale > 0 && lp > *est {
			est = &lp
			if mediaCondition == "VG+" && (med == nil || lp > *med) {
				med = &lp
			}
			if high == nil || lp > *high {
				high = &lp
			}
			source = "discogs_marketplace_floor"
		}
	}

	currency = normalizeCurrency(currency)
	return
}

func (a *App) fetchMarketplaceStats(ctx context.Context, releaseID int64, da discogsAuth) (lowest *float64, numForSale int) {
	u := fmt.Sprintf("https://api.discogs.com/marketplace/stats/%d?curr_abbr=%s", releaseID, da.UserCurrency)
	body, code, err := a.discogsRequest(ctx, http.MethodGet, u, da)
	if err != nil || code != http.StatusOK {
		return nil, 0
	}
	var st struct {
		NumForSale  int `json:"num_for_sale"`
		LowestPrice *struct {
			Value    float64 `json:"value"`
			Currency string  `json:"currency"`
		} `json:"lowest_price"`
	}
	if json.Unmarshal(body, &st) == nil && st.LowestPrice != nil && st.LowestPrice.Value > 0 {
		v := math.Round(st.LowestPrice.Value*100) / 100
		return &v, st.NumForSale
	}
	return nil, st.NumForSale
}

func (a *App) handleRefreshItemValue(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	id := r.PathValue("id")

	row := a.db.QueryRow(r.Context(), `SELECT `+selectItemCols+` FROM collection_items WHERE id = $1 AND user_id = $2`, id, uid)
	item, err := scanCollectionRow(row)
	if err != nil {
		writeError(w, http.StatusNotFound, "Record not found")
		return
	}
	if item.DiscogsReleaseID == nil || *item.DiscogsReleaseID <= 0 {
		writeError(w, http.StatusBadRequest, "This record is not linked to a Discogs release ID")
		return
	}

	da := a.getDiscogsAuth(r.Context(), uid)
	if da.Mode == "none" {
		writeError(w, http.StatusBadRequest, "Connect your Discogs account in Settings to refresh live valuations")
		return
	}

	detail, err := a.fetchDiscogsReleaseDetail(r.Context(), *item.DiscogsReleaseID, da)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}

	est, low, med, high, cur, source := resolveDiscogsValuation(detail, item.MediaCondition, da.UserCurrency)

	trackJSON, _ := json.Marshal(detail.Tracklist)
	genresJSON, _ := json.Marshal(detail.Genres)
	stylesJSON, _ := json.Marshal(detail.Styles)

	uRow := a.db.QueryRow(r.Context(), `
		UPDATE collection_items
		SET estimated_value = CASE WHEN lock_value THEN estimated_value ELSE COALESCE($1, estimated_value) END,
		    value_low = COALESCE($2, value_low),
		    value_median = COALESCE($3, value_median),
		    value_high = COALESCE($4, value_high),
		    value_currency = CASE WHEN NOT lock_value AND $1 IS NOT NULL THEN $5 ELSE value_currency END,
		    value_source = CASE WHEN NOT lock_value AND $1 IS NOT NULL THEN $6 ELSE value_source END,
		    value_updated_at = CASE WHEN $1 IS NOT NULL THEN NOW() ELSE value_updated_at END,
		    artist = CASE WHEN (artist = '' OR artist = 'Unknown Artist') AND $9 <> '' THEN $9 ELSE artist END,
		    country = CASE WHEN country = '' AND $10 <> '' THEN $10 ELSE country END,
		    barcode = CASE WHEN barcode = '' AND $11 <> '' THEN $11 ELSE barcode END,
		    matrix_runout = CASE WHEN matrix_runout = '' AND $12 <> '' THEN $12 ELSE matrix_runout END,
		    format_details = CASE WHEN $13 <> '' THEN $13 ELSE format_details END,
		    disc_count = CASE WHEN $19 > 0 THEN $19 ELSE disc_count END,
		    vinyl_size = CASE WHEN $20 <> '' THEN $20 ELSE vinyl_size END,
		    release_format = CASE WHEN $21 <> '' THEN $21 ELSE release_format END,
		    rpm = CASE WHEN $22 <> '' THEN $22 ELSE rpm END,
		    cover_url = CASE WHEN cover_url = '' AND $14 <> '' THEN $14 ELSE cover_url END,
		    thumb_url = CASE WHEN thumb_url = '' AND $15 <> '' THEN $15 ELSE thumb_url END,
		    tracklist = CASE WHEN jsonb_array_length($16::jsonb) > 0 THEN $16::jsonb ELSE tracklist END,
		    genres = CASE WHEN jsonb_array_length(genres) = 0 AND jsonb_array_length($17::jsonb) > 0 THEN $17::jsonb ELSE genres END,
		    styles = CASE WHEN jsonb_array_length(styles) = 0 AND jsonb_array_length($18::jsonb) > 0 THEN $18::jsonb ELSE styles END,
		    community_have = CASE WHEN $23 > 0 OR $24 > 0 THEN $23 ELSE community_have END,
		    community_want = CASE WHEN $23 > 0 OR $24 > 0 THEN $24 ELSE community_want END,
		    original_year = COALESCE($25, original_year),
		    updated_at = NOW()
		WHERE id = $7 AND user_id = $8
		RETURNING `+selectItemCols,
		est, low, med, high, normalizeCurrency(cur), source, id, uid,
		detail.Artist, detail.Country, detail.Barcode, detail.MatrixRunout, detail.FormatDetails,
		detail.CoverURL, detail.ThumbURL, trackJSON, genresJSON, stylesJSON,
		detail.DiscCount, detail.VinylSize, detail.ReleaseFormat, detail.RPM,
		detail.CommunityHave, detail.CommunityWant, detail.OriginalYear,
	)
	updated, err := scanCollectionRow(uRow)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to update record from Discogs")
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (a *App) handleRelinkItem(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	id := r.PathValue("id")

	var req struct {
		DiscogsReleaseID int64 `json:"discogs_release_id"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || req.DiscogsReleaseID <= 0 {
		writeError(w, http.StatusBadRequest, "Valid discogs_release_id is required")
		return
	}

	row := a.db.QueryRow(r.Context(), `SELECT `+selectItemCols+` FROM collection_items WHERE id = $1 AND user_id = $2`, id, uid)
	item, err := scanCollectionRow(row)
	if err != nil {
		writeError(w, http.StatusNotFound, "Record not found")
		return
	}

	da := a.getDiscogsAuth(r.Context(), uid)
	detail, err := a.fetchDiscogsReleaseDetail(r.Context(), req.DiscogsReleaseID, da)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}

	est, low, med, high, cur, source := resolveDiscogsValuation(detail, item.MediaCondition, da.UserCurrency)

	trackJSON, _ := json.Marshal(detail.Tracklist)
	genresJSON, _ := json.Marshal(detail.Genres)
	stylesJSON, _ := json.Marshal(detail.Styles)

	discCount := detail.DiscCount
	if discCount <= 0 {
		discCount = 1
	}

	uRow := a.db.QueryRow(r.Context(), `
		UPDATE collection_items
		SET discogs_release_id = $1,
		    discogs_master_id = $2,
		    discogs_url = $3,
		    artist = CASE WHEN $4 <> '' THEN $4 ELSE artist END,
		    title = CASE WHEN $5 <> '' THEN $5 ELSE title END,
		    release_year = $6,
		    country = $7,
		    label = $8,
		    catalog_number = $9,
		    barcode = $10,
		    matrix_runout = $11,
		    format_details = $12,
		    media_type = CASE WHEN $13 <> '' THEN $13 ELSE media_type END,
		    disc_count = $14,
		    vinyl_size = $15,
		    release_format = $16,
		    rpm = $17,
		    cover_url = $18,
		    thumb_url = $19,
		    tracklist = $20::jsonb,
		    genres = $21::jsonb,
		    styles = $22::jsonb,
		    estimated_value = CASE WHEN lock_value THEN estimated_value ELSE $23 END,
		    value_low = $24,
		    value_median = $25,
		    value_high = $26,
		    value_currency = CASE WHEN NOT lock_value AND $23 IS NOT NULL THEN $27 ELSE value_currency END,
		    value_source = CASE WHEN NOT lock_value AND $23 IS NOT NULL THEN $28 ELSE value_source END,
		    community_have = $31,
		    community_want = $32,
		    original_year = COALESCE($33, original_year),
		    value_updated_at = NOW(),
		    updated_at = NOW()
		WHERE id = $29 AND user_id = $30
		RETURNING `+selectItemCols,
		detail.DiscogsReleaseID,
		detail.DiscogsMasterID,
		detail.DiscogsURL,
		detail.Artist,
		detail.Title,
		detail.ReleaseYear,
		detail.Country,
		detail.Label,
		detail.CatalogNumber,
		detail.Barcode,
		detail.MatrixRunout,
		detail.FormatDetails,
		detail.MediaType,
		discCount,
		detail.VinylSize,
		detail.ReleaseFormat,
		detail.RPM,
		detail.CoverURL,
		detail.ThumbURL,
		trackJSON,
		genresJSON,
		stylesJSON,
		est,
		low,
		med,
		high,
		normalizeCurrency(cur),
		source,
		id,
		uid,
		detail.CommunityHave,
		detail.CommunityWant,
		detail.OriginalYear,
	)
	updated, err := scanCollectionRow(uRow)
	if err != nil {
		log.Printf("handleRelinkItem(%s -> %d) DB error: %v", id, req.DiscogsReleaseID, err)
		writeError(w, http.StatusInternalServerError, "Failed to switch pressing")
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (a *App) handleDiscogsImport(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	da := a.getDiscogsAuth(r.Context(), uid)
	if (da.Mode != "oauth" && da.Mode != "user_token") || da.DiscogsUser == "" {
		writeError(w, http.StatusBadRequest, "Connect your Discogs account first to import your collection")
		return
	}

	type discogsCollectionPage struct {
		Pagination struct {
			Page  int `json:"page"`
			Pages int `json:"pages"`
			Items int `json:"items"`
		} `json:"pagination"`
		Releases []struct {
			ID    int64 `json:"id"`
			Notes []struct {
				FieldID int    `json:"field_id"`
				Value   string `json:"value"`
			} `json:"notes"`
			BasicInformation struct {
				ID       int64    `json:"id"`
				MasterID int64    `json:"master_id"`
				Title    string   `json:"title"`
				Year     int      `json:"year"`
				Thumb    string   `json:"thumb"`
				Cover    string   `json:"cover_image"`
				Genres   []string `json:"genres"`
				Styles   []string `json:"styles"`
				Artists  []struct {
					Name string `json:"name"`
				} `json:"artists"`
				Labels []struct {
					Name  string `json:"name"`
					Catno string `json:"catno"`
				} `json:"labels"`
				Formats []discogsFormat `json:"formats"`
			} `json:"basic_information"`
		} `json:"releases"`
	}

	imported, skipped, totalSeen := 0, 0, 0
	for page := 1; page <= 20; page++ {
		if page > 1 {
			time.Sleep(600 * time.Millisecond)
		}
		endpoint := fmt.Sprintf("https://api.discogs.com/users/%s/collection/folders/0/releases?per_page=100&page=%d&sort=added&sort_order=desc", url.PathEscape(da.DiscogsUser), page)
		body, code, err := a.discogsRequest(r.Context(), http.MethodGet, endpoint, da)
		if err != nil || code != http.StatusOK {
			if page == 1 {
				writeError(w, http.StatusBadGateway, fmt.Sprintf("Failed to fetch Discogs collection (HTTP %d)", code))
				return
			}
			break
		}

		var col discogsCollectionPage
		if err := json.Unmarshal(body, &col); err != nil {
			if page == 1 {
				writeError(w, http.StatusBadGateway, "Failed to parse Discogs collection")
				return
			}
			break
		}

		for _, rel := range col.Releases {
			totalSeen++
			bi := rel.BasicInformation
			var exists bool
			_ = a.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM collection_items WHERE user_id = $1 AND discogs_release_id = $2)`, uid, bi.ID).Scan(&exists)
			if exists {
				skipped++
				continue
			}

			var artists []string
			for _, ar := range bi.Artists {
				if n := cleanDiscogsArtist(ar.Name); n != "" {
					artists = append(artists, n)
				}
			}
			artist := strings.Join(artists, ", ")
			if artist == "" {
				artist = "Unknown Artist"
			}
			label, catno := "", ""
			if len(bi.Labels) > 0 {
				label = cleanDiscogsArtist(bi.Labels[0].Name)
				catno = bi.Labels[0].Catno
			}
			mediaType, discCount, vinylSize, releaseFmt, rpm, formatDetails := parseDiscogsFormats(bi.Formats)
			var yearPtr *int
			if bi.Year > 0 {
				y := bi.Year
				yearPtr = &y
			}
			var mid *int64
			if bi.MasterID > 0 {
				m := bi.MasterID
				mid = &m
			}
			gJSON, _ := json.Marshal(bi.Genres)
			sJSON, _ := json.Marshal(bi.Styles)

			mediaCond, sleeveCond, itemNotes := "", "", ""
			for _, n := range rel.Notes {
				switch n.FieldID {
				case 1:
					mediaCond = normalizeOptionalCondition(n.Value)
				case 2:
					sleeveCond = normalizeOptionalCondition(n.Value)
				case 3:
					itemNotes = strings.TrimSpace(n.Value)
				}
			}

			_, err := a.db.Exec(r.Context(), `
				INSERT INTO collection_items (
					user_id, media_type, artist, title, release_year, label, catalog_number,
					disc_count, vinyl_size, release_format, rpm, format_details,
					genres, styles, cover_url, thumb_url,
					discogs_release_id, discogs_master_id, discogs_url,
					media_condition, sleeve_condition, notes,
					purchase_currency, value_currency
				) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$23)
			`, uid, mediaType, artist, bi.Title, yearPtr, label, catno,
				discCount, vinylSize, releaseFmt, rpm, formatDetails,
				gJSON, sJSON, bi.Cover, bi.Thumb,
				bi.ID, mid, fmt.Sprintf("https://www.discogs.com/release/%d", bi.ID),
				mediaCond, sleeveCond, itemNotes, da.UserCurrency,
			)
			if err == nil {
				imported++
			}
		}

		if col.Pagination.Pages <= page || len(col.Releases) == 0 {
			break
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"imported": imported,
		"skipped":  skipped,
		"total":    totalSeen,
	})
}

func (a *App) fetchDiscogsCollectionIDs(ctx context.Context, da discogsAuth) (releaseIDs map[int64]bool, masterIDs map[int64]bool, err error) {
	releaseIDs = make(map[int64]bool)
	masterIDs = make(map[int64]bool)
	for page := 1; page <= 20; page++ {
		if page > 1 {
			time.Sleep(600 * time.Millisecond)
		}
		endpoint := fmt.Sprintf("https://api.discogs.com/users/%s/collection/folders/0/releases?per_page=100&page=%d", url.PathEscape(da.DiscogsUser), page)
		body, code, reqErr := a.discogsRequest(ctx, http.MethodGet, endpoint, da)
		if reqErr != nil || code != http.StatusOK {
			if page == 1 {
				return nil, nil, fmt.Errorf("Discogs returned HTTP %d", code)
			}
			break
		}
		var resp struct {
			Pagination struct {
				Pages int `json:"pages"`
			} `json:"pagination"`
			Releases []struct {
				ID               int64 `json:"id"`
				BasicInformation struct {
					ID       int64 `json:"id"`
					MasterID int64 `json:"master_id"`
				} `json:"basic_information"`
			} `json:"releases"`
		}
		if jsonErr := json.Unmarshal(body, &resp); jsonErr != nil {
			if page == 1 {
				return nil, nil, jsonErr
			}
			break
		}
		for _, rel := range resp.Releases {
			if rel.ID > 0 {
				releaseIDs[rel.ID] = true
			}
			if rel.BasicInformation.ID > 0 {
				releaseIDs[rel.BasicInformation.ID] = true
			}
			if rel.BasicInformation.MasterID > 0 {
				masterIDs[rel.BasicInformation.MasterID] = true
			}
		}
		if resp.Pagination.Pages <= page || len(resp.Releases) == 0 {
			break
		}
	}
	return releaseIDs, masterIDs, nil
}

type PushCandidate struct {
	ReleaseID              int64  `json:"release_id"`
	Artist                 string `json:"artist"`
	Title                  string `json:"title"`
	Year                   *int   `json:"year,omitempty"`
	FormatDetails          string `json:"format_details"`
	OtherPressingOnDiscogs bool   `json:"other_pressing_on_discogs"`
}

func (a *App) handleDiscogsPushPreview(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	da := a.getDiscogsAuth(r.Context(), uid)
	if (da.Mode != "oauth" && da.Mode != "user_token") || da.DiscogsUser == "" {
		writeError(w, http.StatusBadRequest, "Connect your Discogs account first")
		return
	}

	existingReleases, existingMasters, err := a.fetchDiscogsCollectionIDs(r.Context(), da)
	if err != nil {
		writeError(w, http.StatusBadGateway, "Could not read your Discogs collection: "+err.Error())
		return
	}

	rows, err := a.db.Query(r.Context(), `
		SELECT discogs_release_id, discogs_master_id, artist, title, release_year, COALESCE(format_details,'')
		FROM collection_items
		WHERE user_id = $1
		ORDER BY created_at DESC
	`, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to query vault")
		return
	}
	defer rows.Close()

	candidates := make([]PushCandidate, 0)
	seenLocal := map[int64]bool{}
	alreadyOnDiscogs, skippedNoID := 0, 0

	for rows.Next() {
		var rid, mid *int64
		var artist, title, fmtDetails string
		var yr *int
		if rows.Scan(&rid, &mid, &artist, &title, &yr, &fmtDetails) != nil {
			continue
		}
		if rid == nil || *rid <= 0 {
			skippedNoID++
			continue
		}
		if existingReleases[*rid] {
			alreadyOnDiscogs++
			continue
		}
		if seenLocal[*rid] {
			continue
		}
		seenLocal[*rid] = true
		otherPressing := mid != nil && *mid > 0 && existingMasters[*mid]
		candidates = append(candidates, PushCandidate{
			ReleaseID:              *rid,
			Artist:                 artist,
			Title:                  title,
			Year:                   yr,
			FormatDetails:          fmtDetails,
			OtherPressingOnDiscogs: otherPressing,
		})
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"already_on_discogs": alreadyOnDiscogs,
		"skipped_no_id":      skippedNoID,
		"candidates":         candidates,
	})
}

func (a *App) handleDiscogsPushStatus(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	pushMu.Lock()
	job, ok := pushJobs[uid]
	var snap PushJobStatus
	if ok {
		snap = *job
	}
	pushMu.Unlock()
	writeJSON(w, http.StatusOK, snap)
}

func (a *App) handleDiscogsPush(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	da := a.getDiscogsAuth(r.Context(), uid)
	if (da.Mode != "oauth" && da.Mode != "user_token") || da.DiscogsUser == "" {
		writeError(w, http.StatusBadRequest, "Connect your Discogs account first to push records to Discogs")
		return
	}

	var req struct {
		ReleaseIDs []int64 `json:"release_ids"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	allowedIDs := map[int64]bool{}
	for _, id := range req.ReleaseIDs {
		if id > 0 {
			allowedIDs[id] = true
		}
	}

	pushMu.Lock()
	if existing, ok := pushJobs[uid]; ok && existing.Running {
		snap := *existing
		pushMu.Unlock()
		writeJSON(w, http.StatusOK, snap)
		return
	}
	pushMu.Unlock()

	existingOnDiscogs, _, err := a.fetchDiscogsCollectionIDs(r.Context(), da)
	if err != nil {
		writeError(w, http.StatusBadGateway, "Could not read your Discogs collection: "+err.Error())
		return
	}

	type pushTarget struct {
		ReleaseID       int64
		Title           string
		MediaCondition  string
		SleeveCondition string
		Notes           string
	}
	rows, err := a.db.Query(r.Context(), `
		SELECT discogs_release_id, title, media_condition, sleeve_condition, notes
		FROM collection_items
		WHERE user_id = $1
		ORDER BY created_at ASC
	`, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to query vault")
		return
	}
	defer rows.Close()

	var targets []pushTarget
	seenLocal := map[int64]bool{}
	alreadyOnDiscogs, skippedNoID := 0, 0

	for rows.Next() {
		var rid *int64
		var title, mediaCond, sleeveCond, notes string
		if rows.Scan(&rid, &title, &mediaCond, &sleeveCond, &notes) != nil {
			continue
		}
		if rid == nil || *rid <= 0 {
			skippedNoID++
			continue
		}
		if existingOnDiscogs[*rid] {
			alreadyOnDiscogs++
			continue
		}
		if len(allowedIDs) > 0 && !allowedIDs[*rid] {
			continue
		}
		if seenLocal[*rid] {
			continue
		}
		seenLocal[*rid] = true
		targets = append(targets, pushTarget{
			ReleaseID:       *rid,
			Title:           title,
			MediaCondition:  mediaCond,
			SleeveCondition: sleeveCond,
			Notes:           notes,
		})
	}

	pushMu.Lock()
	job := &PushJobStatus{
		Running:          len(targets) > 0,
		Total:            len(targets),
		AlreadyOnDiscogs: alreadyOnDiscogs,
		SkippedNoID:      skippedNoID,
	}
	pushJobs[uid] = job
	snap := *job
	pushMu.Unlock()

	if len(targets) == 0 {
		writeJSON(w, http.StatusOK, snap)
		return
	}

	go func() {
		defer func() {
			pushMu.Lock()
			job.Running = false
			pushMu.Unlock()
		}()

		for i, t := range targets {
			if i > 0 {
				time.Sleep(1100 * time.Millisecond)
			}
			ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
			endpoint := fmt.Sprintf("https://api.discogs.com/users/%s/collection/folders/1/releases/%d", url.PathEscape(da.DiscogsUser), t.ReleaseID)
			body, code, err := a.discogsRequest(ctx, http.MethodPost, endpoint, da)
			if code == http.StatusTooManyRequests {
				cancel()
				time.Sleep(10 * time.Second)
				ctx, cancel = context.WithTimeout(context.Background(), 12*time.Second)
				body, code, err = a.discogsRequest(ctx, http.MethodPost, endpoint, da)
			}
			cancel()

			if err == nil && (code == http.StatusCreated || code == http.StatusOK) {
				var created struct {
					InstanceID int64 `json:"instance_id"`
				}
				if json.Unmarshal(body, &created) == nil && created.InstanceID > 0 {
					type fieldUpdate struct {
						fieldID int
						val     string
					}
					var updates []fieldUpdate
					if mc := discogsConditionString(t.MediaCondition); mc != "" {
						updates = append(updates, fieldUpdate{1, mc})
					}
					if sc := discogsConditionString(t.SleeveCondition); sc != "" {
						updates = append(updates, fieldUpdate{2, sc})
					}
					if strings.TrimSpace(t.Notes) != "" {
						updates = append(updates, fieldUpdate{3, strings.TrimSpace(t.Notes)})
					}
					for _, u := range updates {
						time.Sleep(350 * time.Millisecond)
						fctx, fcancel := context.WithTimeout(context.Background(), 10*time.Second)
						fURL := fmt.Sprintf(
							"https://api.discogs.com/users/%s/collection/folders/1/releases/%d/instances/%d/fields/%d",
							url.PathEscape(da.DiscogsUser), t.ReleaseID, created.InstanceID, u.fieldID,
						)
						_, _, _ = a.discogsRequestJSON(fctx, http.MethodPost, fURL, map[string]string{"value": u.val}, da)
						fcancel()
					}
				}
			}

			pushMu.Lock()
			job.Processed++
			job.LastItem = t.Title
			if err == nil && (code == http.StatusCreated || code == http.StatusOK) {
				job.Pushed++
			} else {
				job.Failed++
			}
			pushMu.Unlock()
		}
	}()

	writeJSON(w, http.StatusAccepted, snap)
}

type CondSyncJobStatus struct {
	Running   bool   `json:"running"`
	Total     int    `json:"total"`
	Processed int    `json:"processed"`
	Updated   int    `json:"updated"`
	Pulled    int    `json:"pulled"`
	Failed    int    `json:"failed"`
	LastItem  string `json:"last_item,omitempty"`
}

var (
	condSyncMu   sync.Mutex
	condSyncJobs = map[string]*CondSyncJobStatus{}
)

func (a *App) handleDiscogsSyncConditionsStatus(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	condSyncMu.Lock()
	job, ok := condSyncJobs[uid]
	var snap CondSyncJobStatus
	if ok {
		snap = *job
	}
	condSyncMu.Unlock()
	writeJSON(w, http.StatusOK, snap)
}

func (a *App) handleDiscogsSyncConditions(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	da := a.getDiscogsAuth(r.Context(), uid)
	if (da.Mode != "oauth" && da.Mode != "user_token") || da.DiscogsUser == "" {
		writeError(w, http.StatusBadRequest, "Connect your Discogs account first")
		return
	}

	condSyncMu.Lock()
	if existing, ok := condSyncJobs[uid]; ok && existing.Running {
		snap := *existing
		condSyncMu.Unlock()
		writeJSON(w, http.StatusOK, snap)
		return
	}
	condSyncMu.Unlock()

	type localCopy struct {
		ID              string
		Title           string
		MediaCondition  string
		SleeveCondition string
		Notes           string
	}
	rows, err := a.db.Query(r.Context(), `
		SELECT id, discogs_release_id, title, media_condition, sleeve_condition, notes
		FROM collection_items
		WHERE user_id = $1 AND discogs_release_id IS NOT NULL AND discogs_release_id > 0
		ORDER BY created_at ASC
	`, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to query vault")
		return
	}
	localByRelease := map[int64][]localCopy{}
	for rows.Next() {
		var rid int64
		var c localCopy
		if rows.Scan(&c.ID, &rid, &c.Title, &c.MediaCondition, &c.SleeveCondition, &c.Notes) == nil {
			localByRelease[rid] = append(localByRelease[rid], c)
		}
	}
	rows.Close()

	type condTarget struct {
		ReleaseID  int64
		InstanceID int64
		FolderID   int
		Title      string
		Fields     []struct {
			FieldID int
			Value   string
		}
	}

	type colPage struct {
		Pagination struct {
			Pages int `json:"pages"`
		} `json:"pagination"`
		Releases []struct {
			ID         int64 `json:"id"`
			InstanceID int64 `json:"instance_id"`
			FolderID   int   `json:"folder_id"`
			Notes      []struct {
				FieldID int    `json:"field_id"`
				Value   string `json:"value"`
			} `json:"notes"`
		} `json:"releases"`
	}

	var targets []condTarget
	pulled := 0
	for page := 1; page <= 20; page++ {
		if page > 1 {
			time.Sleep(500 * time.Millisecond)
		}
		endpoint := fmt.Sprintf("https://api.discogs.com/users/%s/collection/folders/0/releases?per_page=100&page=%d", url.PathEscape(da.DiscogsUser), page)
		body, code, err := a.discogsRequest(r.Context(), http.MethodGet, endpoint, da)
		if err != nil || code != http.StatusOK {
			if page == 1 {
				writeError(w, http.StatusBadGateway, fmt.Sprintf("Failed to fetch Discogs collection (HTTP %d)", code))
				return
			}
			break
		}
		var cp colPage
		if json.Unmarshal(body, &cp) != nil {
			break
		}
		for _, rel := range cp.Releases {
			copies := localByRelease[rel.ID]
			if len(copies) == 0 {
				continue
			}
			lc := copies[0]
			if len(copies) > 1 {
				localByRelease[rel.ID] = copies[1:]
			}

			existingFields := map[int]string{}
			for _, n := range rel.Notes {
				if strings.TrimSpace(n.Value) != "" {
					existingFields[n.FieldID] = strings.TrimSpace(n.Value)
				}
			}

			folderID := rel.FolderID
			if folderID <= 0 {
				folderID = 1
			}
			t := condTarget{
				ReleaseID:  rel.ID,
				InstanceID: rel.InstanceID,
				FolderID:   folderID,
				Title:      lc.Title,
			}
			if existingFields[1] == "" {
				if mc := discogsConditionString(lc.MediaCondition); mc != "" {
					t.Fields = append(t.Fields, struct {
						FieldID int
						Value   string
					}{1, mc})
				}
			}
			if existingFields[2] == "" {
				if sc := discogsConditionString(lc.SleeveCondition); sc != "" {
					t.Fields = append(t.Fields, struct {
						FieldID int
						Value   string
					}{2, sc})
				}
			}
			if existingFields[3] == "" && strings.TrimSpace(lc.Notes) != "" {
				t.Fields = append(t.Fields, struct {
					FieldID int
					Value   string
				}{3, strings.TrimSpace(lc.Notes)})
			}
			if len(t.Fields) > 0 {
				targets = append(targets, t)
			}

			// 2-way: pull Discogs -> VinylVault for any fields blank in VinylVault
			newMedia := lc.MediaCondition
			newSleeve := lc.SleeveCondition
			newNotes := lc.Notes
			changedLocal := false
			if strings.TrimSpace(newMedia) == "" && existingFields[1] != "" {
				if norm := normalizeOptionalCondition(existingFields[1]); norm != "" {
					newMedia = norm
					changedLocal = true
				}
			}
			if strings.TrimSpace(newSleeve) == "" && existingFields[2] != "" {
				if norm := normalizeOptionalCondition(existingFields[2]); norm != "" {
					newSleeve = norm
					changedLocal = true
				}
			}
			if strings.TrimSpace(newNotes) == "" && existingFields[3] != "" {
				newNotes = existingFields[3]
				changedLocal = true
			}
			if changedLocal {
				if _, uErr := a.db.Exec(r.Context(), `
					UPDATE collection_items
					SET media_condition = $1, sleeve_condition = $2, notes = $3, updated_at = NOW()
					WHERE id = $4 AND user_id = $5
				`, newMedia, newSleeve, newNotes, lc.ID, uid); uErr == nil {
					pulled++
				}
			}
		}
		if page >= cp.Pagination.Pages {
			break
		}
	}

	condSyncMu.Lock()
	job := &CondSyncJobStatus{
		Running: len(targets) > 0,
		Total:   len(targets),
		Pulled:  pulled,
	}
	condSyncJobs[uid] = job
	snap := *job
	condSyncMu.Unlock()

	if len(targets) == 0 {
		writeJSON(w, http.StatusOK, snap)
		return
	}

	go func() {
		defer func() {
			condSyncMu.Lock()
			job.Running = false
			condSyncMu.Unlock()
		}()

		for _, t := range targets {
			itemOK := true
			for _, f := range t.Fields {
				time.Sleep(450 * time.Millisecond)
				ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
				fURL := fmt.Sprintf(
					"https://api.discogs.com/users/%s/collection/folders/%d/releases/%d/instances/%d/fields/%d",
					url.PathEscape(da.DiscogsUser), t.FolderID, t.ReleaseID, t.InstanceID, f.FieldID,
				)
				_, code, err := a.discogsRequestJSON(ctx, http.MethodPost, fURL, map[string]string{"value": f.Value}, da)
				if code == http.StatusTooManyRequests {
					cancel()
					time.Sleep(10 * time.Second)
					ctx, cancel = context.WithTimeout(context.Background(), 12*time.Second)
					_, code, err = a.discogsRequestJSON(ctx, http.MethodPost, fURL, map[string]string{"value": f.Value}, da)
				}
				cancel()
				if err != nil || (code != http.StatusNoContent && code != http.StatusOK && code != http.StatusCreated) {
					itemOK = false
				}
			}

			condSyncMu.Lock()
			job.Processed++
			job.LastItem = t.Title
			if itemOK {
				job.Updated++
			} else {
				job.Failed++
			}
			condSyncMu.Unlock()
		}
	}()

	writeJSON(w, http.StatusAccepted, snap)
}

func (a *App) fetchConditionPrices(ctx context.Context, releaseID int64, mediaCondition string, da discogsAuth) (est, low, med, high *float64, currency, source string, err error) {
	psURL := fmt.Sprintf("https://api.discogs.com/marketplace/price_suggestions/%d", releaseID)
	psBody, psCode, psErr := a.discogsRequest(ctx, http.MethodGet, psURL, da)
	if psErr != nil {
		return nil, nil, nil, nil, da.UserCurrency, "", psErr
	}
	if psCode == http.StatusTooManyRequests {
		return nil, nil, nil, nil, da.UserCurrency, "", fmt.Errorf("rate_limited")
	}
	if psCode != http.StatusOK {
		return nil, nil, nil, nil, da.UserCurrency, "", fmt.Errorf("HTTP %d", psCode)
	}

	var raw map[string]struct {
		Currency string  `json:"currency"`
		Value    float64 `json:"value"`
	}
	if err := json.Unmarshal(psBody, &raw); err != nil {
		return nil, nil, nil, nil, da.UserCurrency, "", err
	}
	if len(raw) == 0 {
		return nil, nil, nil, nil, da.UserCurrency, "", fmt.Errorf("no price data")
	}

	sugg := map[string]PriceSuggestion{}
	cur := da.UserCurrency
	var vals []float64
	for condName, val := range raw {
		sc := normalizeCondition(condName)
		rounded := math.Round(val.Value*100) / 100
		sugg[sc] = PriceSuggestion{Condition: sc, Currency: val.Currency, Value: rounded}
		vals = append(vals, rounded)
		if val.Currency != "" {
			cur = val.Currency
		}
	}

	minV, maxV := vals[0], vals[0]
	for _, v := range vals {
		if v < minV {
			minV = v
		}
		if v > maxV {
			maxV = v
		}
	}
	low = &minV
	high = &maxV
	if s, ok := sugg[mediaCondition]; ok {
		v := s.Value
		est = &v
	}
	if vg, ok := sugg["VG+"]; ok {
		v := vg.Value
		med = &v
		if est == nil {
			est = &v
		}
	} else if est == nil {
		m := math.Round(((minV+maxV)/2)*100) / 100
		med = &m
		est = &m
	}
	return est, low, med, high, normalizeCurrency(cur), "discogs_suggestion", nil
}

func (a *App) handleDiscogsRefreshStatus(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	refreshMu.Lock()
	job, ok := refreshJobs[uid]
	var snap RefreshJobStatus
	if ok {
		snap = *job
	}
	refreshMu.Unlock()
	writeJSON(w, http.StatusOK, snap)
}

func (a *App) handleDiscogsRefreshAll(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	da := a.getDiscogsAuth(r.Context(), uid)
	if da.Mode != "oauth" && da.Mode != "user_token" && da.Mode != "app_token" {
		writeError(w, http.StatusBadRequest, "Connect your Discogs account first to refresh live valuations")
		return
	}

	refreshMu.Lock()
	if existing, ok := refreshJobs[uid]; ok && existing.Running {
		snap := *existing
		refreshMu.Unlock()
		writeJSON(w, http.StatusOK, snap)
		return
	}

	type target struct {
		ID        string
		ReleaseID int64
		Condition string
		Title     string
		NeedsMeta bool
	}
	rows, err := a.db.Query(r.Context(), `
		SELECT id, discogs_release_id, media_condition, title,
		       (jsonb_array_length(tracklist) = 0 OR COALESCE(country,'') = '' OR artist = '' OR artist = 'Unknown Artist' OR (COALESCE(community_have, 0) = 0 AND COALESCE(community_want, 0) = 0)) AS needs_meta
		FROM collection_items
		WHERE user_id = $1 AND discogs_release_id IS NOT NULL AND discogs_release_id > 0
		ORDER BY needs_meta DESC, value_updated_at ASC NULLS FIRST, created_at DESC
	`, uid)
	if err != nil {
		refreshMu.Unlock()
		writeError(w, http.StatusInternalServerError, "Failed to query collection")
		return
	}
	var targets []target
	for rows.Next() {
		var t target
		if rows.Scan(&t.ID, &t.ReleaseID, &t.Condition, &t.Title, &t.NeedsMeta) == nil {
			targets = append(targets, t)
		}
	}
	rows.Close()

	job := &RefreshJobStatus{
		Running: len(targets) > 0,
		Total:   len(targets),
	}
	refreshJobs[uid] = job
	snap := *job
	refreshMu.Unlock()

	if len(targets) == 0 {
		writeJSON(w, http.StatusOK, snap)
		return
	}

	go func() {
		defer func() {
			refreshMu.Lock()
			job.Running = false
			refreshMu.Unlock()
		}()

		for i, t := range targets {
			if i > 0 {
				// Respect Discogs 60 req/min rate limit safely (2 requests if backfilling metadata, 1 if prices only)
				if t.NeedsMeta {
					time.Sleep(2100 * time.Millisecond)
				} else {
					time.Sleep(1100 * time.Millisecond)
				}
			}
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)

			if t.NeedsMeta {
				detail, err := a.fetchDiscogsReleaseDetail(ctx, t.ReleaseID, da)
				if err != nil {
					cancel()
					refreshMu.Lock()
					job.Processed++
					job.Failed++
					job.LastItem = t.Title
					refreshMu.Unlock()
					continue
				}
				est, low, med, high, cur, source := resolveDiscogsValuation(detail, t.Condition, da.UserCurrency)

				trackJSON, _ := json.Marshal(detail.Tracklist)
				genresJSON, _ := json.Marshal(detail.Genres)
				stylesJSON, _ := json.Marshal(detail.Styles)

				_, dbErr := a.db.Exec(ctx, `
					UPDATE collection_items
					SET estimated_value = CASE WHEN lock_value THEN estimated_value ELSE COALESCE($1, estimated_value) END,
					    value_low = COALESCE($2, value_low),
					    value_median = COALESCE($3, value_median),
					    value_high = COALESCE($4, value_high),
					    value_currency = CASE WHEN NOT lock_value AND $1 IS NOT NULL THEN $5 ELSE value_currency END,
					    value_source = CASE WHEN NOT lock_value AND $1 IS NOT NULL THEN $6 ELSE value_source END,
					    value_updated_at = CASE WHEN $1 IS NOT NULL THEN NOW() ELSE value_updated_at END,
					    artist = CASE WHEN (artist = '' OR artist = 'Unknown Artist') AND $9 <> '' THEN $9 ELSE artist END,
					    country = CASE WHEN country = '' AND $10 <> '' THEN $10 ELSE country END,
					    barcode = CASE WHEN barcode = '' AND $11 <> '' THEN $11 ELSE barcode END,
					    matrix_runout = CASE WHEN matrix_runout = '' AND $12 <> '' THEN $12 ELSE matrix_runout END,
					    format_details = CASE WHEN $13 <> '' THEN $13 ELSE format_details END,
					    disc_count = CASE WHEN $19 > 0 THEN $19 ELSE disc_count END,
					    vinyl_size = CASE WHEN $20 <> '' THEN $20 ELSE vinyl_size END,
					    release_format = CASE WHEN $21 <> '' THEN $21 ELSE release_format END,
					    rpm = CASE WHEN $22 <> '' THEN $22 ELSE rpm END,
					    cover_url = CASE WHEN cover_url = '' AND $14 <> '' THEN $14 ELSE cover_url END,
					    thumb_url = CASE WHEN thumb_url = '' AND $15 <> '' THEN $15 ELSE thumb_url END,
					    tracklist = CASE WHEN jsonb_array_length($16::jsonb) > 0 THEN $16::jsonb ELSE tracklist END,
					    genres = CASE WHEN jsonb_array_length(genres) = 0 AND jsonb_array_length($17::jsonb) > 0 THEN $17::jsonb ELSE genres END,
					    styles = CASE WHEN jsonb_array_length(styles) = 0 AND jsonb_array_length($18::jsonb) > 0 THEN $18::jsonb ELSE styles END,
					    community_have = CASE WHEN $23 > 0 OR $24 > 0 THEN $23 ELSE community_have END,
					    community_want = CASE WHEN $23 > 0 OR $24 > 0 THEN $24 ELSE community_want END,
					    original_year = COALESCE($25, original_year),
					    updated_at = NOW()
					WHERE id = $7 AND user_id = $8
				`, est, low, med, high, normalizeCurrency(cur), source, t.ID, uid,
					detail.Artist, detail.Country, detail.Barcode, detail.MatrixRunout, detail.FormatDetails,
					detail.CoverURL, detail.ThumbURL, trackJSON, genresJSON, stylesJSON,
					detail.DiscCount, detail.VinylSize, detail.ReleaseFormat, detail.RPM,
					detail.CommunityHave, detail.CommunityWant, detail.OriginalYear,
				)
				refreshMu.Lock()
				job.Processed++
				job.LastItem = t.Title
				if dbErr == nil {
					job.Updated++
				} else {
					job.Failed++
				}
				refreshMu.Unlock()
				cancel()
				continue
			}

			est, low, med, high, cur, src, err := a.fetchConditionPrices(ctx, t.ReleaseID, t.Condition, da)
			if err != nil && err.Error() == "rate_limited" {
				cancel()
				time.Sleep(10 * time.Second)
				ctx, cancel = context.WithTimeout(context.Background(), 12*time.Second)
				est, low, med, high, cur, src, err = a.fetchConditionPrices(ctx, t.ReleaseID, t.Condition, da)
			}
			// Fallback / floor using live marketplace lowest listing when no sales history OR for M/NM/VG+ copies
			if err != nil || est == nil || t.Condition == "M" || t.Condition == "NM" || t.Condition == "VG+" {
				if lp, numForSale := a.fetchMarketplaceStats(ctx, t.ReleaseID, da); lp != nil && *lp > 0 {
					if est == nil {
						est = lp
						low = lp
						src = "discogs_stats"
						cur = da.UserCurrency
						err = nil
					} else if (t.Condition == "M" || t.Condition == "NM" || t.Condition == "VG+") && numForSale > 0 && *lp > *est {
						est = lp
						if t.Condition == "VG+" && (med == nil || *lp > *med) {
							med = lp
						}
						if high == nil || *lp > *high {
							high = lp
						}
						src = "discogs_marketplace_floor"
					}
				}
			}
			if err == nil && est != nil {
				_, dbErr := a.db.Exec(ctx, `
					UPDATE collection_items
					SET estimated_value = CASE WHEN lock_value THEN estimated_value ELSE $1 END,
					    value_low = $2, value_median = $3, value_high = $4,
					    value_currency = CASE WHEN lock_value THEN value_currency ELSE $5 END,
					    value_source = CASE WHEN lock_value THEN value_source ELSE $6 END,
					    value_updated_at = NOW(), updated_at = NOW()
					WHERE id = $7 AND user_id = $8
				`, est, low, med, high, cur, src, t.ID, uid)
				refreshMu.Lock()
				job.Processed++
				job.LastItem = t.Title
				if dbErr == nil {
					job.Updated++
				} else {
					job.Failed++
				}
				refreshMu.Unlock()
			} else {
				refreshMu.Lock()
				job.Processed++
				job.Failed++
				job.LastItem = t.Title
				refreshMu.Unlock()
			}
			cancel()
		}
	}()

	writeJSON(w, http.StatusAccepted, snap)
}

func (a *App) handleDiscogsCollectionValue(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	da := a.getDiscogsAuth(r.Context(), uid)
	if (da.Mode != "oauth" && da.Mode != "user_token") || da.DiscogsUser == "" {
		writeJSON(w, http.StatusOK, map[string]any{"available": false})
		return
	}
	endpoint := fmt.Sprintf("https://api.discogs.com/users/%s/collection/value", url.PathEscape(da.DiscogsUser))
	body, code, err := a.discogsRequest(r.Context(), http.MethodGet, endpoint, da)
	if err != nil || code != http.StatusOK {
		writeJSON(w, http.StatusOK, map[string]any{"available": false})
		return
	}
	var val struct {
		Minimum string `json:"minimum"`
		Median  string `json:"median"`
		Maximum string `json:"maximum"`
	}
	if err := json.Unmarshal(body, &val); err != nil {
		writeJSON(w, http.StatusOK, map[string]any{"available": false})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"available": true,
		"minimum":   val.Minimum,
		"median":    val.Median,
		"maximum":   val.Maximum,
	})
}

func (a *App) handleDiscogsAudit(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	da := a.getDiscogsAuth(r.Context(), uid)
	if (da.Mode != "oauth" && da.Mode != "user_token") || da.DiscogsUser == "" {
		writeError(w, http.StatusBadRequest, "Connect your Discogs account first")
		return
	}

	type relInfo struct {
		ReleaseID int64  `json:"release_id"`
		MasterID  int64  `json:"master_id"`
		Artist    string `json:"artist"`
		Title     string `json:"title"`
		Year      int    `json:"year"`
		Count     int    `json:"count"`
		URL       string `json:"url"`
	}

	relCounts := map[int64]*relInfo{}
	totalDiscogs := 0

	for page := 1; page <= 20; page++ {
		if page > 1 {
			time.Sleep(550 * time.Millisecond)
		}
		endpoint := fmt.Sprintf("https://api.discogs.com/users/%s/collection/folders/0/releases?per_page=100&page=%d", url.PathEscape(da.DiscogsUser), page)
		body, code, err := a.discogsRequest(r.Context(), http.MethodGet, endpoint, da)
		if err != nil || code != http.StatusOK {
			if page == 1 {
				writeError(w, http.StatusBadGateway, fmt.Sprintf("Could not read Discogs collection (HTTP %d)", code))
				return
			}
			break
		}
		var resp struct {
			Pagination struct {
				Pages int `json:"pages"`
			} `json:"pagination"`
			Releases []struct {
				ID               int64 `json:"id"`
				BasicInformation struct {
					ID       int64  `json:"id"`
					MasterID int64  `json:"master_id"`
					Title    string `json:"title"`
					Year     int    `json:"year"`
					Artists  []struct {
						Name string `json:"name"`
					} `json:"artists"`
				} `json:"basic_information"`
			} `json:"releases"`
		}
		if err := json.Unmarshal(body, &resp); err != nil {
			if page == 1 {
				writeError(w, http.StatusBadGateway, "Failed to parse Discogs response")
				return
			}
			break
		}
		for _, rel := range resp.Releases {
			totalDiscogs++
			bi := rel.BasicInformation
			rid := bi.ID
			if rid <= 0 {
				rid = rel.ID
			}
			if existing, ok := relCounts[rid]; ok {
				existing.Count++
			} else {
				var names []string
				for _, ar := range bi.Artists {
					if n := cleanDiscogsArtist(ar.Name); n != "" {
						names = append(names, n)
					}
				}
				relCounts[rid] = &relInfo{
					ReleaseID: rid,
					MasterID:  bi.MasterID,
					Artist:    strings.Join(names, ", "),
					Title:     bi.Title,
					Year:      bi.Year,
					Count:     1,
					URL:       fmt.Sprintf("https://www.discogs.com/release/%d", rid),
				}
			}
		}
		if resp.Pagination.Pages <= page || len(resp.Releases) == 0 {
			break
		}
	}

	type localRow struct {
		ReleaseID int64
		Artist    string
		Title     string
		Year      int
		Count     int
	}
	localMap := map[int64]*localRow{}
	localTotal := 0
	if lRows, lErr := a.db.Query(r.Context(), `SELECT discogs_release_id, artist, title, COALESCE(release_year, 0) FROM collection_items WHERE user_id = $1`, uid); lErr == nil {
		for lRows.Next() {
			localTotal++
			var rid *int64
			var artist, title string
			var yr int
			if lRows.Scan(&rid, &artist, &title, &yr) == nil && rid != nil && *rid > 0 {
				if ex, ok := localMap[*rid]; ok {
					ex.Count++
				} else {
					localMap[*rid] = &localRow{ReleaseID: *rid, Artist: artist, Title: title, Year: yr, Count: 1}
				}
			}
		}
		lRows.Close()
	}

	type diffItem struct {
		ReleaseID    int64  `json:"release_id"`
		Artist       string `json:"artist"`
		Title        string `json:"title"`
		Year         int    `json:"year"`
		DiscogsCount int    `json:"discogs_count"`
		LocalCount   int    `json:"local_count"`
		URL          string `json:"url"`
	}

	onlyOnDiscogs := make([]diffItem, 0)
	onlyInVault := make([]diffItem, 0)
	countMismatches := make([]diffItem, 0)

	for rid, dInfo := range relCounts {
		lInfo, ok := localMap[rid]
		if !ok {
			onlyOnDiscogs = append(onlyOnDiscogs, diffItem{
				ReleaseID:    rid,
				Artist:       dInfo.Artist,
				Title:        dInfo.Title,
				Year:         dInfo.Year,
				DiscogsCount: dInfo.Count,
				LocalCount:   0,
				URL:          dInfo.URL,
			})
		} else if dInfo.Count != lInfo.Count {
			countMismatches = append(countMismatches, diffItem{
				ReleaseID:    rid,
				Artist:       dInfo.Artist,
				Title:        dInfo.Title,
				Year:         dInfo.Year,
				DiscogsCount: dInfo.Count,
				LocalCount:   lInfo.Count,
				URL:          dInfo.URL,
			})
		}
	}

	for rid, lInfo := range localMap {
		if _, ok := relCounts[rid]; !ok {
			onlyInVault = append(onlyInVault, diffItem{
				ReleaseID:    rid,
				Artist:       lInfo.Artist,
				Title:        lInfo.Title,
				Year:         lInfo.Year,
				DiscogsCount: 0,
				LocalCount:   lInfo.Count,
				URL:          fmt.Sprintf("https://www.discogs.com/release/%d", rid),
			})
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"discogs_total":    totalDiscogs,
		"local_total":      localTotal,
		"only_on_discogs":  onlyOnDiscogs,
		"only_in_vault":    onlyInVault,
		"count_mismatches": countMismatches,
	})
}

type ArtistSummary struct {
	Artist     string `json:"artist"`
	ArtistSort string `json:"artist_sort"`
	Count      int    `json:"count"`
}

func (a *App) handleListArtists(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	rows, err := a.db.Query(r.Context(), `
		SELECT artist, COALESCE(MAX(NULLIF(artist_sort, '')), '') AS artist_sort, COUNT(*) AS cnt
		FROM collection_items
		WHERE user_id = $1 AND artist <> ''
		GROUP BY artist
		ORDER BY COALESCE(NULLIF(LOWER(MAX(NULLIF(artist_sort, ''))), ''), REGEXP_REPLACE(LOWER(artist), '^(the|a|an)\s+', '')) ASC
	`, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load artists")
		return
	}
	defer rows.Close()

	list := make([]ArtistSummary, 0)
	for rows.Next() {
		var s ArtistSummary
		if rows.Scan(&s.Artist, &s.ArtistSort, &s.Count) == nil {
			list = append(list, s)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"artists": list})
}

func (a *App) handleSetArtistSort(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	var req struct {
		Artist     string `json:"artist"`
		ArtistSort string `json:"artist_sort"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil || strings.TrimSpace(req.Artist) == "" {
		writeError(w, http.StatusBadRequest, "Artist is required")
		return
	}
	artist := strings.TrimSpace(req.Artist)
	sortVal := strings.TrimSpace(req.ArtistSort)
	tag, err := a.db.Exec(r.Context(), `
		UPDATE collection_items
		SET artist_sort = $1, updated_at = NOW()
		WHERE user_id = $2 AND LOWER(artist) = LOWER($3)
	`, sortVal, uid, artist)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to update artist sort")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"artist":      artist,
		"artist_sort": sortVal,
		"updated":     tag.RowsAffected(),
	})
}

type SurnameDetectStatus struct {
	Running    bool   `json:"running"`
	Total      int    `json:"total"`
	Processed  int    `json:"processed"`
	Detected   int    `json:"detected"`
	LastArtist string `json:"last_artist,omitempty"`
}

var (
	surnameMu   sync.Mutex
	surnameJobs = map[string]*SurnameDetectStatus{}
)

func (a *App) handleAutoDetectSurnamesStatus(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	surnameMu.Lock()
	job, ok := surnameJobs[uid]
	var snap SurnameDetectStatus
	if ok {
		snap = *job
	}
	surnameMu.Unlock()
	writeJSON(w, http.StatusOK, snap)
}

func isCandidateSoloArtistName(name string) bool {
	s := strings.TrimSpace(name)
	low := strings.ToLower(s)
	if s == "" || strings.HasPrefix(low, "the ") || strings.HasPrefix(low, "a ") || strings.HasPrefix(low, "an ") || low == "various" || low == "various artists" {
		return false
	}
	for _, bad := range []string{",", "&", "+", "/", " band", " orchestra", " quartet", " trio", " project", " collective", " ensemble", " choir", " brothers", " sisters", " experience", " syndicate", " society", " club", " sound", " crew"} {
		if strings.Contains(low, bad) {
			return false
		}
	}
	parts := strings.Fields(s)
	return len(parts) >= 2 && len(parts) <= 3
}

func toSurnameSort(name string) string {
	parts := strings.Fields(strings.TrimSpace(name))
	if len(parts) < 2 {
		return name
	}
	last := parts[len(parts)-1]
	first := strings.Join(parts[:len(parts)-1], " ")
	return last + ", " + first
}

func (a *App) handleAutoDetectSurnames(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	da := a.getDiscogsAuth(r.Context(), uid)

	surnameMu.Lock()
	if existing, ok := surnameJobs[uid]; ok && existing.Running {
		snap := *existing
		surnameMu.Unlock()
		writeJSON(w, http.StatusOK, snap)
		return
	}
	surnameMu.Unlock()

	rows, err := a.db.Query(r.Context(), `
		SELECT artist
		FROM collection_items
		WHERE user_id = $1 AND artist <> ''
		GROUP BY artist
		HAVING COALESCE(MAX(NULLIF(artist_sort, '')), '') = ''
		ORDER BY artist ASC
	`, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to query artists")
		return
	}
	var candidates []string
	for rows.Next() {
		var name string
		if rows.Scan(&name) == nil && isCandidateSoloArtistName(name) {
			candidates = append(candidates, name)
		}
	}
	rows.Close()

	surnameMu.Lock()
	job := &SurnameDetectStatus{
		Running: len(candidates) > 0,
		Total:   len(candidates),
	}
	surnameJobs[uid] = job
	snap := *job
	surnameMu.Unlock()

	if len(candidates) == 0 {
		writeJSON(w, http.StatusOK, snap)
		return
	}

	go func() {
		defer func() {
			surnameMu.Lock()
			job.Running = false
			surnameMu.Unlock()
		}()

		for _, artistName := range candidates {
			time.Sleep(1100 * time.Millisecond)
			ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
			searchURL := fmt.Sprintf("https://api.discogs.com/database/search?type=artist&per_page=3&q=%s", url.QueryEscape(artistName))
			body, code, err := a.discogsRequest(ctx, http.MethodGet, searchURL, da)
			if code == http.StatusTooManyRequests {
				cancel()
				time.Sleep(12 * time.Second)
				ctx, cancel = context.WithTimeout(context.Background(), 12*time.Second)
				body, code, err = a.discogsRequest(ctx, http.MethodGet, searchURL, da)
			}
			cancel()

			detected := false
			if err == nil && code == http.StatusOK {
				var sr struct {
					Results []struct {
						ID    int64  `json:"id"`
						Title string `json:"title"`
					} `json:"results"`
				}
				if json.Unmarshal(body, &sr) == nil {
					var matchedID int64
					for _, res := range sr.Results {
						if strings.EqualFold(cleanDiscogsArtist(res.Title), artistName) {
							matchedID = res.ID
							break
						}
					}
					if matchedID > 0 {
						time.Sleep(1100 * time.Millisecond)
						actx, acancel := context.WithTimeout(context.Background(), 12*time.Second)
						aURL := fmt.Sprintf("https://api.discogs.com/artists/%d", matchedID)
						aBody, aCode, aErr := a.discogsRequest(actx, http.MethodGet, aURL, da)
						if aCode == http.StatusTooManyRequests {
							acancel()
							time.Sleep(12 * time.Second)
							actx, acancel = context.WithTimeout(context.Background(), 12*time.Second)
							aBody, aCode, aErr = a.discogsRequest(actx, http.MethodGet, aURL, da)
						}
						acancel()

						if aErr == nil && aCode == http.StatusOK {
							var art struct {
								Realname string `json:"realname"`
								Members  []any  `json:"members"`
							}
							if json.Unmarshal(aBody, &art) == nil {
								if len(art.Members) == 0 && strings.TrimSpace(art.Realname) != "" {
									sortVal := toSurnameSort(artistName)
									dbCtx, dbCancel := context.WithTimeout(context.Background(), 5*time.Second)
									_, _ = a.db.Exec(dbCtx, `
										UPDATE collection_items
										SET artist_sort = $1, updated_at = NOW()
										WHERE user_id = $2 AND LOWER(artist) = LOWER($3) AND artist_sort = ''
									`, sortVal, uid, artistName)
									dbCancel()
									detected = true
								}
							}
						}
					}
				}
			}

			surnameMu.Lock()
			job.Processed++
			job.LastArtist = artistName
			if detected {
				job.Detected++
			}
			surnameMu.Unlock()
		}
	}()

	writeJSON(w, http.StatusAccepted, snap)
}

var (
	masterYearMu    sync.Mutex
	masterYearCache = map[int64]int{}
)

func (a *App) fetchDiscogsMasterYear(ctx context.Context, masterID int64, da discogsAuth) *int {
	if masterID <= 0 {
		return nil
	}
	masterYearMu.Lock()
	if y, ok := masterYearCache[masterID]; ok {
		masterYearMu.Unlock()
		if y > 0 {
			yc := y
			return &yc
		}
		return nil
	}
	masterYearMu.Unlock()

	endpoint := fmt.Sprintf("https://api.discogs.com/masters/%d", masterID)
	body, code, err := a.discogsRequest(ctx, http.MethodGet, endpoint, da)
	if err != nil || code != http.StatusOK {
		return nil
	}
	var m struct {
		Year int `json:"year"`
	}
	if json.Unmarshal(body, &m) != nil {
		return nil
	}
	masterYearMu.Lock()
	masterYearCache[masterID] = m.Year
	masterYearMu.Unlock()
	if m.Year > 0 {
		y := m.Year
		return &y
	}
	return nil
}
