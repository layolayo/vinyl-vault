import { useEffect, useRef, useState } from 'react'
import { Camera, RefreshCw, X } from 'lucide-react'

interface Props {
  onCancel: () => void
  onCapture: (file: File) => void
  onUseSystemCamera?: () => void
}

export function CameraCaptureModal({ onCancel, onCapture, onUseSystemCamera }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | undefined>(undefined)
  const [activeDeviceId, setActiveDeviceId] = useState<string | undefined>(undefined)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false

    async function startCamera(deviceId?: string) {
      setReady(false)
      setError('')
      // Stop any existing stream first
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop())
        streamRef.current = null
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera access is not supported in this browser.')
        return
      }

      const constraints: MediaStreamConstraints = {
        audio: false,
        video: deviceId
          ? { deviceId: { exact: deviceId }, width: { ideal: 1920 }, height: { ideal: 1080 } }
          : { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      }

      try {
        let stream: MediaStream
        try {
          stream = await navigator.mediaDevices.getUserMedia(constraints)
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false })
        }
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        const trackDeviceId = stream.getVideoTracks()[0]?.getSettings?.()?.deviceId
        if (!cancelled) setActiveDeviceId(trackDeviceId)
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play().catch(() => {})
        }
        setReady(true)

        // Enumerate cameras now that permission is granted
        const all = await navigator.mediaDevices.enumerateDevices().catch(() => [])
        const cams = all.filter((d) => d.kind === 'videoinput')
        if (!cancelled) setDevices(cams)
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : 'Could not access camera'
          setError(
            msg.toLowerCase().includes('notfound') || msg.toLowerCase().includes('requested device')
              ? 'No camera detected on this device.'
              : msg.toLowerCase().includes('notallowed') || msg.toLowerCase().includes('permission')
                ? 'Camera permission was denied. Allow camera access in your browser settings and try again.'
                : `Could not open camera: ${msg}`
          )
        }
      }
    }

    startCamera(selectedDeviceId)

    return () => {
      cancelled = true
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop())
        streamRef.current = null
      }
    }
  }, [selectedDeviceId])

  function handleSwitchCamera() {
    if (devices.length < 2) return
    const curIdx = devices.findIndex((d) => d.deviceId === (activeDeviceId || selectedDeviceId))
    const nextIdx = curIdx >= 0 ? (curIdx + 1) % devices.length : 1
    setSelectedDeviceId(devices[nextIdx].deviceId)
  }

  function handleSnap() {
    const video = videoRef.current
    if (!video || !video.videoWidth || !video.videoHeight) return

    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)

    canvas.toBlob(
      (blob) => {
        if (!blob) return
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => t.stop())
          streamRef.current = null
        }
        const file = new File([blob], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' })
        onCapture(file)
      },
      'image/jpeg',
      0.92
    )
  }

  return (
    <div
      className="modal-backdrop"
      style={{ zIndex: 85, alignItems: 'center', padding: 16 }}
      onClick={(e) => {
        e.stopPropagation()
        onCancel()
      }}
    >
      <div
        className="modal-panel"
        style={{ maxWidth: 640, width: '100%' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h2 style={{ fontSize: '1rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Camera size={17} /> Take Photo
          </h2>
          <button type="button" onClick={onCancel} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div
            style={{
              position: 'relative',
              width: '100%',
              aspectRatio: '4 / 3',
              maxHeight: '56dvh',
              background: '#000',
              borderRadius: 12,
              overflow: 'hidden',
              border: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {error ? (
              <div style={{ padding: 20, textAlign: 'center', color: '#fca5a5', fontSize: '0.88rem', maxWidth: 380, display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
                <div>{error}</div>
                {onUseSystemCamera && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={onUseSystemCamera}>
                    Use System Camera
                  </button>
                )}
              </div>
            ) : (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
                {!ready && (
                  <div style={{ position: 'absolute', color: 'var(--text-muted)', fontSize: '0.86rem' }}>
                    Starting camera…
                  </div>
                )}
              </>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <div>
              {devices.length > 1 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleSwitchCamera}
                >
                  <RefreshCw size={14} /> Switch Camera
                </button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={!ready || Boolean(error)}
                onClick={handleSnap}
              >
                <Camera size={14} /> Capture
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
