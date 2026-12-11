import type {
  AdminOverview,
  CollectionItem,
  ItemPhoto,
  LookupResult,
  PortfolioStats,
  PublicCollectionItem,
  PublicForSaleItem,
  ReleaseDetail,
  User,
  UserPhoto,
  WantlistItem,
} from './types'

const TOKEN_KEY = 'vv_auth_token'

// When running inside Capacitor Android WebView, point to the live HTTPS backend.
// When running in browser / Vite dev, use relative /api paths.
export function getApiBase(): string {
  const envBase = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE
  if (envBase) return envBase.replace(/\/$/, '')
  if (
    typeof window !== 'undefined' &&
    (window.location.protocol === 'capacitor:' ||
      window.location.hostname === 'localhost' && window.location.port === '')
  ) {
    return ''
  }
  return ''
}

export function getPublicOrigin(): string {
  const base = getApiBase()
  if (base) return base
  if (typeof window !== 'undefined' && window.location.origin.startsWith('http')) {
    return window.location.origin
  }
  return ''
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}

export function setStoredToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token)
    else localStorage.removeItem(TOKEN_KEY)
  } catch {
    // ignore storage errors
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  }
  const tok = getStoredToken()
  if (tok) {
    headers['Authorization'] = `Bearer ${tok}`
  }

  const res = await fetch(`${getApiBase()}${path}`, {
    ...init,
    headers,
    credentials: 'include',
  })

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`)
  }
  return data as T
}

export const api = {
  // Auth
  async register(payload: { email: string; username: string; password: string; currency: string }) {
    const res = await request<{ token: string; user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    setStoredToken(res.token)
    return res
  },
  async login(payload: { email: string; password: string }) {
    const res = await request<{ token: string; user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    setStoredToken(res.token)
    return res
  },
  async logout() {
    try {
      await request('/api/auth/logout', { method: 'POST' })
    } finally {
      setStoredToken(null)
    }
  },
  me() {
    return request<{ user: User; discogs_oauth_configured: boolean }>('/api/auth/me')
  },
  updateProfile(payload: {
    username?: string
    currency?: string
    discogs_personal_token?: string
    custom_folders?: string[]
    default_folder?: string
    assign_unassigned_to_default?: boolean
  }) {
    return request<{ user: User }>('/api/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(payload),
    })
  },
  updateShareSettings(payload: { enabled?: boolean; for_sale_enabled?: boolean; regenerate?: boolean }) {
    return request<{ user: User }>('/api/auth/share', {
      method: 'PUT',
      body: JSON.stringify(payload),
    })
  },
  getPublicCollection(
    slug: string,
    params: { q?: string; media_type?: string; vinyl_format?: string; genre?: string; signed?: boolean; sort?: string }
  ) {
    const sp = new URLSearchParams()
    if (params.q) sp.set('q', params.q)
    if (params.media_type && params.media_type !== 'all') sp.set('media_type', params.media_type)
    if (params.vinyl_format && params.vinyl_format !== 'all') sp.set('vinyl_format', params.vinyl_format)
    if (params.genre && params.genre !== 'all') sp.set('genre', params.genre)
    if (params.signed) sp.set('signed', 'true')
    if (params.sort) sp.set('sort', params.sort)
    return request<{ owner_name: string; slug: string; count: number; items: PublicCollectionItem[] }>(
      `/api/public/${encodeURIComponent(slug)}?${sp.toString()}`
    )
  },
  changePassword(payload: { current_password: string; new_password: string }) {
    return request<{ ok: boolean }>('/api/auth/password', {
      method: 'PUT',
      body: JSON.stringify(payload),
    })
  },
  forgotPassword(email: string) {
    return request<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    })
  },
  resetPassword(token: string, new_password: string) {
    return request<{ ok: boolean }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, new_password }),
    })
  },
  resendVerification() {
    return request<{ ok: boolean }>('/api/auth/resend-verification', { method: 'POST' })
  },
  requestEmailChange(payload: { current_password: string; new_email: string }) {
    return request<{ ok: boolean; message: string }>('/api/auth/request-email-change', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  async deleteAccount(password: string) {
    const res = await request<{ deleted: boolean }>('/api/auth/account', {
      method: 'DELETE',
      body: JSON.stringify({ password }),
    })
    setStoredToken(null)
    return res
  },

  // Collection
  listCollection(params: { q?: string; media_type?: string; vinyl_format?: string; genre?: string; folder?: string; sort?: string; signed?: boolean }) {
    const sp = new URLSearchParams()
    if (params.q) sp.set('q', params.q)
    if (params.media_type && params.media_type !== 'all') sp.set('media_type', params.media_type)
    if (params.vinyl_format && params.vinyl_format !== 'all') sp.set('vinyl_format', params.vinyl_format)
    if (params.genre && params.genre !== 'all') sp.set('genre', params.genre)
    if (params.folder && params.folder !== 'all') sp.set('folder', params.folder)
    if (params.sort) sp.set('sort', params.sort)
    if (params.signed) sp.set('signed', 'true')
    return request<{ items: CollectionItem[]; count: number }>(`/api/collection?${sp.toString()}`)
  },
  createItem(item: Partial<CollectionItem>) {
    return request<CollectionItem>('/api/collection', {
      method: 'POST',
      body: JSON.stringify(item),
    })
  },
  updateItem(id: string, item: Partial<CollectionItem>) {
    return request<CollectionItem>(`/api/collection/${id}`, {
      method: 'PUT',
      body: JSON.stringify(item),
    })
  },
  deleteItem(id: string) {
    return request<{ deleted: boolean }>(`/api/collection/${id}`, {
      method: 'DELETE',
    })
  },
  listArtists() {
    return request<{ artists: Array<{ artist: string; artist_sort: string; count: number }> }>('/api/collection/artists')
  },
  setArtistSort(artist: string, artistSort: string) {
    return request<{ artist: string; artist_sort: string; updated: number }>('/api/collection/artist-sort', {
      method: 'PUT',
      body: JSON.stringify({ artist, artist_sort: artistSort }),
    })
  },
  listLocations() {
    return request<{
      locations: Array<{ path: string; depth: number; direct_count: number; total_count: number }>
    }>('/api/collection/locations')
  },
  addLocation(path: string) {
    return request<{ path: string; custom_locations: string[] }>('/api/collection/locations', {
      method: 'POST',
      body: JSON.stringify({ path }),
    })
  },
  renameLocation(from: string, to: string) {
    return request<{ updated: number; custom_locations?: string[] }>('/api/collection/locations/rename', {
      method: 'PUT',
      body: JSON.stringify({ from, to }),
    })
  },
  autoDetectSurnames() {
    return request<{ running: boolean; total: number; processed: number; detected: number; last_artist?: string }>(
      '/api/collection/auto-detect-surnames',
      { method: 'POST' }
    )
  },
  autoDetectSurnamesStatus() {
    return request<{ running: boolean; total: number; processed: number; detected: number; last_artist?: string }>(
      '/api/collection/auto-detect-surnames-status'
    )
  },
  refreshValue(id: string) {
    return request<CollectionItem>(`/api/collection/${id}/refresh-value`, {
      method: 'POST',
    })
  },
  relinkItem(id: string, discogsReleaseId: number) {
    return request<CollectionItem>(`/api/collection/${id}/relink`, {
      method: 'POST',
      body: JSON.stringify({ discogs_release_id: discogsReleaseId }),
    })
  },
  logSpin(id: string, side = '', undo = false) {
    return request<CollectionItem>(`/api/collection/${id}/spin`, {
      method: 'POST',
      body: JSON.stringify({ side, undo }),
    })
  },
  upsertDiscogsListing(
    id: string,
    payload: {
      price: number
      media_condition: string
      sleeve_condition: string
      comments: string
      allow_offers: boolean
      status: 'Draft' | 'For Sale'
      location: string
      add_to_for_sale_circle: boolean
    }
  ) {
    return request<CollectionItem>(`/api/collection/${id}/discogs-listing`, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  deleteDiscogsListing(id: string, removeCircle = false) {
    return request<CollectionItem>(
      `/api/collection/${id}/discogs-listing${removeCircle ? '?remove_circle=1' : ''}`,
      { method: 'DELETE' }
    )
  },
  listPhotos(itemId: string) {
    return request<{ photos: ItemPhoto[] }>(`/api/collection/${itemId}/photos`)
  },
  listAllPhotos() {
    return request<{ photos: UserPhoto[] }>('/api/photos')
  },
  async uploadPhoto(itemId: string, blob: Blob, caption: string, isSignature = false): Promise<ItemPhoto> {
    const fd = new FormData()
    fd.append('photo', blob, 'photo.jpg')
    if (caption.trim()) fd.append('caption', caption.trim())
    if (isSignature) fd.append('is_signature', 'true')
    const headers: Record<string, string> = {}
    const tok = getStoredToken()
    if (tok) headers['Authorization'] = `Bearer ${tok}`
    const res = await fetch(`${getApiBase()}/api/collection/${itemId}/photos`, {
      method: 'POST',
      headers,
      body: fd,
      credentials: 'include',
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`)
    return data as ItemPhoto
  },
  updatePhoto(photoId: string, patch: { caption?: string; is_signature?: boolean }) {
    return request<ItemPhoto>(`/api/photos/${photoId}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    })
  },
  deletePhoto(photoId: string) {
    return request<{ deleted: boolean }>(`/api/photos/${photoId}`, { method: 'DELETE' })
  },
  photoSrc(url: string): string {
    const base = getApiBase()
    const tok = getStoredToken()
    if (tok && base) {
      return `${base}${url}?token=${encodeURIComponent(tok)}`
    }
    return `${base}${url}`
  },
  proxyImageSrc(externalUrl: string): string {
    const base = getApiBase()
    const tok = getStoredToken()
    const q = `url=${encodeURIComponent(externalUrl)}${tok ? `&token=${encodeURIComponent(tok)}` : ''}`
    return `${base}/api/image-proxy?${q}`
  },
  stats() {
    return request<PortfolioStats>('/api/stats')
  },
  // Wantlist
  listWantlist() {
    return request<{ items: WantlistItem[]; count: number }>('/api/wantlist')
  },
  createWantlistItem(item: Partial<WantlistItem>) {
    return request<WantlistItem>('/api/wantlist', {
      method: 'POST',
      body: JSON.stringify(item),
    })
  },
  updateWantlistItem(id: string, patch: Partial<WantlistItem>) {
    return request<WantlistItem>(`/api/wantlist/${id}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    })
  },
  deleteWantlistItem(id: string) {
    return request<{ deleted: boolean }>(`/api/wantlist/${id}`, { method: 'DELETE' })
  },
  refreshWantlistValue(id: string) {
    return request<WantlistItem>(`/api/wantlist/${id}/refresh-value`, { method: 'POST' })
  },
  moveWantToVault(
    id: string,
    payload: {
      purchase_price?: number
      media_condition?: string
      sleeve_condition?: string
      purchase_source?: string
      folders?: string[]
    }
  ) {
    return request<CollectionItem>(`/api/wantlist/${id}/move-to-vault`, {
      method: 'POST',
      body: JSON.stringify(payload),
    })
  },
  importDiscogsWantlist() {
    return request<{ imported: number; skipped: number }>('/api/discogs/import-wantlist', { method: 'POST' })
  },
  async exportCollection(format: 'csv' | 'json') {
    const headers: Record<string, string> = {}
    const tok = getStoredToken()
    if (tok) headers['Authorization'] = `Bearer ${tok}`
    const res = await fetch(`${getApiBase()}/api/collection/export?format=${format}`, {
      headers,
      credentials: 'include',
    })
    if (!res.ok) throw new Error(`Export failed (${res.status})`)
    const blob = await res.blob()
    const date = new Date().toISOString().slice(0, 10)
    const filename = format === 'json' ? `vinylvault-backup-${date}.json` : `vinylvault-insurance-${date}.csv`
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  },

  // Discogs & Lookup
  discogsConnect() {
    return request<{ authorize_url: string }>('/api/discogs/connect')
  },
  discogsDisconnect() {
    return request<{ user: User }>('/api/discogs/disconnect', { method: 'POST' })
  },
  discogsImport() {
    return request<{ imported: number; skipped: number; total: number }>('/api/discogs/import', {
      method: 'POST',
    })
  },
  discogsPushPreview() {
    return request<{
      already_on_discogs: number
      skipped_no_id: number
      candidates: Array<{
        release_id: number
        artist: string
        title: string
        year?: number
        format_details: string
        other_pressing_on_discogs: boolean
      }>
    }>('/api/discogs/push-preview')
  },
  discogsPush(releaseIds?: number[]) {
    return request<{
      running: boolean
      total: number
      processed: number
      pushed: number
      already_on_discogs: number
      skipped_no_id: number
      failed: number
      last_item?: string
    }>('/api/discogs/push', {
      method: 'POST',
      body: JSON.stringify(releaseIds ? { release_ids: releaseIds } : {}),
    })
  },
  discogsPushStatus() {
    return request<{
      running: boolean
      total: number
      processed: number
      pushed: number
      already_on_discogs: number
      skipped_no_id: number
      failed: number
      last_item?: string
    }>('/api/discogs/push-status')
  },
  discogsSyncConditions() {
    return request<{
      running: boolean
      total: number
      processed: number
      updated: number
      pulled: number
      failed: number
      last_item?: string
    }>('/api/discogs/sync-conditions', { method: 'POST' })
  },
  discogsSyncConditionsStatus() {
    return request<{
      running: boolean
      total: number
      processed: number
      updated: number
      pulled: number
      failed: number
      last_item?: string
    }>('/api/discogs/sync-conditions-status')
  },
  discogsAudit() {
    return request<{
      discogs_total: number
      local_total: number
      only_on_discogs: Array<{
        release_id: number
        artist: string
        title: string
        year: number
        discogs_count: number
        local_count: number
        url: string
      }>
      only_in_vault: Array<{
        release_id: number
        artist: string
        title: string
        year: number
        discogs_count: number
        local_count: number
        url: string
      }>
      count_mismatches: Array<{
        release_id: number
        artist: string
        title: string
        year: number
        discogs_count: number
        local_count: number
        url: string
      }>
    }>('/api/discogs/audit')
  },
  discogsRefreshAll() {
    return request<{
      running: boolean
      total: number
      processed: number
      updated: number
      failed: number
      last_item?: string
    }>('/api/discogs/refresh-all', { method: 'POST' })
  },
  discogsRefreshStatus() {
    return request<{
      running: boolean
      total: number
      processed: number
      updated: number
      failed: number
      last_item?: string
    }>('/api/discogs/refresh-status')
  },
  lookupSearch(params: { barcode?: string; catno?: string; q?: string; media_type?: string }) {
    const sp = new URLSearchParams()
    if (params.barcode) sp.set('barcode', params.barcode)
    if (params.catno) sp.set('catno', params.catno)
    if (params.q) sp.set('q', params.q)
    if (params.media_type && params.media_type !== 'all') sp.set('media_type', params.media_type)
    return request<{ source: string; discogs_hint?: boolean; results: LookupResult[] }>(
      `/api/lookup/search?${sp.toString()}`
    )
  },
  lookupDiscogsRelease(releaseId: number) {
    return request<ReleaseDetail>(`/api/lookup/discogs/${releaseId}`)
  },
  lookupMusicBrainzRelease(mbid: string) {
    return request<ReleaseDetail>(`/api/lookup/musicbrainz/${encodeURIComponent(mbid)}`)
  },

  publicForSale(slug: string) {
    return request<{
      owner_name: string
      slug: string
      currency: string
      collection_enabled?: boolean
      count: number
      items: PublicForSaleItem[]
    }>(`/api/public/${encodeURIComponent(slug)}/for-sale`)
  },

  // Admin
  adminListUsers() {
    return request<AdminOverview>('/api/admin/users')
  },
  adminResetPassword(userId: string, newPassword: string) {
    return request<{ ok: boolean }>(`/api/admin/users/${userId}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ new_password: newPassword }),
    })
  },
  adminDisconnectDiscogs(userId: string) {
    return request<{ ok: boolean }>(`/api/admin/users/${userId}/disconnect-discogs`, {
      method: 'POST',
    })
  },
  adminSetRole(userId: string, isAdmin: boolean) {
    return request<{ ok: boolean; is_admin: boolean }>(`/api/admin/users/${userId}/role`, {
      method: 'PUT',
      body: JSON.stringify({ is_admin: isAdmin }),
    })
  },
  adminDeleteUser(userId: string) {
    return request<{ deleted: boolean }>(`/api/admin/users/${userId}`, {
      method: 'DELETE',
    })
  },
}
