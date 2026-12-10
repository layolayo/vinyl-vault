import { FormEvent, useState } from 'react'
import { Check, Copy, ExternalLink, Tag, Trash2, X } from 'lucide-react'
import { api, getPublicOrigin } from '../api'
import { CONDITIONS, currencySymbol, formatMoney, type CollectionItem, type ItemPhoto } from '../types'

interface Props {
  item: CollectionItem
  photos?: ItemPhoto[]
  publicShareSlug?: string
  onClose: () => void
  onUpdated: (updated: CollectionItem) => void
  notify: (msg: string) => void
}

const SLEEVE_EXTRA = ['Generic', 'No Cover', 'Not Graded']

function buildInitialComments(item: CollectionItem, photos: ItemPhoto[] = []): string {
  const parts: string[] = []
  const sigNotes = Array.from(
    new Set(
      photos
        .filter((p) => p.is_signature && p.caption?.trim())
        .map((p) => p.caption.trim())
    )
  )

  if (item.is_signed || sigNotes.length > 0) {
    const who = (item.signed_by || '').trim()
    if (sigNotes.length > 0) {
      parts.push(sigNotes.join(' · '))
    } else if (who) {
      parts.push(`Signed on sleeve by ${who}.`)
    } else {
      parts.push('Signed sleeve.')
    }
    parts.push('Signature photos available on request.')
  }
  if (item.notes?.trim()) {
    parts.push(item.notes.trim())
  }
  return parts.join('\n\n')
}

