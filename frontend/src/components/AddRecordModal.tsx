import { FormEvent, useCallback, useState } from 'react'
import { ArrowLeft, CheckCircle2, Disc3, PenLine, Plus, ScanBarcode, Search, X } from 'lucide-react'
import { api } from '../api'
import {
  CONDITIONS,
  CONDITION_LABELS,
  currencySymbol,
  formatMoney,
  type CollectionItem,
  type Currency,
  type LookupResult,
  type MediaType,
  type PriceSuggestion,
  type ReleaseDetail,
  type Track,
} from '../types'
import { BarcodeScanner } from './BarcodeScanner'
import { ReleaseInspector } from './ReleaseInspector'

interface Props {
  defaultCurrency: Currency
  customFolders?: string[]
  defaultFolder?: string
  existingItems: CollectionItem[]
  initialTab?: 'scan' | 'code' | 'manual'
  onClose: () => void
  onAdded: (item: CollectionItem) => void
  notify: (msg: string) => void
}

function cleanCode(s?: string): string {
  return (s || '').replace(/[\s-]+/g, '').toLowerCase()
}

function normText(s?: string): string {
  return (s || '').trim().toLowerCase().replace(/^(the|a|an)\s+/, '')
}

function cleanBarcode(s?: string): string {
  const cleaned = cleanCode(s)
  // Ignore Discogs placeholder values like "none", "n/a", "no barcode"
  const digits = cleaned.replace(/\D/g, '')
  return digits.length >= 6 ? cleaned : ''
}

function findExistingMatches(
  existing: CollectionItem[],
  candidate: { discogs_release_id?: number; discogs_master_id?: number; barcode?: string; artist?: string; title?: string }
): { exact: CollectionItem[]; sameAlbum: CollectionItem[] } {
  const cBC = cleanBarcode(candidate.barcode)
  const cArt = normText(candidate.artist)
  const cTit = normText(candidate.title)

  const exact: CollectionItem[] = []
  const sameAlbum: CollectionItem[] = []

  for (const x of existing) {
    const isExactRelease = Boolean(candidate.discogs_release_id && x.discogs_release_id === candidate.discogs_release_id)
    const isExactBarcode = Boolean(cBC && cleanBarcode(x.barcode) === cBC)
    if (isExactRelease || isExactBarcode) {
      exact.push(x)
      continue
    }
    const hasDistinctMasters = Boolean(
      candidate.discogs_master_id && x.discogs_master_id && x.discogs_master_id !== candidate.discogs_master_id
    )
    const isSameMaster = Boolean(candidate.discogs_master_id && x.discogs_master_id === candidate.discogs_master_id)
    const isSameName = Boolean(!hasDistinctMasters && cArt && cTit && normText(x.artist) === cArt && normText(x.title) === cTit)
    if (isSameMaster || isSameName) {
      sameAlbum.push(x)
    }
  }
  return { exact, sameAlbum }
}

