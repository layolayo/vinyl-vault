package main

import (
	"context"
	"encoding/csv"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

func computeProfitLoss(item *CollectionItem) {
	if item.PurchasePrice != nil && item.EstimatedValue != nil {
		pl := math.Round((*item.EstimatedValue-*item.PurchasePrice)*100) / 100
		item.ProfitLoss = &pl
		if *item.PurchasePrice > 0 {
			pct := math.Round((pl / *item.PurchasePrice * 100)*10) / 10
			item.ProfitLossPct = &pct
		}
	}
}

type parsedSearchTerm struct {
	Field string // "", "artist", "label", "title", "cat", "year", "country"
	Value string
}

func parseCompoundQuery(q string) []parsedSearchTerm {
	parts := strings.Split(q, ";")
	out := make([]parsedSearchTerm, 0, len(parts))
	for _, raw := range parts {
		p := strings.TrimSpace(raw)
		if p == "" {
			continue
		}
		pLower := strings.ToLower(p)
		switch {
		case strings.HasPrefix(pLower, "artist:"):
			if v := strings.TrimSpace(p[7:]); v != "" {
				out = append(out, parsedSearchTerm{Field: "artist", Value: v})
			}
		case strings.HasPrefix(pLower, "label:"):
			if v := strings.TrimSpace(p[6:]); v != "" {
				out = append(out, parsedSearchTerm{Field: "label", Value: v})
			}
		case strings.HasPrefix(pLower, "title:"):
			if v := strings.TrimSpace(p[6:]); v != "" {
				out = append(out, parsedSearchTerm{Field: "title", Value: v})
			}
		case strings.HasPrefix(pLower, "catno:"):
			if v := strings.TrimSpace(p[6:]); v != "" {
				out = append(out, parsedSearchTerm{Field: "cat", Value: v})
			}
		case strings.HasPrefix(pLower, "cat:"):
			if v := strings.TrimSpace(p[4:]); v != "" {
				out = append(out, parsedSearchTerm{Field: "cat", Value: v})
			}
		case strings.HasPrefix(pLower, "year:"):
			if v := strings.TrimSpace(p[5:]); v != "" {
				out = append(out, parsedSearchTerm{Field: "year", Value: v})
			}
		case strings.HasPrefix(pLower, "country:"):
			if v := strings.TrimSpace(p[8:]); v != "" {
				out = append(out, parsedSearchTerm{Field: "country", Value: v})
			}
		default:
			out = append(out, parsedSearchTerm{Field: "", Value: p})
		}
	}
	return out
}

func normalizeMediaType(m string) string {
	switch strings.ToLower(strings.TrimSpace(m)) {
	case "cd":
		return "cd"
	case "cassette", "tape":
		return "cassette"
	case "other":
		return "other"
	default:
		return "vinyl"
	}
}

func normalizeOptionalCondition(c string) string {
	switch strings.ToUpper(strings.TrimSpace(c)) {
	case "M", "MINT (M)", "MINT":
		return "M"
	case "NM", "NM OR M-", "NEAR MINT (NM OR M-)", "NEAR MINT":
		return "NM"
	case "VG+", "VERY GOOD PLUS (VG+)":
		return "VG+"
	case "VG", "VERY GOOD (VG)":
		return "VG"
	case "G+", "GOOD PLUS (G+)":
		return "G+"
	case "G", "GOOD (G)":
		return "G"
	case "F", "FAIR (F)":
		return "F"
	case "P", "POOR (P)":
		return "P"
	default:
		return ""
	}
}

func normalizeCondition(c string) string {
	if norm := normalizeOptionalCondition(c); norm != "" {
		return norm
	}
	return "VG+"
}

func scanCollectionRow(rows pgx.Row) (*CollectionItem, error) {
	var item CollectionItem
	var genresJSON, stylesJSON, tracklistJSON, foldersJSON, discPlaysJSON []byte
	var purchaseDate *time.Time

	err := rows.Scan(
		&item.ID, &item.UserID, &item.MediaType, &item.Artist, &item.ArtistSort, &item.Title,
		&item.ReleaseYear, &item.OriginalYear, &item.Label, &item.CatalogNumber, &item.MatrixRunout,
		&item.Barcode, &item.Country,
		&item.DiscCount, &item.VinylSize, &item.ReleaseFormat, &item.RPM,
		&item.FormatDetails,
		&genresJSON, &stylesJSON, &tracklistJSON,
		&item.CoverURL, &item.ThumbURL,
		&item.DiscogsReleaseID, &item.DiscogsMasterID, &item.DiscogsURL,
		&item.MediaCondition, &item.SleeveCondition,
		&item.PurchasePrice, &item.PurchaseCurrency, &purchaseDate, &item.PurchaseSource,
		&item.EstimatedValue, &item.ValueLow, &item.ValueMedian, &item.ValueHigh,
		&item.ValueCurrency, &item.ValueSource, &item.ValueUpdatedAt,
		&item.IsSigned, &item.SignedBy, &item.LockValue, &foldersJSON,
		&item.PlayCount, &item.LastPlayedAt, &item.LastPlayedSide, &discPlaysJSON,
		&item.DiscogsListingID, &item.DiscogsListingStatus, &item.DiscogsListingPrice,
		&item.DiscogsListingURL, &item.DiscogsListingAllowOffers,
		&item.CommunityHave, &item.CommunityWant,
		&item.ShelfLocation,
		&item.Notes, &item.CreatedAt, &item.UpdatedAt,
	)
	if err != nil {
		return nil, err
	}

	if purchaseDate != nil {
		s := purchaseDate.Format("2006-01-02")
		item.PurchaseDate = &s
	}
	_ = json.Unmarshal(genresJSON, &item.Genres)
	_ = json.Unmarshal(stylesJSON, &item.Styles)
	_ = json.Unmarshal(tracklistJSON, &item.Tracklist)
	_ = json.Unmarshal(foldersJSON, &item.Folders)
	_ = json.Unmarshal(discPlaysJSON, &item.DiscPlays)
	if item.Genres == nil {
		item.Genres = []string{}
	}
	if item.Styles == nil {
		item.Styles = []string{}
	}
	if item.Tracklist == nil {
		item.Tracklist = []Track{}
	}
	if item.Folders == nil {
		item.Folders = []string{}
	}
	computeProfitLoss(&item)
	return &item, nil
}

const selectItemCols = `
	id, user_id, media_type, artist, COALESCE(artist_sort,''), title,
	release_year, original_year, COALESCE(label,''), COALESCE(catalog_number,''), COALESCE(matrix_runout,''),
	COALESCE(barcode,''), COALESCE(country,''),
	COALESCE(disc_count, 1), COALESCE(vinyl_size,''), COALESCE(release_format,''), COALESCE(rpm,''),
	COALESCE(format_details,''),
	genres, styles, tracklist,
	COALESCE(cover_url,''), COALESCE(thumb_url,''),
	discogs_release_id, discogs_master_id, COALESCE(discogs_url,''),
	media_condition, sleeve_condition,
	purchase_price, purchase_currency, purchase_date, COALESCE(purchase_source,''),
	estimated_value, value_low, value_median, value_high,
	value_currency, COALESCE(value_source,''), value_updated_at,
	COALESCE(is_signed, FALSE), COALESCE(signed_by,''), COALESCE(lock_value, FALSE), COALESCE(folders, '[]'::jsonb),
	COALESCE(play_count, 0), last_played_at, COALESCE(last_played_side,''), COALESCE(disc_plays, '{}'::jsonb),
	discogs_listing_id, COALESCE(discogs_listing_status,''), discogs_listing_price,
	COALESCE(discogs_listing_url,''), COALESCE(discogs_listing_allow_offers, FALSE),
	COALESCE(community_have, 0), COALESCE(community_want, 0),
	COALESCE(shelf_location,''),
	COALESCE(notes,''), created_at, updated_at
`

func (a *App) handleListCollection(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	mediaType := strings.TrimSpace(r.URL.Query().Get("media_type"))
	sortBy := strings.TrimSpace(r.URL.Query().Get("sort"))
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	if limit <= 0 || limit > 10000 {
		limit = 2000
	}
	offset, _ := strconv.Atoi(r.URL.Query().Get("offset"))
	if offset < 0 {
		offset = 0
	}

	where := []string{"user_id = $1"}
	args := []any{uid}
	argIdx := 2

	if mediaType != "" && mediaType != "all" {
		where = append(where, fmt.Sprintf("media_type = $%d", argIdx))
		args = append(args, normalizeMediaType(mediaType))
		argIdx++
	}

	if strings.EqualFold(strings.TrimSpace(r.URL.Query().Get("signed")), "true") {
		where = append(where, "is_signed = TRUE")
	}

	genreFilter := strings.TrimSpace(r.URL.Query().Get("genre"))
	if genreFilter != "" && !strings.EqualFold(genreFilter, "all") {
		where = append(where, fmt.Sprintf(`(genres ? $%d OR styles ? $%d)`, argIdx, argIdx))
		args = append(args, genreFilter)
		argIdx++
	}

	folderFilter := strings.TrimSpace(r.URL.Query().Get("folder"))
	if folderFilter != "" && !strings.EqualFold(folderFilter, "all") {
		if folderFilter == "__unassigned__" {
			where = append(where, "jsonb_array_length(COALESCE(folders, '[]'::jsonb)) = 0")
		} else {
			where = append(where, fmt.Sprintf("COALESCE(folders, '[]'::jsonb) ? $%d", argIdx))
			args = append(args, folderFilter)
			argIdx++
		}
	}

	vinylFmt := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("vinyl_format")))
	switch vinylFmt {
	case "lp":
		where = append(where, "release_format = 'LP'")
	case "12":
		where = append(where, `vinyl_size = '12"'`)
	case "10":
		where = append(where, `vinyl_size = '10"'`)
	case "7":
		where = append(where, `(vinyl_size = '7"' OR (rpm = '45' AND vinyl_size <> '12"'))`)
	case "ep":
		where = append(where, "release_format = 'EP'")
	case "single":
		where = append(where, "release_format = 'Single'")
	case "boxset":
		where = append(where, "release_format = 'Box Set'")
	}

	if q != "" {
		for _, term := range parseCompoundQuery(q) {
			switch term.Field {
			case "artist":
				where = append(where, fmt.Sprintf("artist ILIKE $%d", argIdx))
				args = append(args, "%"+term.Value+"%")
				argIdx++
			case "label":
				where = append(where, fmt.Sprintf("label ILIKE $%d", argIdx))
				args = append(args, "%"+term.Value+"%")
				argIdx++
			case "title":
				where = append(where, fmt.Sprintf("title ILIKE $%d", argIdx))
				args = append(args, "%"+term.Value+"%")
				argIdx++
			case "cat":
				where = append(where, fmt.Sprintf("catalog_number ILIKE $%d", argIdx))
				args = append(args, "%"+term.Value+"%")
				argIdx++
			case "year":
				if yr, err := strconv.Atoi(term.Value); err == nil {
					where = append(where, fmt.Sprintf("release_year = $%d", argIdx))
					args = append(args, yr)
					argIdx++
				}
			case "country":
				where = append(where, fmt.Sprintf("country ILIKE $%d", argIdx))
				args = append(args, "%"+term.Value+"%")
				argIdx++
			default:
				like := "%" + term.Value + "%"
				where = append(where, fmt.Sprintf(`(
					artist ILIKE $%d OR title ILIKE $%d OR label ILIKE $%d OR
					catalog_number ILIKE $%d OR matrix_runout ILIKE $%d OR barcode ILIKE $%d OR
					format_details ILIKE $%d OR signed_by ILIKE $%d OR notes ILIKE $%d OR folders::text ILIKE $%d OR
					shelf_location ILIKE $%d OR
					genres::text ILIKE $%d OR styles::text ILIKE $%d OR tracklist::text ILIKE $%d
				)`, argIdx, argIdx, argIdx, argIdx, argIdx, argIdx, argIdx, argIdx, argIdx, argIdx, argIdx, argIdx, argIdx, argIdx))
				args = append(args, like)
				argIdx++
			}
		}
	}

	sortArtist := `COALESCE(NULLIF(LOWER(artist_sort), ''), REGEXP_REPLACE(LOWER(artist), '^(the|a|an)\s+', ''))`
	sortTitle := `REGEXP_REPLACE(LOWER(title), '^(the|a|an)\s+', '')`

	orderClause := "created_at DESC"
	switch sortBy {
	case "artist_asc":
		orderClause = sortArtist + " ASC, release_year ASC NULLS LAST, " + sortTitle + " ASC"
	case "title_asc":
		orderClause = sortTitle + " ASC, " + sortArtist + " ASC"
	case "year_desc":
		orderClause = "release_year DESC NULLS LAST, " + sortArtist + " ASC"
	case "year_asc":
		orderClause = "release_year ASC NULLS LAST, " + sortArtist + " ASC"
	case "orig_year_desc":
		orderClause = "COALESCE(NULLIF(original_year, 0), release_year) DESC NULLS LAST, " + sortArtist + " ASC"
	case "orig_year_asc":
		orderClause = "COALESCE(NULLIF(original_year, 0), release_year) ASC NULLS LAST, " + sortArtist + " ASC"
	case "value_desc":
		orderClause = "estimated_value DESC NULLS LAST, created_at DESC"
	case "pl_desc":
		orderClause = "(estimated_value - purchase_price) DESC NULLS LAST, created_at DESC"
	case "played_desc":
		orderClause = "last_played_at DESC NULLS LAST, play_count DESC, " + sortArtist + " ASC"
	case "plays_desc":
		orderClause = "play_count DESC, last_played_at DESC NULLS LAST, " + sortArtist + " ASC"
	case "demand_desc":
		orderClause = `CASE WHEN COALESCE(community_have, 0) > 0 THEN community_want::float / community_have::float WHEN COALESCE(community_want, 0) > 0 THEN 99.0 ELSE -1.0 END DESC, COALESCE(community_want, 0) DESC, ` + sortArtist + ` ASC`
	}

	query := fmt.Sprintf(`
		SELECT %s FROM collection_items
		WHERE %s
		ORDER BY %s
		LIMIT $%d OFFSET $%d
	`, selectItemCols, strings.Join(where, " AND "), orderClause, argIdx, argIdx+1)
	args = append(args, limit, offset)

	rows, err := a.db.Query(r.Context(), query, args...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load collection")
		return
	}
	defer rows.Close()

	items := make([]CollectionItem, 0)
	for rows.Next() {
		item, err := scanCollectionRow(rows)
		if err != nil {
			continue
		}
		items = append(items, *item)
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"items": items,
		"count": len(items),
	})
}

