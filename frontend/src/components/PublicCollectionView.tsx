import { useCallback, useEffect, useState } from 'react'
import { Disc3, LayoutGrid, List, PenTool, Play, Search, X } from 'lucide-react'
import { api } from '../api'
import { formatBadge, sectionDiscLabel, vinylRpmInfo, type PublicCollectionItem } from '../types'

interface Props {
  slug: string
}

export function PublicCollectionView({ slug }: Props) {
  const [ownerName, setOwnerName] = useState('')
  const [items, setItems] = useState<PublicCollectionItem[]>([])
  const [allItems, setAllItems] = useState<PublicCollectionItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [searchQ, setSearchQ] = useState('')
  const [mediaFilter, setMediaFilter] = useState('all')
  const [vinylFormat, setVinylFormat] = useState('all')
  const [genreFilter, setGenreFilter] = useState('all')
  const [signedOnly, setSignedOnly] = useState(false)
  const [sortBy, setSortBy] = useState('artist_asc')
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid')

  const [selected, setSelected] = useState<PublicCollectionItem | null>(null)
  const [coverZoom, setCoverZoom] = useState(false)
  const [contentsOpen, setContentsOpen] = useState(false)
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({})

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await api.getPublicCollection(slug, {
        q: searchQ,
        media_type: mediaFilter,
        vinyl_format: mediaFilter === 'all' || mediaFilter === 'vinyl' ? vinylFormat : undefined,
        genre: genreFilter,
        signed: signedOnly || undefined,
        sort: sortBy,
      })
      setOwnerName(res.owner_name)
      const list = res.items || []
      setItems(list)
      if (!searchQ && mediaFilter === 'all' && vinylFormat === 'all' && genreFilter === 'all' && !signedOnly) {
        setAllItems(list)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Collection unavailable')
    } finally {
      setLoading(false)
    }
  }, [slug, searchQ, mediaFilter, vinylFormat, genreFilter, signedOnly, sortBy])

  useEffect(() => {
    const t = window.setTimeout(() => {
      load()
    }, 160)
    return () => window.clearTimeout(t)
  }, [load])

  if (error) {
    return (
      <div className="auth-page">
        <div className="auth-card" style={{ textAlign: 'center', alignItems: 'center' }}>
          <div className="brand-icon" style={{ width: 48, height: 48, borderRadius: 14 }}>
            <Disc3 size={26} />
          </div>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 700 }}>Collection Not Available</h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>{error}</p>
          <a href="/" className="btn btn-primary btn-sm">
            Open VinylVault
          </a>
        </div>
      </div>
    )
  }

  const source = allItems.length > 0 ? allItems : items
  const genres = Array.from(new Set(source.flatMap((x) => x.genres || []))).sort()

  return (
    <div style={{ minHeight: '100dvh', background: 'var(--bg)' }}>
      <div style={{ maxWidth: 1220, margin: '0 auto', padding: '20px 16px 48px' }}>
        {/* Clean Public Header */}
        <header
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            marginBottom: 20,
            paddingBottom: 16,
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="brand-icon" style={{ width: 40, height: 40, borderRadius: 12 }}>
              <Disc3 size={22} />
            </div>
            <div>
              <h1 style={{ fontSize: '1.25rem', fontWeight: 800, letterSpacing: '-0.02em' }}>
                {ownerName ? `${ownerName}'s Record Collection` : 'Record Collection'}
              </h1>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                {allItems.length > 0 ? `${allItems.length} records in the crates` : `${items.length} records`} · Browse &amp; pick something to spin
              </div>
            </div>
          </div>
          <span className="pill active" style={{ fontSize: '0.78rem' }}>
            VinylVault
          </span>
        </header>

        {/* Search & Filter Toolbar */}
        <div className="toolbar">
          <div className="search-row">
            <div className="search-box">
              <Search size={17} />
              <input
                className="input"
                placeholder="Search artist, album, track, genre, style, label…"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
              />
            </div>
            <button
              className="btn btn-secondary"
              style={{ padding: '10px 12px' }}
              onClick={() => setViewMode(viewMode === 'grid' ? 'list' : 'grid')}
              title="Toggle grid/list view"
            >
              {viewMode === 'grid' ? <List size={18} /> : <LayoutGrid size={18} />}
            </button>
          </div>

          <div className="filter-row">
            <div className="pills">
              {[
                { id: 'all', label: 'All' },
                { id: 'vinyl', label: 'Vinyl' },
                { id: 'cd', label: 'CDs' },
                { id: 'cassette', label: 'Tapes' },
                { id: 'other', label: 'Other' },
              ].map((f) => (
                <button
                  key={f.id}
                  className={`pill ${mediaFilter === f.id ? 'active' : ''}`}
                  onClick={() => {
                    setMediaFilter(f.id)
                    if (f.id !== 'all' && f.id !== 'vinyl') setVinylFormat('all')
                  }}
                >
                  {f.label}
                </button>
              ))}
              <button
                className={`pill ${signedOnly ? 'active' : ''}`}
                onClick={() => setSignedOnly((v) => !v)}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
              >
                <PenTool size={13} /> Signed
              </button>
            </div>

            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              {(mediaFilter === 'all' || mediaFilter === 'vinyl') && (
                <select
                  className="select"
                  style={{ width: 'auto', padding: '6px 10px', fontSize: '0.84rem' }}
                  value={vinylFormat}
                  onChange={(e) => setVinylFormat(e.target.value)}
                >
                  <option value="all">All Formats</option>
                  <option value="lp">LP</option>
                  <option value="12">12&quot;</option>
                  <option value="7">7&quot; / 45s</option>
                  <option value="10">10&quot;</option>
                  <option value="ep">EP</option>
                  <option value="single">Single</option>
                  <option value="boxset">Box Set</option>
                </select>
              )}

              {genres.length > 0 && (
                <select
                  className="select"
                  style={{ width: 'auto', padding: '6px 10px', fontSize: '0.84rem' }}
                  value={genreFilter}
                  onChange={(e) => setGenreFilter(e.target.value)}
                >
                  <option value="all">All Genres</option>
                  {genres.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              )}

              <select
                className="select"
                style={{ width: 'auto', padding: '6px 10px', fontSize: '0.84rem' }}
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
              >
                <option value="artist_asc">Artist (A–Z)</option>
                <option value="title_asc">Title (A–Z)</option>
                <option value="year_desc">Year (Newest)</option>
                <option value="year_asc">Year (Oldest)</option>
                <option value="created_desc">Recently Added</option>
              </select>
            </div>
          </div>
        </div>

        {/* Collection Grid / List */}
        {loading && items.length === 0 ? (
          <div className="empty-state">Loading records…</div>
        ) : items.length === 0 ? (
          <div className="empty-state">
            <Disc3 size={44} color="#4b5563" />
            <h3 style={{ color: 'var(--text)' }}>No matching records</h3>
            <p style={{ fontSize: '0.88rem' }}>Try clearing your search or filter.</p>
          </div>
        ) : viewMode === 'grid' ? (
          <div className="record-grid">
            {items.map((it) => (
              <button key={it.id} className="record-card" onClick={() => setSelected(it)}>
                <div className="cover-wrap">
                  {it.cover_url || it.thumb_url ? (
                    <img src={it.cover_url || it.thumb_url} alt={it.title} loading="lazy" />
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
                </div>
                <div className="record-body">
                  <div className="record-title">{it.title}</div>
                  <div className="record-artist">{it.artist}</div>
                  <div className="record-meta">
                    <span>{it.release_year || '—'}</span>
                    <span>{it.genres?.[0] || it.country || ''}</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <div className="record-list">
            {items.map((it) => (
              <button key={it.id} className="record-row" onClick={() => setSelected(it)}>
                <div className="record-row-thumb">
                  {it.thumb_url || it.cover_url ? (
                    <img src={it.thumb_url || it.cover_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <Disc3 size={24} color="#6b7280" />
                  )}
                </div>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="record-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.title}</span>
                    {it.is_signed && (
                      <span className="signed-pill" style={{ flexShrink: 0, fontSize: '0.68rem', padding: '1px 6px' }}>
                        <PenTool size={10} /> Signed
                      </span>
                    )}
                  </div>
                  <div className="record-artist">
                    {it.artist} {it.release_year ? `· ${it.release_year}` : ''} · {formatBadge(it)}
                    {it.genres?.length ? ` · ${it.genres[0]}` : ''}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Read-only Record Detail Modal (NO pricing or private info) */}
      {selected && (() => {
        const anyTrackHasSection = (selected.tracklist || []).some((tr) => Boolean(tr.section?.trim()))
        const effectiveSection = (tr: { section?: string }) => {
          const s = tr.section?.trim()
          if (s) return s
          return anyTrackHasSection ? selected.title : ''
        }
        const sectionSummaries: Array<{ name: string; trackCount: number; discLabel: string }> = []
        const sectionTracksMap = new Map<string, typeof selected.tracklist>()
        for (const tr of selected.tracklist || []) {
          const sec = effectiveSection(tr)
          if (!sec) continue
          const existing = sectionTracksMap.get(sec)
          if (existing) {
            existing.push(tr)
          } else {
            sectionTracksMap.set(sec, [tr])
          }
        }
        for (const [name, list] of sectionTracksMap.entries()) {
          sectionSummaries.push({
            name,
            trackCount: list.length,
            discLabel: sectionDiscLabel(list, selected.media_type),
          })
        }
        const trackSections = sectionSummaries.map((s) => s.name)
        const hasSubAlbums = trackSections.length >= 2
        const jumpToPublicSection = (secIdx: number) => {
          const name = trackSections[secIdx]
          if (name) {
            setOpenSections((prev) => ({ ...prev, [name]: true }))
          }
          setContentsOpen(false)
          setTimeout(() => {
            document.getElementById(`public-track-sec-${secIdx}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }, 40)
        }
        return (
        <div
          className="modal-backdrop"
          onClick={() => {
            setSelected(null)
            setContentsOpen(false)
          }}
        >
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                {hasSubAlbums ? (
                  <button
                    type="button"
                    className="pill active"
                    onClick={() => setContentsOpen((o) => !o)}
                    title="View included albums / discs"
                    style={{ fontSize: '0.72rem', flexShrink: 0, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  >
                    {formatBadge(selected)} <span style={{ fontSize: '0.68rem', opacity: 0.85 }}>{contentsOpen ? '▴' : '▾'}</span>
                  </button>
                ) : (
                  <span className="pill active" style={{ fontSize: '0.72rem', flexShrink: 0 }}>
                    {formatBadge(selected)}
                  </span>
                )}
                {(() => {
                  const rpmInfo = vinylRpmInfo(selected)
                  if (!rpmInfo) return null
                  return (
                    <span
                      className="pill"
                      title={`Playback speed: ${rpmInfo.label}`}
                      style={{
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        flexShrink: 0,
                        ...(rpmInfo.isHighlight
                          ? {
                              background: 'rgba(244, 63, 94, 0.18)',
                              borderColor: 'rgba(251, 113, 133, 0.55)',
                              color: '#fda4af',
                            }
                          : {
                              background: 'rgba(56, 189, 248, 0.15)',
                              borderColor: 'rgba(56, 189, 248, 0.45)',
                              color: '#7dd3fc',
                            }),
                      }}
                    >
                      {rpmInfo.label}
                    </span>
                  )
                })()}
                <h2 style={{ fontSize: '1.05rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{selected.title}</h2>
              </div>
              <button
                onClick={() => {
                  setSelected(null)
                  setContentsOpen(false)
                }}
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>
            {contentsOpen && hasSubAlbums && (
              <div
                style={{
                  flexShrink: 0,
                  padding: '10px 16px',
                  background: 'var(--bg-input)',
                  borderBottom: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ fontSize: '0.74rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--accent)' }}>
                    {selected.release_format === 'Box Set' ? 'Box Set Contents' : 'Included Sections'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setContentsOpen(false)}
                    aria-label="Close contents"
                    style={{ color: 'var(--text-muted)', padding: 2 }}
                  >
                    <X size={14} />
                  </button>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', maxHeight: 150, overflowY: 'auto' }}>
                  {sectionSummaries.map((s, idx) => (
                    <button
                      key={s.name}
                      type="button"
                      className="pill"
                      onClick={() => jumpToPublicSection(idx)}
                      style={{ padding: '4px 10px', fontSize: '0.76rem', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                    >
                      <span>{s.name}</span>
                      {s.discLabel ? (
                        <span style={{ color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 600 }}>· {s.discLabel}</span>
                      ) : (
                        <span style={{ color: 'var(--text-dim)', fontSize: '0.7rem' }}>({s.trackCount})</span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="modal-body">
              <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => {
                    if (selected.cover_url || selected.thumb_url) setCoverZoom(true)
                  }}
                  style={{
                    width: 150,
                    height: 150,
                    borderRadius: 12,
                    overflow: 'hidden',
                    background: '#0f1015',
                    border: '1px solid var(--border)',
                    flexShrink: 0,
                    display: 'grid',
                    placeItems: 'center',
                    cursor: selected.cover_url || selected.thumb_url ? 'zoom-in' : 'default',
                  }}
                >
                  {selected.cover_url || selected.thumb_url ? (
                    <img
                      src={selected.cover_url || selected.thumb_url}
                      alt={selected.title}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    <Disc3 size={48} color="#4b5563" />
                  )}
                </button>
                <div style={{ flex: 1, minWidth: 200, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <h3 style={{ fontSize: '1.25rem', fontWeight: 800, lineHeight: 1.2 }}>{selected.title}</h3>
                  <div>
                    <button
                      type="button"
                      className="filter-link"
                      title={`Show all records by ${selected.artist}`}
                      onClick={() => {
                        setSearchQ(`artist:${selected.artist}`)
                        setGenreFilter('all')
                        setSignedOnly(false)
                        setSelected(null)
                        setContentsOpen(false)
                      }}
                      style={{ fontSize: '1rem', color: 'var(--accent)', fontWeight: 600, textAlign: 'left', padding: 0 }}
                    >
                      {selected.artist}
                    </button>
                  </div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
                    {(() => {
                      const segs: Array<{ key: string; node: JSX.Element | string }> = []
                      if (selected.release_year) segs.push({ key: 'y', node: String(selected.release_year) })
                      if (selected.country) segs.push({ key: 'c', node: selected.country })
                      if (selected.label) {
                        segs.push({
                          key: 'l',
                          node: (
                            <button
                              type="button"
                              className="filter-link"
                              title={`Show all records on ${selected.label}`}
                              onClick={() => {
                                setSearchQ(`label:${selected.label}`)
                                setGenreFilter('all')
                                setSignedOnly(false)
                                setSelected(null)
                                setContentsOpen(false)
                              }}
                              style={{ color: 'var(--text)', fontWeight: 500, fontSize: 'inherit', padding: 0 }}
                            >
                              {selected.label}
                            </button>
                          ),
                        })
                      }
                      if (selected.catalog_number) segs.push({ key: 'cat', node: selected.catalog_number })
                      return segs.map((s, idx) => (
                        <span key={s.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          {idx > 0 && <span style={{ opacity: 0.6 }}>·</span>}
                          {s.node}
                        </span>
                      ))
                    })()}
                  </div>
                  {selected.format_details && (
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)' }}>{selected.format_details}</div>
                  )}
                  {((selected.genres && selected.genres.length > 0) || (selected.styles && selected.styles.length > 0)) && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                      {selected.genres.map((g) => (
                        <button
                          key={`g-${g}`}
                          type="button"
                          className="pl-badge"
                          title={`Filter by ${g}`}
                          onClick={() => {
                            setSearchQ('')
                            setGenreFilter(g)
                            setSelected(null)
                            setContentsOpen(false)
                          }}
                          style={{ background: 'var(--accent-soft)', color: 'var(--accent)', cursor: 'pointer' }}
                        >
                          {g}
                        </button>
                      ))}
                      {selected.styles.map((s) => (
                        <button
                          key={`s-${s}`}
                          type="button"
                          className="pl-badge pl-neutral"
                          title={`Filter by ${s}`}
                          onClick={() => {
                            setSearchQ('')
                            setGenreFilter(s)
                            setSelected(null)
                            setContentsOpen(false)
                          }}
                          style={{ cursor: 'pointer' }}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                  {selected.is_signed && (
                    <div style={{ marginTop: 4 }}>
                      <span className="signed-pill">
                        <PenTool size={12} /> Signed{selected.signed_by ? `: ${selected.signed_by}` : ''}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {(() => {
                const q = `${selected.artist} ${selected.title}`.trim()
                const links = [
                  {
                    label: 'Spotify',
                    href: `https://open.spotify.com/search/${encodeURIComponent(q)}`,
                    bg: 'rgba(29, 185, 84, 0.14)',
                    border: 'rgba(29, 185, 84, 0.45)',
                    color: '#4ade80',
                  },
                  {
                    label: 'YouTube',
                    href: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
                    bg: 'rgba(239, 68, 68, 0.14)',
                    border: 'rgba(239, 68, 68, 0.45)',
                    color: '#f87171',
                  },
                  {
                    label: 'Bandcamp',
                    href: `https://bandcamp.com/search?q=${encodeURIComponent(q)}&item_type=a`,
                    bg: 'rgba(56, 189, 248, 0.14)',
                    border: 'rgba(56, 189, 248, 0.45)',
                    color: '#38bdf8',
                  },
                  {
                    label: 'Apple Music',
                    href: `https://music.apple.com/search?term=${encodeURIComponent(q)}`,
                    bg: 'rgba(236, 72, 153, 0.14)',
                    border: 'rgba(236, 72, 153, 0.45)',
                    color: '#f472b6',
                  },
                ]
                return (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', fontWeight: 600 }}>
                      Listen
                    </span>
                    {links.map((l) => (
                      <a
                        key={l.label}
                        href={l.href}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-sm"
                        style={{
                          background: l.bg,
                          border: `1px solid ${l.border}`,
                          color: l.color,
                          padding: '5px 10px',
                          fontSize: '0.78rem',
                          fontWeight: 600,
                        }}
                      >
                        <Play size={12} /> {l.label}
                      </a>
                    ))}
                  </div>
                )
              })()}

              {hasSubAlbums && (
                <div className="card" style={{ background: 'var(--bg-input)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: '0.76rem', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700, color: 'var(--accent)' }}>
                      {selected.release_format === 'Box Set' ? 'Box Set Contents' : 'Included Sections'}
                    </span>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>Tap to jump</span>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {sectionSummaries.map((s, idx) => (
                      <button
                        key={s.name}
                        type="button"
                        className="pill"
                        onClick={() => jumpToPublicSection(idx)}
                        style={{ padding: '4px 10px', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                      >
                        <span>{s.name}</span>
                        {s.discLabel ? (
                          <span style={{ color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 600 }}>· {s.discLabel}</span>
                        ) : (
                          <span style={{ color: 'var(--text-dim)', fontSize: '0.7rem' }}>({s.trackCount})</span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {selected.tracklist && selected.tracklist.length > 0 && (
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <h4 style={{ fontSize: '0.84rem', textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)' }}>
                      Tracklist ({selected.tracklist.length})
                    </h4>
                    {hasSubAlbums && (() => {
                      const allOpen = trackSections.every((s) => openSections[s])
                      return (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          style={{ padding: '3px 9px', fontSize: '0.72rem' }}
                          onClick={() => {
                            const next: Record<string, boolean> = {}
                            for (const s of trackSections) next[s] = !allOpen
                            setOpenSections(next)
                          }}
                        >
                          {allOpen ? 'Collapse all' : 'Expand all'}
                        </button>
                      )
                    })()}
                  </div>
                  {hasSubAlbums ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {sectionSummaries.map((secSummary, secIdx) => {
                        const isOpen = Boolean(openSections[secSummary.name])
                        const secTracks = selected.tracklist.filter((tr) => effectiveSection(tr) === secSummary.name)
                        return (
                          <div
                            key={secSummary.name}
                            id={`public-track-sec-${secIdx}`}
                            className="tracklist"
                            style={{ borderColor: isOpen ? 'rgba(245, 158, 11, 0.45)' : 'var(--border)' }}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setOpenSections((prev) => ({ ...prev, [secSummary.name]: !prev[secSummary.name] }))
                              }
                              style={{
                                width: '100%',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 8,
                                padding: '9px 12px',
                                background: isOpen ? 'rgba(245, 158, 11, 0.12)' : 'var(--bg-input)',
                                borderBottom: isOpen ? '1px solid var(--border)' : 'none',
                                cursor: 'pointer',
                                textAlign: 'left',
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                                <span style={{ color: 'var(--accent)', fontSize: '0.78rem', width: 12, textAlign: 'center', flexShrink: 0 }}>
                                  {isOpen ? '▾' : '▸'}
                                </span>
                                <span style={{ fontSize: '0.84rem', fontWeight: 700, color: isOpen ? 'var(--accent)' : 'var(--text)' }}>
                                  {secSummary.name}
                                </span>
                                {secSummary.discLabel && (
                                  <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600, flexShrink: 0 }}>
                                    · {secSummary.discLabel}
                                  </span>
                                )}
                              </div>
                              <span style={{ fontSize: '0.74rem', color: 'var(--text-dim)', flexShrink: 0 }}>
                                {secSummary.trackCount} tracks
                              </span>
                            </button>
                            {isOpen &&
                              secTracks.map((tr, i) => (
                                <div key={i} className="track-item">
                                  <span className="track-pos">{tr.position || i + 1}</span>
                                  <span>{tr.title}</span>
                                  {tr.duration && <span className="track-dur">{tr.duration}</span>}
                                </div>
                              ))}
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <div className="tracklist">
                      {selected.tracklist.map((tr, i) => (
                        <div key={i} className="track-item">
                          <span className="track-pos">{tr.position || i + 1}</span>
                          <span>{tr.title}</span>
                          {tr.duration && <span className="track-dur">{tr.duration}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
        )
      })()}

      {coverZoom && selected && (selected.cover_url || selected.thumb_url) && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 80, alignItems: 'center', padding: 16 }}
          onClick={() => setCoverZoom(false)}
        >
          <div
            style={{
              maxWidth: 680,
              width: '100%',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              borderRadius: 16,
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={selected.cover_url || selected.thumb_url}
              alt={selected.title}
              style={{ width: '100%', maxHeight: '76dvh', objectFit: 'contain', background: '#000' }}
            />
            <div style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <div style={{ fontWeight: 700 }}>{selected.title}</div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{selected.artist}</div>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={() => setCoverZoom(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
