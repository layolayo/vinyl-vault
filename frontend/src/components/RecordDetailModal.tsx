import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowLeftRight, Camera, Check, Disc3, ExternalLink, ImagePlus, Lock, Pencil, PenTool, Play, RefreshCw, Search, Tag, Trash2, X } from 'lucide-react'
import { api } from '../api'
import {
  CONDITIONS,
  CONDITION_LABELS,
  currencySymbol,
  formatBadge,
  formatMoney,
  getDemandInfo,
  sectionDiscLabel,
  vinylRpmInfo,
  type CollectionItem,
  type ItemPhoto,
  type LookupResult,
  type MediaType,
  type ReleaseDetail,
} from '../types'
import { PhotoCropModal } from './PhotoCropModal'
import { CameraCaptureModal } from './CameraCaptureModal'
import { DiscogsListingModal } from './DiscogsListingModal'
import { ReleaseInspector } from './ReleaseInspector'

interface Props {
  item: CollectionItem
  customFolders?: string[]
  knownLocations?: string[]
  publicShareSlug?: string
  initialEditing?: boolean
  onClose: () => void
  onUpdated: (item: CollectionItem) => void
  onDeleted: (id: string) => void
  onQuickFilter?: (filter: { q?: string; genre?: string; circle?: string }) => void
  notify: (msg: string) => void
}