func (a *App) handleGetItem(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	id := r.PathValue("id")
	row := a.db.QueryRow(r.Context(), `SELECT `+selectItemCols+` FROM collection_items WHERE id = $1 AND user_id = $2`, id, uid)
	item, err := scanCollectionRow(row)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "Record not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "Failed to load record")
		return
	}
	writeJSON(w, http.StatusOK, item)
}

func (a *App) handleCreateItem(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	var req CollectionItem
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	req.Artist = strings.TrimSpace(req.Artist)
	req.ArtistSort = strings.TrimSpace(req.ArtistSort)
	req.Title = strings.TrimSpace(req.Title)
	if req.Artist == "" || req.Title == "" {
		writeError(w, http.StatusBadRequest, "Artist and title are required")
		return
	}
	if req.ArtistSort == "" {
		_ = a.db.QueryRow(r.Context(), `
			SELECT artist_sort FROM collection_items
			WHERE user_id = $1 AND LOWER(artist) = LOWER($2) AND artist_sort <> ''
			LIMIT 1
		`, uid, req.Artist).Scan(&req.ArtistSort)
	}

	user, _ := a.loadUser(r.Context(), uid)
	defaultCur := "GBP"
	if user != nil && user.Currency != "" {
		defaultCur = user.Currency
	}
	cleanedFolders := make([]string, 0, len(req.Folders))
	for _, f := range req.Folders {
		if s := strings.TrimSpace(f); s != "" {
			cleanedFolders = append(cleanedFolders, s)
		}
	}
	if len(cleanedFolders) == 0 && user != nil && user.DefaultFolder != "" {
		cleanedFolders = []string{user.DefaultFolder}
	}
	foldersJSON, _ := json.Marshal(cleanedFolders)

	req.MediaType = normalizeMediaType(req.MediaType)
	if req.DiscCount < 1 {
		req.DiscCount = 1
	}
	req.MediaCondition = normalizeOptionalCondition(req.MediaCondition)
	req.SleeveCondition = normalizeOptionalCondition(req.SleeveCondition)
	if req.PurchaseCurrency == "" {
		req.PurchaseCurrency = defaultCur
	} else {
		req.PurchaseCurrency = normalizeCurrency(req.PurchaseCurrency)
	}
	if req.ValueCurrency == "" {
		req.ValueCurrency = defaultCur
	} else {
		req.ValueCurrency = normalizeCurrency(req.ValueCurrency)
	}

	if req.Genres == nil {
		req.Genres = []string{}
	}
	if req.Styles == nil {
		req.Styles = []string{}
	}
	if req.Tracklist == nil {
		req.Tracklist = []Track{}
	}
	genresJSON, _ := json.Marshal(req.Genres)
	stylesJSON, _ := json.Marshal(req.Styles)
	tracklistJSON, _ := json.Marshal(req.Tracklist)

	var purchaseDate any
	if req.PurchaseDate != nil && strings.TrimSpace(*req.PurchaseDate) != "" {
		purchaseDate = strings.TrimSpace(*req.PurchaseDate)
	}

	var valUpdatedAt *time.Time
	if req.EstimatedValue != nil {
		now := time.Now()
		valUpdatedAt = &now
	}

	row := a.db.QueryRow(r.Context(), `
		INSERT INTO collection_items (
			user_id, media_type, artist, artist_sort, title, release_year, label,
			catalog_number, matrix_runout, barcode, country,
			disc_count, vinyl_size, release_format, rpm, format_details,
			genres, styles, tracklist, cover_url, thumb_url,
			discogs_release_id, discogs_master_id, discogs_url,
			media_condition, sleeve_condition,
			purchase_price, purchase_currency, purchase_date, purchase_source,
			estimated_value, value_low, value_median, value_high,
			value_currency, value_source, value_updated_at,
			is_signed, signed_by, lock_value, folders, notes,
			community_have, community_want, original_year, shelf_location
		) VALUES (
			$1, $2, $3, $42, $4, $5, $6,
			$7, $8, $9, $10,
			$11, $12, $13, $14, $15,
			$16, $17, $18, $19, $20,
			$21, $22, $23,
			$24, $25,
			$26, $27, $28, $29,
			$30, $31, $32, $33,
			$34, $35, $36,
			$37, $38, $39, $40, $41,
			$43, $44, $45, $46
		) RETURNING `+selectItemCols,
		uid, req.MediaType, req.Artist, req.Title, req.ReleaseYear, req.Label,
		req.CatalogNumber, req.MatrixRunout, req.Barcode, req.Country,
		req.DiscCount, strings.TrimSpace(req.VinylSize), strings.TrimSpace(req.ReleaseFormat), strings.TrimSpace(req.RPM), req.FormatDetails,
		genresJSON, stylesJSON, tracklistJSON, req.CoverURL, req.ThumbURL,
		req.DiscogsReleaseID, req.DiscogsMasterID, req.DiscogsURL,
		req.MediaCondition, req.SleeveCondition,
		req.PurchasePrice, req.PurchaseCurrency, purchaseDate, req.PurchaseSource,
		req.EstimatedValue, req.ValueLow, req.ValueMedian, req.ValueHigh,
		req.ValueCurrency, req.ValueSource, valUpdatedAt,
		req.IsSigned, strings.TrimSpace(req.SignedBy), req.LockValue, foldersJSON, req.Notes, req.ArtistSort,
		req.CommunityHave, req.CommunityWant, req.OriginalYear, strings.TrimSpace(req.ShelfLocation),
	)

	item, err := scanCollectionRow(row)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to save record: "+err.Error())
		return
	}
	writeJSON(w, http.StatusCreated, item)
}

