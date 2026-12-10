# VinylVault

A self-hostable, mobile-first PWA & web app for cataloging physical music collections (**Vinyl, CDs, Cassettes & Box Sets**) with **Discogs two-way sync**, Marketplace valuation & profit/loss tracking, **Crate Dig Mode**, **Wantlist**, **Signed Sleeve & Signature Photo** management, **Circles**, **For Sale Showcase**, **Vault Quiz**, and **Insurance Valuation PDF** export.

## Screenshots

| Collection Grid & Demand Tiers | Record Detail, Valuation & Marketplace |
|---|---|
| ![Collection Grid](docs/screenshots/collection.png) | ![Record Detail](docs/screenshots/record-detail.png) |

| Portfolio & Profit / Loss | Public For Sale Showcase |
|---|---|
| ![Portfolio & P/L](docs/screenshots/portfolio.png) | ![For Sale Showcase](docs/screenshots/for-sale.png) |

## Highlights

- **Discogs Integration:** Barcode, catalog #, matrix/runout, and compound searches (`artist: no-man; love you to bits`), two-way collection import/push, live condition-based valuations, Discogs Demand tiers (`Grail` / `Sought` / `Steady` / `Common`), and direct **List on Discogs Marketplace** (`Draft` or `For Sale` with `Allow Offers`).
- **Crate Dig Mode:** Record-fair & shop companion with live camera barcode scanner, instant vault/wantlist duplicate check, Want/Have demand badges, and runout/pressing inspection.
- **Photos & Signed Copies:** In-app mobile/desktop camera capture, crop/rotate (`Full` / `1:1` / `4:3` / `3:4`), signature photo tagging, and a central Photo Manager.
- **Independent Public Sharing:** Separate toggles for a **Visitor QR Collection** (`/share/<slug>`, zero pricing/private data) and a **For Sale Showcase** (`/for-sale/<slug>`, showing your actual sleeve & signature photos alongside asking prices and Discogs links).
- **Multi-Disc & Box Sets:** Collapsible album sections, per-album **Log Spin** tracking, and smart **Grouped / Split** grid mode.
- **Portfolio & Vault Quiz:** Profit/Loss breakdown, CSV/JSON backup, printable **Insurance Valuation PDF**, and a built-in trivia quiz generated from your own collection.

## Architecture

- **Backend:** Go (`net/http`, `pgx/v5`, built-in per-IP rate limiting) serving both `/api/*` and the React PWA.
- **Frontend:** React + TypeScript + Vite PWA.
- **Database:** PostgreSQL.

## Quick Start (Docker Compose)

```bash
git clone https://github.com/layolayo/vinyl-vault.git
cd vinyl-vault
cp .env.example .env
```

Edit `.env` and set strong random values for `JWT_SECRET`, `ENCRYPTION_KEY`, and `POSTGRES_PASSWORD` (e.g. `openssl rand -hex 32`), plus `ADMIN_EMAIL` for your first admin account.

Then start VinylVault + PostgreSQL:

```bash
docker compose up -d --build
```

Open `http://localhost:8092` and create your account.

## Connecting Discogs

Each user can connect Discogs in **Account & Discogs** using either:
- A **Discogs Personal Access Token** (fastest for single-user self-hosting), or
- **Discogs OAuth** (recommended for multi-user instances):
  1. Create a free app at <https://www.discogs.com/settings/developers> with callback URL `https://your-domain/api/discogs/callback`.
  2. Add `DISCOGS_CONSUMER_KEY`, `DISCOGS_CONSUMER_SECRET`, and `APP_BASE_URL` to `.env` and restart.

## Local Development

```bash
# Backend (requires PostgreSQL running & .env configured)
cd backend && go run .

# Frontend dev server (proxies /api to backend)
cd frontend && npm install && npm run dev
```

## Reverse Proxy (HTTPS)

See [`scripts/Caddyfile.snippet`](scripts/Caddyfile.snippet) for a ready-to-use Caddy HTTPS config with automatic rotating access logs and scanner blocking.

## Contributing & Hosting

Contributions, issues, and PRs are welcome! VinylVault is free to self-host forever, with optional low-cost managed hosting planned for collectors who want a zero-setup experience.

## License

VinylVault is licensed under the **GNU Affero General Public License v3.0 (AGPLv3)** — see [`LICENSE`](LICENSE) for full terms. You are free to self-host, modify, and contribute; any hosted derivative must also be shared under AGPLv3.
