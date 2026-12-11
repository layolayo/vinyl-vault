package main

import "time"

type User struct {
	ID                     string     `json:"id"`
	Email                  string     `json:"email"`
	EmailVerified          bool       `json:"email_verified"`
	Username               string     `json:"username"`
	Currency               string     `json:"currency"`
	IsAdmin                bool       `json:"is_admin"`
	DiscogsUsername        string     `json:"discogs_username"`
	DiscogsConnected       bool       `json:"discogs_connected"`
	HasPersonalToken       bool       `json:"has_personal_token"`
	DiscogsConnectedAt     *time.Time `json:"discogs_connected_at,omitempty"`
	PublicShareEnabled     bool       `json:"public_share_enabled"`
	PublicForSaleEnabled   bool       `json:"public_for_sale_enabled"`
	PublicShareSlug        string     `json:"public_share_slug"`
	CustomFolders          []string   `json:"custom_folders"`
	CustomLocations        []string   `json:"custom_locations"`
	DefaultFolder          string     `json:"default_folder"`
	CreatedAt              time.Time  `json:"created_at"`
}

type Track struct {
	Position string `json:"position"`
	Title    string `json:"title"`
	Duration string `json:"duration"`
	Section  string `json:"section,omitempty"`
}

type CollectionItem struct {
	ID               string     `json:"id"`
	UserID           string     `json:"user_id"`
	MediaType        string     `json:"media_type"`
	Artist           string     `json:"artist"`
	ArtistSort       string     `json:"artist_sort"`
	Title                     string         `json:"title"`
	ReleaseYear               *int           `json:"release_year,omitempty"`
	OriginalYear              *int           `json:"original_year,omitempty"`
	Label                     string         `json:"label"`
	CatalogNumber    string     `json:"catalog_number"`
	MatrixRunout     string     `json:"matrix_runout"`
	Barcode          string     `json:"barcode"`
	Country          string     `json:"country"`
	DiscCount        int        `json:"disc_count"`
	VinylSize        string     `json:"vinyl_size"`
	ReleaseFormat    string     `json:"release_format"`
	RPM              string     `json:"rpm"`
	FormatDetails    string     `json:"format_details"`
	Genres           []string   `json:"genres"`
	Styles           []string   `json:"styles"`
	Tracklist        []Track    `json:"tracklist"`
	CoverURL         string     `json:"cover_url"`
	ThumbURL         string     `json:"thumb_url"`
	DiscogsReleaseID *int64     `json:"discogs_release_id,omitempty"`
	DiscogsMasterID  *int64     `json:"discogs_master_id,omitempty"`
	DiscogsURL       string     `json:"discogs_url"`
	MediaCondition   string     `json:"media_condition"`
	SleeveCondition  string     `json:"sleeve_condition"`
	PurchasePrice    *float64   `json:"purchase_price,omitempty"`
	PurchaseCurrency string     `json:"purchase_currency"`
	PurchaseDate     *string    `json:"purchase_date,omitempty"`
	PurchaseSource   string     `json:"purchase_source"`
	EstimatedValue   *float64   `json:"estimated_value,omitempty"`
	ValueLow         *float64   `json:"value_low,omitempty"`
	ValueMedian      *float64   `json:"value_median,omitempty"`
	ValueHigh        *float64   `json:"value_high,omitempty"`
	ValueCurrency    string     `json:"value_currency"`
	ValueSource      string     `json:"value_source"`
	ValueUpdatedAt   *time.Time `json:"value_updated_at,omitempty"`
	IsSigned         bool       `json:"is_signed"`
	SignedBy         string     `json:"signed_by"`
	LockValue        bool       `json:"lock_value"`
	Folders          []string   `json:"folders"`
	PlayCount        int            `json:"play_count"`
	LastPlayedAt     *time.Time     `json:"last_played_at,omitempty"`
	LastPlayedSide            string         `json:"last_played_side"`
	DiscPlays                 map[string]int `json:"disc_plays,omitempty"`
	DiscogsListingID          *int64         `json:"discogs_listing_id,omitempty"`
	DiscogsListingStatus      string         `json:"discogs_listing_status,omitempty"`
	DiscogsListingPrice       *float64       `json:"discogs_listing_price,omitempty"`
	DiscogsListingURL         string         `json:"discogs_listing_url,omitempty"`
	DiscogsListingAllowOffers bool           `json:"discogs_listing_allow_offers,omitempty"`
	CommunityHave             int            `json:"community_have"`
	CommunityWant             int            `json:"community_want"`
	ShelfLocation             string         `json:"shelf_location"`
	Notes                     string         `json:"notes"`
	ProfitLoss       *float64   `json:"profit_loss,omitempty"`
	ProfitLossPct    *float64   `json:"profit_loss_pct,omitempty"`
	CreatedAt        time.Time  `json:"created_at"`
	UpdatedAt        time.Time  `json:"updated_at"`
}