func (a *App) handleUpdateItem(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	id := r.PathValue("id")

	var req CollectionItem
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	req.Artist = strings.TrimSpace(req.Artist)
	req.ArtistSort = strings.TrimSpace(req.ArtistSort)
	req.Title = strings.TrimSpace(req.Title)
	if req.Artist == "" || req.Title == "" {
		writeError(w, http.StatusBadRequest, "Artist and title are required")
		return
	}
	if req.ArtistSort == "" {
		_ = a.db.QueryRow(r.Context(), `
			SELECT artist_sort FROM collection_items
			WHERE user_id = $1 AND LOWER(artist) = LOWER($2) AND artist_sort <> ''
			LIMIT 1
		`, uid, req.Artist).Scan(&req.ArtistSort)
	}

	req.MediaType = normalizeMediaType(req.MediaType)
	if req.DiscCount < 1 {
		req.DiscCount = 1
	}
	req.MediaCondition = normalizeOptionalCondition(req.MediaCondition)
	req.SleeveCondition = normalizeOptionalCondition(req.SleeveCondition)
	req.PurchaseCurrency = normalizeCurrency(req.PurchaseCurrency)
	req.ValueCurrency = normalizeCurrency(req.ValueCurrency)

	if req.Genres == nil {
		req.Genres = []string{}
	}
	if req.Styles == nil {
		req.Styles = []string{}
	}
	if req.Tracklist == nil {
		req.Tracklist = []Track{}
	}
	genresJSON, _ := json.Marshal(req.Genres)
	stylesJSON, _ := json.Marshal(req.Styles)
	tracklistJSON, _ := json.Marshal(req.Tracklist)

	var purchaseDate any
	if req.PurchaseDate != nil && strings.TrimSpace(*req.PurchaseDate) != "" {
		purchaseDate = strings.TrimSpace(*req.PurchaseDate)
	}

	cleanedFolders := make([]string, 0, len(req.Folders))
	for _, f := range req.Folders {
		if s := strings.TrimSpace(f); s != "" {
			cleanedFolders = append(cleanedFolders, s)
		}
	}
	foldersJSON, _ := json.Marshal(cleanedFolders)

	row := a.db.QueryRow(r.Context(), `
		UPDATE collection_items SET
			media_type = $1, artist = $2, artist_sort = $42, title = $3, release_year = $4, label = $5,
			catalog_number = $6, matrix_runout = $7, barcode = $8, country = $9,
			disc_count = $10, vinyl_size = $11, release_format = $12, rpm = $13, format_details = $14,
			genres = $15, styles = $16, tracklist = $17, cover_url = $18, thumb_url = $19,
			discogs_release_id = $20, discogs_master_id = $21, discogs_url = $22,
			media_condition = $23, sleeve_condition = $24,
			purchase_price = $25, purchase_currency = $26, purchase_date = $27, purchase_source = $28,
			estimated_value = $29, value_low = $30, value_median = $31, value_high = $32,
			value_currency = $33, value_source = $34,
			is_signed = $35, signed_by = $36, lock_value = $37, folders = $38,
			shelf_location = $43,
			notes = $39, updated_at = NOW()
		WHERE id = $40 AND user_id = $41
		RETURNING `+selectItemCols,
		req.MediaType, req.Artist, req.Title, req.ReleaseYear, req.Label,
		req.CatalogNumber, req.MatrixRunout, req.Barcode, req.Country,
		req.DiscCount, strings.TrimSpace(req.VinylSize), strings.TrimSpace(req.ReleaseFormat), strings.TrimSpace(req.RPM), req.FormatDetails,
		genresJSON, stylesJSON, tracklistJSON, req.CoverURL, req.ThumbURL,
		req.DiscogsReleaseID, req.DiscogsMasterID, req.DiscogsURL,
		req.MediaCondition, req.SleeveCondition,
		req.PurchasePrice, req.PurchaseCurrency, purchaseDate, req.PurchaseSource,
		req.EstimatedValue, req.ValueLow, req.ValueMedian, req.ValueHigh,
		req.ValueCurrency, req.ValueSource,
		req.IsSigned, strings.TrimSpace(req.SignedBy), req.LockValue, foldersJSON,
		req.Notes, id, uid, strings.TrimSpace(req.ArtistSort), strings.TrimSpace(req.ShelfLocation),
	)

	item, err := scanCollectionRow(row)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "Record not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "Failed to update record")
		return
	}
	writeJSON(w, http.StatusOK, item)
}

