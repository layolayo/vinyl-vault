import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, LayoutGrid, RotateCcw, Shuffle, Sparkles, X } from 'lucide-react'
import { api } from '../api'
import {
  applyVaultFilter,
  autoGridForCount,
  countDrawerFilters,
  EMPTY_FILTER,
  extractFilterFacets,
  type VaultFilter,
} from '../filters'
import { type CollectionItem, type DemandTier } from '../types'

interface Props {
  items: CollectionItem[]
  ownerName: string
  customFolders?: string[]
  initialFilter?: VaultFilter
  onClose: () => void
}

type GridPresetId = 'auto' | '3x3' | '4x4' | '5x5' | '6x4' | '8x5'
const FIXED_PRESETS: Array<{ id: Exclude<GridPresetId, 'auto'>; label: string; cols: number; rows: number }> = [
  { id: '3x3', label: '3×3', cols: 3, rows: 3 },
  { id: '4x4', label: '4×4', cols: 4, rows: 4 },
  { id: '5x5', label: '5×5', cols: 5, rows: 5 },
  { id: '6x4', label: '6×4 Wide', cols: 6, rows: 4 },
  { id: '8x5', label: '8×5 Poster', cols: 8, rows: 5 },
]

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

function buildPosterSubtitle(f: VaultFilter, count: number): string {
  const parts: string[] = []
  if (f.artist !== 'all') parts.push(f.artist)
  if (f.q.trim()) parts.push(`"${f.q.trim()}"`)
  if (f.media !== 'all') parts.push(f.media.toUpperCase())
  if (f.decade !== 'all') parts.push(f.decade)
  if (f.demand !== 'all') parts.push(f.demand.charAt(0).toUpperCase() + f.demand.slice(1) + 's')
  if (f.signedOnly) parts.push('Signed')
  if (f.forSaleOnly) parts.push('For Sale')
  if (f.circles.length > 0) parts.push(f.circles.join(' · '))
  if (f.location !== 'all') parts.push(f.location === '__unassigned__' ? 'No Location' : f.location)
  parts.push(`${count} ${count === 1 ? 'Record' : 'Records'}`)
  return parts.join(' · ')
}

