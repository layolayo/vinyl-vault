import { useEffect, useMemo, useRef, useState } from 'react'
import { Download, LayoutGrid, Shuffle, X } from 'lucide-react'
import { api } from '../api'
import { getDemandInfo, type CollectionItem } from '../types'

interface Props {
  items: CollectionItem[]
  ownerName: string
  customFolders?: string[]
  onClose: () => void
}

type GridPreset = { id: string; label: string; cols: number; rows: number }
const PRESETS: GridPreset[] = [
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

export function CoverWallModal({ items, ownerName, customFolders = [], onClose }: Props) {
  const [sourceFilter, setSourceFilter] = useState<string>('all')
  const [preset, setPreset] = useState<GridPreset>(PRESETS[1]) // 4x4 default
  const [showHeader, setShowHeader] = useState(true)
  const [seed, setSeed] = useState(0)
  const [rendering, setRendering] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  const pool = useMemo(() => {
    const withArt = items.filter((it) => it.cover_url || it.thumb_url)
    let filtered = withArt
    if (sourceFilter === 'vinyl') filtered = withArt.filter((x) => x.media_type === 'vinyl')
    else if (sourceFilter === 'cd') filtered = withArt.filter((x) => x.media_type === 'cd')
    else if (sourceFilter === 'signed') filtered = withArt.filter((x) => x.is_signed)
    else if (sourceFilter === 'grail') filtered = withArt.filter((x) => getDemandInfo(x.community_want, x.community_have)?.tier === 'grail')
    else if (sourceFilter.startsWith('circle:')) {
      const c = sourceFilter.slice(7)
      filtered = withArt.filter((x) => (x.folders || []).includes(c))
    }
    // Dedupe by master/title so the wall looks varied
    const seen = new Set<string>()
    const deduped: CollectionItem[] = []
    for (const it of filtered) {
      const k = it.discogs_master_id ? `m:${it.discogs_master_id}` : `${it.artist.toLowerCase()}::${it.title.toLowerCase()}`
      if (!seen.has(k)) {
        seen.add(k)
        deduped.push(it)
      }
    }
    if (seed === 0) return deduped
    // Deterministic-ish Fisher-Yates shuffle on seed bump
    const copy = [...deduped]
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[copy[i], copy[j]] = [copy[j], copy[i]]
    }
    return copy
  }, [items, sourceFilter, seed])

  const picked = useMemo(() => pool.slice(0, preset.cols * preset.rows), [pool, preset])

  useEffect(() => {
    let cancelled = false
    async function draw() {
      const canvas = canvasRef.current
      if (!canvas) return
      setRendering(true)

      const tile = preset.cols >= 8 ? 220 : preset.cols >= 6 ? 260 : 320
      const gap = 8
      const pad = 28
      const headerH = showHeader ? 72 : 0
      const w = pad * 2 + preset.cols * tile + (preset.cols - 1) * gap
      const h = pad * 2 + headerH + preset.rows * tile + (preset.rows - 1) * gap

      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) return

      // Rich dark backdrop
      const grad = ctx.createLinearGradient(0, 0, w, h)
      grad.addColorStop(0, '#0c0d10')
      grad.addColorStop(1, '#161822')
      ctx.fillStyle = grad
      ctx.fillRect(0, 0, w, h)

      if (showHeader) {
        const filterLabel =
          sourceFilter === 'all'
            ? `${pool.length} Records`
            : sourceFilter === 'grail'
              ? `Grails (${pool.length})`
              : sourceFilter === 'signed'
                ? `Signed (${pool.length})`
                : sourceFilter.startsWith('circle:')
                  ? `${sourceFilter.slice(7)} (${pool.length})`
                  : `${sourceFilter.toUpperCase()} (${pool.length})`
        ctx.fillStyle = '#f9fafb'
        ctx.font = '800 30px system-ui, -apple-system, sans-serif'
        ctx.fillText(`${ownerName}'s VinylVault`, pad, pad + 32)
        ctx.fillStyle = '#f59e0b'
        ctx.font = '600 18px system-ui, -apple-system, sans-serif'
        ctx.fillText(filterLabel, pad, pad + 58)
      }

      // Load cover images via same-origin proxy (falls back gracefully to direct URL)
      const imgs = await Promise.all(
        picked.map((it) => {
          const raw = it.cover_url || it.thumb_url
          if (!raw) return Promise.resolve(null)
          const src = raw.startsWith('http') ? api.proxyImageSrc(raw) : raw
          return loadImage(src)
        })
      )
      if (cancelled) return

      for (let i = 0; i < preset.cols * preset.rows; i++) {
        const r = Math.floor(i / preset.cols)
        const c = i % preset.cols
        const x = pad + c * (tile + gap)
        const y = pad + headerH + r * (tile + gap)

        ctx.fillStyle = '#14161f'
        ctx.fillRect(x, y, tile, tile)

        const img = imgs[i]
        if (img && img.naturalWidth > 0) {
          // Cover-crop square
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
  }, [picked, preset, showHeader, ownerName, sourceFilter, pool.length])

  function handleDownload() {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.toBlob((blob) => {
      if (!blob) return
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `vinylvault-wall-${preset.id}.png`
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }, 'image/png')
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 820 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 style={{ fontSize: '1.05rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <LayoutGrid size={18} color="#f59e0b" /> Cover Art Wall &amp; Poster
          </h2>
          <button type="button" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body" style={{ gap: 14 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <select
                className="select"
                style={{ width: 'auto', padding: '6px 10px', fontSize: '0.82rem' }}
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
              >
                <option value="all">All Covers ({items.filter((x) => x.cover_url || x.thumb_url).length})</option>
                <option value="vinyl">Vinyl Only</option>
                <option value="cd">CDs Only</option>
                <option value="signed">Signed Only</option>
                <option value="grail">Grails Only</option>
                {customFolders.map((f) => (
                  <option key={f} value={`circle:${f}`}>
                    Circle: {f}
                  </option>
                ))}
              </select>

              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`pill ${preset.id === p.id ? 'active' : ''}`}
                  style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                  onClick={() => setPreset(p)}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', cursor: 'pointer' }}>
                <input type="checkbox" checked={showHeader} onChange={(e) => setShowHeader(e.target.checked)} />
                <span>Title</span>
              </label>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSeed((s) => s + 1)}>
                <Shuffle size={14} /> Shuffle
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

          <div
            style={{
              background: '#090a0d',
              borderRadius: 12,
              border: '1px solid var(--border)',
              padding: 10,
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'center',
              minHeight: 260,
              overflow: 'hidden',
            }}
          >
            {picked.length === 0 ? (
              <div style={{ color: 'var(--text-dim)', fontSize: '0.88rem' }}>
                No records with cover art match this filter.
              </div>
            ) : (
              <canvas
                ref={canvasRef}
                style={{ maxWidth: '100%', maxHeight: '58dvh', height: 'auto', borderRadius: 8, display: 'block' }}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