func (a *App) handleLogSpin(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	id := r.PathValue("id")

	var req struct {
		Side string `json:"side"`
		Undo bool   `json:"undo"`
	}
	_ = json.NewDecoder(r.Body).Decode(&req)
	side := strings.TrimSpace(req.Side)
	if len(side) > 160 {
		side = side[:160]
	}

	var row pgx.Row
	if req.Undo {
		row = a.db.QueryRow(r.Context(), `
			UPDATE collection_items
			SET play_count = GREATEST(0, COALESCE(play_count, 0) - 1),
			    last_played_at = CASE WHEN COALESCE(play_count, 0) <= 1 THEN NULL ELSE last_played_at END,
			    last_played_side = CASE WHEN COALESCE(play_count, 0) <= 1 THEN '' ELSE last_played_side END,
			    updated_at = NOW()
			WHERE id = $1 AND user_id = $2
			RETURNING `+selectItemCols, id, uid)
	} else if side != "" {
		row = a.db.QueryRow(r.Context(), `
			UPDATE collection_items
			SET play_count = COALESCE(play_count, 0) + 1,
			    last_played_at = NOW(),
			    last_played_side = $1,
			    disc_plays = jsonb_set(
			        COALESCE(disc_plays, '{}'::jsonb),
			        ARRAY[$1],
			        to_jsonb(COALESCE((COALESCE(disc_plays, '{}'::jsonb)->>$1)::int, 0) + 1),
			        true
			    ),
			    updated_at = NOW()
			WHERE id = $2 AND user_id = $3
			RETURNING `+selectItemCols, side, id, uid)
	} else {
		row = a.db.QueryRow(r.Context(), `
			UPDATE collection_items
			SET play_count = COALESCE(play_count, 0) + 1,
			    last_played_at = NOW(),
			    last_played_side = '',
			    updated_at = NOW()
			WHERE id = $1 AND user_id = $2
			RETURNING `+selectItemCols, id, uid)
	}

	item, err := scanCollectionRow(row)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			writeError(w, http.StatusNotFound, "Record not found")
			return
		}
		writeError(w, http.StatusInternalServerError, "Failed to log spin")
		return
	}
	writeJSON(w, http.StatusOK, item)
}

