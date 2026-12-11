import { FormEvent, useEffect, useRef, useState } from 'react'
import QRCode from 'qrcode'
import { ArrowUpDown, Copy, Download, ExternalLink, GripVertical, Image, KeyRound, Link2, LogOut, Plus, QrCode, RefreshCw, Star, Tag, Trash2, Unlink, Upload, X } from 'lucide-react'
import { api, getPublicOrigin } from '../api'
import type { Currency, User, UserPhoto } from '../types'
import type { RefreshStatus } from './PortfolioView'
import { PhotoManagerModal } from './PhotoManagerModal'

interface Props {
  user: User
  discogsOAuthConfigured: boolean
  refreshStatus: RefreshStatus | null
  onRefreshAll: () => void
  onUserUpdated: (user: User) => void
  onLoggedOut: () => void
  onCollectionImported: () => void
  onOpenRecordById?: (itemId: string) => void
  notify: (msg: string) => void
}

export function SettingsView({
  user,
  discogsOAuthConfigured,
  refreshStatus,
  onRefreshAll,
  onUserUpdated,
  onLoggedOut,
  onCollectionImported,
  onOpenRecordById,
  notify,
}: Props) {
  const [username, setUsername] = useState(user.username)
  const [currency, setCurrency] = useState<Currency>(user.currency)
  const [personalToken, setPersonalToken] = useState('')
  const [savingProfile, setSavingProfile] = useState(false)
  const [newFolderInput, setNewFolderInput] = useState('')
  const [savingFolders, setSavingFolders] = useState(false)
  const [artistsOpen, setArtistsOpen] = useState(false)
  const [artistsList, setArtistsList] = useState<Array<{ artist: string; artist_sort: string; count: number }>>([])
  const [artistFilter, setArtistFilter] = useState('')
  const [allPhotos, setAllPhotos] = useState<UserPhoto[]>([])
  const [photoManagerOpen, setPhotoManagerOpen] = useState(false)

  useEffect(() => {
    api
      .listAllPhotos()
      .then((res) => setAllPhotos(res.photos || []))
      .catch(() => {})
  }, [])
  const [surnameJob, setSurnameJob] = useState<{
    running: boolean
    total: number
    processed: number
    detected: number
    last_artist?: string
  } | null>(null)

  const [curPw, setCurPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [savingPw, setSavingPw] = useState(false)

  const [emailChangePw, setEmailChangePw] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [savingEmail, setSavingEmail] = useState(false)
  const [resendingVerify, setResendingVerify] = useState(false)

  const [deletePw, setDeletePw] = useState('')
  const [showDelete, setShowDelete] = useState(false)
  const [busyDiscogs, setBusyDiscogs] = useState(false)
  const [pushStatus, setPushStatus] = useState<{
    running: boolean
    total: number
    processed: number
    pushed: number
    already_on_discogs: number
    skipped_no_id: number
    failed: number
    last_item?: string
  } | null>(null)
  const [pushPreview, setPushPreview] = useState<{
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
  } | null>(null)
  const [selectedPushIds, setSelectedPushIds] = useState<number[]>([])
  const [condSyncStatus, setCondSyncStatus] = useState<{
    running: boolean
    total: number
    processed: number
    updated: number
    pulled: number
    failed: number
    last_item?: string
  } | null>(null)
  const [auditResult, setAuditResult] = useState<{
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
  } | null>(null)
  const [busyShare, setBusyShare] = useState(false)
  const [qrDataUrl, setQrDataUrl] = useState<string>('')
  const [locations, setLocations] = useState<Array<{ path: string; depth: number; direct_count: number; total_count: number }>>([])
  const [newLocInput, setNewLocInput] = useState('')
  const newLocInputRef = useRef<HTMLInputElement | null>(null)
  const [renamingLoc, setRenamingLoc] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [movingLoc, setMovingLoc] = useState<string | null>(null)
  const [moveTarget, setMoveTarget] = useState<string>('__root__')
  const [draggingLoc, setDraggingLoc] = useState<string | null>(null)
  const [dragOverLoc, setDragOverLoc] = useState<string | null>(null)
  const [busyLoc, setBusyLoc] = useState(false)

  function splitLocPath(path: string): { parent: string; leaf: string } {
    const segs = path.split(' / ').filter(Boolean)
    if (segs.length <= 1) return { parent: '', leaf: path }
    return { parent: segs.slice(0, -1).join(' / '), leaf: segs[segs.length - 1] }
  }

  function canMoveUnder(sourcePath: string, targetParent: string): boolean {
    const srcLower = sourcePath.toLowerCase()
    const { parent } = splitLocPath(sourcePath)
    if (targetParent === '__root__') return parent !== ''
    const tgtLower = targetParent.toLowerCase()
    if (tgtLower === srcLower) return false
    if (tgtLower.startsWith(srcLower + ' / ')) return false
    if (tgtLower === parent.toLowerCase()) return false
    return true
  }

  function moveLocationTo(sourcePath: string, targetParent: string) {
    if (!canMoveUnder(sourcePath, targetParent)) return
    const { leaf } = splitLocPath(sourcePath)
    const dest = targetParent === '__root__' ? leaf : `${targetParent} / ${leaf}`
    handleRenameLocation(sourcePath, dest, 'Moved')
  }

  const loadLocations = () => {
    api
      .listLocations()
      .then((res) => setLocations(res.locations || []))
      .catch(() => {})
  }

  useEffect(() => {
    loadLocations()
  }, [])

  async function handleAddLocation(e: FormEvent) {
    e.preventDefault()
    const trimmed = newLocInput.trim()
    if (!trimmed) return
    setBusyLoc(true)
    try {
      const res = await api.addLocation(trimmed)
      setNewLocInput('')
      onUserUpdated({ ...user, custom_locations: res.custom_locations })
      loadLocations()
      notify(`Added location "${res.path}"`)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not add location')
    } finally {
      setBusyLoc(false)
    }
  }

  async function handleRenameLocation(fromPath: string, toPath: string, verb: 'Renamed' | 'Moved' = 'Renamed') {
    setBusyLoc(true)
    try {
      const res = await api.renameLocation(fromPath, toPath)
      setRenamingLoc(null)
      setRenameDraft('')
      setMovingLoc(null)
      setDraggingLoc(null)
      setDragOverLoc(null)
      if (res.custom_locations) {
        onUserUpdated({ ...user, custom_locations: res.custom_locations })
      }
      loadLocations()
      onCollectionImported()
      notify(
        toPath.trim()
          ? `${verb} "${fromPath}" → "${toPath.trim()}" (${res.updated} record${res.updated === 1 ? '' : 's'} updated)`
          : res.updated > 0
            ? `Cleared location "${fromPath}" from ${res.updated} record${res.updated === 1 ? '' : 's'}`
            : `Removed location "${fromPath}"`
      )
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update location')
    } finally {
      setBusyLoc(false)
    }
  }

  const shareUrl =
    user.public_share_slug
      ? `${getPublicOrigin()}/share/${user.public_share_slug}`
      : ''

  useEffect(() => {
    if (!user.public_share_enabled || !shareUrl) {
      setQrDataUrl('')
      return
    }
    QRCode.toDataURL(shareUrl, {
      width: 512,
      margin: 2,
      color: { dark: '#0c0d10', light: '#ffffff' },
    })
      .then(setQrDataUrl)
      .catch(() => {})
  }, [user.public_share_enabled, shareUrl])

  async function togglePublicShare(enabled: boolean) {
    setBusyShare(true)
    try {
      const res = await api.updateShareSettings({ enabled })
      onUserUpdated(res.user)
      notify(enabled ? 'Public collection share link enabled!' : 'Public collection sharing disabled')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update share settings')
    } finally {
      setBusyShare(false)
    }
  }

  async function togglePublicForSale(forSaleEnabled: boolean) {
    setBusyShare(true)
    try {
      const res = await api.updateShareSettings({ for_sale_enabled: forSaleEnabled })
      onUserUpdated(res.user)
      notify(forSaleEnabled ? 'For Sale showcase enabled!' : 'For Sale showcase disabled')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update For Sale settings')
    } finally {
      setBusyShare(false)
    }
  }

  async function saveProfile(e: FormEvent) {
    e.preventDefault()
    setSavingProfile(true)
    try {
      const res = await api.updateProfile({ username, currency })
      onUserUpdated(res.user)
      notify('Profile updated')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Update failed')
    } finally {
      setSavingProfile(false)
    }
  }

  async function saveFolders(nextFolders: string[], nextDefault: string, assignUnassigned = false) {
    setSavingFolders(true)
    try {
      const res = await api.updateProfile({
        custom_folders: nextFolders,
        default_folder: nextDefault,
        assign_unassigned_to_default: assignUnassigned,
      })
      onUserUpdated(res.user)
      if (assignUnassigned) {
        onCollectionImported()
        notify(`Assigned all untagged items to "${nextDefault}"`)
      } else {
        notify('Circles saved')
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save circles')
    } finally {
      setSavingFolders(false)
    }
  }

  async function loadArtistsList() {
    try {
      const res = await api.listArtists()
      setArtistsList(res.artists || [])
    } catch {
      // ignore
    }
  }

  async function toggleArtistSurname(artist: string, currentSort: string) {
    const parts = artist.trim().split(/\s+/)
    const suggested = parts.length >= 2 ? `${parts[parts.length - 1]}, ${parts.slice(0, -1).join(' ')}` : ''
    const nextSort = currentSort ? '' : suggested
    try {
      await api.setArtistSort(artist, nextSort)
      setArtistsList((prev) => prev.map((a) => (a.artist === artist ? { ...a, artist_sort: nextSort } : a)))
      onCollectionImported()
      notify(nextSort ? `${artist} → sorted as "${nextSort}"` : `${artist} → sorted as "${artist}"`)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update sort order')
    }
  }

  async function runAutoDetectSurnames() {
    try {
      const st = await api.autoDetectSurnames()
      setSurnameJob(st)
      if (st.running) {
        notify(`Checking ${st.total} multi-word artists on Discogs…`)
      } else {
        notify('All candidate artists are already checked!')
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Auto-detect failed')
    }
  }

  useEffect(() => {
    if (!surnameJob?.running) return
    const timer = window.setInterval(async () => {
      try {
        const st = await api.autoDetectSurnamesStatus()
        setSurnameJob(st)
        if (!st.running) {
          onCollectionImported()
          if (artistsOpen) loadArtistsList()
          notify(`Detected ${st.detected} solo artists — now sorted by surname!`)
        }
      } catch {
        // ignore transient poll error
      }
    }, 1500)
    return () => window.clearInterval(timer)
  }, [surnameJob?.running, artistsOpen, notify, onCollectionImported])

  function handleAddFolder(e: FormEvent) {
    e.preventDefault()
    const name = newFolderInput.trim()
    if (!name) return
    const current = user.custom_folders || []
    if (current.some((f) => f.toLowerCase() === name.toLowerCase())) {
      setNewFolderInput('')
      return
    }
    const next = [...current, name]
    const nextDef = user.default_folder || (next.length === 1 ? name : '')
    setNewFolderInput('')
    saveFolders(next, nextDef)
  }

  async function savePersonalToken(e: FormEvent) {
    e.preventDefault()
    if (!personalToken.trim()) return
    setBusyDiscogs(true)
    try {
      const res = await api.updateProfile({ discogs_personal_token: personalToken.trim() })
      onUserUpdated(res.user)
      setPersonalToken('')
      notify(`Connected Discogs as ${res.user.discogs_username || 'verified account'}`)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Invalid Discogs token')
    } finally {
      setBusyDiscogs(false)
    }
  }

  async function connectOAuth() {
    setBusyDiscogs(true)
    try {
      const res = await api.discogsConnect()
      window.location.href = res.authorize_url
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Discogs OAuth unavailable')
      setBusyDiscogs(false)
    }
  }

  async function disconnectDiscogs() {
    setBusyDiscogs(true)
    try {
      const res = await api.discogsDisconnect()
      onUserUpdated(res.user)
      notify('Discogs disconnected')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Disconnect failed')
    } finally {
      setBusyDiscogs(false)
    }
  }

  async function importDiscogs() {
    setBusyDiscogs(true)
    try {
      const res = await api.discogsImport()
      onCollectionImported()
      notify(`Imported ${res.imported} new records (${res.skipped} already in vault)`)
      api.discogsAudit().then(setAuditResult).catch(() => {})
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Import failed')
    } finally {
      setBusyDiscogs(false)
    }
  }

  async function openPushPreview() {
    setBusyDiscogs(true)
    try {
      const prev = await api.discogsPushPreview()
      if (!prev.candidates || prev.candidates.length === 0) {
        notify(
          `All caught up! ${prev.already_on_discogs} records already on Discogs${prev.skipped_no_id ? ` (${prev.skipped_no_id} manual items skipped)` : ''}.`
        )
        setPushPreview(null)
        return
      }
      setPushPreview(prev)
      // Pre-select only clean new records; leave "other pressing already on Discogs" unchecked for safety
      setSelectedPushIds(
        prev.candidates.filter((c) => !c.other_pressing_on_discogs).map((c) => c.release_id)
      )
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not check Discogs collection')
    } finally {
      setBusyDiscogs(false)
    }
  }

  async function runDiscogsAudit() {
    setBusyDiscogs(true)
    try {
      const res = await api.discogsAudit()
      setAuditResult(res)
      const diffs = res.only_on_discogs.length + res.only_in_vault.length + res.count_mismatches.length
      notify(
        diffs === 0
          ? `100% in sync! ${res.discogs_total} on Discogs, ${res.local_total} in VinylVault.`
          : `Found ${diffs} sync discrepancy(s) between VinylVault and Discogs.`
      )
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Sync check failed')
    } finally {
      setBusyDiscogs(false)
    }
  }

  async function runSyncConditions() {
    setBusyDiscogs(true)
    try {
      const st = await api.discogsSyncConditions()
      setCondSyncStatus(st)
      if (st.pulled > 0) {
        onCollectionImported()
      }
      if (st.running) {
        notify(
          `Syncing conditions: pushing ${st.total} to Discogs${st.pulled ? ` (${st.pulled} pulled to VinylVault)` : ''}…`
        )
      } else if (st.pulled > 0) {
        notify(`Pulled conditions & notes from Discogs for ${st.pulled} records!`)
      } else {
        notify('All conditions & notes are already synced both ways!')
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Condition sync failed')
    } finally {
      setBusyDiscogs(false)
    }
  }

  useEffect(() => {
    if (!condSyncStatus?.running) return
    const timer = window.setInterval(async () => {
      try {
        const st = await api.discogsSyncConditionsStatus()
        setCondSyncStatus(st)
        if (!st.running) {
          if (st.pulled > 0) onCollectionImported()
          notify(
            `Condition sync done: ${st.updated} pushed to Discogs${st.pulled ? `, ${st.pulled} pulled to VinylVault` : ''}${st.failed ? ` (${st.failed} failed)` : ''}.`
          )
        }
      } catch {
        // ignore transient poll error
      }
    }, 1500)
    return () => window.clearInterval(timer)
  }, [condSyncStatus?.running, notify, onCollectionImported])

  async function confirmPushToDiscogs() {
    if (selectedPushIds.length === 0) return
    setBusyDiscogs(true)
    try {
      const st = await api.discogsPush(selectedPushIds)
      setPushPreview(null)
      setPushStatus(st)
      if (st.running) {
        notify(`Pushing ${st.total} selected records to Discogs…`)
      } else {
        notify('Nothing new to push to Discogs.')
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Push to Discogs failed')
    } finally {
      setBusyDiscogs(false)
    }
  }

  useEffect(() => {
    if (!pushStatus?.running) return
    const timer = window.setInterval(async () => {
      try {
        const st = await api.discogsPushStatus()
        setPushStatus(st)
        if (!st.running) {
          notify(
            `Pushed ${st.pushed} new records to Discogs (${st.already_on_discogs} already there${st.skipped_no_id ? `, ${st.skipped_no_id} manual skipped` : ''})`
          )
          api.discogsAudit().then(setAuditResult).catch(() => {})
        }
      } catch {
        // ignore transient poll error
      }
    }, 1500)
    return () => window.clearInterval(timer)
  }, [pushStatus?.running, notify])

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault()
    if (newPw !== confirmPw) {
      notify('New passwords do not match')
      return
    }
    setSavingPw(true)
    try {
      await api.changePassword({ current_password: curPw, new_password: newPw })
      setCurPw('')
      setNewPw('')
      setConfirmPw('')
      notify('Password updated')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Password change failed')
    } finally {
      setSavingPw(false)
    }
  }

  async function handleRequestEmailChange(e: FormEvent) {
    e.preventDefault()
    setSavingEmail(true)
    try {
      const res = await api.requestEmailChange({
        current_password: emailChangePw,
        new_email: newEmail.trim(),
      })
      setEmailChangePw('')
      setNewEmail('')
      notify(res.message || 'Confirmation link sent to your new email')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Email change request failed')
    } finally {
      setSavingEmail(false)
    }
  }

  async function handleResendVerify() {
    setResendingVerify(true)
    try {
      await api.resendVerification()
      notify('Verification email sent — check your inbox')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not send verification email')
    } finally {
      setResendingVerify(false)
    }
  }

  async function handleDeleteAccount(e: FormEvent) {
    e.preventDefault()
    try {
      await api.deleteAccount(deletePw)
      onLoggedOut()
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Account deletion failed')
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, maxWidth: 680 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ fontSize: '1.35rem', fontWeight: 700 }}>Account &amp; Discogs</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.86rem' }}>{user.email}</p>
            {user.email_verified ? (
              <span className="pl-badge pl-pos" style={{ fontSize: '0.7rem' }}>Verified</span>
            ) : (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                disabled={resendingVerify}
                onClick={handleResendVerify}
              >
                {resendingVerify ? 'Sending…' : 'Verify Email'}
              </button>
            )}
          </div>
        </div>
        <button
          className="btn btn-secondary btn-sm"
          onClick={async () => {
            await api.logout()
            onLoggedOut()
          }}
        >
          <LogOut size={16} /> Sign Out
        </button>
      </div>

      {/* Discogs Connection */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <div>
            <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>Discogs Account</h3>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
              {user.discogs_connected
                ? `Connected as @${user.discogs_username || 'Discogs user'} — live valuation & barcode/matrix lookup active.`
                : 'Connect Discogs for exact pressing lookups, high-res cover art, condition-based pricing & collection import.'}
            </p>
          </div>
          {user.discogs_connected && (
            <span className="pl-badge pl-pos">Connected</span>
          )}
        </div>

        {user.discogs_connected ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button className="btn btn-primary btn-sm" disabled={busyDiscogs || Boolean(pushStatus?.running)} onClick={importDiscogs}>
                <Download size={15} /> {busyDiscogs ? 'Working…' : 'Import from Discogs'}
              </button>
              <button className="btn btn-secondary btn-sm" disabled={busyDiscogs || Boolean(pushStatus?.running)} onClick={openPushPreview}>
                <Upload size={15} />
                {pushStatus?.running
                  ? `Pushing ${pushStatus.processed}/${pushStatus.total}…`
                  : 'Push New to Discogs'}
              </button>
              <button
                className="btn btn-secondary btn-sm"
                disabled={busyDiscogs || Boolean(refreshStatus?.running)}
                onClick={onRefreshAll}
              >
                <RefreshCw size={15} />
                {refreshStatus?.running
                  ? `Syncing ${refreshStatus.processed}/${refreshStatus.total}…`
                  : 'Sync Prices & Tracklists'}
              </button>
              <button className="btn btn-secondary btn-sm" disabled={busyDiscogs} onClick={runDiscogsAudit}>
                Sync Check
              </button>
              <button
                className="btn btn-secondary btn-sm"
                disabled={busyDiscogs || Boolean(condSyncStatus?.running)}
                onClick={runSyncConditions}
                title="2-way sync of blank Media/Sleeve conditions & notes between VinylVault and Discogs"
              >
                {condSyncStatus?.running
                  ? `Conditions ${condSyncStatus.processed}/${condSyncStatus.total}…`
                  : 'Sync Conditions'}
              </button>
              <button className="btn btn-secondary btn-sm" disabled={busyDiscogs} onClick={disconnectDiscogs}>
                <Unlink size={15} /> Disconnect
              </button>
            </div>
            {auditResult && (() => {
              const totalDiffs =
                auditResult.only_on_discogs.length +
                auditResult.only_in_vault.length +
                auditResult.count_mismatches.length
              return (
                <div
                  style={{
                    background: 'var(--bg-input)',
                    border: `1px solid ${totalDiffs > 0 ? 'rgba(245,158,11,0.5)' : 'rgba(16,185,129,0.45)'}`,
                    borderRadius: 12,
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.84rem' }}>
                    <strong>
                      Sync Check: {auditResult.local_total} in VinylVault · {auditResult.discogs_total} on Discogs
                    </strong>
                    <button type="button" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }} onClick={() => setAuditResult(null)}>
                      Close
                    </button>
                  </div>

                  {totalDiffs === 0 ? (
                    <div style={{ fontSize: '0.84rem', color: 'var(--green)' }}>
                      100% in sync — no discrepancies between VinylVault and Discogs!
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 280, overflowY: 'auto' }}>
                      {auditResult.count_mismatches.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: '#fca5a5' }}>
                            Copy Count Mismatches ({auditResult.count_mismatches.length})
                          </div>
                          {auditResult.count_mismatches.map((d) => (
                            <div key={`cm-${d.release_id}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: '0.82rem' }}>
                              <span>
                                {d.artist} — {d.title} ({d.local_count} local vs {d.discogs_count} Discogs)
                              </span>
                              <a href={d.url} target="_blank" rel="noreferrer" style={{ flexShrink: 0 }}>
                                Discogs <ExternalLink size={11} style={{ verticalAlign: 'middle' }} />
                              </a>
                            </div>
                          ))}
                        </div>
                      )}

                      {auditResult.only_on_discogs.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--accent)' }}>
                            Only on Discogs — not in VinylVault ({auditResult.only_on_discogs.length})
                          </div>
                          {auditResult.only_on_discogs.map((d) => (
                            <div key={`od-${d.release_id}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: '0.82rem' }}>
                              <span>
                                {d.artist} — {d.title} {d.year ? `(${d.year})` : ''}
                              </span>
                              <a href={d.url} target="_blank" rel="noreferrer" style={{ flexShrink: 0 }}>
                                Discogs <ExternalLink size={11} style={{ verticalAlign: 'middle' }} />
                              </a>
                            </div>
                          ))}
                        </div>
                      )}

                      {auditResult.only_in_vault.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                          <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                            Only in VinylVault — not on Discogs ({auditResult.only_in_vault.length})
                          </div>
                          {auditResult.only_in_vault.map((d) => (
                            <div key={`ov-${d.release_id}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: '0.82rem' }}>
                              <span>
                                {d.artist} — {d.title} {d.year ? `(${d.year})` : ''}
                              </span>
                              <a href={d.url} target="_blank" rel="noreferrer" style={{ flexShrink: 0 }}>
                                Discogs <ExternalLink size={11} style={{ verticalAlign: 'middle' }} />
                              </a>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            })()}
            {pushPreview && (
              <div
                style={{
                  background: 'var(--bg-input)',
                  border: '1px solid var(--accent)',
                  borderRadius: 12,
                  padding: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                  <strong style={{ fontSize: '0.9rem' }}>
                    Review {pushPreview.candidates.length} records not on Discogs
                  </strong>
                  <span style={{ fontSize: '0.76rem', color: 'var(--text-dim)' }}>
                    {pushPreview.already_on_discogs} already on Discogs
                  </span>
                </div>
                <div style={{ maxHeight: 240, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {pushPreview.candidates.map((c) => {
                    const checked = selectedPushIds.includes(c.release_id)
                    return (
                      <label
                        key={c.release_id}
                        className="checkbox-row"
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border)',
                          borderRadius: 8,
                          padding: '8px 10px',
                          alignItems: 'flex-start',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedPushIds((prev) => [...prev, c.release_id])
                            } else {
                              setSelectedPushIds((prev) => prev.filter((id) => id !== c.release_id))
                            }
                          }}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontSize: '0.86rem', fontWeight: 600 }}>
                            {c.artist} — {c.title} {c.year ? `(${c.year})` : ''}
                          </div>
                          {c.other_pressing_on_discogs && (
                            <span className="signed-pill" style={{ fontSize: '0.68rem', marginTop: 3 }}>
                              Other pressing already on Discogs (unchecked)
                            </span>
                          )}
                        </div>
                      </label>
                    )
                  })}
                </div>
                <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPushPreview(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={busyDiscogs || selectedPushIds.length === 0}
                    onClick={confirmPushToDiscogs}
                  >
                    <Upload size={14} /> Push Selected ({selectedPushIds.length})
                  </button>
                </div>
              </div>
            )}
            {pushStatus?.running && (
              <div style={{ background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 10, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.82rem' }}>
                  <span>Pushing new records to Discogs… ({pushStatus.processed}/{pushStatus.total})</span>
                  <span style={{ color: 'var(--accent)', fontWeight: 600 }}>{pushStatus.pushed} added</span>
                </div>
                <div style={{ height: 5, background: 'var(--bg-card)', borderRadius: 999, overflow: 'hidden' }}>
                  <div
                    style={{
                      height: '100%',
                      width: `${pushStatus.total > 0 ? Math.round((pushStatus.processed / pushStatus.total) * 100) : 0}%`,
                      background: 'linear-gradient(90deg, #f59e0b, #ea580c)',
                      transition: 'width 0.3s ease',
                    }}
                  />
                </div>
                {pushStatus.last_item && (
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-dim)' }}>Latest: {pushStatus.last_item}</div>
                )}
              </div>
            )}
            <div
              style={{
                background: 'var(--bg-input)',
                border: '1px solid var(--border)',
                borderRadius: 10,
                padding: '10px 12px',
                fontSize: '0.8rem',
                color: 'var(--text-muted)',
                lineHeight: 1.5,
              }}
            >
              <strong style={{ color: 'var(--text)' }}>Want full condition-based pricing for all grades?</strong>{' '}
              Discogs only unlocks per-condition price suggestions for accounts with{' '}
              <a href="https://www.discogs.com/settings/seller" target="_blank" rel="noreferrer">
                Discogs Seller Settings <ExternalLink size={11} style={{ verticalAlign: 'middle' }} />
              </a>{' '}
              completed (you don&apos;t need to list anything for sale). Without it, VinylVault uses Discogs&apos;s lowest live marketplace listing price.
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {discogsOAuthConfigured ? (
              <>
                <button className="btn btn-primary" disabled={busyDiscogs} onClick={connectOAuth}>
                  <Link2 size={16} /> Connect with Discogs
                </button>
                <div
                  style={{
                    background: 'var(--bg-input)',
                    border: '1px solid var(--border)',
                    borderRadius: 10,
                    padding: '10px 12px',
                    fontSize: '0.8rem',
                    color: 'var(--text-muted)',
                    lineHeight: 1.5,
                  }}
                >
                  <strong style={{ color: 'var(--text)' }}>Tip for full condition-based pricing:</strong> Connecting your Discogs account enables collection import and live lowest marketplace prices. To also unlock Discogs&apos;s{' '}
                  <strong>Low / Median (VG+) / High (Mint)</strong> price scale, complete your{' '}
                  <a href="https://www.discogs.com/settings/seller" target="_blank" rel="noreferrer">
                    Discogs Seller Settings <ExternalLink size={11} style={{ verticalAlign: 'middle' }} />
                  </a>{' '}
                  (you don&apos;t have to sell anything).
                </div>
              </>
            ) : (
              <form onSubmit={savePersonalToken} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div className="field">
                  <label>
                    Discogs Personal Access Token{' '}
                    <a
                      href="https://www.discogs.com/settings/developers"
                      target="_blank"
                      rel="noreferrer"
                      style={{ textTransform: 'none', fontWeight: 500, marginLeft: 6 }}
                    >
                      Get token <ExternalLink size={12} style={{ verticalAlign: 'middle' }} />
                    </a>
                  </label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      className="input"
                      type="password"
                      placeholder="Paste your Discogs personal access token"
                      value={personalToken}
                      onChange={(e) => setPersonalToken(e.target.value)}
                    />
                    <button className="btn btn-secondary" type="submit" disabled={busyDiscogs || !personalToken.trim()}>
                      <KeyRound size={15} /> Connect
                    </button>
                  </div>
                </div>
              </form>
            )}
          </div>
        )}
      </div>

      {/* Custom Categories / Circles */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div>
          <h3 style={{ fontSize: '1rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Tag size={18} color="#14b8a6" /> Circles
          </h3>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: 2 }}>
            Group items by owner, shelf, or mood (e.g. <strong>Lounge</strong>, <strong>Favourites</strong>, <strong>For Sale</strong>). Items can belong to one or multiple circles.
          </p>
        </div>

        <form onSubmit={handleAddFolder} style={{ display: 'flex', gap: 8 }}>
          <input
            className="input"
            maxLength={40}
            placeholder="Add circle (e.g. Lounge, Favourites, For Sale…)"
            value={newFolderInput}
            onChange={(e) => setNewFolderInput(e.target.value)}
            style={{ flex: 1 }}
          />
          <button type="submit" className="btn btn-primary btn-sm" disabled={savingFolders || !newFolderInput.trim()}>
            <Plus size={15} /> Add
          </button>
        </form>

        {(user.custom_folders || []).length > 0 && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {(user.custom_folders || []).map((f) => {
              const isDef = user.default_folder === f
              return (
                <div
                  key={f}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 10px',
                    borderRadius: 999,
                    background: isDef ? 'rgba(20, 184, 166, 0.18)' : 'var(--bg-input)',
                    border: isDef ? '1px solid rgba(20, 184, 166, 0.6)' : '1px solid var(--border)',
                    fontSize: '0.84rem',
                  }}
                >
                  <button
                    type="button"
                    disabled={savingFolders}
                    onClick={() => saveFolders(user.custom_folders || [], isDef ? '' : f)}
                    title={isDef ? 'Default for new items (click to clear)' : 'Set as default for new items'}
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: isDef ? '#5eead4' : 'var(--text)' }}
                  >
                    <Star size={13} fill={isDef ? '#14b8a6' : 'none'} color={isDef ? '#14b8a6' : 'var(--text-dim)'} />
                    <span style={{ fontWeight: isDef ? 700 : 500 }}>{f}</span>
                    {isDef && <span style={{ fontSize: '0.7rem', opacity: 0.8 }}>(Default)</span>}
                  </button>
                  <button
                    type="button"
                    disabled={savingFolders}
                    aria-label={`Remove ${f}`}
                    onClick={() => {
                      const next = (user.custom_folders || []).filter((x) => x !== f)
                      saveFolders(next, isDef ? '' : user.default_folder || '')
                    }}
                    style={{ color: 'var(--text-dim)', display: 'inline-flex', padding: 2 }}
                  >
                    <X size={13} />
                  </button>
                </div>
              )
            })}
          </div>
        )}

        {user.default_folder && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, paddingTop: 4 }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-dim)' }}>
              New items automatically start in <strong>{user.default_folder}</strong>.
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={savingFolders}
              onClick={() => saveFolders(user.custom_folders || [], user.default_folder, true)}
            >
              Assign untagged items to {user.default_folder}
            </button>
          </div>
        )}
      </div>

      {/* Artist Sorting (Surname / Sort As) */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div>
          <h3 style={{ fontSize: '1rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <ArrowUpDown size={18} color="#f59e0b" /> Artist Sorting (Band vs. Surname)
          </h3>
          <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: 2 }}>
            Sort solo artists by surname (e.g. <strong>Wilson, Steven</strong>) while keeping bands under their band name (e.g. <strong>Pink Floyd</strong>). New albums by the same artist inherit your choice automatically.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={Boolean(surnameJob?.running)}
            onClick={runAutoDetectSurnames}
          >
            {surnameJob?.running
              ? `Checking ${surnameJob.processed}/${surnameJob.total}…`
              : 'Auto-Detect Solo Artists (Discogs)'}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              const next = !artistsOpen
              setArtistsOpen(next)
              if (next && artistsList.length === 0) loadArtistsList()
            }}
          >
            {artistsOpen ? 'Hide Artist List' : 'Manage Artists'}
          </button>
        </div>

        {surnameJob?.running && surnameJob.last_artist && (
          <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
            Checking: {surnameJob.last_artist} ({surnameJob.detected} soloists found so far)
          </div>
        )}

        {artistsOpen && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <input
              className="input"
              placeholder="Filter artists…"
              value={artistFilter}
              onChange={(e) => setArtistFilter(e.target.value)}
            />
            <div style={{ maxHeight: 280, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
              {artistsList
                .filter((a) => {
                  const q = artistFilter.trim().toLowerCase()
                  if (!q) return a.artist.trim().includes(' ') || Boolean(a.artist_sort)
                  return a.artist.toLowerCase().includes(q) || a.artist_sort.toLowerCase().includes(q)
                })
                .map((a) => {
                  const isBySurname = Boolean(a.artist_sort)
                  return (
                    <div
                      key={a.artist}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        padding: '7px 10px',
                        borderRadius: 8,
                        background: 'var(--bg-input)',
                        border: '1px solid var(--border)',
                        fontSize: '0.84rem',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600 }}>
                          {a.artist}{' '}
                          <span style={{ fontSize: '0.74rem', color: 'var(--text-dim)', fontWeight: 400 }}>
                            ({a.count})
                          </span>
                        </div>
                        {a.artist_sort && (
                          <div style={{ fontSize: '0.75rem', color: '#5eead4' }}>Sorted as: {a.artist_sort}</div>
                        )}
                      </div>
                      <button
                        type="button"
                        className={`pill ${isBySurname ? 'active' : ''}`}
                        style={{ padding: '4px 10px', fontSize: '0.75rem', flexShrink: 0 }}
                        onClick={() => toggleArtistSurname(a.artist, a.artist_sort)}
                      >
                        {isBySurname ? 'By Surname ✓' : 'Sort by Surname'}
                      </button>
                    </div>
                  )
                })}
            </div>
          </div>
        )}
      </div>

      {/* Shelf & Crate Locations Manager */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Tag size={18} color="#34d399" /> Shelf &amp; Crate Locations
          </h3>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
            {locations.length} location{locations.length === 1 ? '' : 's'}
          </span>
        </div>
        <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
          Use <code>/</code> to nest rooms and shelves (e.g. <code>Front Room / Kallax A1</code>). Drag and drop any location onto another (or click <strong>Move</strong>) to re-nest it — renaming or moving a parent automatically updates all sub-shelves underneath.
        </p>

        <form onSubmit={handleAddLocation} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            ref={newLocInputRef}
            className="input"
            value={newLocInput}
            onChange={(e) => setNewLocInput(e.target.value)}
            placeholder="New room or shelf (e.g. Office or Front Room / Kallax A1)"
            style={{ flex: '1 1 240px', padding: '7px 11px', fontSize: '0.86rem' }}
          />
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            disabled={busyLoc || !newLocInput.trim()}
          >
            <Plus size={15} /> Add Location
          </button>
        </form>

        {locations.length === 0 ? (
          <div style={{ fontSize: '0.84rem', color: 'var(--text-dim)' }}>
            No locations assigned yet. Add a room above or set a <strong>Shelf / Crate Location</strong> on any record to start organizing your physical storage.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {draggingLoc && splitLocPath(draggingLoc).parent !== '' && (
              <div
                onDragOver={(e) => {
                  e.preventDefault()
                  setDragOverLoc('__root__')
                }}
                onDragLeave={() => setDragOverLoc((cur) => (cur === '__root__' ? null : cur))}
                onDrop={(e) => {
                  e.preventDefault()
                  if (draggingLoc) moveLocationTo(draggingLoc, '__root__')
                }}
                style={{
                  padding: '8px 12px',
                  borderRadius: 10,
                  border: `1px dashed ${dragOverLoc === '__root__' ? '#34d399' : 'var(--border)'}`,
                  background: dragOverLoc === '__root__' ? 'rgba(52, 211, 153, 0.14)' : 'rgba(255,255,255,0.02)',
                  color: dragOverLoc === '__root__' ? '#6ee7b7' : 'var(--text-muted)',
                  fontSize: '0.8rem',
                  textAlign: 'center',
                }}
              >
                Drop here to move <strong>{splitLocPath(draggingLoc).leaf}</strong> to Top Level
              </div>
            )}

            {locations.map((loc) => {
              const { parent, leaf } = splitLocPath(loc.path)
              const isEditing = renamingLoc === loc.path
              const isMoving = movingLoc === loc.path
              const isDragging = draggingLoc === loc.path
              const isValidDrop = Boolean(draggingLoc && canMoveUnder(draggingLoc, loc.path))
              const isDragOver = dragOverLoc === loc.path && isValidDrop
              const validMoveTargets = locations.filter((t) => canMoveUnder(loc.path, t.path))

              return (
                <div
                  key={loc.path}
                  draggable={!isEditing && !isMoving && !busyLoc}
                  onDragStart={(e) => {
                    setDraggingLoc(loc.path)
                    e.dataTransfer.effectAllowed = 'move'
                    e.dataTransfer.setData('text/plain', loc.path)
                  }}
                  onDragEnd={() => {
                    setDraggingLoc(null)
                    setDragOverLoc(null)
                  }}
                  onDragOver={(e) => {
                    if (!draggingLoc || !canMoveUnder(draggingLoc, loc.path)) return
                    e.preventDefault()
                    e.dataTransfer.dropEffect = 'move'
                    if (dragOverLoc !== loc.path) setDragOverLoc(loc.path)
                  }}
                  onDragLeave={() => {
                    if (dragOverLoc === loc.path) setDragOverLoc(null)
                  }}
                  onDrop={(e) => {
                    e.preventDefault()
                    if (draggingLoc && canMoveUnder(draggingLoc, loc.path)) {
                      moveLocationTo(draggingLoc, loc.path)
                    }
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    flexWrap: 'wrap',
                    padding: '8px 10px',
                    paddingLeft: 10 + loc.depth * 20,
                    borderRadius: 10,
                    background: isDragOver ? 'rgba(52, 211, 153, 0.14)' : 'var(--bg-input)',
                    border: isDragOver
                      ? '1px dashed #34d399'
                      : '1px solid var(--border)',
                    opacity: isDragging ? 0.45 : 1,
                    transition: 'border-color 0.15s, background 0.15s',
                  }}
                >
                  {isEditing ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        const cleanLeaf = renameDraft.replace(/[/>]/g, ' ').trim()
                        if (!cleanLeaf) return
                        const nextFull = parent ? `${parent} / ${cleanLeaf}` : cleanLeaf
                        if (nextFull === loc.path) {
                          setRenamingLoc(null)
                          return
                        }
                        handleRenameLocation(loc.path, nextFull, 'Renamed')
                      }}
                      style={{ display: 'flex', gap: 6, flex: 1, flexWrap: 'wrap', alignItems: 'center' }}
                    >
                      {parent && (
                        <span style={{ fontSize: '0.82rem', color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>
                          {parent} /
                        </span>
                      )}
                      <input
                        className="input"
                        autoFocus
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        placeholder="Node name"
                        style={{ flex: 1, minWidth: 150, padding: '6px 10px', fontSize: '0.84rem' }}
                      />
                      <button type="submit" className="btn btn-primary btn-sm" disabled={busyLoc || !renameDraft.trim()}>
                        Save
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRenamingLoc(null)}>
                        Cancel
                      </button>
                    </form>
                  ) : isMoving ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        moveLocationTo(loc.path, moveTarget)
                      }}
                      style={{ display: 'flex', gap: 6, flex: 1, flexWrap: 'wrap', alignItems: 'center' }}
                    >
                      <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                        Move <strong>{leaf}</strong> into:
                      </span>
                      <select
                        className="select"
                        autoFocus
                        value={moveTarget}
                        onChange={(e) => setMoveTarget(e.target.value)}
                        style={{ flex: 1, minWidth: 170, padding: '6px 10px', fontSize: '0.82rem' }}
                      >
                        {parent !== '' && <option value="__root__">Top Level (No Parent)</option>}
                        {validMoveTargets.map((t) => (
                          <option key={t.path} value={t.path}>
                            {t.depth > 0 ? `${'  '.repeat(t.depth)}↳ ` : ''}
                            {t.path}
                          </option>
                        ))}
                      </select>
                      <button
                        type="submit"
                        className="btn btn-primary btn-sm"
                        disabled={busyLoc || !canMoveUnder(loc.path, moveTarget)}
                      >
                        Move Here
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMovingLoc(null)}>
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <>
                      <div
                        style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0, cursor: 'grab' }}
                        title={`${loc.path} — drag onto another location to move`}
                      >
                        <GripVertical size={14} style={{ color: 'var(--text-dim)', flexShrink: 0 }} />
                        {loc.depth > 0 && <span style={{ color: 'var(--text-dim)', fontSize: '0.8rem' }}>↳</span>}
                        <span style={{ fontWeight: loc.depth === 0 ? 700 : 600, fontSize: '0.88rem' }}>{leaf}</span>
                        <span className="pill" style={{ padding: '2px 7px', fontSize: '0.7rem' }}>
                          {loc.total_count}
                        </span>
                        {isDragOver && (
                          <span style={{ fontSize: '0.74rem', color: '#6ee7b7', fontWeight: 600 }}>
                            Drop to nest here
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={busyLoc}
                          onClick={() => {
                            setNewLocInput(`${loc.path} / `)
                            setTimeout(() => newLocInputRef.current?.focus(), 20)
                          }}
                          title={`Add a sub-shelf inside ${loc.path}`}
                        >
                          <Plus size={13} /> Sub-shelf
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={busyLoc}
                          onClick={() => {
                            setMovingLoc(null)
                            setRenamingLoc(loc.path)
                            setRenameDraft(leaf)
                          }}
                        >
                          Rename
                        </button>
                        {(parent !== '' || validMoveTargets.length > 0) && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            disabled={busyLoc}
                            onClick={() => {
                              setRenamingLoc(null)
                              setMovingLoc(loc.path)
                              setMoveTarget(parent !== '' ? '__root__' : (validMoveTargets[0]?.path || '__root__'))
                            }}
                          >
                            Move
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={busyLoc}
                          onClick={() => {
                            const msg =
                              loc.total_count > 0
                                ? `Clear "${loc.path}" (and any sub-shelves) from ${loc.total_count} record${loc.total_count === 1 ? '' : 's'}?`
                                : `Remove empty location "${loc.path}"?`
                            if (window.confirm(msg)) {
                              handleRenameLocation(loc.path, '')
                            }
                          }}
                        >
                          {loc.total_count > 0 ? 'Clear' : 'Remove'}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Photos & Uploads Manager */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Image size={18} color="#f59e0b" /> Photos &amp; Uploads
          </h3>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => setPhotoManagerOpen(true)}
          >
            <Image size={14} /> Manage Photos ({allPhotos.length})
          </button>
        </div>
        <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>
          {allPhotos.length === 0 ? (
            'No photos uploaded yet. Upload sleeve signatures, inserts, or tickets from any record.'
          ) : (
            <>
              <strong>{allPhotos.length}</strong> uploaded photo{allPhotos.length === 1 ? '' : 's'} ·{' '}
              <strong style={{ color: '#fcd34d' }}>{allPhotos.filter((p) => p.is_signature).length}</strong> signature{allPhotos.filter((p) => p.is_signature).length === 1 ? '' : 's'} ·{' '}
              <strong>{allPhotos.filter((p) => !p.is_signature).length}</strong> other. Browse, edit notes, toggle signature flags, or jump straight to the linked record.
            </>
          )}
        </p>
        {allPhotos.length > 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {allPhotos.slice(0, 8).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPhotoManagerOpen(true)}
                title={`${p.artist} — ${p.title}${p.caption ? ` (${p.caption})` : ''}`}
                style={{
                  width: 50,
                  height: 50,
                  borderRadius: 8,
                  overflow: 'hidden',
                  border: p.is_signature ? '1px solid rgba(245, 158, 11, 0.5)' : '1px solid var(--border)',
                  padding: 0,
                  background: '#000',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <img
                  src={api.photoSrc(p.url)}
                  alt={p.caption || p.title}
                  loading="lazy"
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              </button>
            ))}
            {allPhotos.length > 8 && (
              <button
                type="button"
                onClick={() => setPhotoManagerOpen(true)}
                style={{
                  width: 50,
                  height: 50,
                  borderRadius: 8,
                  border: '1px solid var(--border)',
                  background: 'var(--bg-input)',
                  color: 'var(--text-muted)',
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                +{allPhotos.length - 8}
              </button>
            )}
          </div>
        )}
      </div>

      {photoManagerOpen && (
        <PhotoManagerModal
          photos={allPhotos}
          onPhotosChanged={setAllPhotos}
          onOpenRecord={onOpenRecordById}
          onClose={() => setPhotoManagerOpen(false)}
          notify={notify}
        />
      )}

      {/* Public Visitor QR Code Sharing */}
      <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <div>
            <h3 style={{ fontSize: '1rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
              <QrCode size={18} color="#f59e0b" /> Visitor QR Code &amp; Public View
            </h3>
            <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: 2 }}>
              Let guests scan a QR code to browse &amp; filter your records — strictly read-only with <strong>no pricing, valuations, or personal notes</strong>.
            </p>
          </div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={Boolean(user.public_share_enabled)}
              disabled={busyShare}
              onChange={(e) => togglePublicShare(e.target.checked)}
            />
            <span style={{ fontWeight: 600 }}>{user.public_share_enabled ? 'Enabled' : 'Off'}</span>
          </label>
        </div>

        {user.public_share_enabled && shareUrl && (
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'center', background: 'var(--bg-input)', padding: 14, borderRadius: 12 }}>
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt="Collection QR Code"
                style={{ width: 148, height: 148, borderRadius: 10, background: '#fff', padding: 6, flexShrink: 0 }}
              />
            )}
            <div style={{ flex: 1, minWidth: 200, display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', wordBreak: 'break-all' }}>
                <strong style={{ color: 'var(--text)' }}>Share Link:</strong> {shareUrl}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    navigator.clipboard?.writeText(shareUrl)
                    notify('Share link copied!')
                  }}
                >
                  <Copy size={14} /> Copy Link
                </button>
                {qrDataUrl && (
                  <a
                    href={qrDataUrl}
                    download={`vinylvault-qr-${user.public_share_slug}.png`}
                    className="btn btn-secondary btn-sm"
                  >
                    <Download size={14} /> Download QR
                  </a>
                )}
                <a href={shareUrl} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">
                  <ExternalLink size={14} /> Preview
                </a>
              </div>
            </div>
          </div>
        )}

        {/* Independent For Sale Showcase Toggle */}
        <div style={{ paddingTop: 14, borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <h4 style={{ fontSize: '0.94rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 7, color: '#6ee7b7' }}>
                For Sale Showcase
              </h4>
              <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: 2 }}>
                Independent public page showing <strong>only</strong> records in your <strong>For Sale</strong> Circle or listed For Sale on Discogs — with your actual sleeve &amp; signature photos and asking prices.
              </p>
            </div>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={Boolean(user.public_for_sale_enabled)}
                disabled={busyShare}
                onChange={(e) => togglePublicForSale(e.target.checked)}
              />
              <span style={{ fontWeight: 600 }}>{user.public_for_sale_enabled ? 'Enabled' : 'Off'}</span>
            </label>
          </div>

          {user.public_for_sale_enabled && user.public_share_slug && (() => {
            const forSaleUrl = `${getPublicOrigin()}/for-sale/${user.public_share_slug}`
            return (
              <div style={{ background: 'var(--bg-input)', padding: 14, borderRadius: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', wordBreak: 'break-all' }}>
                  <strong style={{ color: '#6ee7b7' }}>For Sale Link:</strong> {forSaleUrl}
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      navigator.clipboard?.writeText(forSaleUrl)
                      notify('For Sale showcase link copied!')
                    }}
                  >
                    <Copy size={14} /> Copy For Sale Link
                  </button>
                  <a href={forSaleUrl} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">
                    <ExternalLink size={14} /> Open For Sale Page
                  </a>
                </div>
              </div>
            )
          })()}
        </div>
      </div>

      {/* Profile */}
      <form className="card" onSubmit={saveProfile} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>Profile &amp; Currency</h3>
        <div className="form-grid form-grid-2">
          <div className="field">
            <label>Display Name</label>
            <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} required />
          </div>
          <div className="field">
            <label>Default Currency</label>
            <select className="select" value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
              <option value="GBP">GBP (£)</option>
              <option value="USD">USD ($)</option>
              <option value="EUR">EUR (€)</option>
            </select>
          </div>
        </div>
        <div>
          <button className="btn btn-primary btn-sm" type="submit" disabled={savingProfile}>
            {savingProfile ? 'Saving…' : 'Save Preferences'}
          </button>
        </div>
      </form>

      {/* Change Email */}
      <form className="card" onSubmit={handleRequestEmailChange} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div>
          <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>Change Email Address</h3>
          <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginTop: 2 }}>
            We&apos;ll send a confirmation link to your new email address before switching it.
          </p>
        </div>
        <div className="form-grid form-grid-2">
          <div className="field">
            <label>New Email Address</label>
            <input
              className="input"
              type="email"
              required
              placeholder="new@example.com"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Current Password</label>
            <input
              className="input"
              type="password"
              required
              autoComplete="current-password"
              value={emailChangePw}
              onChange={(e) => setEmailChangePw(e.target.value)}
            />
          </div>
        </div>
        <div>
          <button className="btn btn-secondary btn-sm" type="submit" disabled={savingEmail}>
            {savingEmail ? 'Sending link…' : 'Send Confirmation Link'}
          </button>
        </div>
      </form>

      {/* Password */}
      <form className="card" onSubmit={handleChangePassword} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h3 style={{ fontSize: '1rem', fontWeight: 700 }}>Change Password</h3>
        <div className="field">
          <label>Current Password</label>
          <input className="input" type="password" required autoComplete="current-password" value={curPw} onChange={(e) => setCurPw(e.target.value)} />
        </div>
        <div className="form-grid form-grid-2">
          <div className="field">
            <label>New Password</label>
            <input
              className="input"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              placeholder="At least 8 characters"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Confirm New Password</label>
            <input
              className="input"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              placeholder="Re-enter new password"
              value={confirmPw}
              onChange={(e) => setConfirmPw(e.target.value)}
            />
          </div>
        </div>
        {confirmPw && newPw !== confirmPw && (
          <div style={{ fontSize: '0.82rem', color: '#f87171' }}>New passwords do not match.</div>
        )}
        <div>
          <button
            className="btn btn-secondary btn-sm"
            type="submit"
            disabled={savingPw || (Boolean(confirmPw) && newPw !== confirmPw)}
          >
            {savingPw ? 'Updating…' : 'Update Password'}
          </button>
        </div>
      </form>

      {/* Delete Account */}
      <div className="card" style={{ borderColor: 'rgba(239,68,68,0.35)' }}>
        <h3 style={{ fontSize: '1rem', fontWeight: 700, color: '#fca5a5', marginBottom: 6 }}>Danger Zone</h3>
        <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginBottom: 12 }}>
          Permanently delete your VinylVault account and every record in your collection. This cannot be undone.
        </p>
        {!showDelete ? (
          <button className="btn btn-danger btn-sm" onClick={() => setShowDelete(true)}>
            <Trash2 size={15} /> Delete My Account
          </button>
        ) : (
          <form onSubmit={handleDeleteAccount} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              className="input"
              type="password"
              required
              placeholder="Confirm your password"
              value={deletePw}
              onChange={(e) => setDeletePw(e.target.value)}
              style={{ maxWidth: 260 }}
            />
            <button className="btn btn-danger btn-sm" type="submit">
              Confirm Permanent Deletion
            </button>
            <button className="btn btn-secondary btn-sm" type="button" onClick={() => setShowDelete(false)}>
              Cancel
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
