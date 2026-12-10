import { type ReactNode, useState } from 'react'
import { Disc3, ExternalLink } from 'lucide-react'
import { formatMoney, type Currency, type ReleaseDetail } from '../types'

interface Props {
  detail: ReleaseDetail
  defaultCurrency: Currency
  highlightCondition?: string
  statusSlot?: ReactNode
  extraOverviewSlot?: ReactNode
  onSearchArtist?: (artist: string) => void
  onSearchLabel?: (label: string) => void
  scrollablePane?: boolean
}

export function ReleaseInspector({
  detail,
  defaultCurrency,
  highlightCondition,
  statusSlot,
  extraOverviewSlot,
  onSearchArtist,
  onSearchLabel,
  scrollablePane = false,
}: Props) {
  const [tab, setTab] = useState<'overview' | 'verify' | 'photos' | 'tracks'>('overview')
  const [zoomImage, setZoomImage] = useState<string | null>(null)

  const priceGrades = ['M', 'NM', 'VG+', 'VG', 'G+'] as const
  const runoutIds = (detail.identifiers || []).filter((id) => {
    const t = id.type.toLowerCase()
    return t.includes('matrix') || t.includes('runout')
  })
  const fallbackRunouts =
    runoutIds.length > 0
      ? runoutIds
      : (detail.runouts || []).map((v) => ({ type: 'Matrix / Runout', value: v, description: '' }))
  const otherIds = (detail.identifiers || []).filter((id) => {
    const t = id.type.toLowerCase()
    return !t.includes('matrix') && !t.includes('runout')
  })
  const images =
    detail.images && detail.images.length > 0
      ? detail.images
      : detail.cover_url
        ? [detail.cover_url]
        : []
  const verifyCount = fallbackRunouts.length + otherIds.length + (detail.notes ? 1 : 0)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, flex: scrollablePane ? 1 : undefined, minHeight: 0 }}>
      {/* Compact Pinned Hero */}
      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flexShrink: 0 }}>
        <button
          type="button"
          onClick={() => {
            if (detail.cover_url || detail.thumb_url) setZoomImage(detail.cover_url || detail.thumb_url)
          }}
          title={detail.cover_url || detail.thumb_url ? 'Tap to enlarge cover' : undefined}
          style={{
            width: 80,
            height: 80,
            borderRadius: 10,
            overflow: 'hidden',
            background: '#0f1015',
            border: '1px solid var(--border)',
            flexShrink: 0,
            display: 'grid',
            placeItems: 'center',
            padding: 0,
            cursor: detail.cover_url || detail.thumb_url ? 'zoom-in' : 'default',
          }}
        >
          {detail.cover_url || detail.thumb_url ? (
            <img src={detail.cover_url || detail.thumb_url} alt={detail.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : (
            <Disc3 size={30} color="#4b5563" />
          )}
        </button>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: '1.05rem', lineHeight: 1.2 }}>{detail.title}</div>
          <div>
            {onSearchArtist ? (
              <button
                type="button"
                className="filter-link"
                title={`Search Discogs by artist: ${detail.artist}`}
                onClick={() => onSearchArtist(detail.artist)}
                style={{ color: 'var(--accent)', fontWeight: 600, fontSize: '0.9rem', marginTop: 2, padding: 0, textAlign: 'left' }}
              >
                {detail.artist}
              </button>
            ) : (
              <div style={{ color: 'var(--accent)', fontWeight: 600, fontSize: '0.9rem', marginTop: 2 }}>{detail.artist}</div>
            )}
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 3, display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
            {(() => {
              const segs: Array<{ key: string; node: ReactNode }> = []
              if (detail.released || detail.release_year) segs.push({ key: 'y', node: detail.released || String(detail.release_year) })
              if (detail.country) segs.push({ key: 'c', node: detail.country })
              if (detail.label) {
                segs.push({
                  key: 'l',
                  node: onSearchLabel ? (
                    <button
                      type="button"
                      className="filter-link"
                      title={`Search Discogs by label: ${detail.label}`}
                      onClick={() => onSearchLabel(detail.label)}
                      style={{ color: 'var(--text)', fontWeight: 500, fontSize: 'inherit', padding: 0 }}
                    >
                      {detail.label}
                    </button>
                  ) : (
                    detail.label
                  ),
                })
              }
              if (detail.catalog_number) segs.push({ key: 'cat', node: detail.catalog_number })
              return segs.map((s, idx) => (
                <span key={s.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {idx > 0 && <span style={{ opacity: 0.6 }}>·</span>}
                  {s.node}
                </span>
              ))
            })()}
          </div>
          {detail.format_details && (
            <div style={{ fontSize: '0.74rem', color: 'var(--text-dim)', marginTop: 2 }}>{detail.format_details}</div>
          )}
        </div>

        {detail.discogs_url && (
          <a
            href={detail.discogs_url}
            target="_blank"
            rel="noreferrer"
            className="btn btn-secondary btn-sm"
            style={{ color: 'var(--accent)', borderColor: 'rgba(245, 158, 11, 0.45)', padding: '5px 9px', flexShrink: 0 }}
            title="Open on Discogs"
          >
            Discogs <ExternalLink size={12} />
          </a>
        )}
      </div>

      {/* 4 Unified Verification Tabs */}
      <div className="tabs" style={{ flexShrink: 0 }}>
        <button type="button" className={`tab-btn ${tab === 'overview' ? 'active' : ''}`} onClick={() => setTab('overview')}>
          Overview
        </button>
        <button type="button" className={`tab-btn ${tab === 'verify' ? 'active' : ''}`} onClick={() => setTab('verify')}>
          Runouts &amp; IDs
          {verifyCount > 0 && <span style={{ opacity: 0.75, fontSize: '0.8em' }}>({verifyCount})</span>}
        </button>
        <button type="button" className={`tab-btn ${tab === 'photos' ? 'active' : ''}`} onClick={() => setTab('photos')}>
          Photos
          {images.length > 0 && <span style={{ opacity: 0.75, fontSize: '0.8em' }}>({images.length})</span>}
        </button>
        <button type="button" className={`tab-btn ${tab === 'tracks' ? 'active' : ''}`} onClick={() => setTab('tracks')}>
          Tracks
          {(detail.tracklist?.length || 0) > 0 && (
            <span style={{ opacity: 0.75, fontSize: '0.8em' }}>({detail.tracklist.length})</span>
          )}
        </button>
      </div>

      <div className={scrollablePane ? 'detail-tab-pane' : undefined} style={!scrollablePane ? { display: 'flex', flexDirection: 'column', gap: 12 } : undefined}>
        {tab === 'overview' && (
          <>
            {statusSlot}

            {/* 5-Grade Discogs Price Guide */}
            <div className="card" style={{ background: 'var(--bg-input)', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <span style={{ fontSize: '0.76rem', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700, color: 'var(--accent)' }}>
                  Discogs Price Guide
                </span>
                <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                  {detail.num_for_sale > 0
                    ? `${detail.num_for_sale} for sale${detail.lowest_price ? ` from ${formatMoney(detail.lowest_price, detail.currency || defaultCurrency)}` : ''}`
                    : 'None currently for sale'}
                </span>
              </div>
              {detail.price_suggestions && Object.keys(detail.price_suggestions).length > 0 ? (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6, textAlign: 'center' }}>
                  {priceGrades.map((g) => {
                    const s = detail.price_suggestions?.[g]
                    const isActive = highlightCondition ? highlightCondition === g : g === 'VG+'
                    return (
                      <div
                        key={g}
                        style={{
                          background: 'var(--bg-card)',
                          border: isActive ? '1px solid var(--accent)' : '1px solid var(--border)',
                          borderRadius: 8,
                          padding: '8px 4px',
                        }}
                      >
                        <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)', fontWeight: 700 }}>{g}</div>
                        <div style={{ fontSize: '0.9rem', fontWeight: 800, color: isActive ? 'var(--accent)' : 'var(--text)', marginTop: 2 }}>
                          {s ? formatMoney(s.value, s.currency) : '—'}
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                  {detail.lowest_price
                    ? `Lowest on Discogs Marketplace: ${formatMoney(detail.lowest_price, detail.currency || defaultCurrency)}`
                    : 'No Discogs price suggestions available for this pressing.'}
                </div>
              )}
              {((detail.community_have || 0) > 0 || (detail.community_want || 0) > 0) && (
                <div style={{ fontSize: '0.76rem', color: 'var(--text-dim)', display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                  <span>
                    Community: <strong>{(detail.community_have || 0).toLocaleString()}</strong> have ·{' '}
                    <strong>{(detail.community_want || 0).toLocaleString()}</strong> want
                  </span>
                  {(detail.community_have || 0) > 0 && (
                    <span style={{ color: 'var(--accent)', fontWeight: 700 }}>
                      {((detail.community_want || 0) / (detail.community_have || 1)).toFixed(1)}× demand
                    </span>
                  )}
                </div>
              )}
            </div>

            {extraOverviewSlot}

            {/* Quick Pressing Highlights (Barcode + Pressing Plant / Printer + Notes preview) */}
            {(detail.barcode || (detail.companies && detail.companies.length > 0) || detail.notes) && (
              <div className="card" style={{ background: 'var(--bg-input)', display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.82rem' }}>
                {detail.barcode && (
                  <div>
                    <strong style={{ color: 'var(--text-muted)' }}>Barcode:</strong>{' '}
                    <span style={{ fontFamily: 'monospace' }}>{detail.barcode}</span>
                  </div>
                )}
                {(detail.companies || [])
                  .filter((c) => /pressed|printed|lacquer|mastered|manufactured/i.test(c.role))
                  .slice(0, 4)
                  .map((c, idx) => (
                    <div key={idx}>
                      <strong style={{ color: 'var(--text-muted)' }}>{c.role}:</strong> {c.name}
                    </div>
                  ))}
                {detail.notes && (
                  <div style={{ marginTop: 4, paddingTop: 6, borderTop: '1px solid var(--border)', color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                    {detail.notes.length > 180 ? `${detail.notes.slice(0, 180)}… ` : detail.notes}
                    {detail.notes.length > 180 && (
                      <button
                        type="button"
                        onClick={() => setTab('verify')}
                        style={{ color: 'var(--accent)', fontWeight: 700, fontSize: '0.78rem', padding: 0, cursor: 'pointer' }}
                      >
                        Read full pressing notes →
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {tab === 'verify' && (
          <>
            <div className="runout-panel">
              <div className="runout-title">Matrix / Runout Etchings ({fallbackRunouts.length})</div>
              {fallbackRunouts.length > 0 ? (
                <div className="runout-list">
                  {fallbackRunouts.map((ro, i) => (
                    <div key={i} className="runout-row">
                      {ro.description && <div className="runout-desc">{ro.description}</div>}
                      <div className="runout-code">{ro.value}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)' }}>
                  No matrix / runout codes listed on Discogs for this pressing.
                </div>
              )}
            </div>

            {otherIds.length > 0 && (
              <div className="card" style={{ background: 'var(--bg-input)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ fontSize: '0.76rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#7dd3fc' }}>
                  Identifiers &amp; Codes ({otherIds.length})
                </div>
                {otherIds.map((id, i) => (
                  <div key={i} style={{ fontSize: '0.84rem', padding: '4px 0', borderBottom: i < otherIds.length - 1 ? '1px solid var(--border)' : 'none' }}>
                    <strong style={{ color: 'var(--text-muted)' }}>
                      {id.type}{id.description ? ` (${id.description})` : ''}:
                    </strong>{' '}
                    <span style={{ fontFamily: 'monospace', color: 'var(--text)', fontWeight: 600 }}>{id.value}</span>
                  </div>
                ))}
              </div>
            )}

            {detail.notes && (
              <div className="notes-panel">
                <div className="notes-panel-title">Discogs Pressing Notes</div>
                <div className="notes-panel-body">{detail.notes}</div>
              </div>
            )}

            {detail.companies && detail.companies.length > 0 && (
              <div className="card" style={{ background: 'var(--bg-input)', display: 'flex', flexDirection: 'column', gap: 5 }}>
                <div style={{ fontSize: '0.76rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#6ee7b7' }}>
                  Pressing Plant, Printer &amp; Credits
                </div>
                {detail.companies.map((c, i) => (
                  <div key={i} style={{ fontSize: '0.82rem' }}>
                    <strong style={{ color: 'var(--text-muted)' }}>{c.role}:</strong> {c.name}
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {tab === 'photos' && (
          images.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                Tap any Discogs sleeve or label photo to inspect full-screen next to your copy.
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(135px, 1fr))', gap: 8 }}>
                {images.map((src, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setZoomImage(src)}
                    style={{
                      aspectRatio: '1 / 1',
                      borderRadius: 10,
                      overflow: 'hidden',
                      border: '1px solid var(--border)',
                      background: '#000',
                      padding: 0,
                      cursor: 'zoom-in',
                    }}
                  >
                    <img src={src} alt={`Release photo ${i + 1}`} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text-dim)', fontSize: '0.86rem' }}>
              No Discogs photos available for this pressing.
            </div>
          )
        )}

        {tab === 'tracks' && (
          detail.tracklist && detail.tracklist.length > 0 ? (
            <div className="tracklist">
              {detail.tracklist.map((tr, i) => {
                const sec = tr.section?.trim() || ''
                const prevSec = i > 0 ? detail.tracklist[i - 1].section?.trim() || '' : ''
                const showHeader = Boolean(sec && sec !== prevSec)
                return (
                  <div key={i}>
                    {showHeader && (
                      <div
                        style={{
                          padding: '7px 12px',
                          background: 'rgba(245, 158, 11, 0.1)',
                          borderTop: i > 0 ? '1px solid var(--border-strong)' : 'none',
                          borderBottom: '1px solid var(--border)',
                          fontSize: '0.78rem',
                          fontWeight: 800,
                          color: 'var(--accent)',
                        }}
                      >
                        {sec}
                      </div>
                    )}
                    <div className="track-item">
                      <span className="track-pos">{tr.position || i + 1}</span>
                      <span>{tr.title}</span>
                      {tr.duration && <span className="track-dur">{tr.duration}</span>}
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text-dim)', fontSize: '0.86rem' }}>
              No tracklist listed on Discogs.
            </div>
          )
        )}
      </div>

      {zoomImage && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 95, alignItems: 'center', padding: 16 }}
          onClick={(e) => {
            e.stopPropagation()
            setZoomImage(null)
          }}
        >
          <div
            style={{
              maxWidth: 720,
              width: '100%',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              borderRadius: 16,
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={zoomImage}
              alt="Release photo"
              style={{ width: '100%', maxHeight: '78dvh', objectFit: 'contain', background: '#000' }}
            />
            <div style={{ padding: '10px 16px', display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setZoomImage(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