func (a *App) handleDeleteItem(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	id := r.PathValue("id")
	tag, err := a.db.Exec(r.Context(), `DELETE FROM collection_items WHERE id = $1 AND user_id = $2`, id, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to delete record")
		return
	}
	if tag.RowsAffected() == 0 {
		writeError(w, http.StatusNotFound, "Record not found")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func (a *App) handlePortfolioStats(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	user, _ := a.loadUser(r.Context(), uid)
	currency := "GBP"
	if user != nil && user.Currency != "" {
		currency = user.Currency
	}

	rows, err := a.db.Query(r.Context(), `SELECT `+selectItemCols+` FROM collection_items WHERE user_id = $1`, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load stats")
		return
	}
	defer rows.Close()

	stats := PortfolioStats{
		Currency:    currency,
		ByMediaType: map[string]int{"vinyl": 0, "cd": 0, "cassette": 0, "other": 0},
		TopValuable: []CollectionItem{},
		TopGainers:  []CollectionItem{},
	}

	var all []CollectionItem
	for rows.Next() {
		item, err := scanCollectionRow(rows)
		if err != nil {
			continue
		}
		all = append(all, *item)
		stats.TotalItems++
		stats.ByMediaType[item.MediaType]++
		if item.PurchasePrice != nil {
			stats.PricedItems++
			stats.TotalInvested += *item.PurchasePrice
		}
		if item.EstimatedValue != nil {
			stats.ValuedItems++
			stats.TotalEstimatedVal += *item.EstimatedValue
		}
	}

	stats.TotalInvested = math.Round(stats.TotalInvested*100) / 100
	stats.TotalEstimatedVal = math.Round(stats.TotalEstimatedVal*100) / 100
	stats.TotalProfitLoss = math.Round((stats.TotalEstimatedVal-stats.TotalInvested)*100) / 100
	if stats.TotalInvested > 0 {
		stats.TotalProfitLossPct = math.Round((stats.TotalProfitLoss/stats.TotalInvested*100)*10) / 10
	}

	// Top valuable
	valued := make([]CollectionItem, 0)
	gainers := make([]CollectionItem, 0)
	for _, it := range all {
		if it.EstimatedValue != nil {
			valued = append(valued, it)
		}
		if it.ProfitLoss != nil {
			gainers = append(gainers, it)
		}
	}
	sort.Slice(valued, func(i, j int) bool { return *valued[i].EstimatedValue > *valued[j].EstimatedValue })
	if len(valued) > 5 {
		valued = valued[:5]
	}
	stats.TopValuable = valued

	sort.Slice(gainers, func(i, j int) bool { return *gainers[i].ProfitLoss > *gainers[j].ProfitLoss })
	if len(gainers) > 5 {
		gainers = gainers[:5]
	}
	stats.TopGainers = gainers

	writeJSON(w, http.StatusOK, stats)
}

func (a *App) handleExportCollection(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	format := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("format")))
	if format == "" {
		format = "csv"
	}

	rows, err := a.db.Query(r.Context(), `
		SELECT `+selectItemCols+`
		FROM collection_items
		WHERE user_id = $1
		ORDER BY REGEXP_REPLACE(LOWER(artist), '^(the|a|an)\s+', '') ASC, release_year ASC NULLS LAST, REGEXP_REPLACE(LOWER(title), '^(the|a|an)\s+', '') ASC
	`, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to export collection")
		return
	}
	defer rows.Close()

	items := make([]CollectionItem, 0)
	for rows.Next() {
		if it, err := scanCollectionRow(rows); err == nil {
			items = append(items, *it)
		}
	}

	dateStr := time.Now().Format("2006-01-02")
	if format == "json" {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="vinylvault-backup-%s.json"`, dateStr))
		_ = json.NewEncoder(w).Encode(map[string]any{
			"exported_at": time.Now().UTC().Format(time.RFC3339),
			"count":       len(items),
			"items":       items,
		})
		return
	}

	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="vinylvault-insurance-%s.csv"`, dateStr))
	// UTF-8 BOM so Microsoft Excel renders £, €, ½, etc. cleanly
	_, _ = w.Write([]byte{0xEF, 0xBB, 0xBF})

	cw := csv.NewWriter(w)
	_ = cw.Write([]string{
		"Artist", "Title", "Media Type", "Discs", "Format", "Size", "RPM",
		"Year", "Country", "Label", "Catalog #", "Matrix / Runout", "Barcode",
		"Genres", "Styles",
		"Pressing Details", "Media Condition", "Sleeve Condition",
		"Signed", "Signed By",
		"Purchase Price", "Purchase Currency", "Purchase Date", "Bought From",
		"Estimated Value", "Value Low", "Value Median", "Value High", "Value Currency",
		"Profit / Loss", "Value Locked", "Discogs URL", "Notes",
	})

	fmtFloat := func(f *float64) string {
		if f == nil {
			return ""
		}
		return fmt.Sprintf("%.2f", *f)
	}
	fmtInt := func(i *int) string {
		if i == nil {
			return ""
		}
		return strconv.Itoa(*i)
	}
	fmtStrPtr := func(s *string) string {
		if s == nil {
			return ""
		}
		return *s
	}

	for _, it := range items {
		signed := "No"
		if it.IsSigned {
			signed = "Yes"
		}
		locked := "No"
		if it.LockValue {
			locked = "Yes"
		}
		_ = cw.Write([]string{
			it.Artist, it.Title, it.MediaType, strconv.Itoa(it.DiscCount),
			it.ReleaseFormat, it.VinylSize, it.RPM,
			fmtInt(it.ReleaseYear), it.Country, it.Label, it.CatalogNumber, it.MatrixRunout, it.Barcode,
			strings.Join(it.Genres, ", "), strings.Join(it.Styles, ", "),
			it.FormatDetails, it.MediaCondition, it.SleeveCondition,
			signed, it.SignedBy,
			fmtFloat(it.PurchasePrice), it.PurchaseCurrency, fmtStrPtr(it.PurchaseDate), it.PurchaseSource,
			fmtFloat(it.EstimatedValue), fmtFloat(it.ValueLow), fmtFloat(it.ValueMedian), fmtFloat(it.ValueHigh), it.ValueCurrency,
			fmtFloat(it.ProfitLoss), locked, it.DiscogsURL, it.Notes,
		})
	}
	cw.Flush()
}

