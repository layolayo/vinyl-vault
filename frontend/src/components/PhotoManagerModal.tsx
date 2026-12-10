import { FormEvent, useMemo, useState } from 'react'
import { Check, Disc3, ExternalLink, Image, Pencil, PenTool, Search, Trash2, X } from 'lucide-react'
import { api } from '../api'
import type { UserPhoto } from '../types'

interface Props {
  photos: UserPhoto[]
  onPhotosChanged: (photos: UserPhoto[]) => void
  onOpenRecord?: (itemId: string) => void
  onClose: () => void
  notify: (msg: string) => void
}

export function PhotoManagerModal({ photos, onPhotosChanged, onOpenRecord, onClose, notify }: Props) {
  const [filter, setFilter] = useState<'all' | 'signed' | 'other'>('all')
  const [query, setQuery] = useState('')
  const [lightbox, setLightbox] = useState<UserPhoto | null>(null)
  const [editingNote, setEditingNote] = useState(false)
  const [noteDraft, setNoteDraft] = useState('')
  const [savingNote, setSavingNote] = useState(false)

  const counts = useMemo(() => {
    let signed = 0
    for (const p of photos) {
      if (p.is_signature) signed++
    }
    return { all: photos.length, signed, other: photos.length - signed }
  }, [photos])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return photos.filter((p) => {
      if (filter === 'signed' && !p.is_signature) return false
      if (filter === 'other' && p.is_signature) return false
      if (!q) return true
      return (
        p.artist.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q) ||
        (p.caption || '').toLowerCase().includes(q)
      )
    })
  }, [photos, filter, query])

  async function handleSaveNote(e: FormEvent) {
    e.preventDefault()
    if (!lightbox) return
    setSavingNote(true)
    try {
      const updated = await api.updatePhoto(lightbox.id, { caption: noteDraft })
      const merged: UserPhoto = { ...lightbox, caption: updated.caption, is_signature: updated.is_signature }
      onPhotosChanged(photos.map((p) => (p.id === merged.id ? merged : p)))
      setLightbox(merged)
      setEditingNote(false)
      notify('Photo note saved')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save photo note')
    } finally {
      setSavingNote(false)
    }
  }

  async function handleToggleSignature(photo: UserPhoto) {
    try {
      const updated = await api.updatePhoto(photo.id, { is_signature: !photo.is_signature })
      const merged: UserPhoto = { ...photo, is_signature: updated.is_signature }
      onPhotosChanged(photos.map((p) => (p.id === merged.id ? merged : p)))
      setLightbox(merged)
      notify(merged.is_signature ? 'Marked as signature photo' : 'Removed signature flag')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not update photo')
    }
  }

  async function handleDelete(photoId: string) {
    try {
      await api.deletePhoto(photoId)
      onPhotosChanged(photos.filter((p) => p.id !== photoId))
      if (lightbox?.id === photoId) setLightbox(null)
      notify('Photo deleted')
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not delete photo')
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel"
        style={{ height: 'min(760px, 90dvh)', maxWidth: 860 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header" style={{ flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Image size={18} color="var(--accent)" />
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>
              Photos &amp; Uploads ({photos.length})
            </h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body" style={{ flex: 1, overflowY: 'hidden', gap: 12 }}>
          {/* Pinned Filter & Search Bar */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`pill ${filter === 'all' ? 'active' : ''}`}
                onClick={() => setFilter('all')}
              >
                All <span style={{ opacity: 0.72, fontSize: '0.8em' }}>{counts.all}</span>
              </button>
              <button
                type="button"
                className={`pill pill-signed ${filter === 'signed' ? 'active' : ''}`}
                onClick={() => setFilter('signed')}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                <PenTool size={12} /> Signatures <span style={{ opacity: 0.78, fontSize: '0.8em' }}>{counts.signed}</span>
              </button>
              <button
                type="button"
                className={`pill ${filter === 'other' ? 'active' : ''}`}
                onClick={() => setFilter('other')}
              >
                Other <span style={{ opacity: 0.72, fontSize: '0.8em' }}>{counts.other}</span>
              </button>
            </div>

            <div className="search-box" style={{ flex: '1 1 200px', maxWidth: 300 }}>
              <Search size={15} />
              <input
                className="input"
                placeholder="Filter by artist, album, or note…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                style={{ paddingRight: query ? 30 : undefined }}
              />
              {query && (
                <button
                  type="button"
                  aria-label="Clear filter"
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
          </div>

          {/* Scrollable Photo Grid */}
          <div className="detail-tab-pane">
            {filtered.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '36px 16px', color: 'var(--text-dim)', fontSize: '0.88rem' }}>
                {photos.length === 0 ? 'No photos uploaded yet.' : 'No photos match that filter.'}
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(165px, 1fr))',
                  gap: 10,
                }}
              >
                {filtered.map((p) => (
                  <div
                    key={p.id}
                    className="card"
                    style={{
                      padding: 0,
                      overflow: 'hidden',
                      background: 'var(--bg-input)',
                      display: 'flex',
                      flexDirection: 'column',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setLightbox(p)
                        setEditingNote(false)
                      }}
                      style={{
                        position: 'relative',
                        width: '100%',
                        aspectRatio: '1 / 1',
                        background: '#000',
                        overflow: 'hidden',
                        border: 'none',
                        padding: 0,
                        cursor: 'pointer',
                      }}
                    >
                      <img
                        src={api.photoSrc(p.url)}
                        alt={p.caption || `${p.artist} - ${p.title}`}
                        loading="lazy"
                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                      />
                      {p.is_signature && (
                        <span
                          style={{
                            position: 'absolute',
                            top: 6,
                            left: 6,
                            background: 'rgba(245, 158, 11, 0.92)',
                            color: '#111',
                            fontSize: '0.62rem',
                            fontWeight: 800,
                            padding: '2px 6px',
                            borderRadius: 999,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 3,
                          }}
                        >
                          <PenTool size={9} /> Signed
                        </span>
                      )}
                    </button>
                    <div style={{ padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                      <button
                        type="button"
                        onClick={() => {
                          if (onOpenRecord) {
                            onClose()
                            onOpenRecord(p.item_id)
                          } else {
                            setLightbox(p)
                          }
                        }}
                        title="Open record"
                        style={{
                          textAlign: 'left',
                          fontWeight: 700,
                          fontSize: '0.8rem',
                          color: 'var(--text)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          cursor: onOpenRecord ? 'pointer' : 'default',
                        }}
                      >
                        {p.title}
                      </button>
                      <div
                        style={{
                          fontSize: '0.74rem',
                          color: 'var(--accent)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {p.artist}
                      </div>
                      <div
                        style={{
                          fontSize: '0.72rem',
                          color: p.caption ? 'var(--text-muted)' : 'var(--text-dim)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {p.caption || 'No note'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div
          style={{
            flexShrink: 0,
            padding: '10px 16px',
            borderTop: '1px solid var(--border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: 'var(--bg-elevated)',
          }}
        >
          <span style={{ fontSize: '0.76rem', color: 'var(--text-dim)' }}>
            Showing {filtered.length} of {photos.length} photo{photos.length === 1 ? '' : 's'}
          </span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      {lightbox && (
        <div
          className="modal-backdrop"
          style={{ zIndex: 90, alignItems: 'center', padding: 16 }}
          onClick={(e) => {
            e.stopPropagation()
            setLightbox(null)
            setEditingNote(false)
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
            <div
              style={{
                padding: '10px 16px',
                borderBottom: '1px solid var(--border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: '0.92rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {lightbox.title}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--accent)' }}>{lightbox.artist}</div>
              </div>
              {onOpenRecord && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    const id = lightbox.item_id
                    setLightbox(null)
                    onClose()
                    onOpenRecord(id)
                  }}
                >
                  <Disc3 size={13} /> Open Record <ExternalLink size={12} />
                </button>
              )}
            </div>

            <img
              src={api.photoSrc(lightbox.url)}
              alt={lightbox.caption || lightbox.title}
              style={{ width: '100%', maxHeight: '64dvh', objectFit: 'contain', background: '#000' }}
            />

            {editingNote ? (
              <form
                onSubmit={handleSaveNote}
                style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}
              >
                <input
                  className="input"
                  autoFocus
                  maxLength={200}
                  placeholder="Add a note (e.g. Signed sleeve, COA, ticket…)"
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  style={{ flex: 1, minWidth: 180 }}
                />
                <button type="submit" className="btn btn-primary btn-sm" disabled={savingNote}>
                  <Check size={14} /> {savingNote ? 'Saving…' : 'Save'}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setEditingNote(false)}
                >
                  Cancel
                </button>
              </form>
            ) : (
              <div style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.88rem', color: lightbox.caption ? 'var(--text)' : 'var(--text-dim)', flex: 1, minWidth: 140 }}>
                  {lightbox.caption || 'No note added'}
                </span>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={
                      lightbox.is_signature
                        ? {
                            background: 'rgba(245, 158, 11, 0.18)',
                            borderColor: 'rgba(245, 158, 11, 0.5)',
                            color: '#fcd34d',
                          }
                        : undefined
                    }
                    onClick={() => handleToggleSignature(lightbox)}
                  >
                    <PenTool size={14} /> {lightbox.is_signature ? 'Signature' : 'Mark Signature'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setNoteDraft(lightbox.caption || '')
                      setEditingNote(true)
                    }}
                  >
                    <Pencil size={14} /> {lightbox.caption ? 'Edit Note' : 'Add Note'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => handleDelete(lightbox.id)}
                  >
                    <Trash2 size={14} /> Delete
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setLightbox(null)
                      setEditingNote(false)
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
