package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
)

type PublicCollectionItem struct {
	ID            string   `json:"id"`
	MediaType     string   `json:"media_type"`
	DiscCount     int      `json:"disc_count"`
	VinylSize     string   `json:"vinyl_size"`
	ReleaseFormat string   `json:"release_format"`
	RPM           string   `json:"rpm"`
	Artist        string   `json:"artist"`
	Title         string   `json:"title"`
	ReleaseYear   *int     `json:"release_year,omitempty"`
	Label         string   `json:"label"`
	CatalogNumber string   `json:"catalog_number"`
	Country       string   `json:"country"`
	FormatDetails string   `json:"format_details"`
	Genres        []string `json:"genres"`
	Styles        []string `json:"styles"`
	Tracklist     []Track  `json:"tracklist"`
	CoverURL      string   `json:"cover_url"`
	ThumbURL      string   `json:"thumb_url"`
	IsSigned      bool     `json:"is_signed"`
	SignedBy      string   `json:"signed_by"`
}

var slugCleanRe = regexp.MustCompile(`[^a-z0-9-]+`)

func makeSlug(username string) string {
	base := strings.ToLower(strings.TrimSpace(username))
	base = slugCleanRe.ReplaceAllString(base, "-")
	base = strings.Trim(base, "-")
	if len(base) < 3 {
		b := make([]byte, 4)
		_, _ = rand.Read(b)
		base = "vault-" + hex.EncodeToString(b)
	}
	if len(base) > 32 {
		base = base[:32]
	}
	return base
}

func (a *App) handleUpdateShareSettings(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	var req struct {
		Enabled        *bool `json:"enabled"`
		ForSaleEnabled *bool `json:"for_sale_enabled"`
		Regenerate     bool  `json:"regenerate"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid request body")
		return
	}

	user, err := a.loadUser(r.Context(), uid)
	if err != nil {
		writeError(w, http.StatusNotFound, "User not found")
		return
	}

	newShareEnabled := user.PublicShareEnabled
	if req.Enabled != nil {
		newShareEnabled = *req.Enabled
	}
	newForSaleEnabled := user.PublicForSaleEnabled
	if req.ForSaleEnabled != nil {
		newForSaleEnabled = *req.ForSaleEnabled
	}

	slug := user.PublicShareSlug
	if slug == "" || req.Regenerate {
		candidate := makeSlug(user.Username)
		if req.Regenerate {
			b := make([]byte, 3)
			_, _ = rand.Read(b)
			candidate = candidate + "-" + hex.EncodeToString(b)
		} else {
			// Ensure uniqueness if another user already has this slug
			var taken bool
			_ = a.db.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM users WHERE public_share_slug = $1 AND id <> $2)`, candidate, uid).Scan(&taken)
			if taken {
				b := make([]byte, 3)
				_, _ = rand.Read(b)
				candidate = candidate + "-" + hex.EncodeToString(b)
			}
		}
		slug = candidate
	}

	_, err = a.db.Exec(r.Context(), `
		UPDATE users
		SET public_share_enabled = $1, public_for_sale_enabled = $2, public_share_slug = $3, updated_at = NOW()
		WHERE id = $4
	`, newShareEnabled, newForSaleEnabled, slug, uid)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to update sharing settings")
		return
	}

	updated, _ := a.loadUser(r.Context(), uid)
	writeJSON(w, http.StatusOK, map[string]any{"user": updated})
}