func normalizeLocationPath(raw string) string {
	raw = strings.ReplaceAll(raw, ">", "/")
	parts := strings.Split(raw, "/")
	clean := make([]string, 0, len(parts))
	for _, p := range parts {
		if s := strings.TrimSpace(p); s != "" {
			clean = append(clean, s)
		}
	}
	return strings.Join(clean, " / ")
}

type LocationSummary struct {
	Path       string `json:"path"`
	Depth      int    `json:"depth"`
	DirectCnt  int    `json:"direct_count"`
	TotalCount int    `json:"total_count"`
}

func (a *App) loadCustomLocations(ctx context.Context, uid string) []string {
	var raw []byte
	if err := a.db.QueryRow(ctx, `SELECT COALESCE(custom_locations, '[]'::jsonb) FROM users WHERE id = $1`, uid).Scan(&raw); err != nil {
		return []string{}
	}
	var locs []string
	_ = json.Unmarshal(raw, &locs)
	if locs == nil {
		return []string{}
	}
	return locs
}

func (a *App) saveCustomLocations(ctx context.Context, uid string, locs []string) error {
	seen := make(map[string]bool)
	cleaned := make([]string, 0, len(locs))
	for _, l := range locs {
		norm := normalizeLocationPath(l)
		if norm == "" {
			continue
		}
		k := strings.ToLower(norm)
		if !seen[k] {
			seen[k] = true
			cleaned = append(cleaned, norm)
		}
	}
	b, _ := json.Marshal(cleaned)
	_, err := a.db.Exec(ctx, `UPDATE users SET custom_locations = $1::jsonb, updated_at = NOW() WHERE id = $2`, string(b), uid)
	return err
}

