import { PointerEvent, useEffect, useRef, useState } from 'react'
import { Check, RotateCcw, RotateCw, X, ZoomIn } from 'lucide-react'

interface Props {
  file: File
  initialCaption: string
  onCancel: () => void
  onConfirm: (blob: Blob, caption: string) => Promise<void>
}

type AspectMode = 'original' | '1:1' | '4:3' | '3:4'

const FIXED_RATIO: Record<Exclude<AspectMode, 'original'>, number> = {
  '1:1': 1,
  '4:3': 4 / 3,
  '3:4': 3 / 4,
}

function getEffectiveRatio(aspect: AspectMode, srcW: number, srcH: number): number {
  if (aspect === 'original') {
    return srcH > 0 ? srcW / srcH : 1
  }
  return FIXED_RATIO[aspect]
}

function getPreviewDimensions(ratio: number): { cw: number; ch: number } {
  const maxBox = 320
  if (ratio >= 1) {
    return { cw: maxBox, ch: Math.max(96, Math.round(maxBox / ratio)) }
  }
  return { cw: Math.max(96, Math.round(maxBox * ratio)), ch: maxBox }
}

export function PhotoCropModal({ file, initialCaption, onCancel, onConfirm }: Props) {
  const [imgEl, setImgEl] = useState<HTMLImageElement | null>(null)
  const [rotation, setRotation] = useState(0) // 0, 90, 180, 270
  const [zoom, setZoom] = useState(1)
  const [offset, setOffset] = useState({ x: 0, y: 0 })
  const [aspect, setAspect] = useState<AspectMode>('1:1')
  const [caption, setCaption] = useState(initialCaption)
  const [saving, setSaving] = useState(false)

  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  })

  useEffect(() => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      setImgEl(img)
      const natRatio = img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1
      if (natRatio > 1.45 || natRatio < 0.68) {
        setAspect('original')
      }
    }
    img.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])

  // Render preview canvas whenever image, rotation, zoom, offset, or aspect changes
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !imgEl) return
    const rad = (rotation * Math.PI) / 180
    const swapped = rotation % 180 !== 0
    const srcW = swapped ? imgEl.naturalHeight : imgEl.naturalWidth
    const srcH = swapped ? imgEl.naturalWidth : imgEl.naturalHeight
    const ratio = getEffectiveRatio(aspect, srcW, srcH)
    const { cw, ch } = getPreviewDimensions(ratio)
    canvas.width = cw
    canvas.height = ch

    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#090a0d'
    ctx.fillRect(0, 0, cw, ch)

    // Cover-fit scale so the crop box is always filled at zoom = 1
    const baseScale = Math.max(cw / srcW, ch / srcH)
    const scale = baseScale * zoom

    ctx.save()
    ctx.translate(cw / 2 + offset.x, ch / 2 + offset.y)
    ctx.rotate(rad)
    ctx.scale(scale, scale)
    ctx.drawImage(imgEl, -imgEl.naturalWidth / 2, -imgEl.naturalHeight / 2)
    ctx.restore()

    // Subtle rule-of-thirds crop grid
    ctx.strokeStyle = 'rgba(255,255,255,0.22)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(cw / 3, 0)
    ctx.lineTo(cw / 3, ch)
    ctx.moveTo((2 * cw) / 3, 0)
    ctx.lineTo((2 * cw) / 3, ch)
    ctx.moveTo(0, ch / 3)
    ctx.lineTo(cw, ch / 3)
    ctx.moveTo(0, (2 * ch) / 3)
    ctx.lineTo(cw, (2 * ch) / 3)
    ctx.stroke()
  }, [imgEl, rotation, zoom, offset, aspect])

  function handlePointerDown(e: PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId)
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    }
  }

  function handlePointerMove(e: PointerEvent<HTMLCanvasElement>) {
    if (!dragRef.current.active) return
    const dx = e.clientX - dragRef.current.startX
    const dy = e.clientY - dragRef.current.startY
    setOffset({ x: dragRef.current.origX + dx, y: dragRef.current.origY + dy })
  }

  function handlePointerUp() {
    dragRef.current.active = false
  }

  async function handleSave() {
    if (!imgEl) return
    setSaving(true)
    try {
      const rad = (rotation * Math.PI) / 180
      const swapped = rotation % 180 !== 0
      const srcW = swapped ? imgEl.naturalHeight : imgEl.naturalWidth
      const srcH = swapped ? imgEl.naturalWidth : imgEl.naturalHeight
      const ratio = getEffectiveRatio(aspect, srcW, srcH)
      const maxOut = aspect === 'original' ? 1600 : 1400
      const outW = ratio >= 1 ? maxOut : Math.max(320, Math.round(maxOut * ratio))
      const outH = ratio >= 1 ? Math.max(320, Math.round(maxOut / ratio)) : maxOut
      const { cw: previewW } = getPreviewDimensions(ratio)
      const scaleFactor = outW / previewW

      const outCanvas = document.createElement('canvas')
      outCanvas.width = outW
      outCanvas.height = outH
      const ctx = outCanvas.getContext('2d')!
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, outW, outH)

      const baseScale = Math.max(outW / srcW, outH / srcH)
      const scale = baseScale * zoom

      ctx.save()
      ctx.translate(outW / 2 + offset.x * scaleFactor, outH / 2 + offset.y * scaleFactor)
      ctx.rotate(rad)
      ctx.scale(scale, scale)
      ctx.drawImage(imgEl, -imgEl.naturalWidth / 2, -imgEl.naturalHeight / 2)
      ctx.restore()

      const blob = await new Promise<Blob>((resolve, reject) => {
        outCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Failed to encode image'))),
          'image/jpeg',
          0.86
        )
      })
      await onConfirm(blob, caption)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="modal-backdrop"
      style={{ zIndex: 90, alignItems: 'center', padding: 14 }}
      onClick={(e) => {
        e.stopPropagation()
        if (!saving) onCancel()
      }}
    >
      <div
        className="modal-panel"
        style={{ maxWidth: 440, borderRadius: 18 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>Crop &amp; Rotate Photo</h3>
          <button type="button" disabled={saving} onClick={onCancel} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body" style={{ alignItems: 'center', gap: 14 }}>
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{
              maxWidth: '100%',
              maxHeight: 320,
              borderRadius: 12,
              border: '2px solid var(--accent)',
              touchAction: 'none',
              cursor: 'grab',
              display: 'block',
            }}
          />

          <p style={{ fontSize: '0.78rem', color: 'var(--text-dim)', textAlign: 'center' }}>
            Drag to position · Pinch/slider to zoom · Tap rotate
          </p>

          {/* Controls: Rotate + Aspect */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center', width: '100%' }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setRotation((r) => (r + 270) % 360)
                setOffset({ x: 0, y: 0 })
              }}
            >
              <RotateCcw size={15} /> 90° L
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setRotation((r) => (r + 90) % 360)
                setOffset({ x: 0, y: 0 })
              }}
            >
              <RotateCw size={15} /> 90° R
            </button>
            {(['original', '1:1', '4:3', '3:4'] as AspectMode[]).map((m) => (
              <button
                key={m}
                type="button"
                className={`pill ${aspect === m ? 'active' : ''}`}
                onClick={() => {
                  setAspect(m)
                  setZoom(1)
                  setOffset({ x: 0, y: 0 })
                }}
              >
                {m === 'original' ? 'Full' : m}
              </button>
            ))}
          </div>

          {/* Zoom Slider */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%' }}>
            <ZoomIn size={16} color="#9ca3af" />
            <input
              type="range"
              min={0.5}
              max={3.5}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(parseFloat(e.target.value))}
              style={{ flex: 1, accentColor: 'var(--accent)' }}
            />
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', minWidth: 38, textAlign: 'right' }}>
              {zoom.toFixed(1)}x
            </span>
          </div>

          {/* Caption */}
          <div className="field" style={{ width: '100%' }}>
            <label>Caption (optional)</label>
            <textarea
              className="textarea"
              rows={2}
              maxLength={200}
              placeholder="e.g. Signed front sleeve, Coloured vinyl"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              style={{ minHeight: 56 }}
            />
          </div>

          <div style={{ display: 'flex', gap: 10, width: '100%', justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" disabled={saving} onClick={onCancel}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={saving || !imgEl} onClick={handleSave}>
              <Check size={16} /> {saving ? 'Uploading…' : 'Save Photo'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
