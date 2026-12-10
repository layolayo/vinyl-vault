import { Disc3, Download, FileText, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react'
import { api } from '../api'
import { formatBadge, formatMoney, type CollectionItem, type PortfolioStats } from '../types'

export interface RefreshStatus {
  running: boolean
  total: number
  processed: number
  updated: number
  failed: number
  last_item?: string
}

interface Props {
  stats: PortfolioStats | null
  items: CollectionItem[]
  ownerName: string
  discogsConnected: boolean
  refreshStatus: RefreshStatus | null
  onRefreshAll: () => void
  onSelectRecord: (item: CollectionItem) => void
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function PortfolioView({ stats, items, ownerName, discogsConnected, refreshStatus, onRefreshAll, onSelectRecord }: Props) {
  if (!stats) {
    return <div className="empty-state">Loading portfolio analytics…</div>
  }

  function handleInsurancePDF() {
    if (!stats) return
    const win = window.open('', '_blank')
    if (!win) return

    const sorted = [...items].sort((a, b) => (b.estimated_value ?? -1) - (a.estimated_value ?? -1))
    const signedItems = sorted.filter((x) => x.is_signed)
    const signedTotal = signedItems.reduce((acc, x) => acc + (x.estimated_value ?? 0), 0)
    const dateStr = new Date().toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })

    const rowsHtml = sorted
      .map(
        (it, idx) => `
        <tr>
          <td class="num">${idx + 1}</td>
          <td><strong>${escapeHtml(it.artist)}</strong></td>
          <td>${escapeHtml(it.title)}${it.is_signed ? ` <span class="signed">SIGNED${it.signed_by ? `: ${escapeHtml(it.signed_by)}` : ''}</span>` : ''}</td>
          <td>${escapeHtml(formatBadge(it))}</td>
          <td>${it.release_year || '—'}</td>
          <td class="mono">${escapeHtml(it.catalog_number || '—')}</td>
          <td>${escapeHtml([it.media_condition, it.sleeve_condition].filter(Boolean).join('/') || '—')}</td>
          <td class="num">${escapeHtml(formatMoney(it.purchase_price, it.purchase_currency))}</td>
          <td class="num"><strong>${escapeHtml(formatMoney(it.estimated_value, it.value_currency))}</strong></td>
        </tr>`
      )
      .join('')

    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>VinylVault Insurance Valuation Report — ${escapeHtml(ownerName)}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #111827; margin: 24px; font-size: 11px; line-height: 1.4; }
    header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #111827; padding-bottom: 12px; margin-bottom: 18px; }
    h1 { margin: 0; font-size: 20px; letter-spacing: -0.02em; }
    .sub { color: #4b5563; font-size: 12px; margin-top: 2px; }
    .meta { text-align: right; color: #4b5563; font-size: 11px; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 18px; }
    .kpi { border: 1px solid #d1d5db; border-radius: 8px; padding: 10px 12px; background: #f9fafb; }
    .kpi-label { font-size: 9px; text-transform: uppercase; letter-spacing: 0.06em; color: #6b7280; font-weight: 700; }
    .kpi-val { font-size: 17px; font-weight: 800; margin-top: 3px; color: #111827; }
    .kpi-sub { font-size: 10px; color: #6b7280; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border-bottom: 1px solid #e5e7eb; padding: 5px 6px; text-align: left; vertical-align: top; }
    th { background: #f3f4f6; font-size: 9px; text-transform: uppercase; letter-spacing: 0.05em; color: #374151; font-weight: 700; }
    .num { text-align: right; white-space: nowrap; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; }
    .signed { display: inline-block; background: #fef3c7; border: 1px solid #f59e0b; color: #92400e; font-size: 8.5px; font-weight: 700; padding: 0 4px; border-radius: 4px; margin-left: 4px; }
    .note { margin-top: 14px; font-size: 10px; color: #6b7280; }
    .no-print { margin-bottom: 14px; }
    .print-btn { background: #111827; color: #fff; border: none; padding: 8px 14px; border-radius: 6px; font-weight: 600; cursor: pointer; font-size: 12px; }
    @media print {
      .no-print { display: none; }
      body { margin: 10mm; }
      tr { page-break-inside: avoid; }
    }
  </style>
</head>
<body>
  <div class="no-print">
    <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
  </div>
  <header>
    <div>
      <h1>VinylVault — Insurance &amp; Valuation Schedule</h1>
      <div class="sub">Collection Owner: <strong>${escapeHtml(ownerName)}</strong></div>
    </div>
    <div class="meta">
      <div>Generated: ${escapeHtml(dateStr)}</div>
      <div>Currency: ${escapeHtml(stats.currency)}</div>
    </div>
  </header>

  <div class="kpis">
    <div class="kpi">
      <div class="kpi-label">Total Items</div>
      <div class="kpi-val">${stats.total_items}</div>
      <div class="kpi-sub">Vinyl: ${stats.by_media_type.vinyl || 0} · CD: ${stats.by_media_type.cd || 0}</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Est. Replacement Value</div>
      <div class="kpi-val">${escapeHtml(formatMoney(stats.total_estimated_value, stats.currency))}</div>
      <div class="kpi-sub">${stats.valued_items} of ${stats.total_items} valued</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Total Invested</div>
      <div class="kpi-val">${escapeHtml(formatMoney(stats.total_invested, stats.currency))}</div>
      <div class="kpi-sub">${stats.priced_items} with purchase price</div>
    </div>
    <div class="kpi">
      <div class="kpi-label">Signed / Autographed</div>
      <div class="kpi-val">${signedItems.length}</div>
      <div class="kpi-sub">Est. ${escapeHtml(formatMoney(signedTotal, stats.currency))}</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th class="num">#</th>
        <th>Artist</th>
        <th>Title</th>
        <th>Format</th>
        <th>Year</th>
        <th>Catalog #</th>
        <th>Grade</th>
        <th class="num">Paid</th>
        <th class="num">Est. Value</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>

  <div class="note">
    Valuations are based on Discogs Marketplace condition-graded suggestions and owner-locked custom appraisals where noted. Sorted by estimated replacement value (highest first).
  </div>
</body>
</html>`

    win.document.open()
    win.document.write(html)
    win.document.close()
    setTimeout(() => win.print(), 250)
  }

  const plPos = stats.total_profit_loss >= 0

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ fontSize: '1.35rem', fontWeight: 700, marginBottom: 4 }}>Portfolio &amp; Profit / Loss</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>
            Tracking {stats.total_items} items ({stats.priced_items} with purchase price, {stats.valued_items} with valuation)
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {discogsConnected && (
            <button
              className="btn btn-primary btn-sm"
              disabled={Boolean(refreshStatus?.running)}
              onClick={onRefreshAll}
            >
              <RefreshCw size={15} />
              {refreshStatus?.running
                ? `Syncing ${refreshStatus.processed} / ${refreshStatus.total}…`
                : 'Sync Prices & Tracklists'}
            </button>
          )}
          <button
            className="btn btn-secondary btn-sm"
            onClick={handleInsurancePDF}
            title="Open printable Insurance & Valuation PDF report"
          >
            <FileText size={15} /> Insurance PDF
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => api.exportCollection('csv').catch(() => {})}
            title="Download CSV spreadsheet for insurance or Excel"
          >
            <Download size={15} /> Export CSV
          </button>
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => api.exportCollection('json').catch(() => {})}
            title="Download full JSON backup including tracklists"
          >
            <Download size={15} /> JSON Backup
          </button>
        </div>
      </div>

      {refreshStatus?.running && (
        <div className="card" style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.84rem' }}>
            <span>
              Updating valuations from Discogs… ({refreshStatus.processed} / {refreshStatus.total})
            </span>
            <span style={{ color: 'var(--accent)', fontWeight: 600 }}>
              {refreshStatus.updated} updated
            </span>
          </div>
          <div style={{ height: 6, background: 'var(--bg-input)', borderRadius: 999, overflow: 'hidden' }}>
            <div
              style={{
                height: '100%',
                width: `${refreshStatus.total > 0 ? Math.round((refreshStatus.processed / refreshStatus.total) * 100) : 0}%`,
                background: 'linear-gradient(90deg, #f59e0b, #ea580c)',
                transition: 'width 0.3s ease',
              }}
            />
          </div>
          {refreshStatus.last_item && (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
              Latest: {refreshStatus.last_item}
            </div>
          )}
        </div>
      )}

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-label">Total Spent</div>
          <div className="stat-value">{formatMoney(stats.total_invested, stats.currency)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Est. Market Value</div>
          <div className="stat-value" style={{ color: 'var(--accent)' }}>
            {formatMoney(stats.total_estimated_value, stats.currency)}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Net Profit / Loss</div>
          <div
            className="stat-value"
            style={{ color: plPos ? 'var(--green)' : '#f87171', display: 'flex', alignItems: 'center', gap: 6 }}
          >
            {plPos ? <TrendingUp size={20} /> : <TrendingDown size={20} />}
            {plPos ? '+' : ''}
            {formatMoney(stats.total_profit_loss, stats.currency)}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Return %</div>
          <div className="stat-value" style={{ color: plPos ? 'var(--green)' : '#f87171' }}>
            {plPos ? '+' : ''}
            {stats.total_profit_loss_pct.toFixed(1)}%
          </div>
        </div>
      </div>

      <div className="card">
        <h3 style={{ fontSize: '0.96rem', fontWeight: 700, marginBottom: 12 }}>By Media Format</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10 }}>
          {[
            { key: 'vinyl', label: 'Vinyl' },
            { key: 'cd', label: 'CDs' },
            { key: 'cassette', label: 'Tapes' },
            { key: 'other', label: 'Other' },
          ].map((m) => (
            <div
              key={m.key}
              style={{
                background: 'var(--bg-input)',
                border: '1px solid var(--border)',
                borderRadius: 10,
                padding: 12,
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: '1.3rem', fontWeight: 700 }}>{stats.by_media_type[m.key] || 0}</div>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{m.label}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="form-grid form-grid-2">
        <div className="card">
          <h3 style={{ fontSize: '0.96rem', fontWeight: 700, marginBottom: 12 }}>Most Valuable</h3>
          {stats.top_valuable.length === 0 ? (
            <p style={{ color: 'var(--text-dim)', fontSize: '0.86rem' }}>No valued items yet.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {stats.top_valuable.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  className="record-row"
                  style={{ background: 'var(--bg-input)' }}
                  onClick={() => onSelectRecord(it)}
                >
                  <div className="record-row-thumb" style={{ width: 42, height: 42 }}>
                    {it.thumb_url || it.cover_url ? (
                      <img src={it.thumb_url || it.cover_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <Disc3 size={20} color="#6b7280" />
                    )}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="record-title">{it.title}</div>
                    <div className="record-artist">{it.artist}</div>
                  </div>
                  <div style={{ fontWeight: 700, color: 'var(--accent)' }}>
                    {formatMoney(it.estimated_value, it.value_currency)}
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="card">
          <h3 style={{ fontSize: '0.96rem', fontWeight: 700, marginBottom: 12 }}>Top Gainers</h3>
          {stats.top_gainers.length === 0 ? (
            <p style={{ color: 'var(--text-dim)', fontSize: '0.86rem' }}>
              Add both purchase price and valuation to see P&amp;L leaders.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {stats.top_gainers.map((it) => {
                const pos = (it.profit_loss ?? 0) >= 0
                return (
                  <button
                    key={it.id}
                    type="button"
                    className="record-row"
                    style={{ background: 'var(--bg-input)' }}
                    onClick={() => onSelectRecord(it)}
                  >
                    <div className="record-row-thumb" style={{ width: 42, height: 42 }}>
                      {it.thumb_url || it.cover_url ? (
                        <img src={it.thumb_url || it.cover_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : (
                        <Disc3 size={20} color="#6b7280" />
                      )}
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="record-title">{it.title}</div>
                      <div className="record-artist">{it.artist}</div>
                    </div>
                    <span className={`pl-badge ${pos ? 'pl-pos' : 'pl-neg'}`}>
                      {pos ? '+' : ''}
                      {formatMoney(it.profit_loss, it.value_currency)}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
