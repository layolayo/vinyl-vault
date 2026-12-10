package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
)

func discogsSleeveConditionString(cond string) string {
	switch strings.ToLower(strings.TrimSpace(cond)) {
	case "generic":
		return "Generic"
	case "not graded", "not_graded":
		return "Not Graded"
	case "no cover", "no_cover":
		return "No Cover"
	default:
		return discogsConditionString(cond)
	}
}

func extractDiscogsError(body []byte, fallback string) string {
	var e struct {
		Message string `json:"message"`
	}
	if json.Unmarshal(body, &e) == nil && strings.TrimSpace(e.Message) != "" {
		return strings.TrimSpace(e.Message)
	}
	return fallback
}

func (a *App) handleUpsertDiscogsListing(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	id := r.PathValue("id")

	var req struct {
		Price              float64 `json:"price"`
		MediaCondition     string  `json:"media_condition"`
		SleeveCondition    string  `json:"sleeve_condition"`
		Comments           string  `json:"comments"`
		AllowOffers        bool    `json:"allow_offers"`
		Status             string  `json:"status"` // "For Sale" or "Draft"
		Location           string  `json:"location"`
		AddToForSaleCircle bool    `json:"add_to_for_sale_circle"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, "Invalid JSON payload")
		return
	}
	if req.Price <= 0 {
		writeError(w, http.StatusBadRequest, "Asking price must be greater than 0")
		return
	}
	status := "Draft"
	if strings.EqualFold(strings.TrimSpace(req.Status), "for sale") {
		status = "For Sale"
	}

	row := a.db.QueryRow(r.Context(), `SELECT `+selectItemCols+` FROM collection_items WHERE id = $1 AND user_id = $2`, id, uid)
	item, err := scanCollectionRow(row)
	if err != nil {
		writeError(w, http.StatusNotFound, "Record not found")
		return
	}
	if item.DiscogsReleaseID == nil || *item.DiscogsReleaseID <= 0 {
		writeError(w, http.StatusBadRequest, "This record is not linked to a Discogs pressing yet")
		return
	}

	da := a.getDiscogsAuth(r.Context(), uid)
	if da.DiscogsUser == "" {
		writeError(w, http.StatusBadRequest, "Connect your Discogs account in Account & Discogs first")
		return
	}

	mediaCond := discogsConditionString(req.MediaCondition)
	if mediaCond == "" {
		mediaCond = discogsConditionString(item.MediaCondition)
	}
	if mediaCond == "" {
		mediaCond = "Very Good Plus (VG+)"
	}

	sleeveCond := discogsSleeveConditionString(req.SleeveCondition)
	if sleeveCond == "" {
		sleeveCond = discogsSleeveConditionString(item.SleeveCondition)
	}

	payload := map[string]any{
		"release_id":   *item.DiscogsReleaseID,
		"condition":    mediaCond,
		"price":        req.Price,
		"allow_offers": req.AllowOffers,
		"status":       status,
		"external_id":  item.ID,
	}
	if sleeveCond != "" {
		payload["sleeve_condition"] = sleeveCond
	}
	if c := strings.TrimSpace(req.Comments); c != "" {
		payload["comments"] = c
	}
	if loc := strings.TrimSpace(req.Location); loc != "" {
		payload["location"] = loc
	}

	var listingID int64
	if item.DiscogsListingID != nil && *item.DiscogsListingID > 0 {
		endpoint := fmt.Sprintf("https://api.discogs.com/marketplace/listings/%d", *item.DiscogsListingID)
		body, code, err := a.discogsRequestJSON(r.Context(), http.MethodPost, endpoint, payload, da)
		if err != nil {
			writeError(w, http.StatusBadGateway, "Could not reach Discogs Marketplace API")
			return
		}
		if code == http.StatusNoContent || code == http.StatusOK {
			listingID = *item.DiscogsListingID
		} else if code != http.StatusNotFound {
			msg := extractDiscogsError(body, fmt.Sprintf("Discogs rejected listing update (HTTP %d)", code))
			writeError(w, http.StatusBadGateway, msg)
			return
		}
	}

	// Create new listing if none existed (or old one was deleted on Discogs)
	if listingID == 0 {
		body, code, err := a.discogsRequestJSON(r.Context(), http.MethodPost, "https://api.discogs.com/marketplace/listings", payload, da)
		if err != nil {
			writeError(w, http.StatusBadGateway, "Could not reach Discogs Marketplace API")
			return
		}
		if code != http.StatusCreated && code != http.StatusOK {
			msg := extractDiscogsError(body, fmt.Sprintf("Discogs rejected listing (HTTP %d)", code))
			writeError(w, http.StatusBadGateway, msg)
			return
		}
		var resp struct {
			ListingID int64 `json:"listing_id"`
		}
		if err := json.Unmarshal(body, &resp); err != nil || resp.ListingID <= 0 {
			writeError(w, http.StatusBadGateway, "Discogs created listing but did not return a listing ID")
			return
		}
		listingID = resp.ListingID
	}

	listingURL := fmt.Sprintf("https://www.discogs.com/sell/item/%d", listingID)

	folders := item.Folders
	if req.AddToForSaleCircle {
		hasForSale := false
		for _, f := range folders {
			if strings.EqualFold(strings.TrimSpace(f), "For Sale") {
				hasForSale = true
				break
			}
		}
		if !hasForSale {
			folders = append(folders, "For Sale")
		}
	}
	foldersJSON, _ := json.Marshal(folders)

	updatedRow := a.db.QueryRow(r.Context(), `
		UPDATE collection_items
		SET discogs_listing_id = $1,
		    discogs_listing_status = $2,
		    discogs_listing_price = $3,
		    discogs_listing_url = $4,
		    discogs_listing_allow_offers = $5,
		    folders = $6,
		    updated_at = NOW()
		WHERE id = $7 AND user_id = $8
		RETURNING `+selectItemCols,
		listingID, status, req.Price, listingURL, req.AllowOffers, foldersJSON, id, uid,
	)
	updated, err := scanCollectionRow(updatedRow)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Listing saved on Discogs but failed to update local record")
		return
	}
	writeJSON(w, http.StatusOK, updated)
}

func (a *App) handleDeleteDiscogsListing(w http.ResponseWriter, r *http.Request) {
	uid := getUserID(r)
	id := r.PathValue("id")
	removeCircle := r.URL.Query().Get("remove_circle") == "1"

	row := a.db.QueryRow(r.Context(), `SELECT `+selectItemCols+` FROM collection_items WHERE id = $1 AND user_id = $2`, id, uid)
	item, err := scanCollectionRow(row)
	if err != nil {
		writeError(w, http.StatusNotFound, "Record not found")
		return
	}

	if item.DiscogsListingID != nil && *item.DiscogsListingID > 0 {
		da := a.getDiscogsAuth(r.Context(), uid)
		if da.DiscogsUser != "" {
			endpoint := fmt.Sprintf("https://api.discogs.com/marketplace/listings/%d", *item.DiscogsListingID)
			body, code, err := a.discogsRequest(r.Context(), http.MethodDelete, endpoint, da)
			if err != nil {
				writeError(w, http.StatusBadGateway, "Could not reach Discogs Marketplace API")
				return
			}
			if code != http.StatusNoContent && code != http.StatusOK && code != http.StatusNotFound {
				msg := extractDiscogsError(body, fmt.Sprintf("Discogs could not remove listing (HTTP %d)", code))
				writeError(w, http.StatusBadGateway, msg)
				return
			}
		}
	}

	folders := item.Folders
	if removeCircle {
		filtered := make([]string, 0, len(folders))
		for _, f := range folders {
			if !strings.EqualFold(strings.TrimSpace(f), "For Sale") {
				filtered = append(filtered, f)
			}
		}
		folders = filtered
	}
	foldersJSON, _ := json.Marshal(folders)

	updatedRow := a.db.QueryRow(r.Context(), `
		UPDATE collection_items
		SET discogs_listing_id = NULL,
		    discogs_listing_status = '',
		    discogs_listing_price = NULL,
		    discogs_listing_url = '',
		    discogs_listing_allow_offers = FALSE,
		    folders = $1,
		    updated_at = NOW()
		WHERE id = $2 AND user_id = $3
		RETURNING `+selectItemCols,
		foldersJSON, id, uid,
	)
	updated, err := scanCollectionRow(updatedRow)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "Failed to update record after removing listing")
		return
	}
	writeJSON(w, http.StatusOK, updated)
}