func (a *App) handlePublicCollection(w http.ResponseWriter, r *http.Request) {
	slug := strings.ToLower(strings.TrimSpace(r.PathValue("slug")))
	if slug == "" {
		writeError(w, http.StatusNotFound, "Collection not found")
		return
	}

	var ownerID, ownerName string
	var enabled bool
	err := a.db.QueryRow(r.Context(), `
		SELECT id, username, COALESCE(public_share_enabled, FALSE)
		FROM users
		WHERE LOWER(public_share_slug) = $1
	`, slug).Scan(&ownerID, &ownerName, &enabled)
	if err != nil || !enabled {
		writeError(w, http.StatusNotFound, "This collection is private or does not exist")
		return
	}

	q := strings.TrimSpace(r.URL.Query().Get("q"))
	mediaType := strings.TrimSpace(r.URL.Query().Get("media_type"))
	vinylFmt := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("vinyl_format")))
	genreFilter := strings.TrimSpace(r.URL.Query().Get("genre"))
	signedOnly := strings.EqualFold(strings.TrimSpace(r.URL.Query().Get("signed")), "true")
	sortBy := strings.TrimSpace(r.URL.Query().Get("sort"))

	where := []string{"user_id = $1"}
	args := []any{ownerID}
	argIdx := 2

	if mediaType != "" && mediaType != "all" {
		where = append(where, fmt.Sprintf("media_type = $%d", argIdx))
		args = append(args, normalizeMediaType(mediaType))
		argIdx++
	}
	if signedOnly {
		where = append(where, "is_signed = TRUE")
	}
	if genreFilter != "" && !strings.EqualFold(genreFilter, "all") {
		where = append(where, fmt.Sprintf(`(genres ? $%d OR styles ? $%d)`, argIdx, argIdx))
		args = append(args, genreFilter)
		argIdx++
	}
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
					catalog_number ILIKE $%d OR format_details ILIKE $%d OR
					genres::text ILIKE $%d OR styles::text ILIKE $%d OR tracklist::text ILIKE $%d
				)`, argIdx, argIdx, argIdx, argIdx, argIdx, argIdx, argIdx, argIdx))
				args = append(args, like)
				argIdx++
			}
		}
	}

	sortArtist := `REGEXP_REPLACE(LOWER(artist), '^(the|a|an)\s+', '')`
	sortTitle := `REGEXP_REPLACE(LOWER(title), '^(the|a|an)\s+', '')`
	orderClause := sortArtist + " ASC, release_year ASC NULLS LAST, " + sortTitle + " ASC"
	switch sortBy {
	case "created_desc":
		orderClause = "created_at DESC"
	case "title_asc":
		orderClause = sortTitle + " ASC, " + sortArtist + " ASC"
	case "year_desc":
		orderClause = "release_year DESC NULLS LAST, " + sortArtist + " ASC"
	case "year_asc":
		orderClause = "release_year ASC NULLS LAST, " + sortArtist + " ASC"
	}

	query := fmt.Sprintf(`
		SELECT id, media_type, COALESCE(disc_count, 1), COALESCE(vinyl_size,''),
		       COALESCE(release_format,''), COALESCE(rpm,''),
		       artist, title, release_year, COALESCE(label,''), COALESCE(catalog_number,''),
		       COALESCE(country,''), COALESCE(format_details,''),
		       genres, styles, tracklist,
		       COALESCE(cover_url,''), COALESCE(thumb_url,''),
		       COALESCE(is_signed, FALSE), COALESCE(signed_by,'')
		FROM collection_items
		WHERE %s
		ORDER BY %s
		LIMIT 2000
	`, strings.Join(where, " AND "), orderClause)

	rows, err := a.db.Query(r.Context(), query, args...)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load public collection")
		return
	}
	defer rows.Close()

	items := make([]PublicCollectionItem, 0)
	for rows.Next() {
		var it PublicCollectionItem
		var gJSON, sJSON, tJSON []byte
		if err := rows.Scan(
			&it.ID, &it.MediaType, &it.DiscCount, &it.VinylSize,
			&it.ReleaseFormat, &it.RPM,
			&it.Artist, &it.Title, &it.ReleaseYear, &it.Label, &it.CatalogNumber,
			&it.Country, &it.FormatDetails,
			&gJSON, &sJSON, &tJSON,
			&it.CoverURL, &it.ThumbURL,
			&it.IsSigned, &it.SignedBy,
		); err != nil {
			continue
		}
		_ = json.Unmarshal(gJSON, &it.Genres)
		_ = json.Unmarshal(sJSON, &it.Styles)
		_ = json.Unmarshal(tJSON, &it.Tracklist)
		if it.Genres == nil {
			it.Genres = []string{}
		}
		if it.Styles == nil {
			it.Styles = []string{}
		}
		if it.Tracklist == nil {
			it.Tracklist = []Track{}
		}
		items = append(items, it)
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"owner_name": ownerName,
		"slug":       slug,
		"count":      len(items),
		"items":      items,
	})
}

type PublicPhoto struct {
	ID          string `json:"id"`
	URL         string `json:"url"`
	Caption     string `json:"caption"`
	IsSignature bool   `json:"is_signature"`
}

type PublicForSaleItem struct {
	ID                        string        `json:"id"`
	MediaType                 string        `json:"media_type"`
	DiscCount                 int           `json:"disc_count"`
	VinylSize                 string        `json:"vinyl_size"`
	ReleaseFormat             string        `json:"release_format"`
	RPM                       string        `json:"rpm"`
	Artist                    string        `json:"artist"`
	Title                     string        `json:"title"`
	ReleaseYear               *int          `json:"release_year,omitempty"`
	Label                     string        `json:"label"`
	CatalogNumber             string        `json:"catalog_number"`
	Country                   string        `json:"country"`
	FormatDetails             string        `json:"format_details"`
	Genres                    []string      `json:"genres"`
	Styles                    []string      `json:"styles"`
	Tracklist                 []Track       `json:"tracklist"`
	CoverURL                  string        `json:"cover_url"`
	ThumbURL                  string        `json:"thumb_url"`
	MediaCondition            string        `json:"media_condition"`
	SleeveCondition           string        `json:"sleeve_condition"`
	AskingPrice               *float64      `json:"asking_price,omitempty"`
	ValueCurrency             string        `json:"value_currency"`
	DiscogsListingStatus      string        `json:"discogs_listing_status,omitempty"`
	DiscogsListingURL         string        `json:"discogs_listing_url,omitempty"`
	DiscogsListingAllowOffers bool          `json:"discogs_listing_allow_offers,omitempty"`
	IsSigned                  bool          `json:"is_signed"`
	SignedBy                  string        `json:"signed_by"`
	Photos                    []PublicPhoto `json:"photos"`
}

const forSaleWhereSQL = `(
	COALESCE(discogs_listing_status, '') = 'For Sale'
	OR EXISTS (
		SELECT 1 FROM jsonb_array_elements_text(COALESCE(folders, '[]'::jsonb)) f
		WHERE LOWER(TRIM(f)) = 'for sale'
	)
)`

func (a *App) handlePublicForSale(w http.ResponseWriter, r *http.Request) {
	slug := strings.ToLower(strings.TrimSpace(r.PathValue("slug")))
	if slug == "" {
		writeError(w, http.StatusNotFound, "Storefront not found")
		return
	}

	var ownerID, ownerName, currency string
	var forSaleEnabled, collectionEnabled bool
	err := a.db.QueryRow(r.Context(), `
		SELECT id, username, COALESCE(currency, 'GBP'),
		       COALESCE(public_for_sale_enabled, FALSE),
		       COALESCE(public_share_enabled, FALSE)
		FROM users
		WHERE LOWER(public_share_slug) = $1
	`, slug).Scan(&ownerID, &ownerName, &currency, &forSaleEnabled, &collectionEnabled)
	if err != nil || !forSaleEnabled {
		writeError(w, http.StatusNotFound, "This For Sale page is private or does not exist")
		return
	}

	rows, err := a.db.Query(r.Context(), `
		SELECT
			id, media_type, COALESCE(disc_count, 1), COALESCE(vinyl_size,''),
			COALESCE(release_format,''), COALESCE(rpm,''),
			artist, title, release_year, COALESCE(label,''), COALESCE(catalog_number,''),
			COALESCE(country,''), COALESCE(format_details,''),
			genres, styles, tracklist,
			COALESCE(cover_url,''), COALESCE(thumb_url,''),
			COALESCE(media_condition,''), COALESCE(sleeve_condition,''),
			COALESCE(discogs_listing_price, estimated_value), COALESCE(value_currency, $2),
			COALESCE(discogs_listing_status,''), COALESCE(discogs_listing_url,''),
			COALESCE(discogs_listing_allow_offers, FALSE),
			COALESCE(is_signed, FALSE), COALESCE(signed_by,'')
		FROM collection_items
		WHERE user_id = $1 AND `+forSaleWhereSQL+`
		ORDER BY
			CASE WHEN COALESCE(discogs_listing_status,'') = 'For Sale' THEN 0 ELSE 1 END ASC,
			REGEXP_REPLACE(LOWER(artist), '^(the|a|an)\s+', '') ASC,
			release_year ASC NULLS LAST,
			LOWER(title) ASC
		LIMIT 500
	`, ownerID, currency)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to load For Sale items")
		return
	}
	defer rows.Close()

	items := make([]PublicForSaleItem, 0)
	itemIDs := make([]string, 0)
	for rows.Next() {
		var it PublicForSaleItem
		var gJSON, sJSON, tJSON []byte
		if err := rows.Scan(
			&it.ID, &it.MediaType, &it.DiscCount, &it.VinylSize,
			&it.ReleaseFormat, &it.RPM,
			&it.Artist, &it.Title, &it.ReleaseYear, &it.Label, &it.CatalogNumber,
			&it.Country, &it.FormatDetails,
			&gJSON, &sJSON, &tJSON,
			&it.CoverURL, &it.ThumbURL,
			&it.MediaCondition, &it.SleeveCondition,
			&it.AskingPrice, &it.ValueCurrency,
			&it.DiscogsListingStatus, &it.DiscogsListingURL,
			&it.DiscogsListingAllowOffers,
			&it.IsSigned, &it.SignedBy,
		); err != nil {
			continue
		}
		_ = json.Unmarshal(gJSON, &it.Genres)
		_ = json.Unmarshal(sJSON, &it.Styles)
		_ = json.Unmarshal(tJSON, &it.Tracklist)
		if it.Genres == nil {
			it.Genres = []string{}
		}
		if it.Styles == nil {
			it.Styles = []string{}
		}
		if it.Tracklist == nil {
			it.Tracklist = []Track{}
		}
		it.Photos = []PublicPhoto{}
		items = append(items, it)
		itemIDs = append(itemIDs, it.ID)
	}

	if len(itemIDs) > 0 {
		pRows, err := a.db.Query(r.Context(), `
			SELECT id, item_id, COALESCE(caption,''), COALESCE(is_signature, FALSE)
			FROM item_photos
			WHERE user_id = $1 AND item_id = ANY($2::uuid[])
			ORDER BY is_signature DESC, created_at ASC
		`, ownerID, itemIDs)
		if err == nil {
			defer pRows.Close()
			byItem := make(map[string][]PublicPhoto)
			for pRows.Next() {
				var pid, iid, cap string
				var isSig bool
				if pRows.Scan(&pid, &iid, &cap, &isSig) == nil {
					byItem[iid] = append(byItem[iid], PublicPhoto{
						ID:          pid,
						URL:         fmt.Sprintf("/api/public/%s/photos/%s", slug, pid),
						Caption:     cap,
						IsSignature: isSig,
					})
				}
			}
			for i := range items {
				if ps, ok := byItem[items[i].ID]; ok {
					items[i].Photos = ps
				}
			}
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"owner_name":         ownerName,
		"slug":               slug,
		"currency":           currency,
		"collection_enabled": collectionEnabled,
		"count":              len(items),
		"items":              items,
	})
}

func (a *App) handlePublicForSalePhoto(w http.ResponseWriter, r *http.Request) {
	slug := strings.ToLower(strings.TrimSpace(r.PathValue("slug")))
	photoID := r.PathValue("photoId")
	if slug == "" || photoID == "" {
		http.NotFound(w, r)
		return
	}

	var relName string
	err := a.db.QueryRow(r.Context(), `
		SELECT p.filename
		FROM item_photos p
		JOIN collection_items c ON c.id = p.item_id
		JOIN users u ON u.id = p.user_id
		WHERE p.id = $1
		  AND LOWER(u.public_share_slug) = $2
		  AND COALESCE(u.public_for_sale_enabled, FALSE) = TRUE
		  AND `+forSaleWhereSQL+`
	`, photoID, slug).Scan(&relName)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			http.NotFound(w, r)
			return
		}
		writeError(w, http.StatusInternalServerError, "Failed to load photo")
		return
	}
	fullPath := filepath.Join(a.cfg.UploadsDir, filepath.Clean(relName))
	w.Header().Set("Cache-Control", "public, max-age=86400")
	http.ServeFile(w, r, fullPath)
}