func (a *App) handleAddLocation(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	var req struct {
		Path string `json:"path"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	norm := normalizeLocationPath(req.Path)
	if norm == "" {
		writeError(w, http.StatusBadRequest, "Location name is required")
		return
	}
	locs := a.loadCustomLocations(r.Context(), uid)
	locs = append(locs, norm)
	if err := a.saveCustomLocations(r.Context(), uid, locs); err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to save location")
		return
	}
	updatedLocs := a.loadCustomLocations(r.Context(), uid)
	writeJSON(w, http.StatusOK, map[string]any{"path": norm, "custom_locations": updatedLocs})
}

func (a *App) handleListLocations(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	rows, err := a.db.Query(r.Context(), `
		SELECT COALESCE(shelf_location, ''), COUNT(*)
		FROM collection_items
		WHERE user_id = $1 AND TRIM(COALESCE(shelf_location, '')) <> ''
		GROUP BY COALESCE(shelf_location, '')
	`, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load locations")
		return
	}
	defer rows.Close()

	byKey := make(map[string]*LocationSummary)
	for rows.Next() {
		var raw string
		var cnt int
		if rows.Scan(&raw, &cnt) != nil {
			continue
		}
		norm := normalizeLocationPath(raw)
		if norm == "" {
			continue
		}
		segs := strings.Split(norm, " / ")
		for i := range segs {
			p := strings.Join(segs[:i+1], " / ")
			k := strings.ToLower(p)
			entry, ok := byKey[k]
			if !ok {
				entry = &LocationSummary{Path: p, Depth: i}
				byKey[k] = entry
			}
			entry.TotalCount += cnt
			if i == len(segs)-1 {
				entry.DirectCnt += cnt
			}
		}
	}

	// Merge pre-created custom locations (even if 0 records are assigned yet)
	for _, raw := range a.loadCustomLocations(r.Context(), uid) {
		norm := normalizeLocationPath(raw)
		if norm == "" {
			continue
		}
		segs := strings.Split(norm, " / ")
		for i := range segs {
			p := strings.Join(segs[:i+1], " / ")
			k := strings.ToLower(p)
			if _, ok := byKey[k]; !ok {
				byKey[k] = &LocationSummary{Path: p, Depth: i}
			}
		}
	}

	out := make([]LocationSummary, 0, len(byKey))
	for _, v := range byKey {
		out = append(out, *v)
	}
	// Sort alphabetically (case-insensitive) so parent precedes children naturally
	for i := 0; i < len(out); i++ {
		for j := i + 1; j < len(out); j++ {
			if strings.ToLower(out[j].Path) < strings.ToLower(out[i].Path) {
				out[i], out[j] = out[j], out[i]
			}
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"locations": out})
}

func (a *App) handleRenameLocation(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	var req struct {
		From string `json:"from"`
		To   string `json:"to"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	fromNorm := normalizeLocationPath(req.From)
	if fromNorm == "" {
		writeError(w, http.StatusBadRequest, "Source location is required")
		return
	}
	toNorm := normalizeLocationPath(req.To)
	fromLower := strings.ToLower(fromNorm)
	prefixLower := fromLower + " / "

	rows, err := a.db.Query(r.Context(), `
		SELECT id, COALESCE(shelf_location, '')
		FROM collection_items
		WHERE user_id = $1 AND TRIM(COALESCE(shelf_location, '')) <> ''
	`, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to query locations")
		return
	}
	type upd struct {
		id  string
		loc string
	}
	var updates []upd
	for rows.Next() {
		var id, raw string
		if rows.Scan(&id, &raw) != nil {
			continue
		}
		norm := normalizeLocationPath(raw)
		normLower := strings.ToLower(norm)
		if normLower == fromLower {
			updates = append(updates, upd{id: id, loc: toNorm})
		} else if strings.HasPrefix(normLower, prefixLower) {
			suffix := norm[len(fromNorm)+3:]
			newLoc := ""
			if toNorm != "" {
				newLoc = toNorm + " / " + suffix
			}
			updates = append(updates, upd{id: id, loc: newLoc})
		}
	}
	rows.Close()

	updated := 0
	for _, u := range updates {
		if _, err := a.db.Exec(r.Context(), `
			UPDATE collection_items SET shelf_location = $1, updated_at = NOW()
			WHERE id = $2 AND user_id = $3
		`, u.loc, u.id, uid); err == nil {
			updated++
		}
	}

	// Also update or prune matching entries in users.custom_locations
	curCustom := a.loadCustomLocations(r.Context(), uid)
	nextCustom := make([]string, 0, len(curCustom))
	for _, raw := range curCustom {
		norm := normalizeLocationPath(raw)
		normLower := strings.ToLower(norm)
		if normLower == fromLower {
			if toNorm != "" {
				nextCustom = append(nextCustom, toNorm)
			}
		} else if strings.HasPrefix(normLower, prefixLower) {
			if toNorm != "" {
				suffix := norm[len(fromNorm)+3:]
				nextCustom = append(nextCustom, toNorm+" / "+suffix)
			}
		} else if norm != "" {
			nextCustom = append(nextCustom, norm)
		}
	}
	_ = a.saveCustomLocations(r.Context(), uid, nextCustom)

	writeJSON(w, http.StatusOK, map[string]any{"updated": updated, "custom_locations": a.loadCustomLocations(r.Context(), uid)})
}
