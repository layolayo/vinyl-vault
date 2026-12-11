import { getDemandInfo, type CollectionItem, type DemandTier } from './types'

export interface VaultFilter {
  q: string
  media: string // 'all' | 'vinyl' | 'cd' | 'cassette' | 'other'
  vinylFormat: string // 'all' | 'lp' | '12' | '10' | '7' | 'ep' | 'single' | 'boxset' | '45rpm'
  artist: string // 'all' or exact artist name
  genre: string // 'all' or genre/style
  label: string // 'all' or label
  country: string // 'all' or country
  decade: string // 'all' or '1970s', '1980s', etc.
  demand: 'all' | DemandTier
  minGrade: string // 'all' | 'M' | 'NM' | 'VG+' | 'VG'
  location: string // 'all' | '__unassigned__' | normalized path
  circles: string[]
  circleMatchMode: 'any' | 'all'
  signedOnly: boolean
  neverSpunOnly: boolean
  forSaleOnly: boolean
  duplicatesOnly: boolean
}

export const EMPTY_FILTER: VaultFilter = {
  q: '',
  media: 'all',
  vinylFormat: 'all',
  artist: 'all',
  genre: 'all',
  label: 'all',
  country: 'all',
  decade: 'all',
  demand: 'all',
  minGrade: 'all',
  location: 'all',
  circles: [],
  circleMatchMode: 'any',
  signedOnly: false,
  neverSpunOnly: false,
  forSaleOnly: false,
  duplicatesOnly: false,
}

const GRADE_RANK: Record<string, number> = {
  M: 8,
  NM: 7,
  'VG+': 6,
  VG: 5,
  'G+': 4,
  G: 3,
  F: 2,
  P: 1,
}

export function normalizeLoc(raw?: string): string {
  return (raw || '')
    .split(/\s*[/>]\s*/)
    .map((s) => s.trim())
    .filter(Boolean)
    .join(' / ')
}

export function itemEffectiveYear(it: CollectionItem): number | undefined {
  return it.original_year && it.original_year > 1940 ? it.original_year : it.release_year
}

export function matchesTextQuery(it: CollectionItem, rawQ: string): boolean {
  const trimmed = rawQ.trim()
  if (!trimmed) return true
  const parts = trimmed
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean)

  for (const p of parts) {
    const lower = p.toLowerCase()
    if (lower.startsWith('artist:')) {
      const v = lower.slice(7).trim()
      if (v && !(it.artist || '').toLowerCase().includes(v)) return false
    } else if (lower.startsWith('label:')) {
      const v = lower.slice(6).trim()
      if (v && !(it.label || '').toLowerCase().includes(v)) return false
    } else if (lower.startsWith('title:')) {
      const v = lower.slice(6).trim()
      if (v && !(it.title || '').toLowerCase().includes(v)) return false
    } else if (lower.startsWith('catno:') || lower.startsWith('cat:')) {
      const v = lower.slice(lower.indexOf(':') + 1).trim()
      if (v && !(it.catalog_number || '').toLowerCase().includes(v)) return false
    } else if (lower.startsWith('year:')) {
      const v = lower.slice(5).trim()
      const yr = itemEffectiveYear(it)
      if (v && String(yr || '') !== v && String(it.release_year || '') !== v) return false
    } else if (lower.startsWith('country:')) {
      const v = lower.slice(8).trim()
      if (v && !(it.country || '').toLowerCase().includes(v)) return false
    } else {
      const hay = [
        it.artist,
        it.title,
        it.label,
        it.catalog_number,
        it.matrix_runout,
        it.barcode,
        it.format_details,
        it.signed_by,
        it.shelf_location,
        it.notes,
        ...(it.folders || []),
        ...(it.genres || []),
        ...(it.styles || []),
        ...(it.tracklist || []).map((t) => t.title),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      if (!hay.includes(lower)) return false
    }
  }
  return true
}

