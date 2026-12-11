export type MediaType = 'vinyl' | 'cd' | 'cassette' | 'other'
export type Currency = 'GBP' | 'USD' | 'EUR'

export interface User {
  id: string
  email: string
  email_verified: boolean
  username: string
  currency: Currency
  is_admin: boolean
  discogs_username: string
  discogs_connected: boolean
  has_personal_token: boolean
  discogs_connected_at?: string
  public_share_enabled: boolean
  public_for_sale_enabled: boolean
  public_share_slug: string
  custom_folders: string[]
  custom_locations?: string[]
  default_folder: string
  created_at: string
}

export interface PublicCollectionItem {
  id: string
  media_type: MediaType
  disc_count: number
  vinyl_size: string
  release_format: string
  rpm: string
  artist: string
  title: string
  release_year?: number
  original_year?: number
  label: string
  catalog_number: string
  country: string
  format_details: string
  genres: string[]
  styles: string[]
  tracklist: Track[]
  cover_url: string
  thumb_url: string
  is_signed: boolean
  signed_by: string
}

export interface Track {
  position: string
  title: string
  duration: string
  section?: string
}

export interface ItemPhoto {
  id: string
  item_id: string
  url: string
  caption: string
  is_signature: boolean
  created_at: string
}

export interface UserPhoto extends ItemPhoto {
  artist: string
  title: string
  release_year?: number
  media_type: MediaType
}

export interface WantlistItem {
  id: string
  user_id: string
  media_type: MediaType
  artist: string
  title: string
  release_year?: number
  original_year?: number
  label: string
  catalog_number: string
  country: string
  format_details: string
  cover_url: string
  thumb_url: string
  discogs_release_id?: number
  discogs_master_id?: number
  discogs_url: string
  target_price?: number
  estimated_value?: number
  value_currency: Currency
  priority: 'high' | 'normal' | 'low'
  folders: string[]
  notes: string
  created_at: string
  updated_at: string
}

export interface AdminUser {
  id: string
  email: string
  username: string
  currency: Currency
  is_admin: boolean
  discogs_username: string
  discogs_connected: boolean
  item_count: number
  photo_count: number
  created_at: string
  updated_at: string
}

export interface AdminOverview {
  summary: {
    total_users: number
    total_items: number
    total_photos: number
    discogs_connected: number
  }
  users: AdminUser[]
}

export interface CollectionItem {
  id: string
  user_id: string
  media_type: MediaType
  artist: string
  artist_sort?: string
  title: string
  release_year?: number
  original_year?: number
  label: string
  catalog_number: string
  matrix_runout: string
  runouts?: string[]
  barcode: string
  country: string
  disc_count: number
  vinyl_size: string
  release_format: string
  rpm: string
  format_details: string
  genres: string[]
  styles: string[]
  tracklist: Track[]
  cover_url: string
  thumb_url: string
  discogs_release_id?: number
  discogs_master_id?: number
  discogs_url: string
  media_condition: string
  sleeve_condition: string
  purchase_price?: number
  purchase_currency: Currency
  purchase_date?: string
  purchase_source: string
  estimated_value?: number
  value_low?: number
  value_median?: number
  value_high?: number
  value_currency: Currency
  value_source: string
  value_updated_at?: string
  is_signed: boolean
  signed_by: string
  lock_value: boolean
  folders: string[]
  play_count: number
  last_played_at?: string
  last_played_side?: string
  disc_plays?: Record<string, number>
  discogs_listing_id?: number
  discogs_listing_status?: string
  discogs_listing_price?: number
  discogs_listing_url?: string
  discogs_listing_allow_offers?: boolean
  community_have?: number
  community_want?: number
  shelf_location?: string
  notes: string
  profit_loss?: number
  profit_loss_pct?: number
  created_at: string
  updated_at: string
}

export interface PublicPhoto {
  id: string
  url: string
  caption: string
  is_signature: boolean
}

export interface PublicForSaleItem {
  id: string
  media_type: MediaType
  disc_count: number
  vinyl_size: string
  release_format: string
  rpm: string
  artist: string
  title: string
  release_year?: number
  original_year?: number
  label: string
  catalog_number: string
  country: string
  format_details: string
  genres: string[]
  styles: string[]
  tracklist: Track[]
  cover_url: string
  thumb_url: string
  media_condition: string
  sleeve_condition: string
  asking_price?: number
  value_currency: Currency
  discogs_listing_status?: string
  discogs_listing_url?: string
  discogs_listing_allow_offers?: boolean
  is_signed: boolean
  signed_by: string
  photos: PublicPhoto[]
}

export interface PortfolioStats {
  currency: Currency
  total_items: number
  valued_items: number
  priced_items: number
  total_invested: number
  total_estimated_value: number
  total_profit_loss: number
  total_profit_loss_pct: number
  by_media_type: Record<string, number>
  top_valuable: CollectionItem[]
  top_gainers: CollectionItem[]
}

