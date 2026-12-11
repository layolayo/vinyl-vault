package main

import (
	"context"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

func InitDB(ctx context.Context, databaseURL string) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(databaseURL)
	if err != nil {
		return nil, fmt.Errorf("parse database url: %w", err)
	}
	cfg.MaxConns = 15
	cfg.MinConns = 2
	cfg.MaxConnLifetime = 30 * time.Minute

	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, fmt.Errorf("connect database: %w", err)
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("ping database: %w", err)
	}

	if err := MigrateDB(ctx, pool); err != nil {
		pool.Close()
		return nil, fmt.Errorf("migrate database: %w", err)
	}
	return pool, nil
}

func MigrateDB(ctx context.Context, pool *pgxpool.Pool) error {
	schema := `
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
	id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
	email TEXT UNIQUE NOT NULL,
	username TEXT NOT NULL,
	password_hash TEXT NOT NULL,
	currency TEXT NOT NULL DEFAULT 'GBP',
	discogs_username TEXT DEFAULT '',
	discogs_oauth_token_enc TEXT DEFAULT '',
	discogs_oauth_secret_enc TEXT DEFAULT '',
	discogs_personal_token_enc TEXT DEFAULT '',
	discogs_connected_at TIMESTAMPTZ,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS discogs_oauth_states (
	request_token TEXT PRIMARY KEY,
	request_secret_enc TEXT NOT NULL,
	user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	return_to TEXT DEFAULT '',
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS collection_items (
	id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
	user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	media_type TEXT NOT NULL DEFAULT 'vinyl',
	artist TEXT NOT NULL,
	title TEXT NOT NULL,
	release_year INT,
	label TEXT DEFAULT '',
	catalog_number TEXT DEFAULT '',
	matrix_runout TEXT DEFAULT '',
	barcode TEXT DEFAULT '',
	country TEXT DEFAULT '',
	format_details TEXT DEFAULT '',
	genres JSONB NOT NULL DEFAULT '[]'::jsonb,
	styles JSONB NOT NULL DEFAULT '[]'::jsonb,
	tracklist JSONB NOT NULL DEFAULT '[]'::jsonb,
	cover_url TEXT DEFAULT '',
	thumb_url TEXT DEFAULT '',
	discogs_release_id BIGINT,
	discogs_master_id BIGINT,
	discogs_url TEXT DEFAULT '',
	media_condition TEXT NOT NULL DEFAULT 'VG+',
	sleeve_condition TEXT NOT NULL DEFAULT 'VG+',
	purchase_price NUMERIC(12,2),
	purchase_currency TEXT NOT NULL DEFAULT 'GBP',
	purchase_date DATE,
	purchase_source TEXT DEFAULT '',
	estimated_value NUMERIC(12,2),
	value_low NUMERIC(12,2),
	value_median NUMERIC(12,2),
	value_high NUMERIC(12,2),
	value_currency TEXT NOT NULL DEFAULT 'GBP',
	value_source TEXT DEFAULT '',
	value_updated_at TIMESTAMPTZ,
	notes TEXT DEFAULT '',
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_collection_user_created ON collection_items(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_collection_user_media ON collection_items(user_id, media_type);
CREATE INDEX IF NOT EXISTS idx_collection_user_barcode ON collection_items(user_id, barcode);
CREATE INDEX IF NOT EXISTS idx_collection_user_catno ON collection_items(user_id, catalog_number);
CREATE INDEX IF NOT EXISTS idx_collection_user_discogs ON collection_items(user_id, discogs_release_id);

ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS is_signed BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS signed_by TEXT NOT NULL DEFAULT '';
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS lock_value BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS disc_count INT NOT NULL DEFAULT 1;
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS vinyl_size TEXT NOT NULL DEFAULT '';
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS release_format TEXT NOT NULL DEFAULT '';
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS rpm TEXT NOT NULL DEFAULT '';

-- One-time backfill for existing rows that only have format_details populated
UPDATE collection_items
SET
	disc_count = CASE
		WHEN format_details ~ '^[0-9]+x' THEN GREATEST(1, CAST((regexp_match(format_details, '^([0-9]+)x'))[1] AS INT))
		ELSE disc_count
	END,
	release_format = CASE
		WHEN format_details ILIKE '%Box Set%' THEN 'Box Set'
		WHEN format_details ~* '\mLP\M' THEN 'LP'
		WHEN format_details ~* '\mEP\M' THEN 'EP'
		WHEN format_details ILIKE '%Single%' THEN 'Single'
		WHEN format_details ILIKE '%Album%' THEN 'Album'
		ELSE ''
	END,
	vinyl_size = CASE
		WHEN media_type <> 'vinyl' THEN ''
		WHEN format_details LIKE '%7"%' THEN '7"'
		WHEN format_details LIKE '%10"%' THEN '10"'
		WHEN format_details LIKE '%12"%' THEN '12"'
		WHEN format_details ~* '\mLP\M' THEN '12"'
		ELSE ''
	END,
	rpm = CASE
		WHEN media_type <> 'vinyl' THEN ''
		WHEN format_details LIKE '%45 RPM%' THEN '45'
		WHEN format_details LIKE '%78 RPM%' THEN '78'
		WHEN format_details LIKE '%33%' THEN '33'
		ELSE ''
	END
WHERE release_format = '' AND vinyl_size = '' AND format_details <> '';

UPDATE collection_items
SET rpm = '33'
WHERE media_type = 'vinyl' AND release_format = 'LP' AND rpm = '';

UPDATE collection_items
SET rpm = '45'
WHERE media_type = 'vinyl' AND vinyl_size = '7"' AND rpm = '';

CREATE TABLE IF NOT EXISTS item_photos (
	id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
	item_id UUID NOT NULL REFERENCES collection_items(id) ON DELETE CASCADE,
	user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	filename TEXT NOT NULL,
	caption TEXT NOT NULL DEFAULT '',
	is_signature BOOLEAN NOT NULL DEFAULT FALSE,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE item_photos ADD COLUMN IF NOT EXISTS is_signature BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_item_photos_item ON item_photos(item_id, created_at ASC);

ALTER TABLE users ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE users ADD COLUMN IF NOT EXISTS public_share_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS public_for_sale_enabled BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS public_share_slug TEXT UNIQUE;

UPDATE collection_items
SET artist = TRIM(REGEXP_REPLACE(artist, '\s+\([0-9]+\)', '', 'g'))
WHERE artist ~ '\s+\([0-9]+\)';

UPDATE collection_items
SET label = TRIM(REGEXP_REPLACE(label, '\s+\([0-9]+\)', '', 'g'))
WHERE label ~ '\s+\([0-9]+\)';

ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS custom_folders JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS custom_locations JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS default_folder TEXT NOT NULL DEFAULT '';
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS folders JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS artist_sort TEXT NOT NULL DEFAULT '';
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS play_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS last_played_at TIMESTAMPTZ;
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS last_played_side TEXT NOT NULL DEFAULT '';
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS disc_plays JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS discogs_listing_id BIGINT;
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS discogs_listing_status TEXT NOT NULL DEFAULT '';
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS discogs_listing_price NUMERIC(12,2);
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS discogs_listing_url TEXT NOT NULL DEFAULT '';
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS discogs_listing_allow_offers BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS community_have INT NOT NULL DEFAULT 0;
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS community_want INT NOT NULL DEFAULT 0;
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS original_year INT;
ALTER TABLE collection_items ADD COLUMN IF NOT EXISTS shelf_location TEXT NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS email_tokens (
	token_hash TEXT PRIMARY KEY,
	user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	purpose TEXT NOT NULL,
	target_email TEXT NOT NULL DEFAULT '',
	expires_at TIMESTAMPTZ NOT NULL,
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_tokens_user_purpose ON email_tokens(user_id, purpose);

CREATE TABLE IF NOT EXISTS wantlist_items (
	id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
	user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	media_type TEXT NOT NULL DEFAULT 'vinyl',
	artist TEXT NOT NULL,
	title TEXT NOT NULL,
	release_year INT,
	label TEXT NOT NULL DEFAULT '',
	catalog_number TEXT NOT NULL DEFAULT '',
	country TEXT NOT NULL DEFAULT '',
	format_details TEXT NOT NULL DEFAULT '',
	cover_url TEXT NOT NULL DEFAULT '',
	thumb_url TEXT NOT NULL DEFAULT '',
	discogs_release_id BIGINT,
	discogs_master_id BIGINT,
	discogs_url TEXT NOT NULL DEFAULT '',
	target_price NUMERIC(10,2),
	estimated_value NUMERIC(10,2),
	value_currency TEXT NOT NULL DEFAULT 'GBP',
	priority TEXT NOT NULL DEFAULT 'normal',
	folders JSONB NOT NULL DEFAULT '[]'::jsonb,
	notes TEXT NOT NULL DEFAULT '',
	created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
	updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_wantlist_user ON wantlist_items(user_id, created_at DESC);
`
	if _, err := pool.Exec(ctx, schema); err != nil {
		return err
	}
	if adminEmail := strings.ToLower(strings.TrimSpace(os.Getenv("ADMIN_EMAIL"))); adminEmail != "" {
		_, _ = pool.Exec(ctx, `UPDATE users SET is_admin = TRUE WHERE LOWER(email) = $1`, adminEmail)
	}
	return nil
}
