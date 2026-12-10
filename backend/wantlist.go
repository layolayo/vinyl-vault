package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

type WantlistItem struct {
	ID               string    `json:"id"`
	UserID           string    `json:"user_id"`
	MediaType        string    `json:"media_type"`
	Artist           string    `json:"artist"`
	Title            string    `json:"title"`
	ReleaseYear      *int      `json:"release_year,omitempty"`
	Label            string    `json:"label"`
	CatalogNumber    string    `json:"catalog_number"`
	Country          string    `json:"country"`
	FormatDetails    string    `json:"format_details"`
	CoverURL         string    `json:"cover_url"`
	ThumbURL         string    `json:"thumb_url"`
	DiscogsReleaseID *int64    `json:"discogs_release_id,omitempty"`
	DiscogsMasterID  *int64    `json:"discogs_master_id,omitempty"`
	DiscogsURL       string    `json:"discogs_url"`
	TargetPrice      *float64  `json:"target_price,omitempty"`
	EstimatedValue   *float64  `json:"estimated_value,omitempty"`
	ValueCurrency    string    `json:"value_currency"`
	Priority         string    `json:"priority"`
	Folders          []string  `json:"folders"`
	Notes            string    `json:"notes"`
	CreatedAt        time.Time `json:"created_at"`
	UpdatedAt        time.Time `json:"updated_at"`
}

const selectWantCols = `
	id, user_id, media_type, artist, title, release_year,
	COALESCE(label,''), COALESCE(catalog_number,''), COALESCE(country,''), COALESCE(format_details,''),
	COALESCE(cover_url,''), COALESCE(thumb_url,''),
	discogs_release_id, discogs_master_id, COALESCE(discogs_url,''),
	target_price, estimated_value, COALESCE(value_currency,'GBP'),
	COALESCE(priority,'normal'), COALESCE(folders,'[]'::jsonb), COALESCE(notes,''),
	created_at, updated_at
`

func normalizePriority(p string) string {
	switch strings.ToLower(strings.TrimSpace(p)) {
	case "high":
		return "high"
	case "low":
		return "low"
	default:
		return "normal"
	}
}

func scanWantRow(row pgx.Row) (*WantlistItem, error) {
	var w WantlistItem
	var foldersJSON []byte
	err := row.Scan(
		&w.ID, &w.UserID, &w.MediaType, &w.Artist, &w.Title, &w.ReleaseYear,
		&w.Label, &w.CatalogNumber, &w.Country, &w.FormatDetails,
		&w.CoverURL, &w.ThumbURL,
		&w.DiscogsReleaseID, &w.DiscogsMasterID, &w.DiscogsURL,
		&w.TargetPrice, &w.EstimatedValue, &w.ValueCurrency,
		&w.Priority, &foldersJSON, &w.Notes,
		&w.CreatedAt, &w.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}
	_ = json.Unmarshal(foldersJSON, &w.Folders)
	if w.Folders == nil {
		w.Folders = []string{}
	}
	return &w, nil
}

func (a *App) handleListWantlist(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	rows, err := a.db.Query(r.Context(), `
		SELECT `+selectWantCols+`
		FROM wantlist_items
		WHERE user_id = $1
		ORDER BY
			CASE priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END ASC,
			created_at DESC
	`, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load wantlist")
		return
	}
	defer rows.Close()

	items := make([]WantlistItem, 0)
	for rows.Next() {
		it, err := scanWantRow(rows)
		if err == nil {
			items = append(items, *it)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items, "count": len(items)})
}

