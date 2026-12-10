import { useEffect, useId, useRef, useState } from 'react'
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode'
import { CameraOff, Flashlight, FlashlightOff } from 'lucide-react'

interface Props {
  onDetected: (barcode: string) => void
}

interface NativeBarcodeDetector {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue: string }>>
}

type NativeBarcodeDetectorCtor = new (opts?: { formats?: string[] }) => NativeBarcodeDetector

function getNativeDetectorCtor(): NativeBarcodeDetectorCtor | null {
  const w = window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor }
  return typeof w.BarcodeDetector === 'function' ? w.BarcodeDetector : null
}

export function BarcodeScanner({ onDetected }: Props) {
  const rawId = useId()
  const regionId = `qr-reader-${rawId.replace(/:/g, '')}`
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const trackRef = useRef<MediaStreamTrack | null>(null)
  const onDetectedRef = useRef(onDetected)
  onDetectedRef.current = onDetected

  const [useNative] = useState(() => Boolean(getNativeDetectorCtor()))
  const [torchSupported, setTorchSupported] = useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Path A: Native Android Chrome HD Camera + MLKit BarcodeDetector (fast, sharp, autofocus + torch)
  useEffect(() => {
    if (!useNative) return
    const DetectorCtor = getNativeDetectorCtor()
    if (!DetectorCtor) return

    let active = true
    let detected = false
    let stream: MediaStream | null = null
    let timer: number | null = null

    const detector = new DetectorCtor({
      formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'],
    })

    const cleanup = () => {
      if (timer !== null) {
        window.clearInterval(timer)
        timer = null
      }
      if (stream) {
        stream.getTracks().forEach((t) => t.stop())
        stream = null
      }
      trackRef.current = null
    }

    navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
      })
      .then(async (s) => {
        if (!active) {
          s.getTracks().forEach((t) => t.stop())
          return
        }
        stream = s
        const track = s.getVideoTracks()[0]
        trackRef.current = track || null

        if (track) {
          const caps = (track.getCapabilities?.() || {}) as Record<string, unknown>
          if (caps.torch) setTorchSupported(true)
          // Request continuous autofocus if supported by the rear camera
          if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
            track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {})
          }
        }

        const video = videoRef.current
        if (!video) return
        video.srcObject = s
        await video.play()

        let busy = false
        const invCanvas = document.createElement('canvas')
        const invCtx = invCanvas.getContext('2d')

        timer = window.setInterval(async () => {
          if (!active || detected || busy || !videoRef.current || videoRef.current.readyState < 2) return
          busy = true
          try {
            const vid = videoRef.current
            let barcodes = await detector.detect(vid)

            // Automatic inverted-barcode pass for white-on-black dark vinyl sleeves
            if ((!barcodes || barcodes.length === 0) && invCtx && vid.videoWidth > 0 && vid.videoHeight > 0) {
              const targetW = Math.min(960, vid.videoWidth)
              const targetH = Math.round((vid.videoHeight * targetW) / vid.videoWidth)
              if (invCanvas.width !== targetW || invCanvas.height !== targetH) {
                invCanvas.width = targetW
                invCanvas.height = targetH
              }
              invCtx.filter = 'invert(1) grayscale(1) contrast(1.5)'
              invCtx.drawImage(vid, 0, 0, targetW, targetH)
              barcodes = await detector.detect(invCanvas)
            }

            if (active && !detected && barcodes && barcodes.length > 0 && barcodes[0].rawValue) {
              detected = true
              const code = barcodes[0].rawValue.trim()
              cleanup()
              onDetectedRef.current(code)
            }
          } catch {
            // ignore transient frame errors
          } finally {
            busy = false
          }
        }, 150)
      })
      .catch((err: unknown) => {
        if (!active) return
        const msg = err instanceof Error ? err.message : String(err)
        setError(
          msg.includes('NotAllowedError') || msg.includes('Permission')
            ? 'Camera permission was denied. Allow camera access or type the barcode manually below.'
            : 'Could not start rear camera. Make sure you are on HTTPS or enter the barcode manually below.'
        )
      })

    return () => {
      active = false
      cleanup()
    }
  }, [useNative])

  // Path B: Fallback to html5-qrcode on browsers without native BarcodeDetector
  useEffect(() => {
    if (useNative) return
    let active = true
    let detected = false
    let started = false
    const html5QrCode = new Html5Qrcode(regionId, {
      formatsToSupport: [
        Html5QrcodeSupportedFormats.EAN_13,
        Html5QrcodeSupportedFormats.EAN_8,
        Html5QrcodeSupportedFormats.UPC_A,
        Html5QrcodeSupportedFormats.UPC_E,
        Html5QrcodeSupportedFormats.CODE_128,
        Html5QrcodeSupportedFormats.CODE_39,
      ],
      verbose: false,
    })

    const stopAndClear = async () => {
      if (!started) return
      started = false
      try {
        await html5QrCode.stop()
      } catch {
        // already stopped
      }
      try {
        html5QrCode.clear()
      } catch {
        // ignore clear error
      }
    }

    html5QrCode
      .start(
        { facingMode: 'environment' },
        {
          fps: 12,
          qrbox: (vw, vh) => ({ width: Math.round(vw * 0.88), height: Math.round(vh * 0.45) }),
          aspectRatio: 1.5,
        },
        (decodedText) => {
          if (!active || detected) return
          detected = true
          const code = decodedText.trim()
          stopAndClear().finally(() => {
            if (active) onDetectedRef.current(code)
          })
        },
        () => {
          // ignore frame scan misses
        }
      )
      .then(() => {
        started = true
        if (!active) {
          stopAndClear()
        }
      })
      .catch((err: unknown) => {
        if (!active) return
        const msg = err instanceof Error ? err.message : String(err)
        setError(
          msg.includes('NotAllowedError') || msg.includes('Permission')
            ? 'Camera permission was denied. Allow camera access or type the barcode manually below.'
            : 'Could not start rear camera. Make sure you are on HTTPS or enter the barcode manually below.'
        )
      })

    return () => {
      active = false
      stopAndClear()
    }
  }, [useNative, regionId])

  async function toggleTorch() {
    const track = trackRef.current
    if (!track) return
    const next = !torchOn
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] })
      setTorchOn(next)
    } catch {
      // ignore if device rejects torch
    }
  }

  if (error) {
    return (
      <div
        className="card"
        style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, textAlign: 'center' }}
      >
        <CameraOff size={28} color="#f59e0b" />
        <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>{error}</p>
      </div>
    )
  }

  if (useNative) {
    return (
      <div>
        <div className="scanner-box" style={{ position: 'relative', aspectRatio: '4 / 3' }}>
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
          {/* Targeting guide */}
          <div
            style={{
              position: 'absolute',
              inset: '28% 8%',
              border: '2px solid rgba(245, 158, 11, 0.85)',
              borderRadius: 10,
              boxShadow: '0 0 0 9999px rgba(0,0,0,0.32)',
              pointerEvents: 'none',
            }}
          >
            <div
              style={{
                position: 'absolute',
                left: 8,
                right: 8,
                top: '50%',
                height: 2,
                background: 'rgba(245, 158, 11, 0.75)',
              }}
            />
          </div>
          {torchSupported && (
            <button
              type="button"
              onClick={toggleTorch}
              style={{
                position: 'absolute',
                top: 10,
                right: 10,
                background: torchOn ? 'var(--accent)' : 'rgba(12,13,16,0.75)',
                color: torchOn ? '#0c0d10' : '#fff',
                borderRadius: 999,
                padding: '7px 12px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: '0.78rem',
                fontWeight: 700,
              }}
            >
              {torchOn ? <FlashlightOff size={15} /> : <Flashlight size={15} />}
              {torchOn ? 'Light Off' : 'Light'}
            </button>
          )}
        </div>
        <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', textAlign: 'center', marginTop: 8 }}>
          Hold steady 15–25 cm from the barcode (HD autofocus active).
        </p>
      </div>
    )
  }

  return (
    <div>
      <div id={regionId} className="scanner-box" />
      <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', textAlign: 'center', marginTop: 8 }}>
        Point your camera at the barcode on the vinyl, CD, or cassette sleeve.
      </p>
    </div>
  )
}
