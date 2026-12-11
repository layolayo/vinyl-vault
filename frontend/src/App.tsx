import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpDown,
  Copy,
  Disc3,
  Download,
  Heart,
  LayoutGrid,
  Library,
  List,
  PenTool,
  Plus,
  ScanBarcode,
  Search,
  Settings,
  Shield,
  Shuffle,
  SlidersHorizontal,
  Sparkles,
  Tag,
  TrendingUp,
  X,
} from 'lucide-react'
import { api } from './api'
import { formatBadge, formatMoney, getDemandInfo, variantLabel, type CollectionItem, type DemandTier, type PortfolioStats, type User, type WantlistItem } from './types'
import { applyVaultFilter, countDrawerFilters, extractFilterFacets, type VaultFilter } from './filters'
import { AuthView } from './components/AuthView'
import { AddRecordModal } from './components/AddRecordModal'
import { RecordDetailModal } from './components/RecordDetailModal'
import { PortfolioView, type RefreshStatus } from './components/PortfolioView'
import { SettingsView } from './components/SettingsView'
import { AdminView } from './components/AdminView'
import { PublicCollectionView } from './components/PublicCollectionView'
import { PublicForSaleView } from './components/PublicForSaleView'
import { VaultQuizModal } from './components/VaultQuizModal'
import { CoverWallModal } from './components/CoverWallModal'
import { WantlistView } from './components/WantlistView'

type ViewTab = 'collection' | 'wantlist' | 'portfolio' | 'settings' | 'admin'

function getPublicShareSlug(): string | null {
  if (typeof window === 'undefined') return null
  const m = window.location.pathname.match(/^\/share\/([^/]+)\/?$/)
  return m ? decodeURIComponent(m[1]) : null
}

function getForSaleRoute(): { slug: string; itemId: string | null } | null {
  if (typeof window === 'undefined') return null
  const m = window.location.pathname.match(/^\/for-sale\/([^/]+)\/?$/)
  if (!m) return null
  const sp = new URLSearchParams(window.location.search)
  return { slug: decodeURIComponent(m[1]), itemId: sp.get('item') }
}

export function App() {
  const publicSlug = getPublicShareSlug()
  if (publicSlug) {
    return <PublicCollectionView slug={publicSlug} />
  }
  const forSale = getForSaleRoute()
  if (forSale) {
    return <PublicForSaleView slug={forSale.slug} initialItemId={forSale.itemId} />
  }

  return <AuthenticatedApp />
}

const PREFS_KEY = 'vv_view_prefs'

function loadPrefs(): {
  mediaFilter: string
  vinylFormat: string
  genreFilter: string
  selectedCircles: string[]
  circleMatchMode: 'any' | 'all'
  signedOnly: boolean
  sortBy: string
  viewMode: 'grid' | 'list'
} {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (raw) {
      const p = JSON.parse(raw)
      return {
        mediaFilter: typeof p.mediaFilter === 'string' ? p.mediaFilter : 'all',
        vinylFormat: typeof p.vinylFormat === 'string' ? p.vinylFormat : 'all',
        genreFilter: typeof p.genreFilter === 'string' ? p.genreFilter : 'all',
        selectedCircles: Array.isArray(p.selectedCircles) ? p.selectedCircles.filter((x: unknown) => typeof x === 'string') : [],
        circleMatchMode: p.circleMatchMode === 'all' ? 'all' : 'any',
        signedOnly: Boolean(p.signedOnly),
        sortBy: typeof p.sortBy === 'string' ? p.sortBy : 'artist_asc',
        viewMode: p.viewMode === 'list' ? 'list' : 'grid',
      }
    }
  } catch {
    // ignore storage errors
  }
  return {
    mediaFilter: 'all',
    vinylFormat: 'all',
    genreFilter: 'all',
    selectedCircles: [],
    circleMatchMode: 'any',
    signedOnly: false,
    sortBy: 'artist_asc',
    viewMode: 'grid',
  }
}