type PortfolioStats struct {
	Currency           string           `json:"currency"`
	TotalItems         int              `json:"total_items"`
	ValuedItems        int              `json:"valued_items"`
	PricedItems        int              `json:"priced_items"`
	TotalInvested      float64          `json:"total_invested"`
	TotalEstimatedVal  float64          `json:"total_estimated_value"`
	TotalProfitLoss    float64          `json:"total_profit_loss"`
	TotalProfitLossPct float64          `json:"total_profit_loss_pct"`
	ByMediaType        map[string]int   `json:"by_media_type"`
	TopValuable        []CollectionItem `json:"top_valuable"`
	TopGainers         []CollectionItem `json:"top_gainers"`
}

type LookupResult struct {
	Source           string   `json:"source"` // "discogs" or "musicbrainz"
	DiscogsReleaseID *int64   `json:"discogs_release_id,omitempty"`
	DiscogsMasterID  *int64   `json:"discogs_master_id,omitempty"`
	MBID             string   `json:"mbid,omitempty"`
	Title            string   `json:"title"`
	Artist           string   `json:"artist"`
	Year             string   `json:"year"`
	Country          string   `json:"country"`
	Label            string   `json:"label"`
	CatalogNumber    string   `json:"catalog_number"`
	Barcode          string   `json:"barcode"`
	Format           string   `json:"format"`
	PressingText     string   `json:"pressing_text,omitempty"`
	MediaType        string   `json:"media_type"`
	ThumbURL         string   `json:"thumb_url"`
	CoverURL         string   `json:"cover_url"`
	CommunityHave    int      `json:"community_have"`
	CommunityWant    int      `json:"community_want"`
}

type PriceSuggestion struct {
	Condition string  `json:"condition"`
	Currency  string  `json:"currency"`
	Value     float64 `json:"value"`
}

type ReleaseIdentifier struct {
	Type        string `json:"type"`
	Value       string `json:"value"`
	Description string `json:"description,omitempty"`
}

type ReleaseCompany struct {
	Role string `json:"role"`
	Name string `json:"name"`
}

type ReleaseDetail struct {
	Source           string                     `json:"source"`
	DiscogsReleaseID *int64                     `json:"discogs_release_id,omitempty"`
	DiscogsMasterID  *int64                     `json:"discogs_master_id,omitempty"`
	DiscogsURL       string                     `json:"discogs_url"`
	Artist           string                     `json:"artist"`
	Title            string                     `json:"title"`
	ReleaseYear      *int                       `json:"release_year,omitempty"`
	OriginalYear     *int                       `json:"original_year,omitempty"`
	Released         string                     `json:"released,omitempty"`
	Label            string                     `json:"label"`
	CatalogNumber    string                     `json:"catalog_number"`
	MatrixRunout     string                     `json:"matrix_runout"`
	Runouts          []string                   `json:"runouts,omitempty"`
	Identifiers      []ReleaseIdentifier        `json:"identifiers,omitempty"`
	Companies        []ReleaseCompany           `json:"companies,omitempty"`
	Notes            string                     `json:"notes,omitempty"`
	Barcode          string                     `json:"barcode"`
	Country          string                     `json:"country"`
	MediaType        string                     `json:"media_type"`
	DiscCount        int                        `json:"disc_count"`
	VinylSize        string                     `json:"vinyl_size"`
	ReleaseFormat    string                     `json:"release_format"`
	RPM              string                     `json:"rpm"`
	FormatDetails    string                     `json:"format_details"`
	Genres           []string                   `json:"genres"`
	Styles           []string                   `json:"styles"`
	Tracklist        []Track                    `json:"tracklist"`
	CoverURL         string                     `json:"cover_url"`
	ThumbURL         string                     `json:"thumb_url"`
	Images           []string                   `json:"images,omitempty"`
	CommunityHave    int                        `json:"community_have,omitempty"`
	CommunityWant    int                        `json:"community_want,omitempty"`
	PriceSuggestions map[string]PriceSuggestion `json:"price_suggestions,omitempty"`
	LowestPrice      *float64                   `json:"lowest_price,omitempty"`
	NumForSale       int                        `json:"num_for_sale"`
	Currency         string                     `json:"currency"`
}