export function matchesVinylFormat(it: CollectionItem, fmt: string): boolean {
  if (!fmt || fmt === 'all') return true
  switch (fmt) {
    case 'lp':
      return it.release_format === 'LP'
    case '12':
      return it.vinyl_size === '12"'
    case '10':
      return it.vinyl_size === '10"'
    case '7':
      return it.vinyl_size === '7"' || (it.rpm === '45' && it.vinyl_size !== '12"')
    case 'ep':
      return it.release_format === 'EP'
    case 'single':
      return it.release_format === 'Single'
    case 'boxset':
      return it.release_format === 'Box Set'
    case '45rpm':
      return it.rpm === '45' || /\b45\s*RPM\b/i.test(it.format_details || '')
    default:
      return true
  }
}

export function applyVaultFilter(
  items: CollectionItem[],
  f: VaultFilter,
  opts?: { dupIds?: Set<string>; skipServerSyncedFields?: boolean }
): CollectionItem[] {
  return items.filter((it) => {
    if (!opts?.skipServerSyncedFields) {
      if (f.q && !matchesTextQuery(it, f.q)) return false
      if (f.media !== 'all' && it.media_type !== f.media) return false
      if (f.vinylFormat !== 'all' && !matchesVinylFormat(it, f.vinylFormat)) return false
      if (f.genre !== 'all') {
        const gLower = f.genre.toLowerCase()
        const hasG =
          (it.genres || []).some((g) => g.toLowerCase() === gLower) ||
          (it.styles || []).some((s) => s.toLowerCase() === gLower)
        if (!hasG) return false
      }
      if (f.signedOnly && !it.is_signed) return false
    } else {
      // Even when server handled media/q/genre/signed, 45rpm is client-side
      if (f.vinylFormat === '45rpm' && !matchesVinylFormat(it, '45rpm')) return false
    }

    if (f.artist !== 'all' && (it.artist || '').toLowerCase() !== f.artist.toLowerCase()) return false
    if (f.label !== 'all' && (it.label || '').toLowerCase() !== f.label.toLowerCase()) return false
    if (f.country !== 'all' && (it.country || '').toLowerCase() !== f.country.toLowerCase()) return false

    if (f.decade !== 'all') {
      const yr = itemEffectiveYear(it)
      if (!yr || `${Math.floor(yr / 10) * 10}s` !== f.decade) return false
    }

    if (f.demand !== 'all') {
      if (getDemandInfo(it.community_want, it.community_have)?.tier !== f.demand) return false
    }

    if (f.minGrade !== 'all') {
      const minRank = GRADE_RANK[f.minGrade] || 0
      const itemRank = GRADE_RANK[it.media_condition || ''] || 0
      if (itemRank < minRank) return false
    }

    if (f.location !== 'all') {
      const norm = normalizeLoc(it.shelf_location).toLowerCase()
      if (f.location === '__unassigned__') {
        if (norm !== '') return false
      } else {
        const target = f.location.toLowerCase()
        if (norm !== target && !norm.startsWith(target + ' / ')) return false
      }
    }

    if (f.circles.length > 0) {
      const itemCircles = it.folders || []
      const matchesOne = (c: string) =>
        c === '__unassigned__' ? itemCircles.length === 0 : itemCircles.includes(c)
      const ok =
        f.circleMatchMode === 'all' ? f.circles.every(matchesOne) : f.circles.some(matchesOne)
      if (!ok) return false
    }

    if (f.neverSpunOnly && (it.play_count || 0) > 0) return false

    if (f.forSaleOnly) {
      const listed = it.discogs_listing_status === 'For Sale' || it.discogs_listing_status === 'Draft'
      const inCircle = (it.folders || []).some((c) => c.trim().toLowerCase() === 'for sale')
      if (!listed && !inCircle) return false
    }

    if (f.duplicatesOnly && opts?.dupIds && !opts.dupIds.has(it.id)) return false

    return true
  })
}

export interface FilterFacets {
  artists: Array<{ name: string; count: number }>
  genres: string[]
  labels: Array<{ name: string; count: number }>
  countries: Array<{ name: string; count: number }>
  decades: Array<{ name: string; count: number }>
  locations: Array<{ label: string; depth: number; count: number }>
  unassignedLocationCount: number
  demandCounts: Record<DemandTier, number>
}

