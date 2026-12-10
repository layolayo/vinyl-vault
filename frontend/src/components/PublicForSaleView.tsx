import { useEffect, useMemo, useState } from 'react'
import {
  Camera,
  Check,
  Copy,
  Disc3,
  ExternalLink,
  PenTool,
  Search,
  ShoppingBag,
  Tag,
  X,
} from 'lucide-react'
import { api, getApiBase } from '../api'
import {
  CONDITION_LABELS,
  formatBadge,
  formatMoney,
  vinylRpmInfo,
  type PublicForSaleItem,
} from '../types'

interface Props {
  slug: string
  initialItemId?: string | null
}

function photoUrl(url: string): string {
  const base = getApiBase()
  return `${base}${url}`
}

export function PublicForSaleView({ slug, initialItemId }: Props) {
  const [ownerName, setOwnerName] = useState('')
  const [collectionEnabled, setCollectionEnabled] = useState(false)
  const [items, setItems] = useState<PublicForSaleItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [searchQ, setSearchQ] = useState('')
  const [mediaFilter, setMediaFilter] = useState<'all' | 'vinyl' | 'cd' | 'cassette' | 'signed'>('all')
  const [sortBy, setSortBy] = useState<'default' | 'price_asc' | 'price_desc' | 'year_asc'>('default')

  const [selected, setSelected] = useState<PublicForSaleItem | null>(null)
  const [activePhotoIdx, setActivePhotoIdx] = useState(0)
  const [zoomSrc, setZoomSrc] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    setLoading(true)
    setError('')
    api
      .publicForSale(slug)
      .then((res) => {
        setOwnerName(res.owner_name)
        setCollectionEnabled(Boolean(res.collection_enabled))
        setItems(res.items || [])
        if (initialItemId) {
          const match = (res.items || []).find((it) => it.id === initialItemId)
          if (match) {
            setSelected(match)
            setActivePhotoIdx(0)
          }
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Could not load For Sale page'))
      .finally(() => setLoading(false))
  }, [slug, initialItemId])

  const filtered = useMemo(() => {
    const q = searchQ.trim().toLowerCase()
    const list = items.filter((it) => {
      if (mediaFilter === 'signed' && !it.is_signed) return false
      if (mediaFilter !== 'all' && mediaFilter !== 'signed' && it.media_type !== mediaFilter) return false
      if (!q) return true
      return (
        it.artist.toLowerCase().includes(q) ||
        it.title.toLowerCase().includes(q) ||
        it.label.toLowerCase().includes(q) ||
        it.catalog_number.toLowerCase().includes(q) ||
        (it.signed_by || '').toLowerCase().includes(q)
      )
    })
    if (sortBy === 'price_asc') {
      return [...list].sort((a, b) => (a.asking_price ?? 999999) - (b.asking_price ?? 999999))
    }
    if (sortBy === 'price_desc') {
      return [...list].sort((a, b) => (b.asking_price ?? -1) - (a.asking_price ?? -1))
    }
    if (sortBy === 'year_asc') {
      return [...list].sort((a, b) => (a.release_year ?? 9999) - (b.release_year ?? 9999))
    }
    return list
  }, [items, searchQ, mediaFilter, sortBy])

  function openItem(it: PublicForSaleItem) {
    setSelected(it)
    setActivePhotoIdx(0)
    setCopied(false)
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      url.searchParams.set('item', it.id)
      window.history.replaceState({}, '', url.toString())
    }
  }

  function closeItem() {
    setSelected(null)
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href)
      url.searchParams.delete('item')
      window.history.replaceState({}, '', url.toString())
    }
  }

  function copyItemLink(id: string) {
    const origin = window.location.origin
    const link = `${origin}/for-sale/${encodeURIComponent(slug)}?item=${encodeURIComponent(id)}`
    navigator.clipboard?.writeText(link)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  // Build gallery slides for the selected item: actual uploaded photos first, then stock cover
  const gallery = useMemo(() => {
    if (!selected) return []
    const slides: { src: string; caption: string; isSignature: boolean; isActual: boolean }[] = []
    for (const p of selected.photos || []) {
      slides.push({
        src: photoUrl(p.url),
        caption: p.caption || (p.is_signature ? 'Signed sleeve photo' : 'Actual item photo'),
        isSignature: p.is_signature,
        isActual: true,
      })
    }
    if (selected.cover_url || selected.thumb_url) {
      slides.push({
        src: selected.cover_url || selected.thumb_url,
        caption: 'Release cover art',
        isSignature: false,
        isActual: false,
      })
    }
    return slides
  }, [selected])

  if (loading) {
    return (
      <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', color: 'var(--text-muted)' }}>
        Loading records for sale…
      </div>
    )
  }

  if (error) {
    return (
      <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 24 }}>
        <div className="card" style={{ maxWidth: 420, textAlign: 'center', padding: 28 }}>
          <Disc3 size={36} color="#f59e0b" style={{ margin: '0 auto 12px' }} />
          <h1 style={{ fontSize: '1.15rem', fontWeight: 700, marginBottom: 6 }}>For Sale Page Unavailable</h1>
          <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)' }}>{error}</p>
        </div>
      </div>
    )
  }

  return (
    <div style={{ minHeight: '100dvh', maxWidth: 1180, margin: '0 auto', padding: '20px 16px 48px' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          marginBottom: 18,
          paddingBottom: 14,
          borderBottom: '1px solid var(--border)',
        }}
      >
        <div>
          <h1 style={{ fontSize: '1.4rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShoppingBag size={22} color="#34d399" /> {ownerName}&apos;s Records For Sale
          </h1>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: 3 }}>
            {items.length} {items.length === 1 ? 'record' : 'records'} available · Tap any record to inspect actual sleeve &amp; signature photos
          </p>
        </div>
        {collectionEnabled && (
          <a href={`/share/${encodeURIComponent(slug)}`} className="btn btn-secondary btn-sm">
            <Disc3 size={14} /> Full Collection
          </a>
        )}
      </div>

      {/* Search + Filters */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 16 }}>
        <div style={{ position: 'relative', flex: '1 1 240px' }}>
          <Search size={15} style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-dim)' }} />
          <input
            className="input"
            style={{ paddingLeft: 34 }}
            placeholder="Search artist, title, label, cat#…"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
          />
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {(
            [
              ['all', 'All'],
              ['vinyl', 'Vinyl'],
              ['cd', 'CD'],
              ['cassette', 'Cassette'],
              ['signed', 'Signed'],
            ] as const
          ).map(([val, label]) => (
            <button
              key={val}
              type="button"
              className={`pill ${mediaFilter === val ? 'active' : ''}`}
              onClick={() => setMediaFilter(val)}
            >
              {label}
            </button>
          ))}
        </div>

        <select
          className="select"
          style={{ width: 'auto', minWidth: 150 }}
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
        >
          <option value="default">Sort: Featured</option>
          <option value="price_asc">Price: Low to High</option>
          <option value="price_desc">Price: High to Low</option>
          <option value="year_asc">Year: Oldest First</option>
        </select>
      </div>

      {/* Grid */}
      {filtered.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '42px 20px', color: 'var(--text-muted)' }}>
          <Tag size={32} color="#6b7280" style={{ margin: '0 auto 10px' }} />
          <div style={{ fontWeight: 700, color: 'var(--text)', marginBottom: 4 }}>
            {items.length === 0 ? 'No records are currently listed for sale' : 'No records match your filter'}
          </div>
          <div style={{ fontSize: '0.84rem' }}>Check back soon for new additions.</div>
        </div>
      ) : (
        <div className="record-grid">
          {filtered.map((it) => {
            const heroPhoto = it.photos?.[0]?.url ? photoUrl(it.photos[0].url) : it.cover_url || it.thumb_url
            return (
              <button
                key={it.id}
                type="button"
                className="record-card"
                onClick={() => openItem(it)}
                style={{ textAlign: 'left' }}
              >
                <div className="cover-wrap">
                  {heroPhoto ? (
                    <img src={heroPhoto} alt={it.title} loading="lazy" />
                  ) : (
                    <div className="cover-placeholder">
                      <Disc3 size={44} />
                    </div>
                  )}
                  <span className="media-badge">{formatBadge(it)}</span>
                  {it.is_signed && (
                    <span className="signed-badge">
                      <PenTool size={11} /> Signed
                    </span>
                  )}
                  {(it.photos?.length || 0) > 0 && (
                    <span
                      style={{
                        position: 'absolute',
                        bottom: 8,
                        left: 8,
                        background: 'rgba(12, 13, 16, 0.82)',
                        border: '1px solid rgba(255,255,255,0.16)',
                        color: '#f3f4f6',
                        fontSize: '0.68rem',
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: 999,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <Camera size={10} /> {it.photos.length}
                    </span>
                  )}
                  {it.asking_price !== undefined && it.asking_price !== null && (
                    <span
                      style={{
                        position: 'absolute',
                        bottom: 8,
                        right: 8,
                        background: 'rgba(16, 185, 129, 0.92)',
                        color: '#052e16',
                        fontSize: '0.78rem',
                        fontWeight: 800,
                        padding: '3px 8px',
                        borderRadius: 8,
                      }}
                    >
                      {formatMoney(it.asking_price, it.value_currency)}
                    </span>
                  )}
                </div>

                <div className="record-body">
                  <div className="record-title">{it.title}</div>
                  <div className="record-artist">{it.artist}</div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 2 }}>
                    {[it.release_year, it.label, it.catalog_number].filter(Boolean).join(' · ')}
                  </div>
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginTop: 6 }}>
                    {it.media_condition && (
                      <span className="pill" style={{ padding: '2px 7px', fontSize: '0.68rem' }}>
                        M: {it.media_condition}
                      </span>
                    )}
                    {it.sleeve_condition && (
                      <span className="pill" style={{ padding: '2px 7px', fontSize: '0.68rem' }}>
                        S: {it.sleeve_condition}
                      </span>
                    )}
                    {it.discogs_listing_allow_offers && (
                      <span
                        className="pill"
                        style={{
                          padding: '2px 7px',
                          fontSize: '0.68rem',
                          background: 'rgba(56, 189, 248, 0.14)',
                          borderColor: 'rgba(56, 189, 248, 0.4)',
                          color: '#7dd3fc',
                        }}
                      >
                        Offers Welcome
                      </span>
                    )}
                  </div>
                </div>
              </button>
            )
          })}
        </div>
      )}

      {/* Buyer Detail Modal */}
      {selected && (
        <div className="modal-backdrop" onClick={closeItem}>
          <div
            className="modal-panel"
            style={{ maxWidth: 720, maxHeight: '92dvh' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header" style={{ flexShrink: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
                <span className="pill active" style={{ padding: '4px 10px', fontSize: '0.74rem', fontWeight: 700 }}>
                  {formatBadge(selected)}
                </span>
                {(() => {
                  const rpm = vinylRpmInfo(selected)
                  return rpm ? (
                    <span className={`pill rpm-pill ${rpm.isHighlight ? 'rpm-pill-highlight' : ''}`}>{rpm.label}</span>
                  ) : null
                })()}
                {selected.is_signed && (
                  <span className="pill signed-pill" style={{ padding: '4px 10px', fontSize: '0.74rem' }}>
                    <PenTool size={11} /> Signed{selected.signed_by ? `: ${selected.signed_by}` : ''}
                  </span>
                )}
              </div>
              <button type="button" onClick={closeItem} aria-label="Close">
                <X size={20} />
              </button>
            </div>

            <div className="modal-body" style={{ gap: 16 }}>
              {/* Photo Gallery */}
              {gallery.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => setZoomSrc(gallery[activePhotoIdx]?.src || null)}
                    style={{
                      position: 'relative',
                      width: '100%',
                      maxHeight: 360,
                      aspectRatio: '4 / 3',
                      background: '#090a0d',
                      borderRadius: 12,
                      overflow: 'hidden',
                      border: '1px solid var(--border)',
                      cursor: 'zoom-in',
                      padding: 0,
                    }}
                  >
                    <img
                      src={gallery[activePhotoIdx]?.src}
                      alt={gallery[activePhotoIdx]?.caption || selected.title}
                      style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
                    />
                    {gallery[activePhotoIdx]?.isSignature && (
                      <span
                        className="signed-pill"
                        style={{ position: 'absolute', top: 10, left: 10, fontSize: '0.74rem', padding: '3px 9px' }}
                      >
                        <PenTool size={11} /> Signature Photo
                      </span>
                    )}
                    <span
                      style={{
                        position: 'absolute',
                        bottom: 10,
                        right: 10,
                        background: 'rgba(12,13,16,0.78)',
                        color: '#e5e7eb',
                        fontSize: '0.72rem',
                        padding: '3px 8px',
                        borderRadius: 8,
                      }}
                    >
                      Tap to zoom
                    </span>
                  </button>

                  {gallery[activePhotoIdx]?.caption && (
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                      {gallery[activePhotoIdx].caption}
                    </div>
                  )}

                  {gallery.length > 1 && (
                    <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 2 }}>
                      {gallery.map((g, i) => (
                        <button
                          key={g.src + i}
                          type="button"
                          onClick={() => setActivePhotoIdx(i)}
                          style={{
                            width: 64,
                            height: 64,
                            borderRadius: 8,
                            overflow: 'hidden',
                            flexShrink: 0,
                            padding: 0,
                            border: i === activePhotoIdx ? '2px solid var(--accent)' : '1px solid var(--border)',
                            background: '#090a0d',
                            cursor: 'pointer',
                          }}
                        >
                          <img src={g.src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Title + Price + Buy CTA */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                  <h2 style={{ fontSize: '1.25rem', fontWeight: 800, lineHeight: 1.2 }}>{selected.title}</h2>
                  <div style={{ fontSize: '0.96rem', color: 'var(--accent)', fontWeight: 700, marginTop: 2 }}>
                    {selected.artist}
                  </div>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: 4 }}>
                    {[selected.release_year, selected.country, selected.label, selected.catalog_number]
                      .filter(Boolean)
                      .join(' · ')}
                  </div>
                  {selected.format_details && (
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginTop: 2 }}>
                      {selected.format_details}
                    </div>
                  )}
                </div>

                {selected.asking_price !== undefined && selected.asking_price !== null && (
                  <div
                    style={{
                      background: 'rgba(16, 185, 129, 0.14)',
                      border: '1px solid rgba(52, 211, 153, 0.45)',
                      borderRadius: 12,
                      padding: '10px 14px',
                      textAlign: 'right',
                      flexShrink: 0,
                    }}
                  >
                    <div style={{ fontSize: '0.68rem', textTransform: 'uppercase', color: '#6ee7b7', fontWeight: 700 }}>
                      {selected.discogs_listing_status === 'For Sale' ? 'Asking Price' : 'Guide Price'}
                    </div>
                    <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#ecfdf5' }}>
                      {formatMoney(selected.asking_price, selected.value_currency)}
                    </div>
                    {selected.discogs_listing_allow_offers && (
                      <div style={{ fontSize: '0.72rem', color: '#7dd3fc', fontWeight: 600 }}>Offers welcome</div>
                    )}
                  </div>
                )}
              </div>

              {/* Condition Card */}
              {(selected.media_condition || selected.sleeve_condition) && (
                <div className="form-grid form-grid-2">
                  <div className="card" style={{ background: 'var(--bg-input)', padding: '10px 12px' }}>
                    <div style={{ fontSize: '0.68rem', textTransform: 'uppercase', color: 'var(--text-dim)' }}>Media Grade</div>
                    <div style={{ fontWeight: 700, marginTop: 2 }}>
                      {CONDITION_LABELS[selected.media_condition] || selected.media_condition || '—'}
                    </div>
                  </div>
                  <div className="card" style={{ background: 'var(--bg-input)', padding: '10px 12px' }}>
                    <div style={{ fontSize: '0.68rem', textTransform: 'uppercase', color: 'var(--text-dim)' }}>Sleeve Grade</div>
                    <div style={{ fontWeight: 700, marginTop: 2 }}>
                      {CONDITION_LABELS[selected.sleeve_condition] || selected.sleeve_condition || '—'}
                    </div>
                  </div>
                </div>
              )}

              {/* Action Buttons */}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {selected.discogs_listing_url && (
                  <a
                    href={selected.discogs_listing_url}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-primary btn-sm"
                  >
                    <ShoppingBag size={14} />{' '}
                    {selected.discogs_listing_allow_offers ? 'Buy or Make Offer on Discogs' : 'Buy on Discogs'}{' '}
                    <ExternalLink size={12} />
                  </a>
                )}
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => copyItemLink(selected.id)}>
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? 'Link Copied!' : 'Copy Direct Link'}
                </button>
              </div>

              {/* Tracklist */}
              {selected.tracklist?.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: '0.74rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-dim)', fontWeight: 700 }}>
                    Tracklist ({selected.tracklist.length})
                  </div>
                  <div className="tracklist">
                    {selected.tracklist.map((t, idx) => {
                      const prevSec = idx > 0 ? selected.tracklist[idx - 1].section || '' : ''
                      const showSec = Boolean(t.section && t.section !== prevSec)
                      return (
                        <div key={idx}>
                          {showSec && (
                            <div
                              style={{
                                padding: '7px 12px',
                                background: 'rgba(245, 158, 11, 0.08)',
                                borderBottom: '1px solid var(--border)',
                                fontSize: '0.76rem',
                                fontWeight: 700,
                                color: 'var(--accent)',
                                letterSpacing: '0.02em',
                              }}
                            >
                              {t.section}
                            </div>
                          )}
                          <div className="track-item">
                            <span className="track-pos">{t.position || idx + 1}</span>
                            <span style={{ flex: 1, minWidth: 0 }}>{t.title}</span>
                            {t.duration && <span className="track-dur">{t.duration}</span>}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Photo Zoom */}
      {zoomSrc && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 130, background: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center', padding: 16 }}
          onClick={() => setZoomSrc(null)}
        >
          <button
            type="button"
            onClick={() => setZoomSrc(null)}
            aria-label="Close zoom"
            style={{
              position: 'fixed',
              top: 16,
              right: 16,
              background: 'rgba(255,255,255,0.12)',
              border: '1px solid rgba(255,255,255,0.2)',
              color: '#fff',
              borderRadius: '50%',
              width: 40,
              height: 40,
              display: 'grid',
              placeItems: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={20} />
          </button>
          <img
            src={zoomSrc}
            alt="Zoomed photo"
            style={{ maxWidth: '94vw', maxHeight: '90dvh', objectFit: 'contain', borderRadius: 10 }}
          />
        </div>
      )}
    </div>
  )
}