export function RecordDetailModal({ item, customFolders = [], knownLocations = [], publicShareSlug = '', initialEditing = false, onClose, onUpdated, onDeleted, onQuickFilter, notify }: Props) {
  const [editing, setEditing] = useState(initialEditing)
  const [detailTab, setDetailTab] = useState<'overview' | 'tracks' | 'pressing' | 'photos' | 'listen'>('overview')
  const [pressingDetail, setPressingDetail] = useState<ReleaseDetail | null>(null)
  const [loadingPressing, setLoadingPressing] = useState(false)
  const [pressingError, setPressingError] = useState('')
  const [refPhotoZoom, setRefPhotoZoom] = useState<string | null>(null)
  const [switching, setSwitching] = useState(false)
  const [switchQuery, setSwitchQuery] = useState('')
  const [switchSearching, setSwitchSearching] = useState(false)
  const [switchResults, setSwitchResults] = useState<LookupResult[]>([])
  const [switchLoadingDetail, setSwitchLoadingDetail] = useState(false)
  const [switchDetail, setSwitchDetail] = useState<ReleaseDetail | null>(null)
  const [switchSaving, setSwitchSaving] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [listingModalOpen, setListingModalOpen] = useState(false)

  // Photos & Signatures
  const [photos, setPhotos] = useState<ItemPhoto[]>([])
  const [pendingPhotoFile, setPendingPhotoFile] = useState<File | null>(null)
  const [pendingIsSignature, setPendingIsSignature] = useState(false)
  const [cameraOpen, setCameraOpen] = useState(false)
  const [photoCaption, setPhotoCaption] = useState(item.is_signed ? 'Signed sleeve' : '')
  const [lightboxPhoto, setLightboxPhoto] = useState<ItemPhoto | null>(null)
  const [editingPhotoNote, setEditingPhotoNote] = useState(false)
  const [lightboxNoteDraft, setLightboxNoteDraft] = useState('')
  const [savingPhotoNote, setSavingPhotoNote] = useState(false)
  const [coverZoomOpen, setCoverZoomOpen] = useState(false)
  const cameraInputRef = useRef<HTMLInputElement | null>(null)
  const galleryInputRef = useRef<HTMLInputElement | null>(null)
  const signaturePhotos = photos.filter((p) => p.is_signature)

  useEffect(() => {
    api
      .listPhotos(item.id)
      .then((res) => setPhotos(res.photos || []))
      .catch(() => {})
  }, [item.id])

  useEffect(() => {
    setPressingDetail(null)
    setPressingError('')
  }, [item.discogs_release_id])

  async function openPressingTab() {
    setDetailTab('pressing')
    if (pressingDetail || loadingPressing || !item.discogs_release_id) return
    setLoadingPressing(true)
    setPressingError('')
    try {
      const d = await api.lookupDiscogsRelease(item.discogs_release_id)
      setPressingDetail(d)
    } catch (err) {
      setPressingError(err instanceof Error ? err.message : 'Could not load pressing details from Discogs')
    } finally {
      setLoadingPressing(false)
    }
  }

  function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setPendingPhotoFile(file)
  }

  function triggerTakePhoto(isSig: boolean, defaultCaption: string) {
    setPendingIsSignature(isSig)
    setPhotoCaption(defaultCaption)
    if (typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function') {
      setCameraOpen(true)
    } else {
      cameraInputRef.current?.click()
    }
  }

  async function handleCroppedUpload(blob: Blob, caption: string) {
    try {
      const created = await api.uploadPhoto(item.id, blob, caption, pendingIsSignature)
      setPhotos((prev) => [...prev, created])
      setPendingPhotoFile(null)
      setPendingIsSignature(false)
      setPhotoCaption('')
      notify(created.is_signature ? 'Signature photo saved' : 'Photo saved')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Photo upload failed')
    }
  }

  async function handleSavePhotoNote(e: FormEvent) {
    e.preventDefault()
    if (!lightboxPhoto) return
    setSavingPhotoNote(true)
    try {
      const updated = await api.updatePhoto(lightboxPhoto.id, { caption: lightboxNoteDraft })
      setPhotos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
      setLightboxPhoto(updated)
      setEditingPhotoNote(false)
      notify('Photo note saved')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save photo note')
    } finally {
      setSavingPhotoNote(false)
    }
  }

  async function handleTogglePhotoSignature(photo: ItemPhoto) {
    try {
      const updated = await api.updatePhoto(photo.id, { is_signature: !photo.is_signature })
      setPhotos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
      setLightboxPhoto(updated)
      notify(updated.is_signature ? 'Marked as signature photo' : 'Removed signature flag')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update photo')
    }
  }

  async function handleDeletePhoto(photoId: string) {
    try {
      await api.deletePhoto(photoId)
      setPhotos((prev) => prev.filter((p) => p.id !== photoId))
      if (lightboxPhoto?.id === photoId) setLightboxPhoto(null)
      notify('Photo deleted')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not delete photo')
    }
  }

  const [mediaType, setMediaType] = useState<MediaType>(item.media_type)
  const [discCount, setDiscCount] = useState(String(item.disc_count || 1))
  const [releaseFormat, setReleaseFormat] = useState(item.release_format || '')
  const [vinylSize, setVinylSize] = useState(item.vinyl_size || '')
  const [rpm, setRpm] = useState(item.rpm || '')
  const [artist, setArtist] = useState(item.artist)
  const [artistSort, setArtistSort] = useState(item.artist_sort || '')
  const [title, setTitle] = useState(item.title)
  const [releaseYear, setReleaseYear] = useState(item.release_year ? String(item.release_year) : '')
  const [label, setLabel] = useState(item.label)
  const [catalogNumber, setCatalogNumber] = useState(item.catalog_number)
  const [matrixRunout, setMatrixRunout] = useState(item.matrix_runout)
  const [barcode, setBarcode] = useState(item.barcode)
  const [formatDetails, setFormatDetails] = useState(item.format_details)
  const [genresText, setGenresText] = useState((item.genres || []).join('; '))
  const [stylesText, setStylesText] = useState((item.styles || []).join('; '))
  const [mediaCondition, setMediaCondition] = useState(item.media_condition)
  const [sleeveCondition, setSleeveCondition] = useState(item.sleeve_condition)
  const [purchasePrice, setPurchasePrice] = useState(
    item.purchase_price !== undefined && item.purchase_price !== null ? String(item.purchase_price) : ''
  )
  const [estimatedValue, setEstimatedValue] = useState(
    item.estimated_value !== undefined && item.estimated_value !== null ? String(item.estimated_value) : ''
  )
  const [purchaseSource, setPurchaseSource] = useState(item.purchase_source)
  const [shelfLocation, setShelfLocation] = useState(item.shelf_location || '')
  const [isSigned, setIsSigned] = useState(Boolean(item.is_signed))
  const [signedBy, setSignedBy] = useState(item.signed_by || '')
  const [lockValue, setLockValue] = useState(Boolean(item.lock_value))
  const [folders, setFolders] = useState<string[]>(item.folders || [])
  const [savingFolder, setSavingFolder] = useState(false)
  const [loggingSpin, setLoggingSpin] = useState(false)
  const [spinPickerOpen, setSpinPickerOpen] = useState(false)
  const [contentsOpen, setContentsOpen] = useState(false)
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({})
  const [notes, setNotes] = useState(item.notes)

  // Unique sub-album / disc section headings from Discogs (e.g. box sets).
  // If later tracks have headings but the opening tracks don't (e.g. Disc 1 followed by "Bonus Disc"),
  // label the opening untitled tracks with the album's own title.
  const anyTrackHasSection = (item.tracklist || []).some((tr) => Boolean(tr.section?.trim()))
  const effectiveSection = (tr: { section?: string }) => {
    const s = tr.section?.trim()
    if (s) return s
    return anyTrackHasSection ? item.title : ''
  }
  const sectionSummaries: Array<{ name: string; trackCount: number; discLabel: string }> = []
  const sectionTracksMap = new Map<string, typeof item.tracklist>()
  for (const tr of item.tracklist || []) {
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
      discLabel: sectionDiscLabel(list, item.media_type),
    })
  }
  const trackSections = sectionSummaries.map((s) => s.name)
  const hasSubAlbums = trackSections.length >= 2

  function jumpToSection(secIdx: number) {
    const name = trackSections[secIdx]
    if (name) {
      setOpenSections((prev) => ({ ...prev, [name]: true }))
    }
    setContentsOpen(false)
    setDetailTab('tracks')
    setTimeout(() => {
      document.getElementById(`vault-track-sec-${secIdx}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 50)
  }

  async function handleLogSpin(side = '', undo = false) {
    setLoggingSpin(true)
    try {
      const updated = await api.logSpin(item.id, side, undo)
      onUpdated(updated)
      notify(undo ? 'Spin removed' : side ? `Logged spin (${side})` : 'Logged spin!')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not log spin')
    } finally {
      setLoggingSpin(false)
    }
  }

  async function handleToggleFolder(name: string) {
    const current = item.folders || []
    const next = current.includes(name) ? current.filter((f) => f !== name) : [...current, name]
    setFolders(next)
    setSavingFolder(true)
    try {
      const updated = await api.updateItem(item.id, { ...item, folders: next })
      onUpdated(updated)
    } catch (err) {
      setFolders(current)
      notify(err instanceof Error ? err.message : 'Could not update circles')
    } finally {
      setSavingFolder(false)
    }
  }

  async function handleRefreshValue() {
    setRefreshing(true)
    try {
      const updated = await api.refreshValue(item.id)
      onUpdated(updated)
      if (updated.estimated_value !== undefined) {
        setEstimatedValue(String(updated.estimated_value))
      }
      notify('Valuation updated from Discogs')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Valuation refresh failed')
    } finally {
      setRefreshing(false)
    }
  }

  async function runSwitchSearch(query: string, useCatno = false) {
    const trimmed = query.trim()
    if (!trimmed) return
    setSwitchSearching(true)
    setSwitchDetail(null)
    try {
      const res = await api.lookupSearch(
        useCatno
          ? { catno: trimmed, media_type: item.media_type }
          : { q: trimmed, media_type: item.media_type }
      )
      setSwitchResults((res.results || []).filter((r) => r.source === 'discogs' && r.discogs_release_id))
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Discogs search failed')
    } finally {
      setSwitchSearching(false)
    }
  }

  function openSwitchPressing() {
    setEditing(false)
    setSwitching(true)
    setSwitchDetail(null)
    const initial = item.catalog_number?.trim() || `${item.artist} ${item.title}`.trim()
    setSwitchQuery(initial)
    runSwitchSearch(initial, Boolean(item.catalog_number?.trim()))
  }

  async function handlePickSwitchCandidate(r: LookupResult) {
    if (!r.discogs_release_id) return
    setSwitchLoadingDetail(true)
    try {
      const detail = await api.lookupDiscogsRelease(r.discogs_release_id)
      setSwitchDetail(detail)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load pressing details')
    } finally {
      setSwitchLoadingDetail(false)
    }
  }

  async function handleConfirmSwitch() {
    if (!switchDetail?.discogs_release_id) return
    setSwitchSaving(true)
    try {
      const updated = await api.relinkItem(item.id, switchDetail.discogs_release_id)
      onUpdated(updated)
      setMediaType(updated.media_type)
      setDiscCount(String(updated.disc_count || 1))
      setReleaseFormat(updated.release_format || '')
      setVinylSize(updated.vinyl_size || '')
      setRpm(updated.rpm || '')
      setArtist(updated.artist)
      setTitle(updated.title)
      setReleaseYear(updated.release_year ? String(updated.release_year) : '')
      setLabel(updated.label)
      setCatalogNumber(updated.catalog_number)
      setMatrixRunout(updated.matrix_runout)
      setBarcode(updated.barcode)
      setFormatDetails(updated.format_details)
      setGenresText((updated.genres || []).join('; '))
      setStylesText((updated.styles || []).join('; '))
      if (updated.estimated_value !== undefined && updated.estimated_value !== null) {
        setEstimatedValue(String(updated.estimated_value))
      }
      setSwitching(false)
      setSwitchDetail(null)
      notify('Pressing switched! Your notes, condition & photos were kept.')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not switch pressing')
    } finally {
      setSwitchSaving(false)
    }
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    try {
      const yr = parseInt(releaseYear, 10)
      const pp = purchasePrice.trim() !== '' ? parseFloat(purchasePrice) : undefined
      const ev = estimatedValue.trim() !== '' ? parseFloat(estimatedValue) : undefined
      const updated = await api.updateItem(item.id, {
        ...item,
        media_type: mediaType,
        disc_count: Math.max(1, parseInt(discCount, 10) || 1),
        release_format: releaseFormat,
        vinyl_size: mediaType === 'vinyl' ? vinylSize : '',
        rpm: mediaType === 'vinyl' ? rpm : '',
        artist: artist.trim(),
        artist_sort: artistSort.trim(),
        title: title.trim(),
        release_year: !Number.isNaN(yr) && yr > 0 ? yr : undefined,
        label: label.trim(),
        catalog_number: catalogNumber.trim(),
        matrix_runout: matrixRunout.trim(),
        barcode: barcode.trim(),
        format_details: formatDetails.trim(),
        genres: (genresText.includes(';') ? genresText.split(';') : genresText.replace(/Folk,\s*World,\s*&\s*Country/gi, 'Folk__World__Country').split(','))
          .map((s) => s.trim().replace(/Folk__World__Country/g, 'Folk, World, & Country'))
          .filter(Boolean),
        styles: (stylesText.includes(';') ? stylesText.split(';') : stylesText.split(','))
          .map((s) => s.trim())
          .filter(Boolean),
        media_condition: mediaCondition,
        sleeve_condition: sleeveCondition,
        purchase_price: pp !== undefined && !Number.isNaN(pp) ? pp : undefined,
        estimated_value: ev !== undefined && !Number.isNaN(ev) ? ev : undefined,
        value_source: lockValue ? 'manual' : item.value_source,
        purchase_source: purchaseSource.trim(),
        shelf_location: shelfLocation.trim(),
        is_signed: isSigned,
        signed_by: signedBy.trim(),
        lock_value: lockValue,
        folders,
        notes: notes.trim(),
      })
      const conditionChanged = mediaCondition !== item.media_condition
      let finalItem = updated
      let refreshedVal = false
      if (conditionChanged && !lockValue && updated.discogs_release_id) {
        try {
          finalItem = await api.refreshValue(updated.id)
          if (finalItem.estimated_value !== undefined && finalItem.estimated_value !== null) {
            setEstimatedValue(String(finalItem.estimated_value))
          }
          refreshedVal = true
        } catch {
          // Keep saved record even if Discogs valuation refresh fails
        }
      }
      onUpdated(finalItem)
      setEditing(false)
      notify(refreshedVal ? 'Record updated & valuation refreshed' : 'Record updated')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    try {
      await api.deleteItem(item.id)
      onDeleted(item.id)
      notify('Removed from vault')
      onClose()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed')
    }
  }

  const plPos = (item.profit_loss ?? 0) >= 0

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel"
        style={{ height: 'min(740px, 88dvh)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header" style={{ flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
            {hasSubAlbums && !switching && !editing ? (
              <button
                type="button"
                className="pill active"
                onClick={() => setContentsOpen((o) => !o)}
                title="View included albums / discs"
                style={{ padding: '4px 10px', fontSize: '0.74rem', fontWeight: 700, flexShrink: 0, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                {formatBadge(item)} <span style={{ fontSize: '0.68rem', opacity: 0.85 }}>{contentsOpen ? '▴' : '▾'}</span>
              </button>
            ) : (
              <span className="pill active" style={{ padding: '4px 10px', fontSize: '0.74rem', fontWeight: 700, flexShrink: 0 }}>
                {formatBadge(item)}
              </span>
            )}
            {(() => {
              const rpmInfo = vinylRpmInfo(item)
              if (!rpmInfo) return null
              return (
                <span
                  className="pill"
                  title={`Playback speed: ${rpmInfo.label}`}
                  style={{
                    padding: '4px 10px',
                    fontSize: '0.74rem',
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
            {switching || editing ? (
              <h2 style={{ fontSize: '1.05rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginLeft: 4 }}>
                {switching ? 'Switch Pressing' : 'Edit Record'}
              </h2>
            ) : (
              (() => {
                const gradePalette: Record<string, { background: string; borderColor: string; color: string }> = {
                  M: { background: 'rgba(16, 185, 129, 0.18)', borderColor: 'rgba(52, 211, 153, 0.5)', color: '#6ee7b7' },
                  NM: { background: 'rgba(34, 197, 94, 0.16)', borderColor: 'rgba(74, 222, 128, 0.45)', color: '#86efac' },
                  'VG+': { background: 'rgba(132, 204, 22, 0.16)', borderColor: 'rgba(163, 230, 53, 0.45)', color: '#bef264' },
                  VG: { background: 'rgba(234, 179, 8, 0.16)', borderColor: 'rgba(250, 204, 21, 0.45)', color: '#fde047' },
                  'G+': { background: 'rgba(245, 158, 11, 0.16)', borderColor: 'rgba(251, 191, 36, 0.45)', color: '#fcd34d' },
                  G: { background: 'rgba(249, 115, 22, 0.16)', borderColor: 'rgba(251, 146, 60, 0.45)', color: '#fdba74' },
                  F: { background: 'rgba(239, 68, 68, 0.16)', borderColor: 'rgba(248, 113, 113, 0.45)', color: '#fca5a5' },
                  P: { background: 'rgba(220, 38, 38, 0.2)', borderColor: 'rgba(239, 68, 68, 0.55)', color: '#f87171' },
                }
                const gradeStyle = (cond?: string) => gradePalette[(cond || '').toUpperCase()]
                return (
                  <>
                    <span className="pill-divider" style={{ height: 18, margin: '0 2px' }} />
                    <span className="pill" style={{ padding: '4px 10px', fontSize: '0.74rem', fontWeight: 700, flexShrink: 0, ...gradeStyle(item.media_condition) }}>
                      Media: {item.media_condition || '—'}
                    </span>
                    <span className="pill" style={{ padding: '4px 10px', fontSize: '0.74rem', fontWeight: 700, flexShrink: 0, ...gradeStyle(item.sleeve_condition) }}>
                      Sleeve: {item.sleeve_condition || '—'}
                    </span>
                    {(item.is_signed || item.lock_value || (item.folders && item.folders.length > 0)) && (
                      <span className="pill-divider" style={{ height: 18, margin: '0 2px' }} />
                    )}
                    {item.is_signed && (
                      signaturePhotos.length > 0 ? (
                        <button
                          type="button"
                          className="pill"
                          onClick={() => setLightboxPhoto(signaturePhotos[0])}
                          title="Tap to view signature photo"
                          style={{
                            padding: '4px 10px',
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            flexShrink: 0,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            background: 'rgba(245, 158, 11, 0.2)',
                            borderColor: 'rgba(245, 158, 11, 0.55)',
                            color: '#fcd34d',
                          }}
                        >
                          <PenTool size={11} /> Signed{item.signed_by ? `: ${item.signed_by}` : ''}
                          <Camera size={11} style={{ marginLeft: 2, opacity: 0.85 }} />
                        </button>
                      ) : (
                        <span
                          className="pill"
                          style={{
                            padding: '4px 10px',
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            flexShrink: 0,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            background: 'rgba(245, 158, 11, 0.2)',
                            borderColor: 'rgba(245, 158, 11, 0.55)',
                            color: '#fcd34d',
                          }}
                        >
                          <PenTool size={11} /> Signed{item.signed_by ? `: ${item.signed_by}` : ''}
                        </span>
                      )
                    )}
                    {item.lock_value && (
                      <span
                        className="pill"
                        title="Custom value locked from Discogs sync"
                        style={{
                          padding: '4px 10px',
                          fontSize: '0.74rem',
                          fontWeight: 700,
                          flexShrink: 0,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <Lock size={11} /> Locked
                      </span>
                    )}
                    {(item.is_signed || item.lock_value) && (item.folders && item.folders.length > 0) && (
                      <span className="pill-divider" style={{ height: 18, margin: '0 2px' }} />
                    )}
                    {(item.folders || []).map((f) => (
                      <button
                        key={`c-${f}`}
                        type="button"
                        className="pill"
                        title={`Filter Vault by Circle: ${f}`}
                        onClick={() => onQuickFilter?.({ circle: f })}
                        style={{
                          padding: '4px 10px',
                          fontSize: '0.74rem',
                          fontWeight: 700,
                          flexShrink: 0,
                          cursor: onQuickFilter ? 'pointer' : 'default',
                          background: 'rgba(168, 85, 247, 0.18)',
                          borderColor: 'rgba(192, 132, 252, 0.55)',
                          color: '#d8b4fe',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <Tag size={11} /> {f}
                      </button>
                    ))}
                  </>
                )
              })()
            )}
          </div>
          <button onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        {contentsOpen && hasSubAlbums && !switching && !editing && (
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
                {item.release_format === 'Box Set' ? 'Box Set Contents' : 'Included Sections'}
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
              {sectionSummaries.map((s, idx) => {
                const plays = item.disc_plays?.[s.name] || 0
                return (
                  <button
                    key={s.name}
                    type="button"
                    className="pill"
                    onClick={() => jumpToSection(idx)}
                    style={{ padding: '4px 10px', fontSize: '0.76rem', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                  >
                    <span>{s.name}</span>
                    {s.discLabel ? (
                      <span style={{ color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 600 }}>· {s.discLabel}</span>
                    ) : (
                      <span style={{ color: 'var(--text-dim)', fontSize: '0.7rem' }}>({s.trackCount})</span>
                    )}
                    {plays > 0 && <span style={{ color: 'var(--accent)', fontWeight: 700, fontSize: '0.7rem' }}>{plays}×</span>}
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div
          className={`modal-body ${(!switching && !editing) || (switching && !switchDetail) ? 'detail-body-pinned' : ''}`}
          style={{ flex: 1 }}
        >
          {switching ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, flex: !switchDetail ? 1 : undefined, minHeight: 0 }}>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', background: 'var(--bg-input)', padding: '9px 12px', borderRadius: 10, border: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 4 }}>
                <div>
                  Pick the exact Discogs pressing below. Your <strong>condition, price paid, notes, signed info, and photos</strong> will all be kept.
                </div>
                {item.discogs_release_id ? (
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-dim)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span>Current pressing:</span>
                    <span style={{ color: 'var(--accent)', fontWeight: 700, fontFamily: 'monospace' }}>#{item.discogs_release_id}</span>
                    <span>
                      {[item.release_year, item.country, item.label, item.catalog_number, item.format_details].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                ) : null}
              </div>

              {!switchDetail ? (
                <>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      runSwitchSearch(switchQuery, false)
                    }}
                    style={{ display: 'flex', gap: 8 }}
                  >
                    <input
                      className="input"
                      placeholder="Catalog #, artist, or album title…"
                      value={switchQuery}
                      onChange={(e) => setSwitchQuery(e.target.value)}
                      style={{ flex: 1 }}
                    />
                    <button type="submit" className="btn btn-primary btn-sm" disabled={switchSearching}>
                      <Search size={15} /> {switchSearching ? 'Searching…' : 'Search'}
                    </button>
                  </form>

                  {switchLoadingDetail ? (
                    <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                      Loading pressing details & runout codes…
                    </div>
                  ) : switchSearching ? (
                    <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                      Searching Discogs pressings…
                    </div>
                  ) : switchResults.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '20px 0', color: 'var(--text-dim)', fontSize: '0.86rem' }}>
                      No Discogs pressings found. Try searching by artist & title or catalog number.
                    </div>
                  ) : (
                    (() => {
                      // Always pin the currently selected pressing at the very top, then prioritise pressings with purple notes
                      const ordered: LookupResult[] = []
                      const rest: LookupResult[] = []
                      let foundCurrent = false
                      for (const r of switchResults) {
                        if (item.discogs_release_id && r.discogs_release_id === item.discogs_release_id) {
                          ordered.unshift(r)
                          foundCurrent = true
                        } else {
                          rest.push(r)
                        }
                      }
                      if (item.discogs_release_id && !foundCurrent) {
                        ordered.unshift({
                          source: 'discogs',
                          discogs_release_id: item.discogs_release_id,
                          discogs_master_id: item.discogs_master_id,
                          artist: item.artist,
                          title: item.title,
                          year: item.release_year ? String(item.release_year) : '',
                          country: item.country || '',
                          label: item.label || '',
                          catalog_number: item.catalog_number || '',
                          barcode: item.barcode || '',
                          format: item.format_details || '',
                          pressing_text: '',
                          media_type: item.media_type,
                          thumb_url: item.thumb_url || '',
                          cover_url: item.cover_url || '',
                          community_have: 0,
                          community_want: 0,
                        })
                      }
                      rest.sort((a, b) => {
                        const ha = Boolean(a.pressing_text?.trim())
                        const hb = Boolean(b.pressing_text?.trim())
                        if (ha !== hb) return ha ? -1 : 1
                        return (b.community_have || 0) - (a.community_have || 0)
                      })
                      const finalList = [...ordered, ...rest]
                      return (
                        <div className="detail-tab-pane" style={{ gap: 8 }}>
                          <div style={{ fontSize: '0.74rem', color: 'var(--text-dim)' }}>
                            {finalList.length} edition{finalList.length === 1 ? '' : 's'} shown (current pinned first, pressing notes prioritised)
                          </div>
                          {finalList.map((r) => {
                            const isCurrent = Boolean(item.discogs_release_id && r.discogs_release_id === item.discogs_release_id)
                            return (
                              <button
                                key={r.discogs_release_id}
                                type="button"
                                onClick={() => handlePickSwitchCandidate(r)}
                                style={{
                                  display: 'flex',
                                  gap: 10,
                                  alignItems: 'center',
                                  textAlign: 'left',
                                  padding: 10,
                                  borderRadius: 10,
                                  background: 'var(--bg-input)',
                                  border: isCurrent ? '1px solid var(--accent)' : '1px solid var(--border)',
                                  cursor: 'pointer',
                                  width: '100%',
                                }}
                              >
                                <div style={{ width: 48, height: 48, borderRadius: 8, overflow: 'hidden', background: '#0f1015', flexShrink: 0, display: 'grid', placeItems: 'center' }}>
                                  {r.thumb_url || r.cover_url ? (
                                    <img src={r.thumb_url || r.cover_url} alt={r.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                  ) : (
                                    <Disc3 size={22} color="#4b5563" />
                                  )}
                                </div>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
                                      <span style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text)' }}>{r.title}</span>
                                      {isCurrent && (
                                        <span className="pl-badge" style={{ background: 'var(--accent-soft)', color: 'var(--accent)', fontSize: '0.68rem' }}>
                                          Current
                                        </span>
                                      )}
                                    </div>
                                    {r.discogs_release_id ? (
                                      <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)', fontFamily: 'monospace', flexShrink: 0 }}>
                                        #{r.discogs_release_id}
                                      </span>
                                    ) : null}
                                  </div>
                                  <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 2 }}>
                                    {[r.year, r.country, r.label, r.catalog_number].filter(Boolean).join(' · ')}
                                  </div>
                                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4, alignItems: 'center' }}>
                                    {r.pressing_text && (
                                      <span className="pl-badge" style={{ background: 'rgba(139, 92, 246, 0.16)', color: '#c4b5fd', fontSize: '0.7rem' }}>
                                        {r.pressing_text}
                                      </span>
                                    )}
                                    {r.format && (
                                      <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>{r.format}</span>
                                    )}
                                    {r.community_have !== undefined && r.community_have > 0 && (
                                      <span style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>
                                        · {r.community_have.toLocaleString()} have
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </button>
                            )
                          })}
                        </div>
                      )
                    })()
                  )}
                </>
              ) : (
                <ReleaseInspector
                  detail={switchDetail}
                  defaultCurrency={item.value_currency}
                  highlightCondition={item.media_condition}
                />
              )}
            </div>
          ) : !editing ? (
            <>
              <div className="detail-hero">
                <button
                  type="button"
                  className="detail-hero-cover"
                  onClick={() => {
                    if (item.cover_url || item.thumb_url) setCoverZoomOpen(true)
                  }}
                  title={item.cover_url || item.thumb_url ? 'Tap to enlarge cover' : undefined}
                  style={{
                    borderRadius: 12,
                    overflow: 'hidden',
                    background: '#0f1015',
                    border: '1px solid var(--border)',
                    flexShrink: 0,
                    display: 'grid',
                    placeItems: 'center',
                    cursor: item.cover_url || item.thumb_url ? 'zoom-in' : 'default',
                  }}
                >
                  {item.cover_url || item.thumb_url ? (
                    <img
                      src={item.cover_url || item.thumb_url}
                      alt={item.title}
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    <Disc3 size={48} color="#4b5563" />
                  )}
                </button>

                <div className="detail-hero-info">
                  <h3 style={{ fontSize: '1.25rem', fontWeight: 800, lineHeight: 1.2 }}>{item.title}</h3>
                  <div>
                    <button
                      type="button"
                      className={onQuickFilter ? 'filter-link' : undefined}
                      onClick={() => onQuickFilter?.({ q: `artist:${item.artist}` })}
                      title={onQuickFilter ? `Show all records by ${item.artist}` : undefined}
                      style={{ fontSize: '1rem', color: 'var(--accent)', fontWeight: 600, textAlign: 'left', padding: 0 }}
                    >
                      {item.artist}
                    </button>
                  </div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'center' }}>
                    {(() => {
                      const segs: Array<{ key: string; node: JSX.Element | string }> = []
                      if (item.release_year) {
                        const yrText =
                          item.original_year && item.original_year < item.release_year
                            ? `${item.release_year} (Orig. ${item.original_year})`
                            : String(item.release_year)
                        segs.push({ key: 'y', node: yrText })
                      }
                      if (item.country) segs.push({ key: 'c', node: item.country })
                      if (item.label) {
                        segs.push({
                          key: 'l',
                          node: onQuickFilter ? (
                            <button
                              type="button"
                              className="filter-link"
                              onClick={() => onQuickFilter({ q: `label:${item.label}` })}
                              title={`Show all records on ${item.label}`}
                              style={{ color: 'var(--text)', fontWeight: 500, fontSize: 'inherit', padding: 0 }}
                            >
                              {item.label}
                            </button>
                          ) : (
                            item.label
                          ),
                        })
                      }
                      if (item.catalog_number) segs.push({ key: 'cat', node: item.catalog_number })
                      return segs.map((s, idx) => (
                        <span key={s.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          {idx > 0 && <span style={{ opacity: 0.6 }}>·</span>}
                          {s.node}
                        </span>
                      ))
                    })()}
                  </div>
                  {item.format_details && (
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)' }}>{item.format_details}</div>
                  )}
                  {((item.genres && item.genres.length > 0) || (item.styles && item.styles.length > 0)) && (
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                      {(item.genres || []).map((g) => (
                        <button
                          key={`g-${g}`}
                          type="button"
                          className="pl-badge"
                          title={onQuickFilter ? `Filter Vault by ${g}` : undefined}
                          onClick={() => onQuickFilter?.({ genre: g })}
                          style={{
                            background: 'var(--accent-soft)',
                            color: 'var(--accent)',
                            cursor: onQuickFilter ? 'pointer' : 'default',
                          }}
                        >
                          {g}
                        </button>
                      ))}
                      {(item.styles || []).map((s) => (
                        <button
                          key={`s-${s}`}
                          type="button"
                          className="pl-badge pl-neutral"
                          title={onQuickFilter ? `Filter Vault by ${s}` : undefined}
                          onClick={() => onQuickFilter?.({ genre: s })}
                          style={{ cursor: onQuickFilter ? 'pointer' : 'default' }}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Right-side Quick Actions: Discogs + Log Spin */}
                <div className="detail-hero-actions">
                  {item.discogs_url && (
                    <a
                      href={item.discogs_url}
                      target="_blank"
                      rel="noreferrer"
                      className="btn btn-secondary btn-sm"
                      style={{ color: 'var(--accent)', borderColor: 'rgba(245, 158, 11, 0.45)', padding: '5px 10px', justifyContent: 'center' }}
                      title="Open release on Discogs"
                    >
                      Discogs <ExternalLink size={13} />
                    </a>
                  )}
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={loggingSpin}
                    onClick={() => {
                      if (hasSubAlbums) {
                        setSpinPickerOpen((o) => !o)
                      } else {
                        handleLogSpin('')
                      }
                    }}
                    style={{ padding: '5px 10px', justifyContent: 'center' }}
                    title={item.last_played_at ? `Last spun: ${new Date(item.last_played_at).toLocaleDateString()}` : 'Log a play'}
                  >
                    <Disc3 size={14} /> {loggingSpin ? 'Logging…' : 'Log Spin'}
                  </button>
                  <div className="detail-hero-spin-meta" style={{ fontSize: '0.74rem', color: item.play_count > 0 ? 'var(--text-muted)' : 'var(--text-dim)' }}>
                    {item.play_count > 0 ? (
                      <>
                        Spun <strong style={{ color: 'var(--text)' }}>{item.play_count}×</strong>
                      </>
                    ) : (
                      'Never spun'
                    )}
                    {item.last_played_side && (
                      <div
                        title={`Last spun: ${item.last_played_side}`}
                        style={{
                          fontSize: '0.68rem',
                          color: 'var(--accent)',
                          maxWidth: 118,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {item.last_played_side}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {spinPickerOpen && hasSubAlbums && (
                <div
                  className="card"
                  style={{
                    background: 'var(--bg-input)',
                    borderColor: 'rgba(245, 158, 11, 0.45)',
                    padding: '10px 12px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    flexShrink: 0,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ fontSize: '0.76rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--accent)' }}>
                      Which album did you spin?
                    </span>
                    <button
                      type="button"
                      onClick={() => setSpinPickerOpen(false)}
                      aria-label="Close spin picker"
                      style={{ color: 'var(--text-muted)', padding: 2 }}
                    >
                      <X size={15} />
                    </button>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {trackSections.map((sec) => {
                      const cnt = item.disc_plays?.[sec] || 0
                      return (
                        <button
                          key={sec}
                          type="button"
                          className="pill"
                          disabled={loggingSpin}
                          style={{
                            padding: '5px 10px',
                            fontSize: '0.78rem',
                            borderColor: cnt > 0 ? 'rgba(245, 158, 11, 0.45)' : undefined,
                          }}
                          onClick={async () => {
                            setSpinPickerOpen(false)
                            await handleLogSpin(sec)
                          }}
                        >
                          {sec}
                          {cnt > 0 && (
                            <span style={{ marginLeft: 5, color: 'var(--accent)', fontWeight: 700 }}>{cnt}×</span>
                          )}
                        </button>
                      )
                    })}
                    <button
                      type="button"
                      className="pill"
                      disabled={loggingSpin}
                      style={{ padding: '5px 10px', fontSize: '0.78rem', color: 'var(--text-dim)' }}
                      onClick={async () => {
                        setSpinPickerOpen(false)
                        await handleLogSpin('')
                      }}
                    >
                      Whole Box
                    </button>
                  </div>
                </div>
              )}

              {/* Detail Tabs */}
              <div className="tabs detail-tabs" style={{ flexShrink: 0 }}>
                <button
                  type="button"
                  className={`tab-btn ${detailTab === 'overview' ? 'active' : ''}`}
                  onClick={() => setDetailTab('overview')}
                >
                  Overview
                </button>
                <button
                  type="button"
                  className={`tab-btn ${detailTab === 'tracks' ? 'active' : ''}`}
                  onClick={() => setDetailTab('tracks')}
                >
                  Tracks
                  {(item.tracklist?.length || 0) > 0 && (
                    <span style={{ opacity: 0.72, fontSize: '0.8em' }}>({item.tracklist.length})</span>
                  )}
                </button>
                {item.discogs_release_id && (
                  <button
                    type="button"
                    className={`tab-btn ${detailTab === 'pressing' ? 'active' : ''}`}
                    onClick={openPressingTab}
                  >
                    Pressing
                  </button>
                )}
                <button
                  type="button"
                  className={`tab-btn ${detailTab === 'photos' ? 'active' : ''}`}
                  onClick={() => setDetailTab('photos')}
                >
                  Photos
                  {photos.length > 0 && (
                    <span style={{ opacity: 0.72, fontSize: '0.8em' }}>({photos.length})</span>
                  )}
                </button>
                <button
                  type="button"
                  className={`tab-btn ${detailTab === 'listen' ? 'active' : ''}`}
                  onClick={() => setDetailTab('listen')}
                >
                  Listen
                </button>
              </div>

              <div className="detail-tab-pane">
              {detailTab === 'overview' && (
                <>
              {/* Financial & P/L Card */}
              <div className="card" style={{ background: 'var(--bg-input)', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, textAlign: 'center' }}>
                <div>
                  <div className="stat-label">Paid</div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 700 }}>
                    {formatMoney(item.purchase_price, item.purchase_currency)}
                  </div>
                </div>
                <div>
                  <div className="stat-label">Est. Value {item.lock_value ? '(Custom)' : ''}</div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--accent)' }}>
                    {formatMoney(item.estimated_value, item.value_currency)}
                  </div>
                  {item.lock_value && item.value_median !== undefined && item.value_median !== null && (
                    <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                      Discogs unsigned: {formatMoney(item.value_median, item.value_currency)}
                    </div>
                  )}
                </div>
                <div>
                  <div className="stat-label">Profit / Loss</div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 700, color: item.profit_loss === undefined ? 'var(--text-dim)' : plPos ? 'var(--green)' : '#f87171' }}>
                    {item.profit_loss !== undefined ? (
                      <>
                        {plPos ? '+' : ''}
                        {formatMoney(item.profit_loss, item.value_currency)}
                        {item.profit_loss_pct !== undefined && (
                          <span style={{ fontSize: '0.78rem', marginLeft: 4 }}>
                            ({plPos ? '+' : ''}{item.profit_loss_pct.toFixed(0)}%)
                          </span>
                        )}
                      </>
                    ) : (
                      '—'
                    )}
                  </div>
                </div>
              </div>

              {/* Discogs Market Price Scale & Demand (Detail view only) */}
              {(() => {
                const demand = getDemandInfo(item.community_want, item.community_have)
                const hasScale =
                  item.value_low !== undefined ||
                  item.value_median !== undefined ||
                  item.value_high !== undefined
                if (!hasScale && !demand) return null
                return (
                <div className="card" style={{ background: 'var(--bg-input)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    <span style={{ textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>
                      Discogs Market Scale
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {demand && (
                        <span
                          title={`Discogs Demand: ${demand.label} (${demand.want.toLocaleString()} want / ${demand.have.toLocaleString()} have)`}
                          style={{
                            background: demand.bg,
                            border: `1px solid ${demand.border}`,
                            color: demand.color,
                            borderRadius: 999,
                            padding: '2px 9px',
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                          }}
                        >
                          <span style={{ textTransform: 'uppercase', letterSpacing: '0.03em' }}>{demand.label}</span>
                          <span style={{ opacity: 0.85, fontWeight: 600 }}>
                            {demand.want.toLocaleString()}W · {demand.have.toLocaleString()}H
                          </span>
                        </span>
                      )}
                      {item.value_source === 'discogs_stats' && item.value_high === undefined && (
                        <a
                          href="https://www.discogs.com/settings/seller"
                          target="_blank"
                          rel="noreferrer"
                          style={{ fontSize: '0.74rem' }}
                        >
                          Enable Seller Settings for full scale ↗
                        </a>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, textAlign: 'center' }}>
                    <div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', textTransform: 'uppercase' }}>Low</div>
                      <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>
                        {formatMoney(item.value_low, item.value_currency)}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', textTransform: 'uppercase' }}>Median (VG+)</div>
                      <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--accent)' }}>
                        {formatMoney(item.value_median, item.value_currency)}
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', textTransform: 'uppercase' }}>High (Mint)</div>
                      <div style={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--green)' }}>
                        {formatMoney(item.value_high, item.value_currency)}
                      </div>
                    </div>
                  </div>

                  {item.value_low !== undefined &&
                    item.value_high !== undefined &&
                    item.value_high > item.value_low &&
                    item.estimated_value !== undefined && (
                      <div style={{ position: 'relative', height: 8, borderRadius: 999, background: 'linear-gradient(90deg, #6b7280 0%, #f59e0b 50%, #10b981 100%)', marginTop: 2 }}>
                        <div
                          title={`Your copy: ${formatMoney(item.estimated_value, item.value_currency)}`}
                          style={{
                            position: 'absolute',
                            top: '50%',
                            left: `${Math.max(0, Math.min(100, ((item.estimated_value - item.value_low) / (item.value_high - item.value_low)) * 100))}%`,
                            transform: 'translate(-50%, -50%)',
                            width: 14,
                            height: 14,
                            borderRadius: '50%',
                            background: '#fff',
                            border: '2px solid #0c0d10',
                            boxShadow: '0 0 0 2px var(--accent)',
                          }}
                        />
                      </div>
                    )}
                </div>
                )
              })()}

              {/* Box Set / Multi-Disc Contents Synopsis */}
              {hasSubAlbums && (
                <div className="card" style={{ background: 'var(--bg-input)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontSize: '0.76rem', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700, color: 'var(--accent)' }}>
                      {item.release_format === 'Box Set' ? 'Box Set Contents' : 'Included Sections'}
                    </span>
                    <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>Tap to jump to tracks</span>
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {sectionSummaries.map((s, idx) => {
                      const plays = item.disc_plays?.[s.name] || 0
                      return (
                        <button
                          key={s.name}
                          type="button"
                          className="pill"
                          onClick={() => jumpToSection(idx)}
                          style={{ padding: '4px 10px', fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                        >
                          <span>{s.name}</span>
                          {s.discLabel ? (
                            <span style={{ color: 'var(--text-muted)', fontSize: '0.7rem', fontWeight: 600 }}>· {s.discLabel}</span>
                          ) : (
                            <span style={{ color: 'var(--text-dim)', fontSize: '0.7rem' }}>({s.trackCount})</span>
                          )}
                          {plays > 0 && <span style={{ color: 'var(--accent)', fontWeight: 700, fontSize: '0.7rem' }}>{plays}×</span>}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Pressing & Identifiers */}
              {(item.barcode || item.matrix_runout || item.purchase_source || item.shelf_location || item.notes) && (
                <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: '0.86rem' }}>
                  {item.shelf_location && (
                    <div><strong style={{ color: 'var(--text-muted)' }}>Shelf / Location:</strong> {item.shelf_location}</div>
                  )}
                  {item.barcode && (
                    <div><strong style={{ color: 'var(--text-muted)' }}>Barcode:</strong> {item.barcode}</div>
                  )}
                  {item.matrix_runout && (
                    <div><strong style={{ color: 'var(--text-muted)' }}>Matrix / Runout:</strong> {item.matrix_runout}</div>
                  )}
                  {item.purchase_source && (
                    <div><strong style={{ color: 'var(--text-muted)' }}>Bought From:</strong> {item.purchase_source}</div>
                  )}
                  {item.notes && (
                    <div><strong style={{ color: 'var(--text-muted)' }}>Notes:</strong> {item.notes}</div>
                  )}
                </div>
              )}
                </>
              )}

              {detailTab === 'pressing' && (() => {
                if (loadingPressing) {
                  return (
                    <div style={{ textAlign: 'center', padding: '28px 0', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                      Loading Discogs pressing details, runouts &amp; notes…
                    </div>
                  )
                }
                if (pressingError) {
                  return (
                    <div className="card" style={{ background: 'var(--bg-input)', textAlign: 'center', padding: 18, display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
                      <div style={{ color: '#fca5a5', fontSize: '0.86rem' }}>{pressingError}</div>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={openPressingTab}>
                        <RefreshCw size={14} /> Retry
                      </button>
                    </div>
                  )
                }
                if (!pressingDetail) return null

                const runoutIds = (pressingDetail.identifiers || []).filter((id) => {
                  const t = id.type.toLowerCase()
                  return t.includes('matrix') || t.includes('runout')
                })
                const fallbackRunouts =
                  runoutIds.length > 0
                    ? runoutIds
                    : (pressingDetail.runouts || []).map((v) => ({ type: 'Matrix / Runout', value: v, description: '' }))
                const otherIds = (pressingDetail.identifiers || []).filter((id) => {
                  const t = id.type.toLowerCase()
                  return !t.includes('matrix') && !t.includes('runout')
                })
                const refImages = pressingDetail.images || []

                return (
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

                    {pressingDetail.notes && (
                      <div className="notes-panel">
                        <div className="notes-panel-title">Discogs Pressing Notes</div>
                        <div className="notes-panel-body">{pressingDetail.notes}</div>
                      </div>
                    )}

                    {pressingDetail.companies && pressingDetail.companies.length > 0 && (
                      <div className="card" style={{ background: 'var(--bg-input)', display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <div style={{ fontSize: '0.76rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#6ee7b7' }}>
                          Pressing Plant, Printer &amp; Credits
                        </div>
                        {pressingDetail.companies.map((c, i) => (
                          <div key={i} style={{ fontSize: '0.82rem' }}>
                            <strong style={{ color: 'var(--text-muted)' }}>{c.role}:</strong> {c.name}
                          </div>
                        ))}
                      </div>
                    )}

                    {refImages.length > 0 && (
                      <div className="card" style={{ background: 'var(--bg-input)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                        <div style={{ fontSize: '0.76rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-muted)' }}>
                          Discogs Reference Photos ({refImages.length})
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(96px, 1fr))', gap: 8 }}>
                          {refImages.map((src, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => setRefPhotoZoom(src)}
                              style={{
                                aspectRatio: '1 / 1',
                                borderRadius: 8,
                                overflow: 'hidden',
                                border: '1px solid var(--border)',
                                background: '#000',
                                padding: 0,
                                cursor: 'zoom-in',
                              }}
                            >
                              <img src={src} alt={`Discogs reference ${i + 1}`} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )
              })()}

              {detailTab === 'listen' && (() => {
                const q = `${item.artist} ${item.title}`.trim()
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
                    label: 'YouTube Music',
                    href: `https://music.youtube.com/search?q=${encodeURIComponent(q)}`,
                    bg: 'rgba(244, 63, 94, 0.14)',
                    border: 'rgba(244, 63, 94, 0.45)',
                    color: '#fb7185',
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
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                      Stream or sample <strong>{item.title}</strong> on:
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 10 }}>
                      {links.map((l) => (
                        <a
                          key={l.label}
                          href={l.href}
                          target="_blank"
                          rel="noreferrer"
                          className="btn"
                          style={{
                            background: l.bg,
                            border: `1px solid ${l.border}`,
                            color: l.color,
                            padding: '12px 14px',
                            fontSize: '0.88rem',
                            fontWeight: 700,
                            justifyContent: 'center',
                          }}
                        >
                          <Play size={15} /> {l.label}
                        </a>
                      ))}
                    </div>
                  </div>
                )
              })()}

              {detailTab === 'photos' && (
              <div className="card" style={{ background: 'var(--bg-input)', display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <span style={{ fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 700, color: 'var(--text-muted)' }}>
                    Photos &amp; Signatures ({photos.length})
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => triggerTakePhoto(false, '')}
                    >
                      <Camera size={14} /> Take Photo
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setPendingIsSignature(false)
                        setPhotoCaption('')
                        galleryInputRef.current?.click()
                      }}
                    >
                      <ImagePlus size={14} /> Upload
                    </button>
                  </div>
                </div>

                {photos.length > 0 ? (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))', gap: 8 }}>
                    {photos.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setLightboxPhoto(p)}
                        style={{
                          position: 'relative',
                          aspectRatio: '1 / 1',
                          borderRadius: 10,
                          overflow: 'hidden',
                          border: '1px solid var(--border)',
                          background: '#000',
                        }}
                      >
                        <img
                          src={api.photoSrc(p.url)}
                          alt={p.caption || 'Record photo'}
                          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                        />
                        {p.is_signature && (
                          <span
                            title="Signature photo"
                            style={{
                              position: 'absolute',
                              top: 5,
                              left: 5,
                              background: 'rgba(245, 158, 11, 0.92)',
                              color: '#111',
                              fontSize: '0.62rem',
                              fontWeight: 800,
                              padding: '2px 5px',
                              borderRadius: 999,
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 3,
                            }}
                          >
                            <PenTool size={9} /> Signed
                          </span>
                        )}
                        {p.caption && (
                          <span
                            style={{
                              position: 'absolute',
                              left: 0,
                              right: 0,
                              bottom: 0,
                              background: 'rgba(0,0,0,0.72)',
                              color: '#fff',
                              fontSize: '0.68rem',
                              padding: '3px 5px',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {p.caption}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div style={{ textAlign: 'center', padding: '18px 0', color: 'var(--text-dim)', fontSize: '0.84rem' }}>
                    No photos yet — snap signatures, inserts, or sleeve condition above.
                  </div>
                )}
              </div>
              )}

              {detailTab === 'tracks' && (
                item.tracklist && item.tracklist.length > 0 ? (
                  hasSubAlbums ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                        {(() => {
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
                      {sectionSummaries.map((secSummary, secIdx) => {
                        const isOpen = Boolean(openSections[secSummary.name])
                        const secPlays = item.disc_plays?.[secSummary.name] || 0
                        const secTracks = item.tracklist.filter((tr) => effectiveSection(tr) === secSummary.name)
                        return (
                          <div
                            key={secSummary.name}
                            id={`vault-track-sec-${secIdx}`}
                            className="tracklist"
                            style={{ borderColor: isOpen ? 'rgba(245, 158, 11, 0.45)' : 'var(--border)' }}
                          >
                            <div
                              role="button"
                              tabIndex={0}
                              onClick={() =>
                                setOpenSections((prev) => ({ ...prev, [secSummary.name]: !prev[secSummary.name] }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault()
                                  setOpenSections((prev) => ({ ...prev, [secSummary.name]: !prev[secSummary.name] }))
                                }
                              }}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: 8,
                                padding: '9px 12px',
                                background: isOpen ? 'rgba(245, 158, 11, 0.12)' : 'var(--bg-input)',
                                borderBottom: isOpen ? '1px solid var(--border)' : 'none',
                                cursor: 'pointer',
                                userSelect: 'none',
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
                                <span style={{ fontSize: '0.74rem', color: 'var(--text-dim)', flexShrink: 0 }}>
                                  ({secSummary.trackCount})
                                </span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                                {secPlays > 0 && (
                                  <span style={{ fontSize: '0.72rem', color: 'var(--accent)', fontWeight: 700 }}>
                                    {secPlays}×
                                  </span>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  disabled={loggingSpin}
                                  style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    handleLogSpin(secSummary.name)
                                  }}
                                >
                                  <Disc3 size={11} /> Spin
                                </button>
                              </div>
                            </div>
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
                      {item.tracklist.map((tr, i) => (
                        <div key={i} className="track-item">
                          <span className="track-pos">{tr.position || i + 1}</span>
                          <span>{tr.title}</span>
                          {tr.duration && <span className="track-dur">{tr.duration}</span>}
                        </div>
                      ))}
                    </div>
                  )
                ) : (
                  <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text-dim)', fontSize: '0.86rem' }}>
                    No tracklist stored yet.{item.discogs_release_id ? ' Tap Refresh Value below to pull it from Discogs.' : ''}
                  </div>
                )
              )}
              </div>
            </>
          ) : (
            <form id="edit-record-form" onSubmit={handleSaveEdit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {/* Circles (top of Edit when configured) */}
              {customFolders.length > 0 && (
                <div
                  className="card"
                  style={{
                    background: 'var(--bg-input)',
                    borderLeft: '3px solid #a855f7',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ fontSize: '0.76rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#d8b4fe' }}>
                    Circles
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {customFolders.map((f) => {
                      const active = folders.includes(f)
                      return (
                        <button
                          key={f}
                          type="button"
                          className="pill"
                          style={{
                            padding: '5px 11px',
                            fontSize: '0.8rem',
                            ...(active
                              ? {
                                  background: 'rgba(168, 85, 247, 0.22)',
                                  borderColor: 'rgba(192, 132, 252, 0.65)',
                                  color: '#e9d5ff',
                                  fontWeight: 700,
                                }
                              : {}),
                          }}
                          onClick={() =>
                            setFolders((prev) => (prev.includes(f) ? prev.filter((x) => x !== f) : [...prev, f]))
                          }
                        >
                          {f}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Section 1: Release & Format */}
              <div
                className="card"
                style={{
                  background: 'var(--bg-input)',
                  borderLeft: '3px solid #14b8a6',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ fontSize: '0.76rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#5eead4' }}>
                  Release &amp; Format
                </div>
                <div className="form-grid form-grid-2">
                  <div className="field">
                    <label>Artist</label>
                    <input className="input" required value={artist} onChange={(e) => setArtist(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Sort Artist As (optional)</label>
                    <input
                      className="input"
                      placeholder="e.g. Wilson, Steven"
                      value={artistSort}
                      onChange={(e) => setArtistSort(e.target.value)}
                    />
                  </div>
                </div>
                <div className="field">
                  <label>Title</label>
                  <input className="input" required value={title} onChange={(e) => setTitle(e.target.value)} />
                </div>
                <div className="form-grid form-grid-3">
                  <div className="field">
                    <label>Media Type</label>
                    <select className="select" value={mediaType} onChange={(e) => setMediaType(e.target.value as MediaType)}>
                      <option value="vinyl">Vinyl</option>
                      <option value="cd">CD</option>
                      <option value="cassette">Cassette / Tape</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Disc Count</label>
                    <input className="input" type="number" min={1} max={50} value={discCount} onChange={(e) => setDiscCount(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Format / Type</label>
                    <select
                      className="select"
                      value={releaseFormat}
                      onChange={(e) => {
                        const val = e.target.value
                        setReleaseFormat(val)
                        if (mediaType === 'vinyl' && val === 'LP') {
                          if (!vinylSize) setVinylSize('12"')
                          if (!rpm) setRpm('33')
                        }
                      }}
                    >
                      <option value="">Unspecified</option>
                      <option value="LP">LP</option>
                      <option value="EP">EP</option>
                      <option value="Single">Single</option>
                      <option value="Box Set">Box Set</option>
                      <option value="Mini-Album">Mini-Album</option>
                      <option value="Album">Album</option>
                    </select>
                  </div>
                </div>
                {mediaType === 'vinyl' && (
                  <div className="form-grid form-grid-2">
                    <div className="field">
                      <label>Vinyl Size</label>
                      <select
                        className="select"
                        value={vinylSize}
                        onChange={(e) => {
                          const val = e.target.value
                          setVinylSize(val)
                          if (val === '7"' && !rpm) setRpm('45')
                        }}
                      >
                        <option value="">Unspecified</option>
                        <option value='12"'>12&quot;</option>
                        <option value='10"'>10&quot;</option>
                        <option value='7"'>7&quot;</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>Speed (RPM)</label>
                      <select className="select" value={rpm} onChange={(e) => setRpm(e.target.value)}>
                        <option value="">Unspecified</option>
                        <option value="33">33 ⅓ RPM</option>
                        <option value="45">45 RPM</option>
                        <option value="78">78 RPM</option>
                      </select>
                    </div>
                  </div>
                )}
                <div className="form-grid form-grid-2">
                  <div className="field">
                    <label>Year</label>
                    <input className="input" type="number" value={releaseYear} onChange={(e) => setReleaseYear(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Label</label>
                    <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} />
                  </div>
                </div>
                <div className="field">
                  <label>Format Details</label>
                  <input className="input" value={formatDetails} onChange={(e) => setFormatDetails(e.target.value)} />
                </div>
              </div>

              {/* Section 2: Grading & Value */}
              <div
                className="card"
                style={{
                  background: 'var(--bg-input)',
                  borderLeft: '3px solid #10b981',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ fontSize: '0.76rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#6ee7b7' }}>
                  Grading &amp; Valuation
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {(() => {
                    const gradePalette: Record<string, { background: string; border: string; color: string }> = {
                      M: { background: 'rgba(16, 185, 129, 0.22)', border: '1px solid #34d399', color: '#6ee7b7' },
                      NM: { background: 'rgba(34, 197, 94, 0.2)', border: '1px solid #4ade80', color: '#86efac' },
                      'VG+': { background: 'rgba(132, 204, 22, 0.2)', border: '1px solid #a3e635', color: '#bef264' },
                      VG: { background: 'rgba(234, 179, 8, 0.2)', border: '1px solid #facc15', color: '#fde047' },
                      'G+': { background: 'rgba(245, 158, 11, 0.2)', border: '1px solid #fbbf24', color: '#fcd34d' },
                      G: { background: 'rgba(249, 115, 22, 0.2)', border: '1px solid #fb923c', color: '#fdba74' },
                      F: { background: 'rgba(239, 68, 68, 0.2)', border: '1px solid #f87171', color: '#fca5a5' },
                      P: { background: 'rgba(220, 38, 38, 0.24)', border: '1px solid #ef4444', color: '#f87171' },
                    }
                    const renderGradePills = (labelText: string, value: string, onChange: (v: string) => void) => (
                      <div className="field">
                        <label>
                          {labelText}{' '}
                          <span style={{ color: 'var(--text-dim)', fontWeight: 400 }}>
                            — {value ? CONDITION_LABELS[value] || value : 'Not graded'}
                          </span>
                        </label>
                        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                          {CONDITIONS.map((c) => {
                            const active = value === c
                            return (
                              <button
                                key={c}
                                type="button"
                                title={CONDITION_LABELS[c]}
                                className="pill"
                                style={{
                                  padding: '5px 10px',
                                  fontSize: '0.78rem',
                                  fontWeight: active ? 800 : 500,
                                  ...(active ? gradePalette[c] : {}),
                                }}
                                onClick={() => onChange(active ? '' : c)}
                              >
                                {c}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )
                    return (
                      <>
                        {renderGradePills('Media Condition', mediaCondition, setMediaCondition)}
                        {renderGradePills('Sleeve Condition', sleeveCondition, setSleeveCondition)}
                      </>
                    )
                  })()}
                </div>
                <div className="form-grid form-grid-2">
                  <div className="field">
                    <label>Price Paid ({currencySymbol(item.purchase_currency)})</label>
                    <input className="input" type="number" step="0.01" placeholder={`${currencySymbol(item.purchase_currency)}0.00`} value={purchasePrice} onChange={(e) => setPurchasePrice(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Estimated Value ({currencySymbol(item.value_currency)})</label>
                    <input
                      className="input"
                      type="number"
                      step="0.01"
                      placeholder={`${currencySymbol(item.value_currency)}0.00`}
                      value={estimatedValue}
                      onChange={(e) => {
                        setEstimatedValue(e.target.value)
                        if (e.target.value.trim() !== '') setLockValue(true)
                      }}
                    />
                  </div>
                </div>
                <label className="checkbox-row">
                  <input type="checkbox" checked={lockValue} onChange={(e) => setLockValue(e.target.checked)} />
                  <span>Lock custom value (don&apos;t overwrite on Discogs sync)</span>
                </label>
                <div className="form-grid form-grid-2">
                  <div className="field">
                    <label>Bought From</label>
                    <input className="input" placeholder="Record shop, Discogs, gig…" value={purchaseSource} onChange={(e) => setPurchaseSource(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Shelf / Crate Location</label>
                    <input
                      className="input"
                      list="vv-known-locations"
                      placeholder="e.g. Front Room / Kallax B2…"
                      value={shelfLocation}
                      onChange={(e) => setShelfLocation(e.target.value)}
                    />
                    {knownLocations.length > 0 && (
                      <datalist id="vv-known-locations">
                        {knownLocations.map((loc) => (
                          <option key={loc} value={loc} />
                        ))}
                      </datalist>
                    )}
                  </div>
                </div>
              </div>

              {/* Section 3: Signed */}
              <div
                className="card"
                style={{
                  background: 'var(--bg-input)',
                  borderLeft: '3px solid #f59e0b',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ fontSize: '0.76rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#fcd34d' }}>
                  Signed
                </div>
                <label className="checkbox-row">
                  <input type="checkbox" checked={isSigned} onChange={(e) => setIsSigned(e.target.checked)} />
                  <span style={{ fontWeight: 600 }}>Signed / Autographed by Artist</span>
                </label>
                {isSigned && (
                  <>
                    <div className="field">
                      <label>Signed By / Details</label>
                      <input
                        className="input"
                        placeholder="e.g. Full band on front sleeve, Official Signed Edition"
                        value={signedBy}
                        onChange={(e) => setSignedBy(e.target.value)}
                      />
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, paddingTop: 2 }}>
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        Signature Photo{signaturePhotos.length > 0 ? `s (${signaturePhotos.length})` : ''}
                      </span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          style={{
                            background: 'rgba(245, 158, 11, 0.16)',
                            border: '1px solid rgba(245, 158, 11, 0.45)',
                            color: '#fcd34d',
                          }}
                          onClick={() =>
                            triggerTakePhoto(
                              true,
                              signedBy.trim() ? `Signed — ${signedBy.trim()}` : 'Signed sleeve'
                            )
                          }
                        >
                          <Camera size={14} /> Take Photo
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => {
                            setPendingIsSignature(true)
                            setPhotoCaption(signedBy.trim() ? `Signed — ${signedBy.trim()}` : 'Signed sleeve')
                            galleryInputRef.current?.click()
                          }}
                        >
                          <ImagePlus size={14} /> Upload
                        </button>
                      </div>
                    </div>
                    {signaturePhotos.length > 0 && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {signaturePhotos.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setLightboxPhoto(p)}
                            title={p.caption || 'View signature photo'}
                            style={{
                              width: 52,
                              height: 52,
                              borderRadius: 8,
                              overflow: 'hidden',
                              border: '1px solid rgba(245, 158, 11, 0.45)',
                              padding: 0,
                              background: '#000',
                              flexShrink: 0,
                            }}
                          >
                            <img
                              src={api.photoSrc(p.url)}
                              alt={p.caption || 'Signed photo'}
                              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                            />
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Section 4: Notes */}
              <div
                className="card"
                style={{
                  background: 'var(--bg-input)',
                  borderLeft: '3px solid #38bdf8',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ fontSize: '0.76rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#7dd3fc' }}>
                  Notes
                </div>
                <div className="field">
                  <textarea className="textarea" placeholder="Inner sleeve condition, inserts, obi strip…" value={notes} onChange={(e) => setNotes(e.target.value)} />
                </div>
              </div>

              {/* Section 4: Pressing & Tags */}
              <div
                className="card"
                style={{
                  background: 'var(--bg-input)',
                  borderLeft: '3px solid #818cf8',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ fontSize: '0.76rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#c7d2fe' }}>
                  Pressing &amp; Tags
                </div>
                <div className="form-grid form-grid-3">
                  <div className="field">
                    <label>Catalog #</label>
                    <input
                      className="input"
                      autoCapitalize="characters"
                      autoCorrect="off"
                      spellCheck={false}
                      value={catalogNumber}
                      onChange={(e) => setCatalogNumber(e.target.value.toUpperCase())}
                    />
                  </div>
                  <div className="field">
                    <label>Matrix / Runout</label>
                    <input
                      className="input"
                      autoCapitalize="characters"
                      autoCorrect="off"
                      spellCheck={false}
                      value={matrixRunout}
                      onChange={(e) => setMatrixRunout(e.target.value.toUpperCase())}
                    />
                  </div>
                  <div className="field">
                    <label>Barcode</label>
                    <input className="input" value={barcode} onChange={(e) => setBarcode(e.target.value)} />
                  </div>
                </div>
                <div className="form-grid form-grid-2">
                  <div className="field">
                    <label>Genres (; separated)</label>
                    <input className="input" placeholder="Rock; Electronic" value={genresText} onChange={(e) => setGenresText(e.target.value)} />
                  </div>
                  <div className="field">
                    <label>Styles (; separated)</label>
                    <input className="input" placeholder="Prog Rock; Space Rock" value={stylesText} onChange={(e) => setStylesText(e.target.value)} />
                  </div>
                </div>
              </div>
            </form>
          )}
        </div>

        {switching && (
          <div
            style={{
              flexShrink: 0,
              padding: '10px 16px',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              gap: 10,
              justifyContent: switchDetail ? 'space-between' : 'flex-end',
              alignItems: 'center',
              background: 'var(--bg-elevated)',
            }}
          >
            {switchDetail ? (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setSwitchDetail(null)}
                >
                  <ArrowLeft size={14} /> Back to list
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={switchSaving}
                  onClick={handleConfirmSwitch}
                >
                  <Check size={15} /> {switchSaving ? 'Switching…' : 'Confirm Switch Pressing'}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setSwitchDetail(null)
                  setSwitching(false)
                }}
              >
                Cancel
              </button>
            )}
          </div>
        )}

        {editing && (
          <div
            style={{
              flexShrink: 0,
              padding: '10px 16px',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              gap: 10,
              justifyContent: 'flex-end',
              alignItems: 'center',
              background: 'var(--bg-elevated)',
            }}
          >
            <button className="btn btn-secondary btn-sm" type="button" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button className="btn btn-primary btn-sm" type="submit" form="edit-record-form" disabled={saving}>
              <Check size={14} /> {saving ? 'Saving…' : 'Save Changes'}
            </button>
          </div>
        )}

        {!switching && !editing && (
          <div className="detail-footer">
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {item.discogs_release_id && (
                <button className="btn btn-primary btn-sm" disabled={refreshing} onClick={handleRefreshValue}>
                  <RefreshCw size={14} /> {refreshing ? 'Refreshing…' : 'Refresh Value'}
                </button>
              )}
              {item.discogs_release_id && (
                <button
                  className="btn btn-secondary btn-sm"
                  style={
                    item.discogs_listing_id
                      ? item.discogs_listing_status === 'For Sale'
                        ? {
                            background: 'rgba(16, 185, 129, 0.18)',
                            borderColor: 'rgba(52, 211, 153, 0.55)',
                            color: '#6ee7b7',
                            fontWeight: 700,
                          }
                        : {
                            background: 'rgba(245, 158, 11, 0.16)',
                            borderColor: 'rgba(251, 191, 36, 0.5)',
                            color: '#fcd34d',
                            fontWeight: 700,
                          }
                      : undefined
                  }
                  onClick={() => setListingModalOpen(true)}
                >
                  <Tag size={14} />{' '}
                  {item.discogs_listing_id
                    ? `${item.discogs_listing_status || 'Listed'}${item.discogs_listing_price ? ` · ${formatMoney(item.discogs_listing_price, item.value_currency)}` : ''}`
                    : 'Sell on Discogs'}
                </button>
              )}
              <button className="btn btn-secondary btn-sm" onClick={openSwitchPressing}>
                <ArrowLeftRight size={14} /> Switch Pressing
              </button>
              <button className="btn btn-secondary btn-sm" onClick={() => setEditing(true)}>
                <Pencil size={14} /> Edit
              </button>
            </div>

            {!confirmDelete ? (
              <button className="btn btn-danger btn-sm" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={14} /> Delete
              </button>
            ) : (
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn btn-danger btn-sm" onClick={handleDelete}>
                  Confirm
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}

        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          style={{ display: 'none' }}
          onClick={(e) => e.stopPropagation()}
          onChange={handleFileSelected}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onClick={(e) => e.stopPropagation()}
          onChange={handleFileSelected}
        />
      </div>

      {listingModalOpen && (
        <DiscogsListingModal
          item={item}
          photos={photos}
          publicShareSlug={publicShareSlug}
          onClose={() => setListingModalOpen(false)}
          onUpdated={onUpdated}
          notify={notify}
        />
      )}

      {cameraOpen && (
        <CameraCaptureModal
          onCancel={() => setCameraOpen(false)}
          onUseSystemCamera={() => {
            setCameraOpen(false)
            cameraInputRef.current?.click()
          }}
          onCapture={(file) => {
            setCameraOpen(false)
            setPendingPhotoFile(file)
          }}
        />
      )}

      {pendingPhotoFile && (
        <PhotoCropModal
          file={pendingPhotoFile}
          initialCaption={photoCaption}
          onCancel={() => setPendingPhotoFile(null)}
          onConfirm={handleCroppedUpload}
        />
      )}

      {refPhotoZoom && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 90, alignItems: 'center', padding: 16 }}
          onClick={(e) => {
            e.stopPropagation()
            setRefPhotoZoom(null)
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
              src={refPhotoZoom}
              alt="Discogs reference photo"
              style={{ width: '100%', maxHeight: '78dvh', objectFit: 'contain', background: '#000' }}
            />
            <div style={{ padding: '10px 16px', display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRefPhotoZoom(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {coverZoomOpen && (item.cover_url || item.thumb_url) && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 80, alignItems: 'center', padding: 16 }}
          onClick={(e) => {
            e.stopPropagation()
            setCoverZoomOpen(false)
          }}
        >
          <div
            style={{
              maxWidth: 680,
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
              src={item.cover_url || item.thumb_url}
              alt={item.title}
              style={{ width: '100%', maxHeight: '76dvh', objectFit: 'contain', background: '#000' }}
            />
            <div style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: '0.94rem' }}>{item.title}</div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{item.artist}</div>
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setCoverZoomOpen(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {lightboxPhoto && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 80, alignItems: 'center', padding: 16 }}
          onClick={(e) => {
            e.stopPropagation()
            setLightboxPhoto(null)
            setEditingPhotoNote(false)
          }}
        >
          <div
            style={{
              maxWidth: 720,
              width: '100%',
              maxHeight: '90dvh',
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
              src={api.photoSrc(lightboxPhoto.url)}
              alt={lightboxPhoto.caption || 'Record photo'}
              style={{ width: '100%', minHeight: 0, maxHeight: '60dvh', objectFit: 'contain', background: '#000', flexShrink: 1 }}
            />
            {editingPhotoNote ? (
              <form
                onSubmit={handleSavePhotoNote}
                style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 10, flexShrink: 0, borderTop: '1px solid var(--border)' }}
              >
                <textarea
                  className="textarea"
                  autoFocus
                  rows={2}
                  maxLength={200}
                  placeholder="Add a note (e.g. Signed by band, fold-out shield, runout groove…)"
                  value={lightboxNoteDraft}
                  onChange={(e) => setLightboxNoteDraft(e.target.value)}
                  style={{ width: '100%', minHeight: 58 }}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setEditingPhotoNote(false)}
                  >
                    Cancel
                  </button>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={savingPhotoNote}>
                    <Check size={14} /> {savingPhotoNote ? 'Saving…' : 'Save'}
                  </button>
                </div>
              </form>
            ) : (
              <div style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 10, flexShrink: 0, borderTop: '1px solid var(--border)' }}>
                <div
                  style={{
                    fontSize: '0.9rem',
                    lineHeight: 1.45,
                    color: lightboxPhoto.caption ? 'var(--text)' : 'var(--text-dim)',
                    whiteSpace: 'pre-wrap',
                    wordBreak: 'break-word',
                    maxHeight: '22dvh',
                    overflowY: 'auto',
                  }}
                >
                  {lightboxPhoto.caption || 'No note added'}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={
                      lightboxPhoto.is_signature
                        ? {
                            background: 'rgba(245, 158, 11, 0.18)',
                            borderColor: 'rgba(245, 158, 11, 0.5)',
                            color: '#fcd34d',
                          }
                        : undefined
                    }
                    onClick={() => handleTogglePhotoSignature(lightboxPhoto)}
                  >
                    <PenTool size={14} /> {lightboxPhoto.is_signature ? 'Signature' : 'Mark Signature'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setLightboxNoteDraft(lightboxPhoto.caption || '')
                      setEditingPhotoNote(true)
                    }}
                  >
                    <Pencil size={14} /> {lightboxPhoto.caption ? 'Edit Note' : 'Add Note'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => handleDeletePhoto(lightboxPhoto.id)}
                  >
                    <Trash2 size={14} /> Delete
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setLightboxPhoto(null)
                      setEditingPhotoNote(false)
                    }}
                  >
                    Close
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