export function DiscogsListingModal({ item, photos = [], publicShareSlug = '', onClose, onUpdated, notify }: Props) {
  const isExisting = Boolean(item.discogs_listing_id)
  const defaultPrice =
    item.discogs_listing_price ?? item.estimated_value ?? item.value_median ?? undefined

  const [price, setPrice] = useState(defaultPrice !== undefined ? String(defaultPrice.toFixed(2)) : '')
  const [status, setStatus] = useState<'Draft' | 'For Sale'>(
    item.discogs_listing_status === 'For Sale' ? 'For Sale' : 'Draft'
  )
  const [mediaCond, setMediaCond] = useState(item.media_condition || 'VG+')
  const [sleeveCond, setSleeveCond] = useState(item.sleeve_condition || 'VG+')
  const [allowOffers, setAllowOffers] = useState(
    isExisting ? Boolean(item.discogs_listing_allow_offers) : true
  )
  const [comments, setComments] = useState(() => buildInitialComments(item, photos))
  const [location, setLocation] = useState(item.shelf_location || '')
  const [addToForSaleCircle, setAddToForSaleCircle] = useState(true)
  const [saving, setSaving] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [error, setError] = useState('')

  const sym = currencySymbol(item.value_currency || 'GBP')

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const numPrice = parseFloat(price)
    if (Number.isNaN(numPrice) || numPrice <= 0) {
      setError('Enter an asking price greater than 0.')
      return
    }
    setError('')
    setSaving(true)
    try {
      const updated = await api.upsertDiscogsListing(item.id, {
        price: numPrice,
        media_condition: mediaCond,
        sleeve_condition: sleeveCond,
        comments: comments.trim(),
        allow_offers: allowOffers,
        status,
        location: location.trim(),
        add_to_for_sale_circle: addToForSaleCircle,
      })
      onUpdated(updated)
      notify(
        isExisting
          ? `Updated Discogs listing (${status})`
          : status === 'Draft'
            ? 'Saved as Draft on Discogs Marketplace'
            : 'Listed For Sale on Discogs Marketplace!'
      )
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post listing to Discogs')
    } finally {
      setSaving(false)
    }
  }

  async function handleRemoveListing() {
    setError('')
    setRemoving(true)
    try {
      const updated = await api.deleteDiscogsListing(item.id, true)
      onUpdated(updated)
      notify('Removed listing from Discogs Marketplace')
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove Discogs listing')
    } finally {
      setRemoving(false)
    }
  }

  return (
    <div className="modal-backdrop" style={{ zIndex: 110 }} onClick={onClose}>
      <div className="modal-panel" style={{ maxWidth: 760 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 style={{ fontSize: '1rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Tag size={17} color="#34d399" />
            {isExisting ? 'Manage Discogs Listing' : 'List on Discogs Marketplace'}
          </h2>
          <button type="button" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body" style={{ gap: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700 }}>{item.title}</div>
              <div style={{ fontSize: '0.85rem', color: 'var(--accent)' }}>
                {item.artist}
                {item.discogs_release_id ? ` · #${item.discogs_release_id}` : ''}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6, flexShrink: 0, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {publicShareSlug && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  title="Copy direct public link to this record & its actual photos"
                  onClick={() => {
                    const link = `${getPublicOrigin()}/for-sale/${encodeURIComponent(publicShareSlug)}?item=${encodeURIComponent(item.id)}`
                    navigator.clipboard?.writeText(link)
                    notify('For Sale photo link copied!')
                  }}
                >
                  <Copy size={12} /> Copy Photo Link
                </button>
              )}
              {isExisting && item.discogs_listing_url && (
                <a
                  href={item.discogs_listing_url}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-secondary btn-sm"
                >
                  View Listing <ExternalLink size={12} />
                </a>
              )}
            </div>
          </div>

          {error && (
            <div
              style={{
                background: 'rgba(239, 68, 68, 0.14)',
                border: '1px solid rgba(248, 113, 113, 0.45)',
                color: '#fca5a5',
                borderRadius: 10,
                padding: '9px 12px',
                fontSize: '0.82rem',
                lineHeight: 1.4,
              }}
            >
              {error}
            </div>
          )}

          {/* Price + Status */}
          <div className="form-grid form-grid-2">
            <div className="field">
              <label>Asking Price ({sym})</label>
              <input
                className="input"
                type="number"
                step="0.01"
                min="0.01"
                placeholder={`${sym}0.00`}
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                required
              />
              {(item.value_low || item.value_median || item.value_high || item.estimated_value) && (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                  {item.estimated_value !== undefined && item.estimated_value !== null && (
                    <button
                      type="button"
                      className="pill"
                      style={{ padding: '2px 7px', fontSize: '0.7rem' }}
                      onClick={() => setPrice(item.estimated_value!.toFixed(2))}
                    >
                      Est {formatMoney(item.estimated_value, item.value_currency)}
                    </button>
                  )}
                  {item.value_median !== undefined && item.value_median !== null && (
                    <button
                      type="button"
                      className="pill"
                      style={{ padding: '2px 7px', fontSize: '0.7rem' }}
                      onClick={() => setPrice(item.value_median!.toFixed(2))}
                    >
                      Med {formatMoney(item.value_median, item.value_currency)}
                    </button>
                  )}
                  {item.value_high !== undefined && item.value_high !== null && (
                    <button
                      type="button"
                      className="pill"
                      style={{ padding: '2px 7px', fontSize: '0.7rem' }}
                      onClick={() => setPrice(item.value_high!.toFixed(2))}
                    >
                      High {formatMoney(item.value_high, item.value_currency)}
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="field">
              <label>Listing Status</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className={`pill ${status === 'Draft' ? 'active' : ''}`}
                  style={{ flex: 1, justifyContent: 'center', padding: '8px 10px' }}
                  onClick={() => setStatus('Draft')}
                >
                  Draft
                </button>
                <button
                  type="button"
                  className="pill"
                  style={{
                    flex: 1,
                    justifyContent: 'center',
                    padding: '8px 10px',
                    ...(status === 'For Sale'
                      ? {
                          background: 'rgba(16, 185, 129, 0.2)',
                          borderColor: 'rgba(52, 211, 153, 0.65)',
                          color: '#6ee7b7',
                          fontWeight: 700,
                        }
                      : {}),
                  }}
                  onClick={() => setStatus('For Sale')}
                >
                  For Sale
                </button>
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', marginTop: 4 }}>
                {status === 'Draft'
                  ? 'Saved privately on Discogs so you can review before publishing.'
                  : 'Goes live immediately in your Discogs Marketplace store.'}
              </div>
            </div>
          </div>

          {/* Media + Sleeve Condition side-by-side */}
          <div className="form-grid form-grid-2">
            <div className="field">
              <label>Media Condition</label>
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                {CONDITIONS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`pill ${mediaCond === c ? 'active' : ''}`}
                    style={{ padding: '4px 9px', fontSize: '0.76rem' }}
                    onClick={() => setMediaCond(c)}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label>Sleeve Condition</label>
              <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                {[...CONDITIONS, ...SLEEVE_EXTRA].map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`pill ${sleeveCond === c ? 'active' : ''}`}
                    style={{ padding: '4px 9px', fontSize: '0.76rem' }}
                    onClick={() => setSleeveCond(c)}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Comments / Description */}
          <div className="field">
            <label>
              Item Description / Comments
              {item.is_signed && (
                <span style={{ color: '#fcd34d', fontWeight: 600, marginLeft: 6, textTransform: 'none' }}>
                  (Signed details pre-filled)
                </span>
              )}
            </label>
            <textarea
              className="textarea"
              rows={3}
              placeholder="Condition notes, signed details, inserts, hype sticker, obi strip…"
              value={comments}
              onChange={(e) => setComments(e.target.value)}
            />
          </div>

          {/* Options row */}
          <div className="form-grid form-grid-2" style={{ alignItems: 'center' }}>
            <div className="field">
              <label>Shelf / Location (optional)</label>
              <input
                className="input"
                placeholder="e.g. Crate B, Shelf 2"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 14 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.84rem' }}>
                <input
                  type="checkbox"
                  checked={allowOffers}
                  onChange={(e) => setAllowOffers(e.target.checked)}
                />
                <span>Allow Offers from buyers</span>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.84rem' }}>
                <input
                  type="checkbox"
                  checked={addToForSaleCircle}
                  onChange={(e) => setAddToForSaleCircle(e.target.checked)}
                />
                <span>Tag with “For Sale” Circle</span>
              </label>
            </div>
          </div>

          {/* Footer actions */}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
              paddingTop: 8,
              borderTop: '1px solid var(--border)',
            }}
          >
            <div>
              {isExisting &&
                (!confirmRemove ? (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    disabled={removing}
                    onClick={() => setConfirmRemove(true)}
                  >
                    <Trash2 size={13} /> Remove Listing
                  </button>
                ) : (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={removing}
                      onClick={handleRemoveListing}
                    >
                      {removing ? 'Removing…' : 'Confirm Remove'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setConfirmRemove(false)}
                    >
                      Keep
                    </button>
                  </div>
                ))}
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
                <Check size={14} />{' '}
                {saving
                  ? 'Posting…'
                  : isExisting
                    ? 'Update Listing'
                    : status === 'Draft'
                      ? 'Save Draft on Discogs'
                      : 'List For Sale'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  )
}