func (a *App) handleCreateWantlistItem(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	var req WantlistItem
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	req.Artist = strings.TrimSpace(req.Artist)
	req.Title = strings.TrimSpace(req.Title)
	if req.Artist == "" || req.Title == "" {
		writeError(w, http.StatusBadRequest, "Artist and title are required")
		return
	}

	user, _ := a.loadUser(r.Context(), uid)
	defaultCur := "GBP"
	if user != nil && user.Currency != "" {
		defaultCur = user.Currency
	}

	req.MediaType = normalizeMediaType(req.MediaType)
	req.Priority = normalizePriority(req.Priority)
	if req.ValueCurrency == "" {
		req.ValueCurrency = defaultCur
	} else {
		req.ValueCurrency = normalizeCurrency(req.ValueCurrency)
	}
	if req.DiscogsReleaseID != nil && *req.DiscogsReleaseID > 0 && req.DiscogsURL == "" {
		req.DiscogsURL = fmt.Sprintf("https://www.discogs.com/release/%d", *req.DiscogsReleaseID)
	}

	cleanedFolders := make([]string, 0, len(req.Folders))
	for _, f := range req.Folders {
		if s := strings.TrimSpace(f); s != "" {
			cleanedFolders = append(cleanedFolders, s)
		}
	}
	foldersJSON, _ := json.Marshal(cleanedFolders)

	row := a.db.QueryRow(r.Context(), `
		INSERT INTO wantlist_items (
			user_id, media_type, artist, title, release_year,
			label, catalog_number, country, format_details,
			cover_url, thumb_url, discogs_release_id, discogs_master_id, discogs_url,
			target_price, estimated_value, value_currency, priority, folders, notes
		) VALUES (
			$1, $2, $3, $4, $5,
			$6, $7, $8, $9,
			$10, $11, $12, $13, $14,
			$15, $16, $17, $18, $19, $20
		)
		RETURNING `+selectWantCols,
		uid, req.MediaType, req.Artist, req.Title, req.ReleaseYear,
		strings.TrimSpace(req.Label), strings.TrimSpace(req.CatalogNumber), strings.TrimSpace(req.Country), strings.TrimSpace(req.FormatDetails),
		strings.TrimSpace(req.CoverURL), strings.TrimSpace(req.ThumbURL), req.DiscogsReleaseID, req.DiscogsMasterID, strings.TrimSpace(req.DiscogsURL),
		req.TargetPrice, req.EstimatedValue, req.ValueCurrency, req.Priority, foldersJSON, strings.TrimSpace(req.Notes),
	)
	created, err := scanWantRow(row)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to add to wantlist")
		return
	}
	writeJSON(w, http.StatusCreated, created)
}