export function extractFilterFacets(items: CollectionItem[]): FilterFacets {
  const artistMap = new Map<string, number>()
  const genreSet = new Set<string>()
  const labelMap = new Map<string, number>()
  const countryMap = new Map<string, number>()
  const decadeMap = new Map<string, number>()
  const locMap = new Map<string, { label: string; depth: number; count: number }>()
  const demandCounts: Record<DemandTier, number> = { grail: 0, sought: 0, steady: 0, common: 0 }
  let unassignedLocationCount = 0

  for (const it of items) {
    if (it.artist?.trim()) {
      artistMap.set(it.artist.trim(), (artistMap.get(it.artist.trim()) || 0) + 1)
    }
    for (const g of it.genres || []) {
      if (g.trim()) genreSet.add(g.trim())
    }
    if (it.label?.trim() && it.label.trim().toLowerCase() !== 'not on label') {
      labelMap.set(it.label.trim(), (labelMap.get(it.label.trim()) || 0) + 1)
    }
    if (it.country?.trim()) {
      countryMap.set(it.country.trim(), (countryMap.get(it.country.trim()) || 0) + 1)
    }
    const yr = itemEffectiveYear(it)
    if (yr && yr > 1940) {
      const dec = `${Math.floor(yr / 10) * 10}s`
      decadeMap.set(dec, (decadeMap.get(dec) || 0) + 1)
    }
    const di = getDemandInfo(it.community_want, it.community_have)
    if (di) demandCounts[di.tier]++

    const segs = (it.shelf_location || '')
      .split(/\s*[/>]\s*/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (segs.length === 0) {
      unassignedLocationCount++
    } else {
      for (let i = 0; i < segs.length; i++) {
        const pathLabel = segs.slice(0, i + 1).join(' / ')
        const key = pathLabel.toLowerCase()
        const prev = locMap.get(key)
        if (prev) prev.count++
        else locMap.set(key, { label: pathLabel, depth: i, count: 1 })
      }
    }
  }

  return {
    artists: Array.from(artistMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
    genres: Array.from(genreSet).sort(),
    labels: Array.from(labelMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    countries: Array.from(countryMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    decades: Array.from(decadeMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    locations: Array.from(locMap.values()).sort((a, b) =>
      a.label.localeCompare(b.label, undefined, { sensitivity: 'base' })
    ),
    unassignedLocationCount,
    demandCounts,
  }
}

export function countDrawerFilters(f: VaultFilter): number {
  let n = 0
  if (f.vinylFormat !== 'all') n++
  if (f.artist !== 'all') n++
  if (f.genre !== 'all') n++
  if (f.label !== 'all') n++
  if (f.country !== 'all') n++
  if (f.decade !== 'all') n++
  if (f.demand !== 'all') n++
  if (f.minGrade !== 'all') n++
  if (f.location !== 'all') n++
  if (f.circles.length > 0) n += f.circles.length
  if (f.signedOnly) n++
  if (f.neverSpunOnly) n++
  if (f.forSaleOnly) n++
  if (f.duplicatesOnly) n++
  return n
}

export function autoGridForCount(count: number): { cols: number; rows: number } {
  if (count <= 1) return { cols: 1, rows: 1 }
  if (count === 2) return { cols: 2, rows: 1 }
  if (count <= 4) return { cols: 2, rows: 2 }
  if (count <= 6) return { cols: 3, rows: 2 }
  if (count <= 9) return { cols: 3, rows: 3 }
  if (count <= 12) return { cols: 4, rows: 3 }
  if (count <= 16) return { cols: 4, rows: 4 }
  if (count <= 20) return { cols: 5, rows: 4 }
  if (count <= 25) return { cols: 5, rows: 5 }
  if (count <= 30) return { cols: 6, rows: 5 }
  if (count <= 36) return { cols: 6, rows: 6 }
  return { cols: 8, rows: 5 }
}
