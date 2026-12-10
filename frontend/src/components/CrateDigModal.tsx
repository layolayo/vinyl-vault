import { FormEvent, useState } from 'react'
import {
  ArrowLeft,
  CheckCircle2,
  Disc3,
  Heart,
  ScanBarcode,
  Search,
  ShoppingBag,
  Sparkles,
  X,
} from 'lucide-react'
import { api } from '../api'
import {
  formatBadge,
  formatMoney,
  getDemandInfo,
  vinylRpmInfo,
  type CollectionItem,
  type Currency,
  type LookupResult,
  type ReleaseDetail,
  type WantlistItem,
} from '../types'
import { BarcodeScanner } from './BarcodeScanner'
import { QuickVaultModal, type QuickVaultValues } from './QuickVaultModal'
import { ReleaseInspector } from './ReleaseInspector'

interface Props {
  collectionItems: CollectionItem[]
  wantlistItems: WantlistItem[]
  defaultCurrency: Currency
  customFolders: string[]
  defaultFolder: string
  onAddedToVault: (item: CollectionItem) => void
  onWantlistChanged: () => void
  onClose: () => void
  notify: (msg: string) => void
}

function norm(s?: string): string {
  return (s || '').trim().toLowerCase()
}

export function CrateDigModal({
  collectionItems,
  wantlistItems,
  defaultCurrency,
  customFolders,
  defaultFolder,
  onAddedToVault,
  onWantlistChanged,
  onClose,
  notify,
}: Props) {
  const [scannerOpen, setScannerOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState<LookupResult[]>([])
  const [formatFilter, setFormatFilter] = useState<'all' | 'vinyl' | 'cd' | 'cassette' | 'other'>('all')
  const [countryFilter, setCountryFilter] = useState<string>('all')
  const [sortBy, setSortBy] = useState<'default' | 'demand' | 'have' | 'year_asc' | 'year_desc'>('default')
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [detail, setDetail] = useState<ReleaseDetail | null>(null)
  const [buyModalOpen, setBuyModalOpen] = useState(false)
  const [savingVault, setSavingVault] = useState(false)
  const [savingWant, setSavingWant] = useState(false)

  function matchVault(cand: { discogs_release_id?: number; discogs_master_id?: number; artist?: string; title?: string }) {
    const exact: CollectionItem[] = []
    const otherPressing: CollectionItem[] = []
    for (const it of collectionItems) {
      if (cand.discogs_release_id && it.discogs_release_id === cand.discogs_release_id) {
        exact.push(it)
      } else if (cand.discogs_master_id && it.discogs_master_id === cand.discogs_master_id) {
        otherPressing.push(it)
      } else if (
        !(cand.discogs_master_id && it.discogs_master_id && cand.discogs_master_id !== it.discogs_master_id) &&
        cand.artist &&
        cand.title &&
        norm(it.artist) === norm(cand.artist) &&
        norm(it.title) === norm(cand.title)
      ) {
        otherPressing.push(it)
      }
    }
    return { exact, otherPressing }
  }

  function matchWantlist(cand: { discogs_release_id?: number; discogs_master_id?: number; artist?: string; title?: string }): WantlistItem | null {
    for (const w of wantlistItems) {
      if (cand.discogs_release_id && w.discogs_release_id === cand.discogs_release_id) return w
      if (cand.discogs_master_id && w.discogs_master_id === cand.discogs_master_id) return w
      if (cand.artist && cand.title && norm(w.artist) === norm(cand.artist) && norm(w.title) === norm(cand.title)) return w
    }
    return null
  }

  async function runLookup(raw: string, isBarcode = false) {
    const trimmed = raw.trim()
    if (!trimmed) return
    setScannerOpen(false)
    setSearching(true)
    setDetail(null)
    setFormatFilter('all')
    setCountryFilter('all')
    setSortBy('default')
    try {
      const res = await api.lookupSearch(isBarcode ? { barcode: trimmed } : { q: trimmed })
      const list = (res.results || []).filter((r) => r.source === 'discogs' && r.discogs_release_id)
      setResults(list)
      if (list.length === 1 && list[0].discogs_release_id) {
        await openDetail(list[0].discogs_release_id)
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Lookup failed')
    } finally {
      setSearching(false)
    }
  }

  async function openDetail(releaseId: number) {
    setLoadingDetail(true)
    try {
      const d = await api.lookupDiscogsRelease(releaseId)
      setDetail(d)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load pressing details')
    } finally {
      setLoadingDetail(false)
    }
  }

  async function handleSaveToWantlist() {
    if (!detail) return
    setSavingWant(true)
    try {
      const est =
        detail.price_suggestions?.['VG+']?.value ??
        detail.price_suggestions?.['NM']?.value ??
        detail.lowest_price
      const cur =
        detail.price_suggestions?.['VG+']?.currency ||
        detail.currency ||
        defaultCurrency
      await api.createWantlistItem({
        media_type: detail.media_type,
        artist: detail.artist,
        title: detail.title,
        release_year: detail.release_year,
        label: detail.label,
        catalog_number: detail.catalog_number,
        country: detail.country,
        format_details: detail.format_details,
        cover_url: detail.cover_url,
        thumb_url: detail.thumb_url,
        discogs_release_id: detail.discogs_release_id,
        discogs_master_id: detail.discogs_master_id,
        discogs_url: detail.discogs_url,
        estimated_value: est,
        value_currency: (cur as Currency) || defaultCurrency,
        priority: 'normal',
        folders: defaultFolder ? [defaultFolder] : [],
      })
      onWantlistChanged()
      notify(`Saved "${detail.title}" to Wantlist`)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save to Wantlist')
    } finally {
      setSavingWant(false)
    }
  }

  async function handleConfirmAddToVault(vals: QuickVaultValues) {
    if (!detail) return
    setSavingVault(true)
    try {
      const wantMatch = matchWantlist(detail)
      if (wantMatch) {
        const created = await api.moveWantToVault(wantMatch.id, vals)
        setBuyModalOpen(false)
        onWantlistChanged()
        onAddedToVault(created)
        notify(`Moved "${created.title}" from Wantlist to Vault!`)
      } else {
        const condPrice =
          detail.price_suggestions?.[vals.media_condition] ||
          detail.price_suggestions?.['VG+']
        const created = await api.createItem({
          media_type: detail.media_type,
          disc_count: detail.disc_count || 1,
          vinyl_size: detail.vinyl_size || '',
          release_format: detail.release_format || '',
          rpm: detail.rpm || '',
          artist: detail.artist,
          title: detail.title,
          release_year: detail.release_year,
          original_year: detail.original_year,
          label: detail.label,
          catalog_number: detail.catalog_number,
          matrix_runout: detail.matrix_runout,
          barcode: detail.barcode,
          country: detail.country,
          format_details: detail.format_details,
          genres: detail.genres || [],
          styles: detail.styles || [],
          tracklist: detail.tracklist || [],
          cover_url: detail.cover_url,
          thumb_url: detail.thumb_url,
          discogs_release_id: detail.discogs_release_id,
          discogs_master_id: detail.discogs_master_id,
          discogs_url: detail.discogs_url,
          media_condition: vals.media_condition,
          sleeve_condition: vals.sleeve_condition,
          purchase_price: vals.purchase_price,
          purchase_currency: defaultCurrency,
          purchase_source: vals.purchase_source,
          estimated_value: condPrice?.value ?? detail.lowest_price,
          value_currency: ((condPrice?.currency || detail.currency || defaultCurrency) as Currency),
          community_have: detail.community_have || 0,
          community_want: detail.community_want || 0,
          folders: vals.folders,
        })
        setBuyModalOpen(false)
        onAddedToVault(created)
        notify(`Added "${created.title}" to your Vault!`)
      }
      onClose()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not add to Vault')
    } finally {
      setSavingVault(false)
    }
  }

  function resetForNext(openCam: boolean) {
    setDetail(null)
    setResults([])
    setQuery('')
    setScannerOpen(openCam)
  }

  const vaultMatch = detail ? matchVault(detail) : { exact: [], otherPressing: [] }
  const wantMatch = detail ? matchWantlist(detail) : null

  const availableCountries = Array.from(
    new Set(results.map((r) => (r.country || '').trim()).filter(Boolean))
  ).sort()

  const formatCounts = {
    all: results.length,
    vinyl: results.filter((r) => r.media_type === 'vinyl').length,
    cd: results.filter((r) => r.media_type === 'cd').length,
    cassette: results.filter((r) => r.media_type === 'cassette').length,
    other: results.filter((r) => r.media_type === 'other').length,
  }

  const demandRatio = (r: LookupResult) =>
    r.community_have > 0 ? r.community_want / r.community_have : r.community_want > 0 ? 9.9 : 0

  const visibleResults = results
    .filter((r) => {
      if (formatFilter !== 'all' && r.media_type !== formatFilter) return false
      if (countryFilter !== 'all' && (r.country || '').trim() !== countryFilter) return false
      return true
    })
    .slice()
    .sort((a, b) => {
      if (sortBy === 'demand') {
        const diff = demandRatio(b) - demandRatio(a)
        return diff !== 0 ? diff : (b.community_want || 0) - (a.community_want || 0)
      }
      if (sortBy === 'have') {
        return (b.community_have || 0) - (a.community_have || 0)
      }
      if (sortBy === 'year_asc') {
        const ya = parseInt(a.year || '9999', 10) || 9999
        const yb = parseInt(b.year || '9999', 10) || 9999
        return ya - yb
      }
      if (sortBy === 'year_desc') {
        const ya = parseInt(a.year || '0', 10) || 0
        const yb = parseInt(b.year || '0', 10) || 0
        return yb - ya
      }
      return 0
    })

  const handleBackOrClose = () => {
    if (detail && results.length > 0) {
      setDetail(null)
    } else {
      onClose()
    }
  }

  return (
    <div className="modal-backdrop" onClick={handleBackOrClose}>
      <div
        className="modal-panel"
        style={{ height: 'min(760px, 90dvh)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header" style={{ flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
            {detail ? (
              <>
                <span className="pill active" style={{ padding: '4px 10px', fontSize: '0.74rem', fontWeight: 700, flexShrink: 0 }}>
                  {formatBadge(detail)}
                </span>
                {(() => {
                  const rpmInfo = vinylRpmInfo(detail)
                  if (!rpmInfo) return null
                  return (
                    <span className={`pill rpm-pill ${rpmInfo.isHighlight ? 'rpm-pill-highlight' : ''}`}>
                      {rpmInfo.label}
                    </span>
                  )
                })()}
                {detail.discogs_release_id && (
                  <span style={{ fontSize: '0.76rem', color: 'var(--text-dim)', fontFamily: 'monospace', marginLeft: 2 }}>
                    #{detail.discogs_release_id}
                  </span>
                )}
              </>
            ) : (
              <>
                <Sparkles size={18} color="#f59e0b" />
                <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Crate Dig Mode</h2>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={handleBackOrClose}
            aria-label={detail && results.length > 0 ? 'Back to search results' : 'Close'}
            title={detail && results.length > 0 ? 'Back to search results' : 'Close Crate Dig'}
          >
            <X size={20} />
          </button>
        </div>

        <div
          className="modal-body"
          style={{ flex: 1, overflowY: 'hidden', gap: 12 }}
        >
          {!detail ? (
            <>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <form
                  onSubmit={(e: FormEvent) => {
                    e.preventDefault()
                    runLookup(query, false)
                  }}
                  style={{ display: 'flex', gap: 8, flex: 1 }}
                >
                  <div className="search-box" style={{ flex: 1 }}>
                    <Search size={15} />
                    <input
                      className="input"
                      autoFocus
                      placeholder="Search, barcode, artist:Name, label:Name, or #ID…"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      style={{ paddingRight: query ? 30 : undefined }}
                    />
                    {query && (
                      <button
                        type="button"
                        aria-label="Clear"
                        onClick={() => setQuery('')}
                        style={{
                          position: 'absolute',
                          right: 8,
                          top: '50%',
                          transform: 'translateY(-50%)',
                          color: 'var(--text-muted)',
                          padding: 2,
                          display: 'grid',
                          placeItems: 'center',
                        }}
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                  <button type="submit" className="btn btn-primary btn-sm" disabled={searching} style={{ height: 40, padding: '0 14px' }}>
                    {searching ? '…' : 'Check'}
                  </button>
                </form>
                <button
                  type="button"
                  className={`btn btn-sm ${scannerOpen ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setScannerOpen((v) => !v)}
                  title="Scan barcode"
                  style={{ height: 40, padding: '0 14px' }}
                >
                  <ScanBarcode size={16} /> Scan
                </button>
              </div>

              {scannerOpen && (
                <div className="scanner-box" style={{ flexShrink: 0 }}>
                  <BarcodeScanner
                    onDetected={(bc) => {
                      setQuery(bc)
                      runLookup(bc, true)
                    }}
                  />
                </div>
              )}

              {results.length > 0 && !searching && !loadingDetail && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className={`pill ${formatFilter === 'all' ? 'active' : ''}`}
                      style={{ padding: '4px 9px', fontSize: '0.74rem' }}
                      onClick={() => setFormatFilter('all')}
                    >
                      All {formatCounts.all}
                    </button>
                    {formatCounts.vinyl > 0 && (
                      <button
                        type="button"
                        className={`pill ${formatFilter === 'vinyl' ? 'active' : ''}`}
                        style={{ padding: '4px 9px', fontSize: '0.74rem' }}
                        onClick={() => setFormatFilter(formatFilter === 'vinyl' ? 'all' : 'vinyl')}
                      >
                        Vinyl {formatCounts.vinyl}
                      </button>
                    )}
                    {formatCounts.cd > 0 && (
                      <button
                        type="button"
                        className={`pill ${formatFilter === 'cd' ? 'active' : ''}`}
                        style={{ padding: '4px 9px', fontSize: '0.74rem' }}
                        onClick={() => setFormatFilter(formatFilter === 'cd' ? 'all' : 'cd')}
                      >
                        CD {formatCounts.cd}
                      </button>
                    )}
                    {formatCounts.cassette > 0 && (
                      <button
                        type="button"
                        className={`pill ${formatFilter === 'cassette' ? 'active' : ''}`}
                        style={{ padding: '4px 9px', fontSize: '0.74rem' }}
                        onClick={() => setFormatFilter(formatFilter === 'cassette' ? 'all' : 'cassette')}
                      >
                        Tape {formatCounts.cassette}
                      </button>
                    )}
                    {formatCounts.other > 0 && (
                      <button
                        type="button"
                        className={`pill ${formatFilter === 'other' ? 'active' : ''}`}
                        style={{ padding: '4px 9px', fontSize: '0.74rem' }}
                        onClick={() => setFormatFilter(formatFilter === 'other' ? 'all' : 'other')}
                      >
                        Other {formatCounts.other}
                      </button>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    {availableCountries.length > 1 && (
                      <select
                        className="select"
                        value={countryFilter}
                        onChange={(e) => setCountryFilter(e.target.value)}
                        style={{ padding: '4px 8px', fontSize: '0.74rem', minWidth: 96 }}
                      >
                        <option value="all">All Countries</option>
                        {availableCountries.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    )}
                    <select
                      className="select"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                      style={{ padding: '4px 8px', fontSize: '0.74rem', minWidth: 132 }}
                    >
                      <option value="default">Sort: Notes First</option>
                      <option value="demand">Sort: Highest Demand</option>
                      <option value="have">Sort: Most Popular</option>
                      <option value="year_asc">Sort: Oldest Year</option>
                      <option value="year_desc">Sort: Newest Year</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="detail-tab-pane" style={{ gap: 8 }}>
                {loadingDetail ? (
                  <div style={{ textAlign: 'center', padding: '28px 0', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                    Loading Discogs prices &amp; runouts…
                  </div>
                ) : searching ? (
                  <div style={{ textAlign: 'center', padding: '28px 0', color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                    Checking Discogs pressings…
                  </div>
                ) : visibleResults.length === 0 ? (
                  <div style={{ textAlign: 'center', padding: '28px 16px', color: 'var(--text-dim)', fontSize: '0.86rem' }}>
                    {results.length === 0
                      ? "Scan a barcode or search a catalog # / album to check instant Discogs prices, runouts, and whether it's already in your Vault or Wantlist."
                      : 'No editions match those filters.'}
                  </div>
                ) : (
                  visibleResults.map((r) => {
                    const vm = matchVault(r)
                    const wm = matchWantlist(r)
                    const di = getDemandInfo(r.community_want, r.community_have)
                    const hasStats = Boolean(di)
                    const ratio = di?.ratio || 0
                    const ratioText = ratio >= 10 ? '10+×' : `${ratio.toFixed(1)}×`
                    const dLabel = di?.label || 'Common'
                    const dStyle = di
                      ? {
                          background: di.bg,
                          border: `1px solid ${di.border}`,
                          color: di.color,
                        }
                      : {
                          background: 'rgba(148, 163, 184, 0.12)',
                          border: '1px solid rgba(148, 163, 184, 0.28)',
                          color: '#cbd5e1',
                        }
                    return (
                      <button
                        key={r.discogs_release_id}
                        type="button"
                        className="record-row"
                        onClick={() => r.discogs_release_id && openDetail(r.discogs_release_id)}
                      >
                        <div className="record-row-thumb">
                          {r.thumb_url ? (
                            <img src={r.thumb_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                          ) : (
                            <Disc3 size={22} color="#6b7280" />
                          )}
                        </div>
                        <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', minWidth: 0 }}>
                            <span style={{ fontWeight: 700, fontSize: '0.88rem' }}>{r.title}</span>
                            {vm.exact.length > 0 && (
                              <span className="pl-badge pl-neg" style={{ fontSize: '0.66rem' }}>In Vault</span>
                            )}
                            {vm.exact.length === 0 && vm.otherPressing.length > 0 && (
                              <span className="pl-badge pl-pos" style={{ fontSize: '0.66rem' }}>Other Pressing</span>
                            )}
                            {wm && (
                              <span className="signed-pill" style={{ fontSize: '0.66rem', padding: '1px 6px' }}>
                                <Heart size={9} /> Wantlist
                              </span>
                            )}
                          </div>
                          <div>
                            <span
                              role="button"
                              tabIndex={0}
                              className="filter-link"
                              title={`Search Discogs by artist: ${r.artist}`}
                              onClick={(e) => {
                                e.stopPropagation()
                                const nextQ = `artist:${r.artist}`
                                setQuery(nextQ)
                                runLookup(nextQ, false)
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault()
                                  e.stopPropagation()
                                  const nextQ = `artist:${r.artist}`
                                  setQuery(nextQ)
                                  runLookup(nextQ, false)
                                }
                              }}
                              style={{ fontSize: '0.8rem', color: 'var(--accent)', fontWeight: 600 }}
                            >
                              {r.artist}
                            </span>
                          </div>
                          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                            {[r.year, r.country, r.label, r.catalog_number, r.format].filter(Boolean).join(' · ')}
                          </div>
                          {r.pressing_text && (
                            <span
                              className="pl-badge"
                              style={{ background: 'rgba(139, 92, 246, 0.16)', color: '#c4b5fd', fontSize: '0.7rem', marginTop: 4, display: 'inline-block' }}
                            >
                              {r.pressing_text}
                            </span>
                          )}
                        </div>

                        {/* Fixed-width right-aligned Demand Metric & Discogs ID */}
                        <div style={{ width: 92, flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: 4 }}>
                          {r.discogs_release_id && (
                            <div style={{ fontSize: '0.66rem', color: 'var(--text-dim)', fontFamily: 'monospace', textAlign: 'right' }}>
                              #{r.discogs_release_id}
                            </div>
                          )}
                          {hasStats && (
                            <div
                              title={`Want/Have ratio: ${ratioText} (${r.community_want.toLocaleString()} want / ${r.community_have.toLocaleString()} have)`}
                              style={{
                                ...dStyle,
                                borderRadius: 8,
                                padding: '4px 6px',
                                textAlign: 'center',
                                lineHeight: 1.15,
                              }}
                            >
                              <div style={{ fontSize: '0.74rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                                {dLabel}
                              </div>
                              <div style={{ fontSize: '0.62rem', opacity: 0.82, marginTop: 2 }}>
                                {r.community_want}W · {r.community_have}H
                              </div>
                            </div>
                          )}
                        </div>
                      </button>
                    )
                  })
                )}
              </div>
            </>
          ) : (
            <ReleaseInspector
              detail={detail}
              defaultCurrency={defaultCurrency}
              scrollablePane
              onSearchArtist={(artist) => {
                const nextQ = `artist:${artist}`
                setQuery(nextQ)
                runLookup(nextQ, false)
              }}
              onSearchLabel={(label) => {
                const nextQ = `label:${label}`
                setQuery(nextQ)
                runLookup(nextQ, false)
              }}
              statusSlot={
                <>
                  {vaultMatch.exact.length > 0 ? (
                    <div
                      style={{
                        background: 'var(--red-soft)',
                        border: '1px solid rgba(239, 68, 68, 0.45)',
                        color: '#fca5a5',
                        padding: '10px 12px',
                        borderRadius: 10,
                        fontSize: '0.84rem',
                      }}
                    >
                      <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                        <CheckCircle2 size={16} /> Already in your Vault ({vaultMatch.exact.length} exact pressing)
                      </div>
                      {vaultMatch.exact.map((c) => (
                        <div key={c.id} style={{ fontSize: '0.78rem', marginTop: 3, opacity: 0.9 }}>
                          • Grade: {[c.media_condition, c.sleeve_condition].filter(Boolean).join('/') || '—'}
                          {c.purchase_price !== undefined ? ` · Paid ${formatMoney(c.purchase_price, c.purchase_currency)}` : ''}
                          {c.estimated_value !== undefined ? ` · Est. ${formatMoney(c.estimated_value, c.value_currency)}` : ''}
                        </div>
                      ))}
                    </div>
                  ) : vaultMatch.otherPressing.length > 0 ? (
                    <div
                      style={{
                        background: 'var(--accent-soft)',
                        border: '1px solid rgba(245, 158, 11, 0.45)',
                        color: '#fcd34d',
                        padding: '10px 12px',
                        borderRadius: 10,
                        fontSize: '0.84rem',
                      }}
                    >
                      <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                        <CheckCircle2 size={16} /> You own another pressing of this album ({vaultMatch.otherPressing.length})
                      </div>
                      {vaultMatch.otherPressing.map((c) => (
                        <div key={c.id} style={{ fontSize: '0.78rem', marginTop: 3 }}>
                          • {c.release_year || '—'} {c.media_type.toUpperCase()} · {[c.media_condition, c.sleeve_condition].filter(Boolean).join('/') || '—'}
                          {c.format_details ? ` · ${c.format_details}` : ''}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div
                      style={{
                        background: 'rgba(16, 185, 129, 0.14)',
                        border: '1px solid rgba(52, 211, 153, 0.45)',
                        color: '#6ee7b7',
                        padding: '8px 12px',
                        borderRadius: 10,
                        fontSize: '0.84rem',
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <CheckCircle2 size={15} /> New to your Vault
                    </div>
                  )}

                  {wantMatch && (
                    <div
                      style={{
                        background: 'rgba(245, 158, 11, 0.14)',
                        border: '1px solid rgba(245, 158, 11, 0.5)',
                        color: '#fde68a',
                        padding: '10px 12px',
                        borderRadius: 10,
                        fontSize: '0.84rem',
                      }}
                    >
                      <div style={{ fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Heart size={15} /> On your Wantlist!
                        {wantMatch.target_price !== undefined && wantMatch.target_price !== null && (
                          <span> · Target Max: {formatMoney(wantMatch.target_price, wantMatch.value_currency)}</span>
                        )}
                      </div>
                      {wantMatch.notes && <div style={{ fontSize: '0.78rem', marginTop: 3 }}>{wantMatch.notes}</div>}
                    </div>
                  )}
                </>
              }
            />
          )}
        </div>

        {/* Pinned Footer */}
        <div
          style={{
            flexShrink: 0,
            padding: '10px 16px',
            borderTop: '1px solid var(--border)',
            display: 'flex',
            gap: 8,
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: 'var(--bg-elevated)',
          }}
        >
          {detail ? (
            <>
              <div style={{ display: 'flex', gap: 6 }}>
                {results.length > 1 && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDetail(null)}>
                    <ArrowLeft size={14} /> Matches
                  </button>
                )}
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => resetForNext(true)}>
                  <ScanBarcode size={14} /> Scan Next
                </button>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {!wantMatch && (
                  <button type="button" className="btn btn-secondary btn-sm" disabled={savingWant} onClick={handleSaveToWantlist}>
                    <Heart size={14} /> {savingWant ? 'Saving…' : '+ Wantlist'}
                  </button>
                )}
                <button type="button" className="btn btn-primary btn-sm" disabled={savingVault} onClick={() => setBuyModalOpen(true)}>
                  <ShoppingBag size={14} /> Bought It → Vault
                </button>
              </div>
            </>
          ) : (
            <>
              <span style={{ fontSize: '0.76rem', color: 'var(--text-dim)' }}>
                Instant shop &amp; record-fair lookup
              </span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
                Close
              </button>
            </>
          )}
        </div>
      </div>
      {buyModalOpen && detail && (
        <QuickVaultModal
          heading={wantMatch ? 'Move to Your Vault' : 'Add to Your Vault'}
          title={detail.title}
          artist={detail.artist}
          defaultCurrency={defaultCurrency}
          customFolders={customFolders}
          initialPrice={wantMatch?.target_price}
          initialFolders={
            wantMatch?.folders && wantMatch.folders.length > 0
              ? wantMatch.folders
              : defaultFolder
                ? [defaultFolder]
                : []
          }
          busy={savingVault}
          onCancel={() => setBuyModalOpen(false)}
          onConfirm={handleConfirmAddToVault}
        />
      )}
    </div>
  )
}