export interface LookupResult {
  source: 'discogs' | 'musicbrainz'
  discogs_release_id?: number
  discogs_master_id?: number
  mbid?: string
  title: string
  artist: string
  year: string
  country: string
  label: string
  catalog_number: string
  barcode: string
  format: string
  pressing_text?: string
  media_type: MediaType
  thumb_url: string
  cover_url: string
  community_have: number
  community_want: number
}

export interface PriceSuggestion {
  condition: string
  currency: string
  value: number
}

export interface ReleaseIdentifier {
  type: string
  value: string
  description?: string
}

export interface ReleaseCompany {
  role: string
  name: string
}

export interface ReleaseDetail {
  source: string
  discogs_release_id?: number
  discogs_master_id?: number
  discogs_url: string
  artist: string
  title: string
  release_year?: number
  original_year?: number
  released?: string
  label: string
  catalog_number: string
  matrix_runout: string
  runouts?: string[]
  identifiers?: ReleaseIdentifier[]
  companies?: ReleaseCompany[]
  notes?: string
  barcode: string
  country: string
  media_type: MediaType
  disc_count: number
  vinyl_size: string
  release_format: string
  rpm: string
  format_details: string
  genres: string[]
  styles: string[]
  tracklist: Track[]
  cover_url: string
  thumb_url: string
  images?: string[]
  community_have?: number
  community_want?: number
  price_suggestions?: Record<string, PriceSuggestion>
  lowest_price?: number
  num_for_sale: number
  currency: string
}

export const CONDITIONS = ['M', 'NM', 'VG+', 'VG', 'G+', 'G', 'F', 'P'] as const

export const CONDITION_LABELS: Record<string, string> = {
  M: 'Mint (M)',
  NM: 'Near Mint (NM)',
  'VG+': 'Very Good Plus (VG+)',
  VG: 'Very Good (VG)',
  'G+': 'Good Plus (G+)',
  G: 'Good (G)',
  F: 'Fair (F)',
  P: 'Poor (P)',
}

export function currencySymbol(c?: string): string {
  switch ((c || 'GBP').toUpperCase()) {
    case 'USD':
      return '$'
    case 'EUR':
      return '€'
    default:
      return '£'
  }
}

export function formatMoney(val?: number | null, cur?: string): string {
  if (val === undefined || val === null || Number.isNaN(val)) return '—'
  const sign = val < 0 ? '-' : ''
  return `${sign}${currencySymbol(cur)}${Math.abs(val).toFixed(2)}`
}

export function formatBadge(
  item: Pick<CollectionItem, 'media_type' | 'disc_count' | 'vinyl_size' | 'release_format' | 'rpm' | 'format_details'>
): string {
  const count = item.disc_count && item.disc_count > 1 ? `${item.disc_count}x` : ''
  if (item.media_type !== 'vinyl') {
    const label = item.media_type === 'cassette' ? 'Tape' : item.media_type.toUpperCase()
    if (item.release_format === 'Box Set') {
      return count ? `${count}${label} Box` : 'Box Set'
    }
    return `${count}${label}`
  }
  if (item.release_format === 'Box Set') return count ? `${count}LP Box` : 'Box Set'
  if (item.vinyl_size === '7"') return `${count}7"`
  if (item.vinyl_size === '10"') return item.release_format === 'EP' ? `${count}10" EP` : `${count}10"`
  if (item.release_format === 'LP') return `${count}LP`
  if (item.release_format === 'EP') return item.vinyl_size ? `${count}${item.vinyl_size} EP` : `${count}EP`
  if (item.release_format === 'Single') {
    if (item.vinyl_size) return `${count}${item.vinyl_size} Single`
    return `${count}Single`
  }
  if (item.vinyl_size === '12"') return `${count}12"`
  return `${count}Vinyl`
}

export function variantLabel(
  item: Pick<CollectionItem, 'format_details' | 'catalog_number' | 'country' | 'media_condition' | 'sleeve_condition'>
): string {
  const parts: string[] = []
  const cond =
    item.media_condition && item.sleeve_condition
      ? `${item.media_condition}/${item.sleeve_condition}`
      : item.media_condition || ''
  if (cond) parts.push(cond)

  const fd = item.format_details || ''
  // Extract Discogs edition/colour text (after " - ") or special keywords like Picture Disc / Mono
  const dashIdx = fd.indexOf(' - ')
  if (dashIdx !== -1) {
    const edition = fd.slice(dashIdx + 3).split(';')[0].trim()
    if (edition) parts.push(edition)
  } else if (/picture disc/i.test(fd)) {
    parts.push('Picture Disc')
  } else if (/\bmono\b/i.test(fd)) {
    parts.push('Mono')
  } else if (item.catalog_number) {
    parts.push(item.catalog_number)
  }

  return parts.join(' · ')
}