export function CoverWallModal({ items, ownerName, customFolders = [], initialFilter, onClose }: Props) {
  const hasInitial = Boolean(
    initialFilter &&
      (initialFilter.q || initialFilter.media !== 'all' || countDrawerFilters(initialFilter) > 0)
  )
  const [filter, setFilter] = useState<VaultFilter>(() => (hasInitial && initialFilter ? { ...initialFilter } : { ...EMPTY_FILTER }))
  const [presetId, setPresetId] = useState<GridPresetId>(hasInitial ? 'auto' : '4x4')
  const [showHeader, setShowHeader] = useState(true)
  const [seed, setSeed] = useState(0)
  const [rendering, setRendering] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  const artItems = useMemo(() => items.filter((it) => it.cover_url || it.thumb_url), [items])
  const facets = useMemo(() => extractFilterFacets(artItems), [artItems])

  const pool = useMemo(() => {
    const matched = applyVaultFilter(artItems, filter)
    // Dedupe by master/title so the wall looks varied
    const seen = new Set<string>()
    const deduped: CollectionItem[] = []
    for (const it of matched) {
      const k = it.discogs_master_id ? `m:${it.discogs_master_id}` : `${it.artist.toLowerCase()}::${it.title.toLowerCase()}`
      if (!seen.has(k)) {
        seen.add(k)
        deduped.push(it)
      }
    }
    if (seed === 0) return deduped
    const copy = [...deduped]
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[copy[i], copy[j]] = [copy[j], copy[i]]
    }
    return copy
  }, [artItems, filter, seed])

  const dims = useMemo(() => {
    if (presetId === 'auto') {
      return autoGridForCount(pool.length)
    }
    const found = FIXED_PRESETS.find((p) => p.id === presetId)
    return found ? { cols: found.cols, rows: found.rows } : { cols: 4, rows: 4 }
  }, [presetId, pool.length])

  const picked = useMemo(() => pool.slice(0, dims.cols * dims.rows), [pool, dims])

  useEffect(() => {
    let cancelled = false
    async function draw() {
      const canvas = canvasRef.current
      if (!canvas) return
      if (picked.length === 0) return
      setRendering(true)

      const tile = dims.cols >= 8 ? 220 : dims.cols >= 6 ? 260 : 320
      const gap = 8
      const pad = 28
      const headerH = showHeader ? 72 : 0
      const w = pad * 2 + dims.cols * tile + (dims.cols - 1) * gap
      const h = pad * 2 + headerH + dims.rows * tile + (dims.rows - 1) * gap

      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) return

      const grad = ctx.createLinearGradient(0, 0, w, h)
      grad.addColorStop(0, '#0c0d10')
      grad.addColorStop(1, '#161822')
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, w, h)

      if (showHeader) {
        ctx.fillStyle = '#f9fafb'
        ctx.font = '800 30px system-ui, -apple-system, sans-serif'
        ctx.fillText(`${ownerName}'s VinylVault`, pad, pad + 32)
        ctx.fillStyle = '#f59e0b'
        ctx.font = '600 18px system-ui, -apple-system, sans-serif'
        ctx.fillText(buildPosterSubtitle(filter, pool.length), pad, pad + 58)
      }

      const imgs = await Promise.all(
        picked.map((it) => {
          const raw = it.cover_url || it.thumb_url
          if (!raw) return Promise.resolve(null)
          const src = raw.startsWith('http') ? api.proxyImageSrc(raw) : raw
          return loadImage(src)
        })
      )
      if (cancelled) return

      for (let i = 0; i < dims.cols * dims.rows; i++) {
        const r = Math.floor(i / dims.cols)
        const c = i % dims.cols
        const x = pad + c * (tile + gap)
        const y = pad + headerH + r * (tile + gap)

        ctx.fillStyle = '#14161f'
        ctx.fillRect(x, y, tile, tile)

        const img = imgs[i]
        if (img && img.naturalWidth > 0) {
          const s = Math.min(img.naturalWidth, img.naturalHeight)
          const sx = (img.naturalWidth - s) / 2
          const sy = (img.naturalHeight - s) / 2
          ctx.drawImage(img, sx, sy, s, s, x, y, tile, tile)
        } else if (picked[i]) {
          ctx.fillStyle = '#9ca3af'
          ctx.font = '600 14px system-ui, sans-serif'
          ctx.fillText(picked[i].title.slice(0, 22), x + 12, y + tile / 2)
        }
      }

      if (!cancelled) setRendering(false)
    }
    draw()
    return () => {
      cancelled = true
    }
  }, [picked, dims, showHeader, ownerName, filter, pool.length])

  function handleDownload() {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.toBlob((blob) => {
      if (!blob) return
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `vinylvault-wall-${dims.cols}x${dims.rows}.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }, 'image/png')
  }

  const activeCount = (filter.q ? 1 : 0) + (filter.media !== 'all' ? 1 : 0) + countDrawerFilters(filter)

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 880 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 style={{ fontSize: '1.05rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <LayoutGrid size={18} color="#f59e0b" /> Cover Art Wall &amp; Poster
            <span style={{ fontSize: '0.78rem', fontWeight: 500, color: 'var(--text-muted)' }}>
              ({pool.length} matching · {dims.cols}×{dims.rows})
            </span>
          </h2>
          <button type="button" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: 12 }}>
          {/* Filter Controls */}
          <div
            style={{
              background: 'var(--bg-input)',
              border: '1px solid var(--border)',
              borderRadius: 12,
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <input
                className="input"
                placeholder="Search artist, title, label… (e.g. Pink Floyd)"
                value={filter.q}
                onChange={(e) => {
                  setFilter((f) => ({ ...f, q: e.target.value }))
                  if (e.target.value.trim()) setPresetId('auto')
                }}
                style={{ flex: '1 1 200px', padding: '6px 10px', fontSize: '0.84rem' }}
              />

              <select
                className="select"
                style={{ width: 'auto', maxWidth: 200, padding: '6px 10px', fontSize: '0.82rem' }}
                value={filter.artist}
                onChange={(e) => {
                  setFilter((f) => ({ ...f, artist: e.target.value }))
                  if (e.target.value !== 'all') setPresetId('auto')
                }}
              >
                <option value="all">All Artists ({facets.artists.length})</option>
                {facets.artists.map((a) => (
                  <option key={a.name} value={a.name}>
                    {a.name} ({a.count})
                  </option>
                ))}
              </select>

              <select
                className="select"
                style={{ width: 'auto', padding: '6px 10px', fontSize: '0.82rem' }}
                value={filter.media}
                onChange={(e) => setFilter((f) => ({ ...f, media: e.target.value }))}
              >
                <option value="all">All Media</option>
                <option value="vinyl">Vinyl</option>
                <option value="cd">CD</option>
                <option value="cassette">Tape</option>
                <option value="other">Other</option>
              </select>

              {facets.decades.length > 0 && (
                <select
                  className="select"
                  style={{ width: 'auto', padding: '6px 10px', fontSize: '0.82rem' }}
                  value={filter.decade}
                  onChange={(e) => setFilter((f) => ({ ...f, decade: e.target.value }))}
                >
                  <option value="all">All Decades</option>
                  {facets.decades.map((d) => (
                    <option key={d.name} value={d.name}>
                      {d.name} ({d.count})
                    </option>
                  ))}
                </select>
              )}

              <select
                className="select"
                style={{ width: 'auto', padding: '6px 10px', fontSize: '0.82rem' }}
                value={filter.demand}
                onChange={(e) => setFilter((f) => ({ ...f, demand: e.target.value as 'all' | DemandTier }))}
              >
                <option value="all">All Demand</option>
                <option value="grail">Grail ({facets.demandCounts.grail})</option>
                <option value="sought">Sought ({facets.demandCounts.sought})</option>
                <option value="steady">Steady ({facets.demandCounts.steady})</option>
                <option value="common">Common ({facets.demandCounts.common})</option>
              </select>

              {customFolders.length > 0 && (
                <select
                  className="select"
                  style={{ width: 'auto', padding: '6px 10px', fontSize: '0.82rem' }}
                  value={filter.circles[0] || 'all'}
                  onChange={(e) =>
                    setFilter((f) => ({
                      ...f,
                      circles: e.target.value === 'all' ? [] : [e.target.value],
                    }))
                  }
                >
                  <option value="all">All Circles</option>
                  {customFolders.map((c) => (
                    <option key={c} value={c}>
                      Circle: {c}
                    </option>
                  ))}
                </select>
              )}

              {facets.locations.length > 0 && (
                <select
                  className="select"
                  style={{ width: 'auto', maxWidth: 190, padding: '6px 10px', fontSize: '0.82rem' }}
                  value={filter.location}
                  onChange={(e) => setFilter((f) => ({ ...f, location: e.target.value }))}
                >
                  <option value="all">All Locations</option>
                  {facets.locations.map((loc) => (
                    <option key={loc.label} value={loc.label}>
                      {loc.depth > 0 ? `${'  '.repeat(loc.depth)}↳ ` : ''}
                      {loc.label} ({loc.count})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  className={`pill ${filter.signedOnly ? 'active' : ''}`}
                  style={{ padding: '4px 10px', fontSize: '0.76rem' }}
                  onClick={() => setFilter((f) => ({ ...f, signedOnly: !f.signedOnly }))}
                >
                  Signed Only
                </button>
                <button
                  type="button"
                  className={`pill ${filter.forSaleOnly ? 'active' : ''}`}
                  style={{ padding: '4px 10px', fontSize: '0.76rem' }}
                  onClick={() => setFilter((f) => ({ ...f, forSaleOnly: !f.forSaleOnly }))}
                >
                  For Sale Only
                </button>
                {hasInitial && initialFilter && (
                  <button
                    type="button"
                    className="pill"
                    style={{
                      padding: '4px 10px',
                      fontSize: '0.76rem',
                      borderColor: 'rgba(245, 158, 11, 0.5)',
                      color: '#fcd34d',
                    }}
                    onClick={() => {
                      setFilter({ ...initialFilter })
                      setPresetId('auto')
                    }}
                  >
                    <Sparkles size={11} /> Match Collection View
                  </button>
                )}
                {activeCount > 0 && (
                  <button
                    type="button"
                    className="pill"
                    style={{ padding: '4px 10px', fontSize: '0.76rem', color: 'var(--text-muted)' }}
                    onClick={() => {
                      setFilter({ ...EMPTY_FILTER })
                      setPresetId('4x4')
                    }}
                  >
                    <RotateCcw size={11} /> Reset
                  </button>
                )}
              </div>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  className={`pill ${presetId === 'auto' ? 'active' : ''}`}
                  style={{ padding: '4px 9px', fontSize: '0.76rem' }}
                  onClick={() => setPresetId('auto')}
                  title="Automatically size the grid to fit the matching covers"
                >
                  Auto ({dims.cols}×{dims.rows})
                </button>
                {FIXED_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`pill ${presetId === p.id ? 'active' : ''}`}
                    style={{ padding: '4px 9px', fontSize: '0.76rem' }}
                    onClick={() => setPresetId(p.id)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Action Row */}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', cursor: 'pointer' }}>
              <input type="checkbox" checked={showHeader} onChange={(e) => setShowHeader(e.target.checked)} />
              <span>Include title banner</span>
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSeed((s) => s + 1)}>
                <Shuffle size={14} /> Shuffle Order
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={rendering || picked.length === 0}
                onClick={handleDownload}
              >
                <Download size={14} /> {rendering ? 'Rendering…' : 'Download PNG'}
              </button>
            </div>
          </div>

          {/* Preview Canvas */}
          <div
            style={{
              background: '#090a0d',
              borderRadius: 12,
              border: '1px solid var(--border)',
              padding: 10,
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              minHeight: 240,
              overflow: 'hidden',
            }}
          >
            {picked.length === 0 ? (
              <div style={{ color: 'var(--text-dim)', fontSize: '0.88rem' }}>
                No records with cover art match those filters.
              </div>
            ) : (
              <canvas
                ref={canvasRef}
                style={{ maxWidth: '100%', maxHeight: '52dvh', height: 'auto', borderRadius: 8, display: 'block' }}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