function AuthenticatedApp() {
  const [initialPrefs] = useState(loadPrefs)
  const [user, setUser] = useState<User | null>(null)
  const [discogsOAuthConfigured, setDiscogsOAuthConfigured] = useState(false)
  const [booting, setBooting] = useState(true)

  const [activeTab, setActiveTab] = useState<ViewTab>('collection')
  const [items, setItems] = useState<CollectionItem[]>([])
  const [allItems, setAllItems] = useState<CollectionItem[]>([])
  const [wantlistItems, setWantlistItems] = useState<WantlistItem[]>([])
  const [stats, setStats] = useState<PortfolioStats | null>(null)
  const [loadingList, setLoadingList] = useState(false)

  const [searchQ, setSearchQ] = useState('')
  const [mediaFilter, setMediaFilter] = useState(initialPrefs.mediaFilter)
  const [vinylFormat, setVinylFormat] = useState(initialPrefs.vinylFormat)
  const [genreFilter, setGenreFilter] = useState(initialPrefs.genreFilter)
  const [selectedCircles, setSelectedCircles] = useState<string[]>(initialPrefs.selectedCircles)
  const [circleMatchMode, setCircleMatchMode] = useState<'any' | 'all'>(initialPrefs.circleMatchMode)
  const [signedOnly, setSignedOnly] = useState(initialPrefs.signedOnly)
  const [duplicatesOnly, setDuplicatesOnly] = useState(false)
  const [neverSpunOnly, setNeverSpunOnly] = useState(false)
  const [forSaleOnly, setForSaleOnly] = useState(false)
  const [demandFilter, setDemandFilter] = useState<'all' | DemandTier>('all')
  const [locationFilter, setLocationFilter] = useState<string>('all')
  const [artistFilter, setArtistFilter] = useState<string>('all')
  const [labelFilter, setLabelFilter] = useState<string>('all')
  const [countryFilter, setCountryFilter] = useState<string>('all')
  const [decadeFilter, setDecadeFilter] = useState<string>('all')
  const [minGradeFilter, setMinGradeFilter] = useState<string>('all')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [stackOverride, setStackOverride] = useState<'auto' | 'grouped' | 'split'>('auto')
  const [sortBy, setSortBy] = useState(initialPrefs.sortBy)
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(initialPrefs.viewMode)
  const [renderLimit, setRenderLimit] = useState(60)
  const loadMoreRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    try {
      localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({ mediaFilter, vinylFormat, genreFilter, selectedCircles, circleMatchMode, signedOnly, sortBy, viewMode })
      )
    } catch {
      // ignore storage errors
    }
  }, [mediaFilter, vinylFormat, genreFilter, selectedCircles, circleMatchMode, signedOnly, sortBy, viewMode])

  const [addModalTab, setAddModalTab] = useState<'scan' | 'code' | 'manual' | null>(null)
  const [selectedItem, setSelectedItem] = useState<CollectionItem | null>(null)
  const [openSelectedInEdit, setOpenSelectedInEdit] = useState(false)
  const [stackChooser, setStackChooser] = useState<CollectionItem[] | null>(null)
  const [quizOpen, setQuizOpen] = useState(false)
  const [coverWallOpen, setCoverWallOpen] = useState(false)
  const [refreshStatus, setRefreshStatus] = useState<RefreshStatus | null>(null)
  const [installPrompt, setInstallPrompt] = useState<{ prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> } | null>(null)
  const [resetToken, setResetToken] = useState<string | null>(() => {
    const params = new URLSearchParams(window.location.search)
    return params.get('reset_token')
  })
  const [toast, setToast] = useState<string | null>(null)

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault()
      setInstallPrompt(e as unknown as { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> })
    }
    const installedHandler = () => setInstallPrompt(null)
    window.addEventListener('beforeinstallprompt', handler)
    window.addEventListener('appinstalled', installedHandler)
    return () => {
      window.removeEventListener('beforeinstallprompt', handler)
      window.removeEventListener('appinstalled', installedHandler)
    }
  }, [])

  const dupMap = useMemo(() => {
    const source = allItems.length > 0 ? allItems : items
    const map = new Map<string, { kind: 'copy' | 'pressing'; index: number; total: number }>()

    const byRelease = new Map<number, CollectionItem[]>()
    const byAlbum = new Map<string, CollectionItem[]>()

    for (const it of source) {
      if (it.discogs_release_id && it.discogs_release_id > 0) {
        const arr = byRelease.get(it.discogs_release_id) || []
        arr.push(it)
        byRelease.set(it.discogs_release_id, arr)
      }
      const albumKey =
        it.discogs_master_id && it.discogs_master_id > 0
          ? `m:${it.discogs_master_id}`
          : `t:${(it.artist || '').trim().toLowerCase()}::${(it.title || '').trim().toLowerCase()}`
      const aArr = byAlbum.get(albumKey) || []
      aArr.push(it)
      byAlbum.set(albumKey, aArr)
    }

    for (const group of byRelease.values()) {
      if (group.length > 1) {
        const sorted = [...group].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
        sorted.forEach((it, idx) => {
          map.set(it.id, { kind: 'copy', index: idx + 1, total: sorted.length })
        })
      }
    }

    for (const group of byAlbum.values()) {
      if (group.length > 1) {
        const sorted = [...group].sort((a, b) => (a.release_year || 9999) - (b.release_year || 9999) || a.created_at.localeCompare(b.created_at))
        sorted.forEach((it, idx) => {
          if (!map.has(it.id)) {
            map.set(it.id, { kind: 'pressing', index: idx + 1, total: sorted.length })
          }
        })
      }
    }

    return map
  }, [allItems, items])

  const dupCount = useMemo(() => {
    const source = allItems.length > 0 ? allItems : items
    const groupCounts = new Map<string, number>()
    for (const it of source) {
      const key =
        it.discogs_master_id && it.discogs_master_id > 0
          ? `m:${it.discogs_master_id}`
          : it.discogs_release_id && it.discogs_release_id > 0
            ? `r:${it.discogs_release_id}`
            : `t:${(it.artist || '').trim().toLowerCase()}::${(it.title || '').trim().toLowerCase()}`
      groupCounts.set(key, (groupCounts.get(key) || 0) + 1)
    }
    let groups = 0
    for (const c of groupCounts.values()) {
      if (c > 1) groups++
    }
    return groups
  }, [allItems, items])
  const filterCounts = useMemo(() => {
    const source = allItems.length > 0 ? allItems : items
    const counts = { all: source.length, vinyl: 0, cd: 0, cassette: 0, other: 0, signed: 0, neverSpun: 0, forSale: 0 }
    for (const it of source) {
      if (it.media_type === 'vinyl') counts.vinyl++
      else if (it.media_type === 'cd') counts.cd++
      else if (it.media_type === 'cassette') counts.cassette++
      else counts.other++
      if (it.is_signed) counts.signed++
      if (!it.play_count || it.play_count === 0) counts.neverSpun++
      if (
        it.discogs_listing_status === 'For Sale' ||
        it.discogs_listing_status === 'Draft' ||
        (it.folders || []).some((c) => c.trim().toLowerCase() === 'for sale')
      ) {
        counts.forSale++
      }
    }
    return counts
  }, [allItems, items])

  const facets = useMemo(
    () => extractFilterFacets(allItems.length > 0 ? allItems : items),
    [allItems, items]
  )

  const currentFilter = useMemo<VaultFilter>(
    () => ({
      q: searchQ,
      media: mediaFilter,
      vinylFormat,
      artist: artistFilter,
      genre: genreFilter,
      label: labelFilter,
      country: countryFilter,
      decade: decadeFilter,
      demand: demandFilter,
      minGrade: minGradeFilter,
      location: locationFilter,
      circles: selectedCircles,
      circleMatchMode,
      signedOnly,
      neverSpunOnly,
      forSaleOnly,
      duplicatesOnly,
    }),
    [
      searchQ,
      mediaFilter,
      vinylFormat,
      artistFilter,
      genreFilter,
      labelFilter,
      countryFilter,
      decadeFilter,
      demandFilter,
      minGradeFilter,
      locationFilter,
      selectedCircles,
      circleMatchMode,
      signedOnly,
      neverSpunOnly,
      forSaleOnly,
      duplicatesOnly,
    ]
  )

  const drawerFilterCount = useMemo(() => countDrawerFilters(currentFilter), [currentFilter])
  const dupIdSet = useMemo(() => new Set(dupMap.keys()), [dupMap])

  const visibleItems = useMemo(
    () => applyVaultFilter(items, currentFilter, { dupIds: dupIdSet, skipServerSyncedFields: true }),
    [items, currentFilter, dupIdSet]
  )

  const autoShouldSplit =
    sortBy === 'demand_desc' ||
    sortBy === 'value_desc' ||
    sortBy === 'pl_desc' ||
    demandFilter !== 'all' ||
    duplicatesOnly ||
    signedOnly ||
    forSaleOnly

  useEffect(() => {
    setStackOverride('auto')
  }, [sortBy, demandFilter, duplicatesOnly, signedOnly, forSaleOnly])

  const isSplitMode = stackOverride === 'split' || (stackOverride === 'auto' && autoShouldSplit)

  const stackedGridGroups = useMemo(() => {
    const groups: CollectionItem[][] = []
    if (isSplitMode) {
      for (const it of visibleItems) {
        groups.push([it])
      }
      return groups
    }
    const keyToIdx = new Map<string, number>()
    for (const it of visibleItems) {
      const key =
        it.discogs_master_id && it.discogs_master_id > 0
          ? `m:${it.discogs_master_id}`
          : it.discogs_release_id && it.discogs_release_id > 0
            ? `r:${it.discogs_release_id}`
            : `t:${(it.artist || '').trim().toLowerCase()}::${(it.title || '').trim().toLowerCase()}`
      const existingIdx = keyToIdx.get(key)
      if (existingIdx !== undefined) {
        groups[existingIdx].push(it)
      } else {
        keyToIdx.set(key, groups.length)
        groups.push([it])
      }
    }
    return groups
  }, [visibleItems, isSplitMode])

  const totalRenderedCount = viewMode === 'grid' ? stackedGridGroups.length : visibleItems.length
  const hasMoreToRender = renderLimit < totalRenderedCount

  const hasActiveFilter = Boolean(searchQ || mediaFilter !== 'all' || drawerFilterCount > 0)

  const resetAllFilters = useCallback(() => {
    setSearchQ('')
    setMediaFilter('all')
    setVinylFormat('all')
    setArtistFilter('all')
    setGenreFilter('all')
    setLabelFilter('all')
    setCountryFilter('all')
    setDecadeFilter('all')
    setMinGradeFilter('all')
    setSignedOnly(false)
    setDuplicatesOnly(false)
    setNeverSpunOnly(false)
    setForSaleOnly(false)
    setDemandFilter('all')
    setLocationFilter('all')
    setSelectedCircles([])
  }, [])

  useEffect(() => {
    if (genreFilter !== 'all' && allItems.length > 0) {
      const exists = allItems.some(
        (x) => (x.genres || []).includes(genreFilter) || (x.styles || []).includes(genreFilter)
      )
      if (!exists) setGenreFilter('all')
    }
  }, [genreFilter, allItems])

  useEffect(() => {
    setRenderLimit(60)
  }, [currentFilter, sortBy, viewMode])

  useEffect(() => {
    if (!hasMoreToRender || activeTab !== 'collection') return
    const el = loadMoreRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setRenderLimit((n) => n + 60)
        }
      },
      { rootMargin: '400px' }
    )
    obs.observe(el)
    return () => obs.disconnect()
  }, [hasMoreToRender, activeTab, totalRenderedCount])

  const notify = useCallback((msg: string) => {
    setToast(msg)
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur))
    }, 3200)
  }, [])

  const loadCollection = useCallback(async () => {
    setLoadingList(true)
    try {
      const res = await api.listCollection({
        q: searchQ,
        media_type: mediaFilter,
        vinyl_format:
          (mediaFilter === 'all' || mediaFilter === 'vinyl') && vinylFormat !== '45rpm'
            ? vinylFormat
            : undefined,
        genre: genreFilter,
        sort: sortBy,
        signed: signedOnly || undefined,
      })
      const list = res.items || []
      setItems(list)
      if (!searchQ && mediaFilter === 'all' && vinylFormat === 'all' && genreFilter === 'all' && !signedOnly) {
        setAllItems(list)
      }
    } catch {
      // ignore if logged out
    } finally {
      setLoadingList(false)
    }
  }, [searchQ, mediaFilter, vinylFormat, genreFilter, sortBy, signedOnly])

  useEffect(() => {
    if (!user) return
    if (allItems.length > 0) return
    if (searchQ || mediaFilter !== 'all' || vinylFormat !== 'all' || genreFilter !== 'all' || signedOnly) {
      api
        .listCollection({})
        .then((res) => setAllItems(res.items || []))
        .catch(() => {})
    }
  }, [user, allItems.length, searchQ, mediaFilter, vinylFormat, genreFilter, signedOnly])

  const loadStats = useCallback(async () => {
    try {
      const s = await api.stats()
      setStats(s)
    } catch {
      // ignore
    }
  }, [])

  useEffect(() => {
    api
      .me()
      .then((res) => {
        setUser(res.user)
        setDiscogsOAuthConfigured(res.discogs_oauth_configured)
      })
      .catch(() => setUser(null))
      .finally(() => setBooting(false))
  }, [])

  // Handle Discogs OAuth & Email verification/change redirect toasts
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const d = params.get('discogs')
    const notice = params.get('notice')
    if (d) {
      if (d === 'connected') {
        notify('Discogs account connected!')
        setActiveTab('settings')
      } else if (d === 'cancelled') {
        notify('Discogs authorization cancelled')
      } else {
        notify('Discogs connection could not be completed')
      }
      window.history.replaceState({}, '', '/')
    } else if (notice) {
      if (notice === 'email_verified') {
        notify('Email address confirmed!')
      } else if (notice === 'email_changed') {
        notify('Email address updated!')
        api.me().then((res) => setUser(res.user)).catch(() => {})
      } else if (notice === 'email_taken') {
        notify('That email address is already in use')
      } else if (notice === 'invalid_link') {
        notify('That link is invalid or has expired')
      }
      window.history.replaceState({}, '', '/')
    }
  }, [notify])

  useEffect(() => {
    if (!user) return
    const timer = window.setTimeout(() => {
      loadCollection()
    }, 180)
    return () => window.clearTimeout(timer)
  }, [user, loadCollection])

  const loadWantlist = useCallback(async () => {
    try {
      const res = await api.listWantlist()
      setWantlistItems(res.items || [])
    } catch {
      // ignore
    }
  }, [])

  useEffect(() => {
    if (!user) return
    loadStats()
    loadWantlist()
  }, [user, loadStats, loadWantlist])

  const startRefreshAll = useCallback(async () => {
    try {
      const st = await api.discogsRefreshAll()
      setRefreshStatus(st)
      if (st.total === 0) {
        notify('No Discogs-linked records to refresh')
      } else {
        notify(`Refreshing prices for ${st.total} records…`)
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to start price refresh')
    }
  }, [notify])

  useEffect(() => {
    if (!refreshStatus?.running) return
    const timer = window.setInterval(async () => {
      try {
        const st = await api.discogsRefreshStatus()
        setRefreshStatus(st)
        if (!st.running) {
          loadCollection()
          loadStats()
          notify(`Updated prices for ${st.updated} of ${st.total} records`)
        }
      } catch {
        // ignore transient poll errors
      }
    }, 1500)
    return () => window.clearInterval(timer)
  }, [refreshStatus?.running, loadCollection, loadStats, notify])

  if (booting) {
    return (
      <div className="auth-page">
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
          <div className="brand-icon" style={{ width: 48, height: 48, borderRadius: 14 }}>
            <Disc3 size={28} />
          </div>
          <span style={{ color: 'var(--text-muted)' }}>Loading VinylVault…</span>
        </div>
      </div>
    )
  }

  if (!user || resetToken) {
    return (
      <AuthView
        initialResetToken={resetToken}
        onResetComplete={() => {
          setResetToken(null)
          window.history.replaceState({}, '', '/')
        }}
        onSuccess={(u) => {
          setUser(u)
          notify(`Welcome, ${u.username}!`)
        }}
      />
    )
  }

  return (
    <div className="app-shell">
      {toast && <div className="toast">{toast}</div>}

      {/* Desktop Sidebar */}
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">
            <Disc3 size={20} />
          </div>
          VinylVault
        </div>

        <button className="btn btn-primary" style={{ marginBottom: 12 }} onClick={() => setAddModalTab('scan')}>
          <ScanBarcode size={18} /> Scan / Add Record
        </button>

        <button
          className={`nav-item ${activeTab === 'collection' ? 'active' : ''}`}
          onClick={() => setActiveTab('collection')}
        >
          <Library size={18} /> Collection
        </button>
        <button
          className={`nav-item ${activeTab === 'wantlist' ? 'active' : ''}`}
          onClick={() => setActiveTab('wantlist')}
        >
          <Heart size={18} /> Wantlist
          {wantlistItems.length > 0 && (
            <span style={{ marginLeft: 'auto', fontSize: '0.74rem', opacity: 0.78 }}>{wantlistItems.length}</span>
          )}
        </button>
        <button
          className={`nav-item ${activeTab === 'portfolio' ? 'active' : ''}`}
          onClick={() => setActiveTab('portfolio')}
        >
          <TrendingUp size={18} /> Portfolio &amp; P/L
        </button>
        {(allItems.length >= 4 || items.length >= 4) && (
          <button
            className="nav-item"
            onClick={() => setQuizOpen(true)}
          >
            <Sparkles size={18} /> Vault Quiz
          </button>
        )}
        {(allItems.length > 0 || items.length > 0) && (
          <button
            className="nav-item"
            onClick={() => setCoverWallOpen(true)}
          >
            <LayoutGrid size={18} /> Cover Wall
          </button>
        )}
        <button
          className={`nav-item ${activeTab === 'settings' ? 'active' : ''}`}
          onClick={() => setActiveTab('settings')}
        >
          <Settings size={18} /> Account &amp; Discogs
        </button>
        {user.is_admin && (
          <button
            className={`nav-item ${activeTab === 'admin' ? 'active' : ''}`}
            onClick={() => setActiveTab('admin')}
          >
            <Shield size={18} /> Admin
          </button>
        )}

        <div className="sidebar-footer">
          <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>{user.username}</div>
          <div style={{ fontSize: '0.76rem', color: 'var(--text-dim)' }}>
            {stats ? `${stats.total_items} items · ${formatMoney(stats.total_estimated_value, stats.currency)}` : user.email}
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="main-content">
        <header className="mobile-header">
          <div className="brand">
            <div className="brand-icon">
              <Disc3 size={19} />
            </div>
            VinylVault
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {(allItems.length >= 4 || items.length >= 4) && (
              <button
                className="pill"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', fontSize: '0.78rem' }}
                onClick={() => setQuizOpen(true)}
                title="Play Vault Quiz"
              >
                <Sparkles size={13} /> Quiz
              </button>
            )}
            {user.is_admin && (
              <button
                className={`pill ${activeTab === 'admin' ? 'active' : ''}`}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', fontSize: '0.78rem' }}
                onClick={() => setActiveTab('admin')}
              >
                <Shield size={13} /> Admin
              </button>
            )}
            {installPrompt && (
              <button
                className="btn btn-primary btn-sm"
                style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                onClick={async () => {
                  await installPrompt.prompt()
                  await installPrompt.userChoice
                  setInstallPrompt(null)
                }}
              >
                <Download size={13} /> Install App
              </button>
            )}
            {stats && (
              <button className="pill active" onClick={() => setActiveTab('portfolio')}>
                {formatMoney(stats.total_estimated_value, stats.currency)}
              </button>
            )}
          </div>
        </header>

        {activeTab === 'collection' && (
          <>
            <div className="toolbar">
              <div className="search-row">
                <div className="search-box">
                  <Search size={17} />
                  <input
                    className="input"
                    style={{ paddingRight: searchQ ? 36 : undefined }}
                    placeholder="Search artist, album, track, catalog #, label…"
                    value={searchQ}
                    onChange={(e) => setSearchQ(e.target.value)}
                  />
                  {searchQ && (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => setSearchQ('')}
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
                <button
                  className="btn btn-secondary"
                  style={{ padding: '10px 12px' }}
                  disabled={visibleItems.length === 0}
                  onClick={() => {
                    if (visibleItems.length === 0) return
                    const pick = visibleItems[Math.floor(Math.random() * visibleItems.length)]
                    setSelectedItem(pick)
                  }}
                  title="Pick a random album from current view"
                >
                  <Shuffle size={18} />
                </button>
                <button
                  className="btn btn-secondary"
                  style={{ padding: '10px 12px', fontSize: '0.8rem', whiteSpace: 'nowrap' }}
                  disabled={visibleItems.length === 0}
                  onClick={() => {
                    if (visibleItems.length === 0) return
                    const unplayed = visibleItems.filter((x) => !x.play_count || x.play_count === 0)
                    let pool = unplayed
                    let reason = 'Never spun yet!'
                    if (pool.length === 0) {
                      const sortedOldest = [...visibleItems].sort((a, b) =>
                        (a.last_played_at || '').localeCompare(b.last_played_at || '')
                      )
                      pool = sortedOldest.slice(0, Math.max(1, Math.ceil(sortedOldest.length * 0.25)))
                      reason = 'Least recently spun'
                    }
                    const pick = pool[Math.floor(Math.random() * pool.length)]
                    setSelectedItem(pick)
                    notify(`Dust Off: ${pick.title} (${reason})`)
                  }}
                  title="Dust Off: pick an unplayed or least-recently-spun album from current view"
                >
                  <Sparkles size={15} color="#f59e0b" /> Dust Off
                </button>
                {viewMode === 'grid' && (
                  <button
                    className={`btn ${isSplitMode ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ padding: '10px 12px', fontSize: '0.8rem', whiteSpace: 'nowrap' }}
                    onClick={() => setStackOverride(isSplitMode ? 'grouped' : 'split')}
                    title={
                      isSplitMode
                        ? 'Showing every edition separately — click to group editions by album'
                        : 'Grouping editions by album — click to split every edition into its own card'
                    }
                  >
                    <Copy size={15} /> {isSplitMode ? 'Split' : 'Grouped'}
                  </button>
                )}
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
                    { id: 'all', label: 'All', count: filterCounts.all },
                    { id: 'vinyl', label: 'Vinyl', count: filterCounts.vinyl },
                    { id: 'cd', label: 'CDs', count: filterCounts.cd },
                    { id: 'cassette', label: 'Tapes', count: filterCounts.cassette },
                    { id: 'other', label: 'Other', count: filterCounts.other },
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
                      {f.count > 0 && (
                        <span style={{ opacity: 0.7, fontSize: '0.78em', marginLeft: 5 }}>{f.count}</span>
                      )}
                    </button>
                  ))}
                </div>

                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      fontSize: '0.8rem',
                      color: 'var(--text-muted)',
                    }}
                  >
                    <ArrowUpDown size={14} />
                    <span>Sort:</span>
                    <select
                      className="select"
                      style={{ width: 'auto', padding: '6px 10px', fontSize: '0.84rem' }}
                      value={
                        sortBy === 'orig_year_desc'
                          ? 'year_desc'
                          : sortBy === 'orig_year_asc'
                            ? 'year_asc'
                            : sortBy
                      }
                      onChange={(e) => {
                        const v = e.target.value
                        const wasOrig = sortBy === 'orig_year_desc' || sortBy === 'orig_year_asc'
                        if (v === 'year_desc' && wasOrig) setSortBy('orig_year_desc')
                        else if (v === 'year_asc' && wasOrig) setSortBy('orig_year_asc')
                        else setSortBy(v)
                      }}
                      aria-label="Sort collection"
                    >
                      <option value="created_desc">Recently Added</option>
                      <option value="artist_asc">Artist (A–Z)</option>
                      <option value="title_asc">Title (A–Z)</option>
                      <option value="year_desc">Year (Newest)</option>
                      <option value="year_asc">Year (Oldest)</option>
                      <option value="value_desc">Highest Value</option>
                      <option value="demand_desc">Highest Demand</option>
                      <option value="pl_desc">Top Profit</option>
                      <option value="played_desc">Recently Spun</option>
                      <option value="plays_desc">Most Played</option>
                    </select>
                  </label>

                  {(sortBy === 'year_desc' || sortBy === 'year_asc' || sortBy === 'orig_year_desc' || sortBy === 'orig_year_asc') && (() => {
                    const isOrig = sortBy === 'orig_year_desc' || sortBy === 'orig_year_asc'
                    const flip = () => {
                      if (sortBy === 'year_desc') setSortBy('orig_year_desc')
                      else if (sortBy === 'orig_year_desc') setSortBy('year_desc')
                      else if (sortBy === 'year_asc') setSortBy('orig_year_asc')
                      else if (sortBy === 'orig_year_asc') setSortBy('year_asc')
                    }
                    return (
                      <button
                        type="button"
                        className="pill active"
                        style={{ padding: '5px 10px', fontSize: '0.78rem', whiteSpace: 'nowrap' }}
                        onClick={flip}
                        title={
                          isOrig
                            ? 'Sorting by Original album release year — click to flip to Pressing / Reissue year'
                            : 'Sorting by Pressing / Reissue year — click to flip to Original album release year'
                        }
                      >
                        {isOrig ? 'Original ⇄' : 'Pressing ⇄'}
                      </button>
                    )
                  })()}

                  <button
                    type="button"
                    className={`btn ${filtersOpen || drawerFilterCount > 0 ? 'btn-primary' : 'btn-secondary'}`}
                    style={{ padding: '7px 12px', fontSize: '0.84rem', gap: 6 }}
                    onClick={() => setFiltersOpen((v) => !v)}
                    aria-expanded={filtersOpen}
                  >
                    <SlidersHorizontal size={15} />
                    Filters
                    {drawerFilterCount > 0 && (
                      <span
                        style={{
                          background: 'rgba(0,0,0,0.28)',
                          color: '#fff',
                          borderRadius: 999,
                          padding: '1px 7px',
                          fontSize: '0.74rem',
                          fontWeight: 700,
                        }}
                      >
                        {drawerFilterCount}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {hasActiveFilter && (() => {
                const chips: Array<{ key: string; label: string; onRemove: () => void }> = []
                if (artistFilter !== 'all')
                  chips.push({ key: 'artist', label: `Artist: ${artistFilter}`, onRemove: () => setArtistFilter('all') })
                if (genreFilter !== 'all')
                  chips.push({ key: 'genre', label: `Genre: ${genreFilter}`, onRemove: () => setGenreFilter('all') })
                if (labelFilter !== 'all')
                  chips.push({ key: 'label', label: `Label: ${labelFilter}`, onRemove: () => setLabelFilter('all') })
                if (countryFilter !== 'all')
                  chips.push({ key: 'country', label: `Country: ${countryFilter}`, onRemove: () => setCountryFilter('all') })
                if (decadeFilter !== 'all')
                  chips.push({ key: 'decade', label: `Decade: ${decadeFilter}`, onRemove: () => setDecadeFilter('all') })
                if (vinylFormat !== 'all') {
                  const fmtLabels: Record<string, string> = {
                    lp: 'LP',
                    ep: 'EP',
                    single: 'Single',
                    boxset: 'Box Set',
                    '12': '12"',
                    '10': '10"',
                    '7': '7" / 45s',
                    '45rpm': '45 RPM',
                  }
                  chips.push({
                    key: 'fmt',
                    label: `Format: ${fmtLabels[vinylFormat] || vinylFormat}`,
                    onRemove: () => setVinylFormat('all'),
                  })
                }
                if (minGradeFilter !== 'all')
                  chips.push({ key: 'grade', label: `Grade ≥ ${minGradeFilter}`, onRemove: () => setMinGradeFilter('all') })
                if (demandFilter !== 'all')
                  chips.push({
                    key: 'demand',
                    label: `Demand: ${demandFilter[0].toUpperCase() + demandFilter.slice(1)}`,
                    onRemove: () => setDemandFilter('all'),
                  })
                if (locationFilter !== 'all')
                  chips.push({
                    key: 'loc',
                    label: `Location: ${locationFilter === '__unassigned__' ? 'No Location' : locationFilter}`,
                    onRemove: () => setLocationFilter('all'),
                  })
                if (signedOnly)
                  chips.push({ key: 'signed', label: 'Signed', onRemove: () => setSignedOnly(false) })
                if (neverSpunOnly)
                  chips.push({ key: 'unspun', label: 'Never Spun', onRemove: () => setNeverSpunOnly(false) })
                if (forSaleOnly)
                  chips.push({ key: 'forsale', label: 'For Sale', onRemove: () => setForSaleOnly(false) })
                if (duplicatesOnly)
                  chips.push({ key: 'dups', label: 'Duplicates', onRemove: () => setDuplicatesOnly(false) })
                for (const c of selectedCircles) {
                  chips.push({
                    key: `circle-${c}`,
                    label: `Circle: ${c === '__unassigned__' ? 'Untagged' : c}`,
                    onRemove: () => setSelectedCircles((prev) => prev.filter((x) => x !== c)),
                  })
                }
                const filteredValue = visibleItems.reduce((sum, it) => sum + (it.estimated_value || 0), 0)
                return (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: '0.8rem',
                        color: 'var(--text-muted)',
                        marginRight: 4,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Showing <strong style={{ color: 'var(--text)' }}>{visibleItems.length}</strong> of{' '}
                      {stats?.total_items || filterCounts.all}
                      {filteredValue > 0 && (
                        <>
                          {' · '}
                          <strong style={{ color: 'var(--accent)' }}>
                            {formatMoney(filteredValue, stats?.currency || user.currency)}
                          </strong>
                        </>
                      )}
                    </span>
                    {chips.map((ch) => (
                      <button
                        key={ch.key}
                        type="button"
                        className="pill active"
                        style={{
                          padding: '3px 9px',
                          fontSize: '0.76rem',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                        }}
                        onClick={ch.onRemove}
                        title={`Remove ${ch.label} filter`}
                      >
                        {ch.label}
                        <X size={12} />
                      </button>
                    ))}
                    <button
                      type="button"
                      style={{
                        fontSize: '0.76rem',
                        color: 'var(--text-muted)',
                        padding: '3px 8px',
                        textDecoration: 'underline',
                      }}
                      onClick={resetAllFilters}
                    >
                      Clear all
                    </button>
                  </div>
                )
              })()}

              {filtersOpen && (
                <div
                  style={{
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border)',
                    borderRadius: 14,
                    padding: '14px 16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 14,
                  }}
                >
                  {/* 1. Music */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span
                      style={{
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.07em',
                        color: 'var(--text-dim)',
                      }}
                    >
                      Music
                    </span>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
                        gap: 8,
                      }}
                    >
                      <select
                        className="select"
                        style={{ padding: '7px 10px', fontSize: '0.82rem' }}
                        value={artistFilter}
                        onChange={(e) => setArtistFilter(e.target.value)}
                        aria-label="Artist filter"
                      >
                        <option value="all">All Artists ({facets.artists.length})</option>
                        {facets.artists.map((a) => (
                          <option key={a.name} value={a.name}>
                            {a.name} ({a.count})
                          </option>
                        ))}
                      </select>

                      {facets.genres.length > 0 && (
                        <select
                          className="select"
                          style={{ padding: '7px 10px', fontSize: '0.82rem' }}
                          value={genreFilter}
                          onChange={(e) => setGenreFilter(e.target.value)}
                          aria-label="Genre filter"
                        >
                          <option value="all">All Genres</option>
                          {facets.genres.map((g) => (
                            <option key={g} value={g}>
                              {g}
                            </option>
                          ))}
                        </select>
                      )}

                      {facets.labels.length > 0 && (
                        <select
                          className="select"
                          style={{ padding: '7px 10px', fontSize: '0.82rem' }}
                          value={labelFilter}
                          onChange={(e) => setLabelFilter(e.target.value)}
                          aria-label="Label filter"
                        >
                          <option value="all">All Labels</option>
                          {facets.labels.map((l) => (
                            <option key={l.name} value={l.name}>
                              {l.name} ({l.count})
                            </option>
                          ))}
                        </select>
                      )}

                      {facets.countries.length > 0 && (
                        <select
                          className="select"
                          style={{ padding: '7px 10px', fontSize: '0.82rem' }}
                          value={countryFilter}
                          onChange={(e) => setCountryFilter(e.target.value)}
                          aria-label="Country filter"
                        >
                          <option value="all">All Countries</option>
                          {facets.countries.map((c) => (
                            <option key={c.name} value={c.name}>
                              {c.name} ({c.count})
                            </option>
                          ))}
                        </select>
                      )}

                      {facets.decades.length > 0 && (
                        <select
                          className="select"
                          style={{ padding: '7px 10px', fontSize: '0.82rem' }}
                          value={decadeFilter}
                          onChange={(e) => setDecadeFilter(e.target.value)}
                          aria-label="Decade filter"
                        >
                          <option value="all">All Decades</option>
                          {facets.decades.map((d) => (
                            <option key={d.name} value={d.name}>
                              {d.name} ({d.count})
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>

                  {/* 2. Format & Grade */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span
                      style={{
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.07em',
                        color: 'var(--text-dim)',
                      }}
                    >
                      Format &amp; Grade
                    </span>
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                        gap: 8,
                      }}
                    >
                      {(mediaFilter === 'all' || mediaFilter === 'vinyl') && (
                        <select
                          className="select"
                          style={{ padding: '7px 10px', fontSize: '0.82rem' }}
                          value={vinylFormat}
                          onChange={(e) => setVinylFormat(e.target.value)}
                          aria-label="Vinyl format filter"
                        >
                          <option value="all">All Vinyl Formats</option>
                          <optgroup label="Release Type">
                            <option value="lp">LP (Album)</option>
                            <option value="ep">EP</option>
                            <option value="single">Single</option>
                            <option value="boxset">Box Set</option>
                          </optgroup>
                          <optgroup label="Size &amp; Speed">
                            <option value="12">12&quot;</option>
                            <option value="10">10&quot;</option>
                            <option value="7">7&quot; / 45s</option>
                            <option value="45rpm">45 RPM</option>
                          </optgroup>
                        </select>
                      )}

                      <select
                        className="select"
                        style={{ padding: '7px 10px', fontSize: '0.82rem' }}
                        value={minGradeFilter}
                        onChange={(e) => setMinGradeFilter(e.target.value)}
                        aria-label="Minimum media grade filter"
                      >
                        <option value="all">Any Media Grade</option>
                        <option value="M">M (Mint only)</option>
                        <option value="NM">NM or better</option>
                        <option value="VG+">VG+ or better</option>
                        <option value="VG">VG or better</option>
                      </select>

                      {facets.locations.length > 0 && (
                        <select
                          className="select"
                          style={{ padding: '7px 10px', fontSize: '0.82rem' }}
                          value={locationFilter}
                          onChange={(e) => setLocationFilter(e.target.value)}
                          aria-label="Location filter"
                        >
                          <option value="all">All Locations</option>
                          {facets.locations.map((loc) => (
                            <option key={loc.label} value={loc.label}>
                              {loc.depth > 0 ? `${'  '.repeat(loc.depth)}↳ ` : ''}
                              {loc.label} ({loc.count})
                            </option>
                          ))}
                          {facets.unassignedLocationCount > 0 && (
                            <option value="__unassigned__">
                              No Location ({facets.unassignedLocationCount})
                            </option>
                          )}
                        </select>
                      )}
                    </div>
                  </div>

                  {/* 3. Market & Status */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <span
                      style={{
                        fontSize: '0.7rem',
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        letterSpacing: '0.07em',
                        color: 'var(--text-dim)',
                      }}
                    >
                      Market &amp; Status
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      {(() => {
                        const dCounts = facets.demandCounts
                        const totalWithDemand =
                          dCounts.grail + dCounts.sought + dCounts.steady + dCounts.common
                        if (totalWithDemand === 0) return null
                        const tiers: Array<{
                          key: DemandTier
                          label: string
                          color: string
                          bg: string
                          border: string
                        }> = [
                          {
                            key: 'grail',
                            label: 'Grail',
                            color: '#fef08a',
                            bg: 'linear-gradient(135deg, rgba(250, 204, 21, 0.26), rgba(245, 158, 11, 0.16))',
                            border: 'rgba(250, 204, 21, 0.72)',
                          },
                          {
                            key: 'sought',
                            label: 'Sought',
                            color: '#7dd3fc',
                            bg: 'rgba(56, 189, 248, 0.18)',
                            border: 'rgba(56, 189, 248, 0.52)',
                          },
                          {
                            key: 'steady',
                            label: 'Steady',
                            color: '#6ee7b7',
                            bg: 'rgba(16, 185, 129, 0.15)',
                            border: 'rgba(52, 211, 153, 0.44)',
                          },
                          {
                            key: 'common',
                            label: 'Common',
                            color: '#cbd5e1',
                            bg: 'rgba(148, 163, 184, 0.14)',
                            border: 'rgba(148, 163, 184, 0.38)',
                          },
                        ]
                        return (
                          <>
                            <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)', marginRight: 2 }}>
                              Demand:
                            </span>
                            <button
                              type="button"
                              className={`pill ${demandFilter === 'all' ? 'active' : ''}`}
                              style={{ padding: '4px 10px', fontSize: '0.76rem' }}
                              onClick={() => setDemandFilter('all')}
                            >
                              All
                            </button>
                            {tiers.map((t) => {
                              const active = demandFilter === t.key
                              return (
                                <button
                                  key={t.key}
                                  type="button"
                                  className="pill"
                                  style={{
                                    padding: '4px 10px',
                                    fontSize: '0.76rem',
                                    ...(active
                                      ? {
                                          background: t.bg,
                                          borderColor: t.border,
                                          color: t.color,
                                          fontWeight: 700,
                                        }
                                      : {}),
                                  }}
                                  onClick={() => setDemandFilter(active ? 'all' : t.key)}
                                >
                                  {t.label}{' '}
                                  <span style={{ opacity: 0.72, marginLeft: 2 }}>{dCounts[t.key]}</span>
                                </button>
                              )
                            })}
                            <span className="pill-divider" aria-hidden="true" />
                          </>
                        )
                      })()}

                      <button
                        type="button"
                        className={`pill pill-signed ${signedOnly ? 'active' : ''}`}
                        style={{ padding: '4px 10px', fontSize: '0.76rem', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                        onClick={() => setSignedOnly((v) => !v)}
                      >
                        <PenTool size={12} /> Signed
                        {filterCounts.signed > 0 && (
                          <span style={{ opacity: 0.75, fontSize: '0.78em' }}>{filterCounts.signed}</span>
                        )}
                      </button>

                      {filterCounts.neverSpun > 0 && (
                        <button
                          type="button"
                          className={`pill ${neverSpunOnly ? 'active' : ''}`}
                          style={{ padding: '4px 10px', fontSize: '0.76rem', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                          onClick={() => setNeverSpunOnly((v) => !v)}
                        >
                          <Disc3 size={12} /> Never Spun
                          <span style={{ opacity: 0.72, fontSize: '0.78em' }}>{filterCounts.neverSpun}</span>
                        </button>
                      )}

                      {filterCounts.forSale > 0 && (
                        <button
                          type="button"
                          className={`pill ${forSaleOnly ? 'active' : ''}`}
                          style={{ padding: '4px 10px', fontSize: '0.76rem', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                          onClick={() => setForSaleOnly((v) => !v)}
                        >
                          <Tag size={12} /> For Sale
                          <span style={{ opacity: 0.72, fontSize: '0.78em' }}>{filterCounts.forSale}</span>
                        </button>
                      )}

                      {dupCount > 0 && (
                        <button
                          type="button"
                          className={`pill pill-dup ${duplicatesOnly ? 'active' : ''}`}
                          style={{ padding: '4px 10px', fontSize: '0.76rem', display: 'inline-flex', alignItems: 'center', gap: 5 }}
                          onClick={() => setDuplicatesOnly((v) => !v)}
                        >
                          <Copy size={12} /> Duplicates
                          <span style={{ opacity: 0.75, fontSize: '0.78em' }}>{dupCount}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 4. Circles */}
                  {(user.custom_folders || []).length > 0 && (() => {
                    const folders = user.custom_folders || []
                    const source = allItems.length > 0 ? allItems : items
                    const untaggedCount = source.filter((x) => !x.folders || x.folders.length === 0).length
                    const toggleCircle = (c: string) =>
                      setSelectedCircles((prev) =>
                        prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]
                      )
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                        <span
                          style={{
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            textTransform: 'uppercase',
                            letterSpacing: '0.07em',
                            color: 'var(--text-dim)',
                          }}
                        >
                          Circles
                        </span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          {folders.map((f) => {
                            const active = selectedCircles.includes(f)
                            const cnt = source.filter((x) => (x.folders || []).includes(f)).length
                            return (
                              <button
                                key={f}
                                type="button"
                                className={`pill ${active ? 'active' : ''}`}
                                style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                                onClick={() => toggleCircle(f)}
                              >
                                {f}
                                {cnt > 0 && (
                                  <span style={{ opacity: 0.72, fontSize: '0.78em', marginLeft: 5 }}>{cnt}</span>
                                )}
                              </button>
                            )
                          })}
                          {untaggedCount > 0 && (
                            <button
                              type="button"
                              className={`pill ${selectedCircles.includes('__unassigned__') ? 'active' : ''}`}
                              style={{ padding: '4px 10px', fontSize: '0.78rem' }}
                              onClick={() => toggleCircle('__unassigned__')}
                            >
                              Untagged
                              <span style={{ opacity: 0.72, fontSize: '0.78em', marginLeft: 5 }}>
                                {untaggedCount}
                              </span>
                            </button>
                          )}
                          {selectedCircles.length >= 2 && (
                            <button
                              type="button"
                              className="pill"
                              style={{
                                padding: '4px 9px',
                                fontSize: '0.74rem',
                                borderStyle: 'dashed',
                                color: 'var(--accent)',
                              }}
                              onClick={() => setCircleMatchMode((m) => (m === 'any' ? 'all' : 'any'))}
                              title="Switch between matching ANY selected circle or ALL selected circles"
                            >
                              Match: {circleMatchMode === 'any' ? 'Any' : 'All'}
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })()}

                  {/* Drawer Footer */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingTop: 10,
                      borderTop: '1px solid var(--border)',
                      gap: 10,
                    }}
                  >
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                      Showing <strong>{visibleItems.length}</strong> of {stats?.total_items || filterCounts.all} items
                    </span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      {hasActiveFilter && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          style={{ padding: '5px 12px', fontSize: '0.8rem' }}
                          onClick={resetAllFilters}
                        >
                          Reset All
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ padding: '5px 14px', fontSize: '0.8rem' }}
                        onClick={() => setFiltersOpen(false)}
                      >
                        Done
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {loadingList && visibleItems.length === 0 ? (
              <div className="empty-state">Loading your collection…</div>
            ) : visibleItems.length === 0 ? (
              <div className="empty-state">
                <Disc3 size={48} color="#4b5563" />
                <h3 style={{ color: 'var(--text)', fontSize: '1.1rem' }}>
                  {hasActiveFilter ? 'No matching items' : 'Your vault is empty'}
                </h3>
                <p style={{ maxWidth: 340, fontSize: '0.88rem' }}>
                  {hasActiveFilter
                    ? 'Try clearing your search or active filters.'
                    : 'Scan a vinyl barcode, enter a catalog/matrix code, or import your Discogs collection to get started.'}
                </p>
                {hasActiveFilter ? (
                  <button className="btn btn-secondary" onClick={resetAllFilters}>
                    Reset Filters
                  </button>
                ) : (
                  <button className="btn btn-primary" onClick={() => setAddModalTab('scan')}>
                    <Plus size={18} /> Add Your First Record
                  </button>
                )}
              </div>
            ) : viewMode === 'grid' ? (
              <div className="record-grid">
                {stackedGridGroups.slice(0, renderLimit).map((group) => {
                  const it = group[0]
                  const isStack = group.length > 1
                  const plPos = (it.profit_loss ?? 0) >= 0
                  const anySigned = group.some((g) => g.is_signed)
                  const totalValue = group.reduce((acc, g) => acc + (g.estimated_value ?? 0), 0)
                  const hasAnyValue = group.some((g) => g.estimated_value !== undefined)
                  const mediaLabelMap: Record<string, string> = { vinyl: 'Vinyl', cd: 'CD', cassette: 'Cassette', other: 'Other' }
                  const stackMediaLabel = (() => {
                    if (!isStack) return formatBadge(it)
                    const counts = new Map<string, number>()
                    for (const g of group) {
                      const lbl = mediaLabelMap[g.media_type] || 'Other'
                      counts.set(lbl, (counts.get(lbl) || 0) + 1)
                    }
                    return Array.from(counts.entries())
                      .map(([lbl, n]) => `${n} ${lbl}`)
                      .join(' · ')
                  })()
                  const stackSubtitle = (() => {
                    if (!isStack) return variantLabel(it)
                    const years = Array.from(new Set(group.map((g) => g.release_year).filter(Boolean)))
                    if (years.length > 1) return years.join(' · ')
                    const conds = group.map((g) => g.media_condition).filter(Boolean)
                    return conds.length > 0 ? conds.join(' · ') : `${group.length} copies`
                  })()
                  return (
                    <button
                      key={it.id}
                      className={`record-card ${isStack ? 'record-card-stacked' : ''}`}
                      onClick={() => (isStack ? setStackChooser(group) : setSelectedItem(it))}
                    >
                      <div className="cover-wrap">
                        {it.cover_url || it.thumb_url ? (
                          <img src={it.cover_url || it.thumb_url} alt={it.title} loading="lazy" />
                        ) : (
                          <div className="cover-placeholder">
                            <Disc3 size={44} />
                          </div>
                        )}
                        <span
                          className={`media-badge ${isStack ? 'media-badge-stack' : ''}`}
                          title={stackMediaLabel}
                        >
                          {isStack && <Copy size={10} style={{ marginRight: 4, verticalAlign: '-1px' }} />}
                          {stackMediaLabel}
                        </span>
                        {anySigned && (
                          <span className="signed-badge">
                            <PenTool size={11} /> Signed
                          </span>
                        )}
                      </div>
                      <div className="record-body">
                        <div className="record-title">{it.title}</div>
                        <div className="record-artist">{it.artist}</div>
                        <div
                          style={{
                            fontSize: '0.74rem',
                            color: 'var(--text-dim)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                          title={isStack ? `${group.length} copies in vault (${stackSubtitle})` : variantLabel(it)}
                        >
                          {stackSubtitle}
                        </div>
                        <div className="record-meta">
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                            {(() => {
                              const isOrigSort = sortBy === 'orig_year_desc' || sortBy === 'orig_year_asc'
                              const displayYear = isOrigSort
                                ? it.original_year || it.release_year
                                : it.release_year
                              const reissueHint =
                                it.original_year && it.release_year && it.original_year !== it.release_year
                                  ? `Original: ${it.original_year} · Pressing: ${it.release_year}`
                                  : undefined
                              return (
                                <span title={reissueHint}>
                                  {displayYear || '—'}
                                  {isOrigSort && reissueHint ? '*' : ''}
                                </span>
                              )
                            })()}
                            {(() => {
                              const rank: Record<DemandTier, number> = { grail: 4, sought: 3, steady: 2, common: 1 }
                              let best = getDemandInfo(it.community_want, it.community_have)
                              let mixed = false
                              if (isStack) {
                                const tiers = new Set<string>()
                                for (const c of group) {
                                  const d = getDemandInfo(c.community_want, c.community_have)
                                  if (!d) continue
                                  tiers.add(d.tier)
                                  if (!best || rank[d.tier] > rank[best.tier] || (rank[d.tier] === rank[best.tier] && d.ratio > best.ratio)) {
                                    best = d
                                  }
                                }
                                mixed = tiers.size > 1
                              }
                              if (!best) return null
                              return (
                                <span
                                  title={
                                    mixed
                                      ? `Top demand in stack: ${best.label} (${best.want.toLocaleString()}W · ${best.have.toLocaleString()}H) — tap to see each edition`
                                      : `Discogs Demand: ${best.label} (${best.want.toLocaleString()}W · ${best.have.toLocaleString()}H)`
                                  }
                                  style={{
                                    background: best.bg,
                                    border: `1px solid ${best.border}`,
                                    color: best.color,
                                    fontSize: '0.62rem',
                                    fontWeight: 800,
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.02em',
                                    padding: '1px 5px',
                                    borderRadius: 5,
                                    lineHeight: 1.2,
                                  }}
                                >
                                  {best.label}
                                </span>
                              )
                            })()}
                          </span>
                          {isStack ? (
                            hasAnyValue ? (
                              <span style={{ color: 'var(--accent)', fontWeight: 600 }}>
                                {formatMoney(totalValue, it.value_currency)}
                              </span>
                            ) : (
                              <span>{group.length} copies</span>
                            )
                          ) : it.profit_loss !== undefined ? (
                            <span className={`pl-badge ${plPos ? 'pl-pos' : 'pl-neg'}`}>
                              {plPos ? '+' : ''}
                              {formatMoney(it.profit_loss, it.value_currency)}
                            </span>
                          ) : it.estimated_value !== undefined ? (
                            <span style={{ color: 'var(--accent)', fontWeight: 600 }}>
                              {formatMoney(it.estimated_value, it.value_currency)}
                            </span>
                          ) : (
                            <span>{it.media_condition}</span>
                          )}
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            ) : (
              <div className="record-list">
                {visibleItems.slice(0, renderLimit).map((it) => {
                  const plPos = (it.profit_loss ?? 0) >= 0
                  const dup = dupMap.get(it.id)
                  return (
                    <button key={it.id} className="record-row" onClick={() => setSelectedItem(it)}>
                      <div className="record-row-thumb">
                        {it.thumb_url || it.cover_url ? (
                          <img src={it.thumb_url || it.cover_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          <Disc3 size={24} color="#6b7280" />
                        )}
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="record-title" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{it.title}</span>
                          {it.is_signed && (
                            <span className="signed-pill" style={{ flexShrink: 0, fontSize: '0.68rem', padding: '1px 6px' }}>
                              <PenTool size={10} /> Signed
                            </span>
                          )}
                          {(() => {
                            const di = getDemandInfo(it.community_want, it.community_have)
                            if (!di) return null
                            return (
                              <span
                                title={`Discogs Demand: ${di.label} (${di.want.toLocaleString()}W · ${di.have.toLocaleString()}H)`}
                                style={{
                                  flexShrink: 0,
                                  background: di.bg,
                                  border: `1px solid ${di.border}`,
                                  color: di.color,
                                  fontSize: '0.64rem',
                                  fontWeight: 800,
                                  textTransform: 'uppercase',
                                  letterSpacing: '0.02em',
                                  padding: '1px 6px',
                                  borderRadius: 6,
                                }}
                              >
                                {di.label} · {di.want}W/{di.have}H
                              </span>
                            )
                          })()}
                          {dup && (
                            <span className={`dup-pill ${dup.kind === 'pressing' ? 'dup-pill-pressing' : ''}`}>
                              <Copy size={10} />
                              {dup.kind === 'copy'
                                ? `Copy ${dup.index}/${dup.total}${it.media_condition ? ` · ${it.media_condition}${it.sleeve_condition ? `/${it.sleeve_condition}` : ''}` : ''}`
                                : `${dup.total} pressings`}
                            </span>
                          )}
                        </div>
                        <div className="record-artist">
                          {it.artist}{' '}
                          {(() => {
                            const isOrigSort = sortBy === 'orig_year_desc' || sortBy === 'orig_year_asc'
                            const yr = isOrigSort ? it.original_year || it.release_year : it.release_year
                            return yr ? `· ${yr}` : ''
                          })()}{' '}
                          · {variantLabel(it)}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--accent)' }}>
                          {formatMoney(it.estimated_value, it.value_currency)}
                        </div>
                        {it.profit_loss !== undefined && (
                          <span className={`pl-badge ${plPos ? 'pl-pos' : 'pl-neg'}`}>
                            {plPos ? '+' : ''}
                            {formatMoney(it.profit_loss, it.value_currency)}
                          </span>
                        )}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
            {hasMoreToRender && (
              <div
                ref={loadMoreRef}
                style={{ textAlign: 'center', padding: '18px 0', color: 'var(--text-dim)', fontSize: '0.82rem' }}
              >
                Loading more…
              </div>
            )}
          </>
        )}

        {activeTab === 'wantlist' && (
          <WantlistView
            items={wantlistItems}
            collectionItems={allItems.length > 0 ? allItems : items}
            defaultCurrency={user.currency}
            discogsConnected={user.discogs_connected}
            customFolders={user.custom_folders || []}
            defaultFolder={user.default_folder || ''}
            onChanged={loadWantlist}
            onMovedToVault={(created, openInEdit) => {
              setAllItems((prev) => [created, ...prev])
              loadCollection()
              loadStats()
              if (openInEdit) {
                setOpenSelectedInEdit(true)
                setSelectedItem(created)
              }
            }}
            notify={notify}
          />
        )}

        {activeTab === 'portfolio' && (
          <PortfolioView
            stats={stats}
            items={allItems.length > 0 ? allItems : items}
            ownerName={user.username}
            customFolders={user.custom_folders || []}
            discogsConnected={user.discogs_connected}
            refreshStatus={refreshStatus}
            onRefreshAll={startRefreshAll}
            onSelectRecord={(it) => setSelectedItem(it)}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            user={user}
            discogsOAuthConfigured={discogsOAuthConfigured}
            refreshStatus={refreshStatus}
            onRefreshAll={startRefreshAll}
            onUserUpdated={(u) => setUser(u)}
            onLoggedOut={() => {
              setUser(null)
              setItems([])
              setStats(null)
            }}
            onCollectionImported={() => {
              loadCollection()
              loadStats()
            }}
            onOpenRecordById={(itemId) => {
              const found = (allItems.length > 0 ? allItems : items).find((x) => x.id === itemId)
              if (found) setSelectedItem(found)
            }}
            notify={notify}
          />
        )}
        {activeTab === 'admin' && user.is_admin && (
          <AdminView currentUserId={user.id} notify={notify} />
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="bottom-nav">
        <button className={activeTab === 'collection' ? 'active' : ''} onClick={() => setActiveTab('collection')}>
          <Library size={21} />
          <span>Collection</span>
        </button>
        <button className={activeTab === 'wantlist' ? 'active' : ''} onClick={() => setActiveTab('wantlist')}>
          <Heart size={21} />
          <span>Wantlist</span>
        </button>
        <button className="scan-tab" onClick={() => setAddModalTab('scan')}>
          <div className="scan-pill">
            <ScanBarcode size={22} />
          </div>
        </button>
        <button className={activeTab === 'portfolio' ? 'active' : ''} onClick={() => setActiveTab('portfolio')}>
          <TrendingUp size={21} />
          <span>P/L</span>
        </button>
        <button className={activeTab === 'settings' ? 'active' : ''} onClick={() => setActiveTab('settings')}>
          <Settings size={21} />
          <span>Account</span>
        </button>
      </nav>

      {addModalTab && (
        <AddRecordModal
          defaultCurrency={user.currency}
          customFolders={user.custom_folders || []}
          defaultFolder={user.default_folder || ''}
          existingItems={allItems.length > 0 ? allItems : items}
          initialTab={addModalTab}
          onClose={() => setAddModalTab(null)}
          onAdded={(item) => {
            setAllItems((prev) => [item, ...prev])
            loadCollection()
            loadStats()
          }}
          notify={notify}
        />
      )}

      {stackChooser && (
        <div className="modal-backdrop" onClick={() => setStackChooser(null)}>
          <div className="modal-panel" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>{stackChooser[0].title}</h2>
                <div style={{ fontSize: '0.82rem', color: 'var(--accent)', fontWeight: 600 }}>
                  {stackChooser[0].artist} · {stackChooser.length} copies in vault
                </div>
              </div>
              <button className="btn btn-secondary btn-sm" onClick={() => setStackChooser(null)}>
                Close
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {stackChooser.map((copy, idx) => (
                <button
                  key={copy.id}
                  type="button"
                  className="record-row"
                  style={{ width: '100%', textAlign: 'left' }}
                  onClick={() => {
                    setStackChooser(null)
                    setSelectedItem(copy)
                  }}
                >
                  <div className="record-row-thumb">
                    {copy.thumb_url || copy.cover_url ? (
                      <img src={copy.thumb_url || copy.cover_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                    ) : (
                      <Disc3 size={24} color="#6b7280" />
                    )}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span className="dup-pill">Copy {idx + 1}</span>
                      <span className="pl-badge" style={{ background: 'var(--accent-soft)', color: 'var(--accent)', fontSize: '0.7rem' }}>
                        {formatBadge(copy)}
                      </span>
                      <span className="pl-badge pl-neutral" style={{ fontSize: '0.7rem' }}>
                        {copy.media_condition || 'Not graded'}{copy.sleeve_condition ? ` / ${copy.sleeve_condition}` : ''}
                      </span>
                      {copy.is_signed && (
                        <span className="signed-pill" style={{ fontSize: '0.68rem', padding: '1px 6px' }}>
                          <PenTool size={10} /> Signed
                        </span>
                      )}
                      {(() => {
                        const di = getDemandInfo(copy.community_want, copy.community_have)
                        if (!di) return null
                        return (
                          <span
                            title={`Discogs Demand: ${di.label} (${di.want.toLocaleString()}W · ${di.have.toLocaleString()}H)`}
                            style={{
                              background: di.bg,
                              border: `1px solid ${di.border}`,
                              color: di.color,
                              fontSize: '0.66rem',
                              fontWeight: 800,
                              textTransform: 'uppercase',
                              letterSpacing: '0.02em',
                              padding: '1px 6px',
                              borderRadius: 6,
                            }}
                          >
                            {di.label} · {di.want}W/{di.have}H
                          </span>
                        )
                      })()}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: 4 }}>
                      {[copy.release_year, copy.country, copy.label, copy.catalog_number].filter(Boolean).join(' · ')}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-dim)', marginTop: 2 }}>
                      {variantLabel(copy)}
                      {copy.play_count > 0 ? ` · Spun ${copy.play_count}×` : ''}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--accent)' }}>
                      {formatMoney(copy.estimated_value, copy.value_currency)}
                    </div>
                    {copy.purchase_price !== undefined && (
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                        Paid {formatMoney(copy.purchase_price, copy.purchase_currency)}
                      </div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {quizOpen && (
        <VaultQuizModal
          items={allItems.length > 0 ? allItems : items}
          onClose={() => setQuizOpen(false)}
          onOpenRecord={(it) => setSelectedItem(it)}
        />
      )}

      {coverWallOpen && (
        <CoverWallModal
          items={allItems.length > 0 ? allItems : items}
          ownerName={user.username}
          customFolders={user.custom_folders || []}
          initialFilter={currentFilter}
          onClose={() => setCoverWallOpen(false)}
        />
      )}

      {selectedItem && (
        <RecordDetailModal
          item={selectedItem}
          customFolders={user.custom_folders || []}
          knownLocations={Array.from(
            new Set([
              ...(user.custom_locations || []),
              ...(allItems.length > 0 ? allItems : items)
                .map((x) => (x.shelf_location || '').trim())
                .filter(Boolean),
            ])
          ).sort()}
          publicShareSlug={user.public_for_sale_enabled ? user.public_share_slug : ''}
          initialEditing={openSelectedInEdit}
          onClose={() => {
            setSelectedItem(null)
            setOpenSelectedInEdit(false)
          }}
          onUpdated={(updated) => {
            setSelectedItem(updated)
            setAllItems((prev) => prev.map((x) => (x.id === updated.id ? updated : x)))
            loadCollection()
            loadStats()
          }}
          onDeleted={(id) => {
            setItems((prev) => prev.filter((x) => x.id !== id))
            setAllItems((prev) => prev.filter((x) => x.id !== id))
            loadStats()
          }}
          onQuickFilter={({ q, genre, circle }) => {
            setSelectedItem(null)
            setActiveTab('collection')
            resetAllFilters()
            if (q !== undefined) {
              setSearchQ(q)
            } else if (genre !== undefined) {
              setGenreFilter(genre)
            } else if (circle !== undefined) {
              setSelectedCircles([circle])
            }
          }}
          notify={notify}
        />
      )}
    </div>
  )
}