export function sectionDiscLabel(tracks: Track[], mediaType: MediaType): string {
  const discPrefixes = new Set<string>()
  const vinylSides = new Set<string>()
  let explicitMedia = ''

  for (const tr of tracks) {
    const pos = (tr.position || '').trim()
    if (!pos) continue
    const prefixMatch = pos.match(/^([A-Za-z]*\d+|BD|DVD|CD|LP)-/i)
    if (prefixMatch) {
      const p = prefixMatch[1].toUpperCase()
      discPrefixes.add(p)
      if (!explicitMedia) {
        if (p.startsWith('BD')) explicitMedia = 'Blu-ray'
        else if (p.startsWith('DVD')) explicitMedia = 'DVD'
        else if (p.startsWith('CD')) explicitMedia = 'CD'
        else if (p.startsWith('LP')) explicitMedia = 'LP'
      }
      continue
    }
    const sideMatch = pos.match(/^([A-Z])\d/i)
    if (sideMatch) {
      vinylSides.add(sideMatch[1].toUpperCase())
    }
  }

  if (discPrefixes.size > 0) {
    const n = discPrefixes.size
    const unit = explicitMedia || (mediaType === 'cd' ? 'CD' : mediaType === 'vinyl' ? 'LP' : 'disc')
    if (unit === 'disc') return `${n} ${n === 1 ? 'disc' : 'discs'}`
    return n > 1 ? `${n}x${unit}` : unit
  }
  if (vinylSides.size > 0) {
    const n = Math.ceil(vinylSides.size / 2)
    return n > 1 ? `${n}xLP` : 'LP'
  }
  return ''
}

export function vinylRpmInfo(
  item: Pick<CollectionItem, 'media_type' | 'rpm' | 'format_details'>
): { label: string; isHighlight: boolean } | null {
  if (item.media_type !== 'vinyl') return null
  const fd = item.format_details || ''
  const segs = fd.split(';').map((s) => s.trim()).filter(Boolean)
  const hasExplicit33 = /\b33(?:\s*1\/3|\s*⅓)?\s*RPM\b/i.test(fd)
  const hasExplicit45 = /\b45\s*RPM\b/i.test(fd)
  const hasExplicit78 = /\b78\s*RPM\b/i.test(fd)
  const hasImplied33LP = segs.some((s) => /\bLP\b/i.test(s) && !/\b45\s*RPM\b/i.test(s) && !/\b78\s*RPM\b/i.test(s))
  const rawRpm = (item.rpm || '').trim()

  const has33 = rawRpm === '33' || hasExplicit33 || (hasImplied33LP && hasExplicit45)
  const has45 = rawRpm === '45' || hasExplicit45
  const has78 = rawRpm === '78' || hasExplicit78

  if (has33 && has45) return { label: '33⅓ & 45 RPM', isHighlight: true }
  if (has45) return { label: '45 RPM', isHighlight: true }
  if (has78) return { label: '78 RPM', isHighlight: true }
  if (has33) return { label: '33⅓ RPM', isHighlight: false }
  return null
}

export type DemandTier = 'grail' | 'sought' | 'steady' | 'common'

export interface DemandInfo {
  tier: DemandTier
  label: 'Grail' | 'Sought' | 'Steady' | 'Common'
  ratio: number
  want: number
  have: number
  bg: string
  border: string
  color: string
}

export function getDemandInfo(want?: number, have?: number): DemandInfo | null {
  const w = want || 0
  const h = have || 0
  if (w === 0 && h === 0) return null
  const ratio = h > 0 ? w / h : 99
  if (ratio >= 2.0 && w >= 20) {
    return {
      tier: 'grail',
      label: 'Grail',
      ratio,
      want: w,
      have: h,
      bg: 'linear-gradient(135deg, rgba(250, 204, 21, 0.26), rgba(245, 158, 11, 0.16))',
      border: 'rgba(250, 204, 21, 0.72)',
      color: '#fef08a',
    }
  }
  if (ratio >= 1.0 && w >= 10) {
    return {
      tier: 'sought',
      label: 'Sought',
      ratio,
      want: w,
      have: h,
      bg: 'rgba(56, 189, 248, 0.18)',
      border: 'rgba(56, 189, 248, 0.52)',
      color: '#7dd3fc',
    }
  }
  if (ratio >= 0.5) {
    return {
      tier: 'steady',
      label: 'Steady',
      ratio,
      want: w,
      have: h,
      bg: 'rgba(16, 185, 129, 0.15)',
      border: 'rgba(52, 211, 153, 0.44)',
      color: '#6ee7b7',
    }
  }
  return {
    tier: 'common',
    label: 'Common',
    ratio,
    want: w,
    have: h,
    bg: 'rgba(148, 163, 184, 0.12)',
    border: 'rgba(148, 163, 184, 0.28)',
    color: '#cbd5e1',
  }
}