export function AddRecordModal({
  defaultCurrency,
  customFolders = [],
  defaultFolder = '',
  existingItems,
  initialTab = 'scan',
  onClose,
  onAdded,
  notify,
}: Props) {
  const [tab, setTab] = useState<'scan' | 'code' | 'manual'>(initialTab)
  const [scannerOpen, setScannerOpen] = useState(true)
  const [barcodeInput, setBarcodeInput] = useState('')
  const [catnoInput, setCatnoInput] = useState('')
  const [queryInput, setQueryInput] = useState('')
  const [searching, setSearching] = useState(false)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [results, setResults] = useState<LookupResult[]>([])
  const [previewDetail, setPreviewDetail] = useState<ReleaseDetail | null>(null)
  const [lookupSource, setLookupSource] = useState<string>('')
  const [discogsHint, setDiscogsHint] = useState(false)

  // Form fields
  const [mediaType, setMediaType] = useState<MediaType>('vinyl')
  const [discCount, setDiscCount] = useState('1')
  const [releaseFormat, setReleaseFormat] = useState('')
  const [vinylSize, setVinylSize] = useState('')
  const [rpm, setRpm] = useState('')
  const [artist, setArtist] = useState('')
  const [title, setTitle] = useState('')
  const [releaseYear, setReleaseYear] = useState('')
  const [label, setLabel] = useState('')
  const [catalogNumber, setCatalogNumber] = useState('')
  const [matrixRunout, setMatrixRunout] = useState('')
  const [barcode, setBarcode] = useState('')
  const [country, setCountry] = useState('')
  const [formatDetails, setFormatDetails] = useState('')
  const [genres, setGenres] = useState<string[]>([])
  const [styles, setStyles] = useState<string[]>([])
  const [tracklist, setTracklist] = useState<Track[]>([])
  const [coverUrl, setCoverUrl] = useState('')
  const [thumbUrl, setThumbUrl] = useState('')
  const [discogsReleaseId, setDiscogsReleaseId] = useState<number | undefined>(undefined)
  const [discogsMasterId, setDiscogsMasterId] = useState<number | undefined>(undefined)
  const [discogsUrl, setDiscogsUrl] = useState('')

  const [mediaCondition, setMediaCondition] = useState('VG+')
  const [sleeveCondition, setSleeveCondition] = useState('VG+')
  const [purchasePrice, setPurchasePrice] = useState('')
  const [purchaseCurrency, setPurchaseCurrency] = useState<Currency>(defaultCurrency)
  const [purchaseDate, setPurchaseDate] = useState('')
  const [purchaseSource, setPurchaseSource] = useState('')
  const [estimatedValue, setEstimatedValue] = useState('')
  const [valueCurrency, setValueCurrency] = useState<Currency>(defaultCurrency)
  const [valueSource, setValueSource] = useState('manual')
  const [priceSuggestions, setPriceSuggestions] = useState<Record<string, PriceSuggestion>>({})
  const [isSigned, setIsSigned] = useState(false)
  const [signedBy, setSignedBy] = useState('')
  const [lockValue, setLockValue] = useState(false)
  const [selectedFolders, setSelectedFolders] = useState<string[]>(defaultFolder ? [defaultFolder] : [])
  const [notes, setNotes] = useState('')

  function toggleFolder(name: string) {
    setSelectedFolders((prev) => (prev.includes(name) ? prev.filter((f) => f !== name) : [...prev, name]))
  }
  const [saving, setSaving] = useState(false)

  const runSearch = useCallback(
    async (params: { barcode?: string; catno?: string; q?: string }) => {
      setSearching(true)
      setResults([])
      setPreviewDetail(null)
      try {
        const res = await api.lookupSearch(params)
        setResults(res.results || [])
        setLookupSource(res.source)
        setDiscogsHint(Boolean(res.discogs_hint))
        if (!res.results || res.results.length === 0) {
          notify('No exact matches found — try a broader search or enter manually.')
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Search failed')
      } finally {
        setSearching(false)
      }
    },
    [notify]
  )

  const handleBarcodeDetected = useCallback(
    (code: string) => {
      setScannerOpen(false)
      setBarcodeInput(code)
      setBarcode(code)
      notify(`Scanned barcode: ${code}`)
      runSearch({ barcode: code })
    },
    [notify, runSearch]
  )

  async function selectResult(res: LookupResult) {
    setLoadingDetail(true)
    try {
      const detail =
        res.source === 'discogs' && res.discogs_release_id
          ? await api.lookupDiscogsRelease(res.discogs_release_id)
          : res.mbid
          ? await api.lookupMusicBrainzRelease(res.mbid)
          : null

      if (detail) {
        setMediaType(detail.media_type || 'vinyl')
        setDiscCount(String(detail.disc_count || 1))
        setReleaseFormat(detail.release_format || '')
        setVinylSize(detail.vinyl_size || '')
        setRpm(detail.rpm || '')
        setArtist(detail.artist || res.artist)
        setTitle(detail.title || res.title)
        setReleaseYear(detail.release_year ? String(detail.release_year) : res.year || '')
        setLabel(detail.label || res.label || '')
        setCatalogNumber(detail.catalog_number || res.catalog_number || '')
        setMatrixRunout(detail.matrix_runout || '')
        setBarcode(detail.barcode || res.barcode || barcodeInput)
        setCountry(detail.country || res.country || '')
        setFormatDetails(detail.format_details || res.format || '')
        setGenres(detail.genres || [])
        setStyles(detail.styles || [])
        setTracklist(detail.tracklist || [])
        setCoverUrl(detail.cover_url || res.cover_url || '')
        setThumbUrl(detail.thumb_url || res.thumb_url || '')
        setDiscogsReleaseId(detail.discogs_release_id)
        setDiscogsMasterId(detail.discogs_master_id)
        setDiscogsUrl(detail.discogs_url || '')

        const sugg = detail.price_suggestions || {}
        setPriceSuggestions(sugg)
        const matched = sugg[mediaCondition] || sugg['VG+']
        if (matched) {
          setEstimatedValue(matched.value.toFixed(2))
          setValueCurrency((matched.currency as Currency) || defaultCurrency)
          setValueSource('discogs_suggestion')
        } else if (detail.lowest_price !== undefined && detail.lowest_price !== null) {
          setEstimatedValue(detail.lowest_price.toFixed(2))
          setValueCurrency((detail.currency as Currency) || defaultCurrency)
          setValueSource('discogs_stats')
        }
        setPreviewDetail(detail)
        return
      } else {
        setArtist(res.artist)
        setTitle(res.title)
        setReleaseYear(res.year || '')
        setLabel(res.label || '')
        setCatalogNumber(res.catalog_number || '')
        setBarcode(res.barcode || '')
        setCountry(res.country || '')
        setFormatDetails(res.format || '')
        setCoverUrl(res.cover_url || '')
        setThumbUrl(res.thumb_url || '')
      }
      setTab('manual')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load release details')
    } finally {
      setLoadingDetail(false)
    }
  }

  function handleConditionChange(newCond: string) {
    setMediaCondition(newCond)
    if (priceSuggestions[newCond]) {
      setEstimatedValue(priceSuggestions[newCond].value.toFixed(2))
      setValueSource('discogs_suggestion')
    }
  }

  async function saveCurrentRecord(andScanNext = false) {
    if (!artist.trim() || !title.trim()) {
      notify('Artist and Title are required')
      return
    }
    setSaving(true)
    try {
      const yr = parseInt(releaseYear, 10)
      const pp = purchasePrice.trim() !== '' ? parseFloat(purchasePrice) : undefined
      const ev = estimatedValue.trim() !== '' ? parseFloat(estimatedValue) : undefined
      const suggVals = Object.values(priceSuggestions).map((s) => s.value)
      const vLow = suggVals.length > 0 ? Math.min(...suggVals) : undefined
      const vHigh = suggVals.length > 0 ? Math.max(...suggVals) : undefined
      const vMed = priceSuggestions['VG+']?.value
      const item = await api.createItem({
        media_type: mediaType,
        disc_count: Math.max(1, parseInt(discCount, 10) || 1),
        release_format: releaseFormat,
        vinyl_size: mediaType === 'vinyl' ? vinylSize : '',
        rpm: mediaType === 'vinyl' ? rpm : '',
        artist: artist.trim(),
        title: title.trim(),
        release_year: !Number.isNaN(yr) && yr > 0 ? yr : undefined,
        label: label.trim(),
        catalog_number: catalogNumber.trim(),
        matrix_runout: matrixRunout.trim(),
        barcode: barcode.trim(),
        country: country.trim(),
        format_details: formatDetails.trim(),
        genres,
        styles,
        tracklist,
        cover_url: coverUrl,
        thumb_url: thumbUrl,
        discogs_release_id: discogsReleaseId,
        discogs_master_id: discogsMasterId,
        discogs_url: discogsUrl,
        original_year: previewDetail?.original_year,
        community_have: previewDetail?.community_have || 0,
        community_want: previewDetail?.community_want || 0,
        media_condition: mediaCondition,
        sleeve_condition: sleeveCondition,
        purchase_price: pp !== undefined && !Number.isNaN(pp) ? pp : undefined,
        purchase_currency: purchaseCurrency,
        purchase_date: purchaseDate || undefined,
        purchase_source: purchaseSource.trim(),
        estimated_value: ev !== undefined && !Number.isNaN(ev) ? ev : undefined,
        value_low: vLow,
        value_median: vMed,
        value_high: vHigh,
        value_currency: valueCurrency,
        value_source: valueSource,
        is_signed: isSigned,
        signed_by: signedBy.trim(),
        lock_value: lockValue,
        folders: selectedFolders,
        notes: notes.trim(),
      })
      onAdded(item)
      notify(`Added "${item.title}" (${item.media_condition}/${item.sleeve_condition})`)
      if (andScanNext) {
        setPreviewDetail(null)
        setResults([])
        setBarcodeInput('')
        setPurchasePrice('')
        setIsSigned(false)
        setSignedBy('')
        setLockValue(false)
        setSelectedFolders(defaultFolder ? [defaultFolder] : [])
        setNotes('')
        setTab('scan')
        setScannerOpen(true)
      } else {
        onClose()
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to save record')
    } finally {
      setSaving(false)
    }
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault()
    await saveCurrentRecord(false)
  }

  const ppNum = parseFloat(purchasePrice)
  const evNum = parseFloat(estimatedValue)
  const previewPL = !Number.isNaN(ppNum) && !Number.isNaN(evNum) ? evNum - ppNum : null

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 style={{ fontSize: '1.1rem', fontWeight: 700 }}>Add Record</h2>
          <button onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          <div className="tabs">
            <button type="button" className={`tab-btn ${tab === 'scan' ? 'active' : ''}`} onClick={() => setTab('scan')}>
              <ScanBarcode size={16} /> Barcode
            </button>
            <button type="button" className={`tab-btn ${tab === 'code' ? 'active' : ''}`} onClick={() => setTab('code')}>
              <Search size={16} /> Search / Code
            </button>
            <button type="button" className={`tab-btn ${tab === 'manual' ? 'active' : ''}`} onClick={() => setTab('manual')}>
              <PenLine size={16} /> Details
            </button>
          </div>

          {tab === 'scan' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {scannerOpen ? (
                <BarcodeScanner onDetected={handleBarcodeDetected} />
              ) : (
                <div
                  className="card"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '12px 14px',
                    background: 'var(--bg-input)',
                  }}
                >
                  <div style={{ fontSize: '0.88rem' }}>
                    <span style={{ color: 'var(--text-muted)' }}>Scanned: </span>
                    <strong>{barcodeInput}</strong>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setResults([])
                      setScannerOpen(true)
                    }}
                  >
                    <ScanBarcode size={15} /> Scan Again
                  </button>
                </div>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  if (barcodeInput.trim()) {
                    setScannerOpen(false)
                    runSearch({ barcode: barcodeInput.trim() })
                  }
                }}
                style={{ display: 'flex', gap: 8 }}
              >
                <div style={{ position: 'relative', flex: 1 }}>
                  <input
                    className="input"
                    style={{ paddingRight: barcodeInput ? 36 : undefined }}
                    placeholder="Or type barcode digits (e.g. 5099902988016)"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                  />
                  {barcodeInput && (
                    <button
                      type="button"
                      aria-label="Clear barcode"
                      onClick={() => setBarcodeInput('')}
                      style={{
                        position: 'absolute',
                        right: 8,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        color: 'var(--text-muted)',
                        padding: 4,
                        display: 'grid',
                        placeItems: 'center',
                      }}
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
                <button className="btn btn-primary" type="submit" disabled={searching || !barcodeInput.trim()}>
                  <Search size={16} /> {searching ? '…' : 'Lookup'}
                </button>
              </form>
              {searching && (
                <div style={{ textAlign: 'center', padding: '14px 0', color: 'var(--accent)', fontSize: '0.9rem' }}>
                  Searching Discogs for {barcodeInput}…
                </div>
              )}
            </div>
          )}

          {tab === 'code' && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (catnoInput.trim() || queryInput.trim()) {
                  runSearch({ catno: catnoInput.trim(), q: queryInput.trim() })
                }
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
            >
              <div className="field">
                <label>Artist / Album / Label</label>
                <div style={{ position: 'relative' }}>
                  <input
                    className="input"
                    style={{ paddingRight: queryInput ? 36 : undefined }}
                    placeholder="e.g. Violeta Vicci Be Human"
                    value={queryInput}
                    onChange={(e) => setQueryInput(e.target.value)}
                  />
                  {queryInput && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => setQueryInput('')}
                      style={{
                        position: 'absolute',
                        right: 8,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        color: 'var(--text-muted)',
                        padding: 4,
                        display: 'grid',
                        placeItems: 'center',
                      }}
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
              </div>
              <div className="field">
                <label>Catalog # or Matrix / Runout Code (optional)</label>
                <div style={{ position: 'relative' }}>
                  <input
                    className="input"
                    style={{ paddingRight: catnoInput ? 36 : undefined }}
                    placeholder="e.g. SHVL 804, PCS 7088, A-1U"
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    value={catnoInput}
                    onChange={(e) => setCatnoInput(e.target.value.toUpperCase())}
                  />
                  {catnoInput && (
                    <button
                      type="button"
                      aria-label="Clear catalog number"
                      onClick={() => setCatnoInput('')}
                      style={{
                        position: 'absolute',
                        right: 8,
                        top: '50%',
                        transform: 'translateY(-50%)',
                        color: 'var(--text-muted)',
                        padding: 4,
                        display: 'grid',
                        placeItems: 'center',
                      }}
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>
              </div>
              <button
                className="btn btn-primary"
                type="submit"
                disabled={searching || (!catnoInput.trim() && !queryInput.trim())}
              >
                <Search size={16} /> {searching ? 'Searching Discogs…' : 'Search Discogs'}
              </button>
            </form>
          )}

          {(tab === 'scan' || tab === 'code') && previewDetail && (
            <div className="card" style={{ background: 'var(--bg-input)', display: 'flex', flexDirection: 'column', gap: 14, borderColor: 'var(--accent)' }}>
              {(() => {
                const { exact, sameAlbum } = findExistingMatches(existingItems, {
                  discogs_release_id: previewDetail.discogs_release_id,
                  discogs_master_id: previewDetail.discogs_master_id,
                  barcode: previewDetail.barcode || barcodeInput,
                  artist: previewDetail.artist,
                  title: previewDetail.title,
                })
                const sugg = previewDetail.price_suggestions || {}
                const cur = previewDetail.currency || defaultCurrency
                return (
                  <>
                    {results.length > 1 && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ alignSelf: 'flex-start' }}
                        onClick={() => setPreviewDetail(null)}
                      >
                        <ArrowLeft size={14} /> Back to {results.length} matches
                      </button>
                    )}

                    <ReleaseInspector
                      detail={previewDetail}
                      defaultCurrency={defaultCurrency}
                      highlightCondition={mediaCondition}
                      statusSlot={
                        <>
                          {exact.length > 0 && (
                            <div
                              style={{
                                background: 'var(--red-soft)',
                                border: '1px solid rgba(239, 68, 68, 0.4)',
                                color: '#fca5a5',
                                padding: '10px 12px',
                                borderRadius: 10,
                                fontSize: '0.84rem',
                                fontWeight: 600,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 4,
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <CheckCircle2 size={16} />
                                Duplicate warning: exact pressing already in your Vault ({exact.length} {exact.length === 1 ? 'copy' : 'copies'})
                              </div>
                              {exact.map((owned) => (
                                <div key={owned.id} style={{ fontSize: '0.78rem', fontWeight: 400, opacity: 0.9 }}>
                                  • {owned.media_condition}/{owned.sleeve_condition}
                                  {owned.purchase_price !== undefined ? ` · paid ${formatMoney(owned.purchase_price, owned.purchase_currency)}` : ''}
                                  {owned.format_details ? ` · ${owned.format_details}` : ''}
                                </div>
                              ))}
                            </div>
                          )}

                          {exact.length === 0 && sameAlbum.length > 0 && (
                            <div
                              style={{
                                background: 'var(--accent-soft)',
                                border: '1px solid rgba(245, 158, 11, 0.4)',
                                color: 'var(--accent)',
                                padding: '10px 12px',
                                borderRadius: 10,
                                fontSize: '0.84rem',
                                fontWeight: 600,
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 4,
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <CheckCircle2 size={16} />
                                You already own another pressing of this album ({sameAlbum.length})
                              </div>
                              {sameAlbum.map((owned) => (
                                <div key={owned.id} style={{ fontSize: '0.78rem', fontWeight: 400 }}>
                                  • {owned.release_year || '—'} · {owned.media_condition}/{owned.sleeve_condition}
                                  {owned.format_details ? ` · ${owned.format_details}` : ''}
                                </div>
                              ))}
                            </div>
                          )}
                        </>
                      }
                    />

                    {/* Quick Condition & Price Picker right on the scan card */}
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      <div>
                        <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: 6 }}>
                          Media Condition {estimatedValue ? `· Est. ${formatMoney(parseFloat(estimatedValue), valueCurrency)}` : ''}
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {CONDITIONS.map((c) => (
                            <button
                              key={c}
                              type="button"
                              className={`pill ${mediaCondition === c ? 'active' : ''}`}
                              style={{ padding: '6px 11px', fontWeight: 700 }}
                              onClick={() => handleConditionChange(c)}
                            >
                              {c}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <div style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text-muted)', marginBottom: 6 }}>
                          Sleeve Condition
                        </div>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          {CONDITIONS.map((c) => (
                            <button
                              key={c}
                              type="button"
                              className={`pill ${sleeveCondition === c ? 'active' : ''}`}
                              style={{ padding: '6px 11px', fontWeight: 700 }}
                              onClick={() => setSleeveCondition(c)}
                            >
                              {c}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                        <div style={{ flex: 1, minWidth: 130 }}>
                          <input
                            className="input"
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder={`Price Paid (${currencySymbol(purchaseCurrency)})`}
                            value={purchasePrice}
                            onChange={(e) => setPurchasePrice(e.target.value)}
                          />
                        </div>
                        <label className="checkbox-row" style={{ fontSize: '0.86rem' }}>
                          <input
                            type="checkbox"
                            checked={isSigned}
                            onChange={(e) => setIsSigned(e.target.checked)}
                          />
                          <span>Signed</span>
                        </label>
                      </div>
                      {customFolders.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                          <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                            Circles
                          </span>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {customFolders.map((f) => {
                              const active = selectedFolders.includes(f)
                              return (
                                <button
                                  key={f}
                                  type="button"
                                  className={`pill ${active ? 'active' : ''}`}
                                  style={{ padding: '4px 10px', fontSize: '0.76rem' }}
                                  onClick={() => toggleFolder(f)}
                                >
                                  {f}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className={`btn ${exact.length > 0 ? 'btn-secondary' : 'btn-primary'}`}
                        style={{ flex: 1 }}
                        disabled={saving}
                        onClick={() => saveCurrentRecord(false)}
                      >
                        <Plus size={16} /> {saving ? 'Saving…' : exact.length > 0 ? 'Add Duplicate Copy' : 'Save to Vault'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={saving}
                        onClick={() => saveCurrentRecord(true)}
                      >
                        <ScanBarcode size={16} /> Save &amp; Next
                      </button>
                    </div>

                    <div style={{ display: 'flex', gap: 8, justifyContent: 'space-between', alignItems: 'center' }}>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => setTab('manual')}
                      >
                        <PenLine size={14} /> Edit Full Details
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setPreviewDetail(null)
                          setResults([])
                          setBarcodeInput('')
                          setTab('scan')
                          setScannerOpen(true)
                        }}
                      >
                        Discard &amp; Scan Again
                      </button>
                    </div>
                  </>
                )
              })()}
            </div>
          )}

          {(tab === 'scan' || tab === 'code') && !previewDetail && (results.length > 0 || loadingDetail) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                  {loadingDetail ? 'Loading full pressing & tracklist…' : `${results.length} matches (${lookupSource})`}
                </span>
                {discogsHint && (
                  <span style={{ fontSize: '0.76rem', color: 'var(--accent)' }}>
                    Connect Discogs in Settings for live valuations
                  </span>
                )}
              </div>
              {results.map((r, idx) => {
                const { exact, sameAlbum } = findExistingMatches(existingItems, {
                  discogs_release_id: r.discogs_release_id,
                  discogs_master_id: r.discogs_master_id,
                  barcode: r.barcode,
                  artist: r.artist,
                  title: r.title,
                })
                return (
                <button
                  key={`${r.discogs_release_id || r.mbid || idx}`}
                  type="button"
                  className="record-row"
                  disabled={loadingDetail}
                  onClick={() => selectResult(r)}
                >
                  <div className="record-row-thumb">
                    {r.thumb_url ? (
                      <img src={r.thumb_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <Disc3 size={22} color="#6b7280" />
                    )}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="record-title" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.title}</span>
                        {exact.length > 0 && (
                          <span className="pl-badge pl-neg" style={{ flexShrink: 0, fontSize: '0.68rem' }}>
                            In Vault
                          </span>
                        )}
                        {exact.length === 0 && sameAlbum.length > 0 && (
                          <span className="pl-badge pl-pos" style={{ flexShrink: 0, fontSize: '0.68rem' }}>
                            Other Pressing Owned
                          </span>
                        )}
                      </div>
                      {r.discogs_release_id ? (
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)', fontFamily: 'monospace', fontWeight: 500, flexShrink: 0 }}>
                          #{r.discogs_release_id}
                        </span>
                      ) : null}
                    </div>
                    <div className="record-artist">{r.artist}</div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-dim)', marginTop: 2 }}>
                      {[r.year, r.country, r.label, r.catalog_number, r.format].filter(Boolean).join(' · ')}
                    </div>
                    {(r.pressing_text || r.community_have > 0) && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 4 }}>
                        {r.pressing_text && (
                          <span className="signed-pill" style={{ fontSize: '0.72rem', padding: '1px 7px' }}>
                            {r.pressing_text}
                          </span>
                        )}
                        {r.community_have > 0 && (
                          <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                            {r.community_have} have
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </button>
                )
              })}
            </div>
          )}

          {tab === 'manual' && (
            <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {coverUrl && (
                <div style={{ display: 'flex', gap: 14, alignItems: 'center', background: 'var(--bg-input)', padding: 12, borderRadius: 12 }}>
                  <img
                    src={coverUrl}
                    alt={title}
                    style={{ width: 72, height: 72, borderRadius: 8, objectFit: 'cover', flexShrink: 0 }}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 700 }}>{title || 'Untitled'}</div>
                    <div style={{ fontSize: '0.86rem', color: 'var(--text-muted)' }}>{artist}</div>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginTop: 2 }}>
                      {tracklist.length > 0 ? `${tracklist.length} tracks loaded` : 'Metadata ready'}
                    </div>
                  </div>
                </div>
              )}

              <div className="form-grid form-grid-2">
                <div className="field">
                  <label>Artist *</label>
                  <input className="input" required value={artist} onChange={(e) => setArtist(e.target.value)} />
                </div>
                <div className="field">
                  <label>Album Title *</label>
                  <input className="input" required value={title} onChange={(e) => setTitle(e.target.value)} />
                </div>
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
                  <input
                    className="input"
                    type="number"
                    min={1}
                    max={50}
                    value={discCount}
                    onChange={(e) => setDiscCount(e.target.value)}
                  />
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
                  <label>Release Year</label>
                  <input
                    className="input"
                    type="number"
                    min={1900}
                    max={2100}
                    placeholder="1973"
                    value={releaseYear}
                    onChange={(e) => setReleaseYear(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Country</label>
                  <input className="input" placeholder="UK" value={country} onChange={(e) => setCountry(e.target.value)} />
                </div>
              </div>

              <div className="form-grid form-grid-3">
                <div className="field">
                  <label>Label</label>
                  <input className="input" placeholder="Harvest" value={label} onChange={(e) => setLabel(e.target.value)} />
                </div>
                <div className="field">
                  <label>Catalog #</label>
                  <input
                    className="input"
                    placeholder="SHVL 804"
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
                    placeholder="SHVL 804 A-2"
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    value={matrixRunout}
                    onChange={(e) => setMatrixRunout(e.target.value.toUpperCase())}
                  />
                </div>
              </div>

              <div className="form-grid form-grid-2">
                <div className="field">
                  <label>Barcode</label>
                  <input className="input" value={barcode} onChange={(e) => setBarcode(e.target.value)} />
                </div>
                <div className="field">
                  <label>Format / Pressing Details</label>
                  <input className="input" placeholder="LP, 180g, Gatefold" value={formatDetails} onChange={(e) => setFormatDetails(e.target.value)} />
                </div>
              </div>

              <div className="form-grid form-grid-2">
                <div className="field">
                  <label>Media Condition</label>
                  <select className="select" value={mediaCondition} onChange={(e) => handleConditionChange(e.target.value)}>
                    {CONDITIONS.map((c) => (
                      <option key={c} value={c}>
                        {CONDITION_LABELS[c]}
                        {priceSuggestions[c] ? ` — ${formatMoney(priceSuggestions[c].value, priceSuggestions[c].currency)}` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Sleeve Condition</label>
                  <select className="select" value={sleeveCondition} onChange={(e) => setSleeveCondition(e.target.value)}>
                    {CONDITIONS.map((c) => (
                      <option key={c} value={c}>
                        {CONDITION_LABELS[c]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="card" style={{ background: 'var(--bg-input)', display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>Purchase Price &amp; Valuation</span>
                  {previewPL !== null && (
                    <span className={`pl-badge ${previewPL >= 0 ? 'pl-pos' : 'pl-neg'}`}>
                      {previewPL >= 0 ? '+' : ''}
                      {formatMoney(previewPL, valueCurrency)} P/L
                    </span>
                  )}
                </div>
                <div className="form-grid form-grid-3">
                  <div className="field">
                    <label>Price Paid ({currencySymbol(purchaseCurrency)})</label>
                    <input
                      className="input"
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="24.99"
                      value={purchasePrice}
                      onChange={(e) => setPurchasePrice(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label>Est. Value ({currencySymbol(valueCurrency)})</label>
                    <input
                      className="input"
                      type="number"
                      step="0.01"
                      min="0"
                      placeholder="Auto from Discogs"
                      value={estimatedValue}
                      onChange={(e) => {
                        setEstimatedValue(e.target.value)
                        setValueSource('manual')
                        if (e.target.value.trim() !== '') setLockValue(true)
                      }}
                    />
                  </div>
                  <div className="field">
                    <label>Purchase Date</label>
                    <input className="input" type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
                  </div>
                </div>
                <div className="field">
                  <label>Bought From (optional)</label>
                  <input
                    className="input"
                    placeholder="e.g. Rough Trade, Discogs, Car Boot"
                    value={purchaseSource}
                    onChange={(e) => setPurchaseSource(e.target.value)}
                  />
                </div>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={lockValue}
                    onChange={(e) => setLockValue(e.target.checked)}
                  />
                  <span>Lock custom value (don&apos;t overwrite on Discogs sync)</span>
                </label>
              </div>

              <div className="card" style={{ background: 'var(--bg-input)', display: 'flex', flexDirection: 'column', gap: 10 }}>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={isSigned}
                    onChange={(e) => setIsSigned(e.target.checked)}
                  />
                  <span style={{ fontWeight: 600 }}>Signed / Autographed by Artist</span>
                </label>
                {isSigned && (
                  <div className="field">
                    <label>Signed By / Details (optional)</label>
                    <input
                      className="input"
                      placeholder="e.g. Full band on front sleeve, Official Signed Edition"
                      value={signedBy}
                      onChange={(e) => setSignedBy(e.target.value)}
                    />
                  </div>
                )}
              </div>

              {customFolders.length > 0 && (
                <div className="field">
                  <label>Circles</label>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {customFolders.map((f) => {
                      const active = selectedFolders.includes(f)
                      return (
                        <button
                          key={f}
                          type="button"
                          className={`pill ${active ? 'active' : ''}`}
                          style={{ padding: '5px 11px', fontSize: '0.8rem' }}
                          onClick={() => toggleFolder(f)}
                        >
                          {f}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              <div className="field">
                <label>Notes</label>
                <textarea className="textarea" placeholder="Pressing notes, inserts, obi strip…" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>

              <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
                <button className="btn btn-secondary" type="button" onClick={onClose}>
                  Cancel
                </button>
                <button className="btn btn-primary" type="submit" disabled={saving}>
                  {saving ? 'Saving…' : 'Add to Vault'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