func (a *App) handleUpdateWantlistItem(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	id := r.PathValue("id")
	var req WantlistItem
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	req.Priority = normalizePriority(req.Priority)
	cleanedFolders := make([]string, 0, len(req.Folders))
	for _, f := range req.Folders {
		if s := strings.TrimSpace(f); s != "" {
			cleanedFolders = append(cleanedFolders, s)
		}
	}
	foldersJSON, _ := json.Marshal(cleanedFolders)

	row := a.db.QueryRow(r.Context(), `
		UPDATE wantlist_items
		SET target_price = $1, priority = $2, folders = $3, notes = $4, updated_at = NOW()
		WHERE id = $5 AND user_id = $6
		RETURNING `+selectWantCols,
		req.TargetPrice, req.Priority, foldersJSON, strings.TrimSpace(req.Notes), id, uid,
	)
	updated, err := scanWantRow(row)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "Wantlist item not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "Failed to update wantlist item")
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (a *App) handleDeleteWantlistItem(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	id := r.PathValue("id")
	tag, err := a.db.Exec(r.Context(), `DELETE FROM wantlist_items WHERE id = $1 AND user_id = $2`, id, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to remove wantlist item")
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "Wantlist item not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (a *App) handleRefreshWantlistValue(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	id := r.PathValue("id")

	var releaseID *int64
	if err := a.db.QueryRow(r.Context(), `SELECT discogs_release_id FROM wantlist_items WHERE id = $1 AND user_id = $2`, id, uid).Scan(&releaseID); err != nil {
		writeError(w, http.StatusNotFound, "Wantlist item not found")
		return
	}
	if releaseID == nil || *releaseID <= 0 {
		writeError(w, http.StatusBadRequest, "Item is not linked to a Discogs release")
		return
	}

	da := a.getDiscogsAuth(r.Context(), uid)
	val, _, _, _, cur, _, err := a.fetchConditionPrices(r.Context(), *releaseID, "VG+", da)
	if err != nil || val == nil {
		writeError(w, http.StatusBadGateway, "No Discogs price available for this pressing")
		return
	}
	row := a.db.QueryRow(r.Context(), `
		UPDATE wantlist_items
		SET estimated_value = $1, value_currency = $2, updated_at = NOW()
		WHERE id = $3 AND user_id = $4
		RETURNING `+selectWantCols,
		val, normalizeCurrency(cur), id, uid,
	)
	updated, err := scanWantRow(row)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to save updated value")
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (a *App) handleMoveWantToVault(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	id := r.PathValue("id")

	var body struct {
		PurchasePrice   *float64  `json:"purchase_price"`
		MediaCondition  string    `json:"media_condition"`
		SleeveCondition string    `json:"sleeve_condition"`
		PurchaseSource  string    `json:"purchase_source"`
		Folders         *[]string `json:"folders"`
	}
	_ = json.NewDecoder(r.Body).Decode(&body)

	row := a.db.QueryRow(r.Context(), `SELECT `+selectWantCols+` FROM wantlist_items WHERE id = $1 AND user_id = $2`, id, uid)
	want, err := scanWantRow(row)
	if err != nil {
		writeError(w, http.StatusNotFound, "Wantlist item not found")
		return
	}

	user, _ := a.loadUser(r.Context(), uid)
	cur := "GBP"
	if user != nil && user.Currency != "" {
		cur = user.Currency
	}

	mediaType := want.MediaType
	discCount := 1
	vinylSize := ""
	releaseFormat := ""
	rpm := ""
	formatDetails := want.FormatDetails
	genres := []string{}
	styles := []string{}
	tracklist := []Track{}
	barcode := ""
	matrix := ""
	coverURL := want.CoverURL
	thumbURL := want.ThumbURL
	discogsURL := want.DiscogsURL
	communityHave := 0
	communityWant := 0
	var originalYear *int
	var estVal, valLow, valMed, valHigh *float64
	estVal = want.EstimatedValue
	valCur := want.ValueCurrency
	if valCur == "" {
		valCur = cur
	}
	valSource := ""

	if want.DiscogsReleaseID != nil && *want.DiscogsReleaseID > 0 {
		da := a.getDiscogsAuth(r.Context(), uid)
		if detail, err := a.fetchDiscogsReleaseDetail(r.Context(), *want.DiscogsReleaseID, da); err == nil && detail != nil {
			if detail.MediaType != "" {
				mediaType = detail.MediaType
			}
			if detail.DiscCount > 0 {
				discCount = detail.DiscCount
			}
			vinylSize = detail.VinylSize
			releaseFormat = detail.ReleaseFormat
			rpm = detail.RPM
			if detail.FormatDetails != "" {
				formatDetails = detail.FormatDetails
			}
			if len(detail.Genres) > 0 {
				genres = detail.Genres
			}
			if len(detail.Styles) > 0 {
				styles = detail.Styles
			}
			if len(detail.Tracklist) > 0 {
				tracklist = detail.Tracklist
			}
			barcode = detail.Barcode
			matrix = detail.MatrixRunout
			if detail.CoverURL != "" {
				coverURL = detail.CoverURL
			}
			if detail.ThumbURL != "" {
				thumbURL = detail.ThumbURL
			}
			if detail.DiscogsURL != "" {
				discogsURL = detail.DiscogsURL
			}
			communityHave = detail.CommunityHave
			communityWant = detail.CommunityWant
			originalYear = detail.OriginalYear
		}
		cond := normalizeOptionalCondition(body.MediaCondition)
		if cond == "" {
			cond = "VG+"
		}
		if v, lo, med, hi, c, src, err := a.fetchConditionPrices(r.Context(), *want.DiscogsReleaseID, cond, da); err == nil && v != nil {
			estVal, valLow, valMed, valHigh, valCur, valSource = v, lo, med, hi, normalizeCurrency(c), src
		}
	}

	var artistSort string
	_ = a.db.QueryRow(r.Context(), `
		SELECT artist_sort FROM collection_items
		WHERE user_id = $1 AND LOWER(artist) = LOWER($2) AND artist_sort <> ''
		LIMIT 1
	`, uid, want.Artist).Scan(&artistSort)

	var folders []string
	if body.Folders != nil {
		folders = make([]string, 0, len(*body.Folders))
		for _, f := range *body.Folders {
			if s := strings.TrimSpace(f); s != "" {
				folders = append(folders, s)
			}
		}
	} else {
		folders = want.Folders
		if len(folders) == 0 && user != nil && strings.TrimSpace(user.DefaultFolder) != "" {
			folders = []string{strings.TrimSpace(user.DefaultFolder)}
		}
	}
	if folders == nil {
		folders = []string{}
	}
	genresJSON, _ := json.Marshal(genres)
	stylesJSON, _ := json.Marshal(styles)
	tracklistJSON, _ := json.Marshal(tracklist)
	foldersJSON, _ := json.Marshal(folders)

	var valUpdated any
	if estVal != nil {
		valUpdated = time.Now()
	}

	createdRow := a.db.QueryRow(r.Context(), `
		INSERT INTO collection_items (
			user_id, media_type, artist, artist_sort, title, release_year, label,
			catalog_number, matrix_runout, barcode, country,
			disc_count, vinyl_size, release_format, rpm,
			format_details, genres, styles, tracklist, cover_url, thumb_url,
			discogs_release_id, discogs_master_id, discogs_url,
			media_condition, sleeve_condition,
			purchase_price, purchase_currency, purchase_source,
			estimated_value, value_low, value_median, value_high,
			value_currency, value_source, value_updated_at,
			folders, notes, community_have, community_want, original_year
		) VALUES (
			$1, $2, $3, $4, $5, $6, $7,
			$8, $9, $10, $11,
			$12, $13, $14, $15,
			$16, $17, $18, $19, $20, $21,
			$22, $23, $24,
			$25, $26,
			$27, $28, $29,
			$30, $31, $32, $33,
			$34, $35, $36,
			$37, $38, $39, $40, $41
		)
		RETURNING `+selectItemCols,
		uid, normalizeMediaType(mediaType), want.Artist, artistSort, want.Title, want.ReleaseYear, want.Label,
		want.CatalogNumber, matrix, barcode, want.Country,
		discCount, vinylSize, releaseFormat, rpm,
		formatDetails, genresJSON, stylesJSON, tracklistJSON, coverURL, thumbURL,
		want.DiscogsReleaseID, want.DiscogsMasterID, discogsURL,
		normalizeOptionalCondition(body.MediaCondition), normalizeOptionalCondition(body.SleeveCondition),
		body.PurchasePrice, normalizeCurrency(cur), strings.TrimSpace(body.PurchaseSource),
		estVal, valLow, valMed, valHigh,
		normalizeCurrency(valCur), valSource, valUpdated,
		foldersJSON, want.Notes, communityHave, communityWant, originalYear,
	)
	createdItem, err := scanCollectionRow(createdRow)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to move item to collection")
		return
	}

	_, _ = a.db.Exec(r.Context(), `DELETE FROM wantlist_items WHERE id = $1 AND user_id = $2`, id, uid)
	writeJSON(w, http.StatusCreated, createdItem)
}

func (a *App) handleDiscogsImportWantlist(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	da := a.getDiscogsAuth(r.Context(), uid)
	if da.DiscogsUser == "" {
		writeError(w, http.StatusBadRequest, "Connect your Discogs account in Settings first")
		return
	}
	user, _ := a.loadUser(r.Context(), uid)
	cur := "GBP"
	if user != nil && user.Currency != "" {
		cur = user.Currency
	}

	imported := 0
	skipped := 0
	for page := 1; page <= 10; page++ {
		endpoint := fmt.Sprintf("https://api.discogs.com/users/%s/wants?per_page=100&page=%d", url.PathEscape(da.DiscogsUser), page)
		body, code, err := a.discogsRequest(r.Context(), http.MethodGet, endpoint, da)
		if err != nil || code != http.StatusOK {
			if page == 1 {
				writeError(w, http.StatusBadGateway, "Could not fetch Discogs wantlist")
				return
			}
			break
		}
		var resp struct {
			Pagination struct {
				Pages int `json:"pages"`
			} `json:"pagination"`
			Wants []struct {
				ID               int64  `json:"id"`
				Notes            string `json:"notes"`
				BasicInformation struct {
					ID       int64  `json:"id"`
					MasterID int64  `json:"master_id"`
					Title    string `json:"title"`
					Year     int    `json:"year"`
					Thumb    string `json:"thumb"`
					CoverImg string `json:"cover_image"`
					Artists  []struct {
						Name string `json:"name"`
					} `json:"artists"`
					Labels []struct {
						Name  string `json:"name"`
						Catno string `json:"catno"`
					} `json:"labels"`
					Formats []discogsFormat `json:"formats"`
				} `json:"basic_information"`
			} `json:"wants"`
		}
		if json.Unmarshal(body, &resp) != nil {
			break
		}
		for _, want := range resp.Wants {
			bi := want.BasicInformation
			rid := bi.ID
			if rid <= 0 {
				rid = want.ID
			}
			if rid <= 0 {
				continue
			}
			var exists bool
			_ = a.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM wantlist_items WHERE user_id = $1 AND discogs_release_id = $2)`, uid, rid).Scan(&exists)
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
			mediaType, _, _, _, _, fmtDetails := parseDiscogsFormats(bi.Formats)
			var yr *int
			if bi.Year > 0 {
				y := bi.Year
				yr = &y
			}
			var mid *int64
			if bi.MasterID > 0 {
				m := bi.MasterID
				mid = &m
			}
			discogsURL := fmt.Sprintf("https://www.discogs.com/release/%d", rid)

			_, err := a.db.Exec(r.Context(), `
				INSERT INTO wantlist_items (
					user_id, media_type, artist, title, release_year,
					label, catalog_number, format_details,
					cover_url, thumb_url, discogs_release_id, discogs_master_id, discogs_url,
					value_currency, priority, folders, notes
				) VALUES (
					$1, $2, $3, $4, $5,
					$6, $7, $8,
					$9, $10, $11, $12, $13,
					$14, 'normal', '[]'::jsonb, $15
				)
			`, uid, mediaType, artist, strings.TrimSpace(bi.Title), yr,
				label, catno, fmtDetails,
				bi.CoverImg, bi.Thumb, rid, mid, discogsURL,
				cur, strings.TrimSpace(want.Notes),
			)
			if err == nil {
				imported++
			}
		}
		if page >= resp.Pagination.Pages || len(resp.Wants) == 0 {
			break
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"imported": imported,
		"skipped":  skipped,
	})
}
