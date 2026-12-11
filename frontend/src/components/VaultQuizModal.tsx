import { useMemo, useState } from 'react'
import { Disc3, Sparkles, Trophy, X } from 'lucide-react'
import { formatMoney, type CollectionItem } from '../types'

interface Props {
  items: CollectionItem[]
  onClose: () => void
  onOpenRecord: (item: CollectionItem) => void
}

type QuestionKind =
  | 'cover'
  | 'track'
  | 'value'
  | 'order_year'
  | 'order_value'
  | 'odd_track'
  | 'opener'
  | 'closer'
  | 'track_length'
  | 'label'
  | 'year'
  | 'odd_style'
  | 'guess_style'
  | 'spot_style'

const TOTAL_QUESTIONS = 10

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

function shuffle<T>(arr: T[]): T[] {
  const out = [...arr]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function parseDurationSec(dur?: string): number {
  if (!dur) return 0
  const parts = dur.trim().split(':').map((p) => parseInt(p, 10))
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return 0
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  return 0
}

export function VaultQuizModal({ items, onClose, onOpenRecord }: Props) {
  const [questionNum, setQuestionNum] = useState(1)
  const [score, setScore] = useState(0)
  const [finished, setFinished] = useState(false)
  const [usedIds, setUsedIds] = useState<string[]>([])
  const [lastKind, setLastKind] = useState<QuestionKind | null>(null)
  const [startedAt, setStartedAt] = useState(() => Date.now())
  const [elapsedSec, setElapsedSec] = useState(0)
  const [roundSeed, setRoundSeed] = useState(0)
  const [pickedKey, setPickedKey] = useState<string | null>(null)
  const [orderPicks, setOrderPicks] = useState<string[]>([])
  const [orderSubmitted, setOrderSubmitted] = useState(false)

  const uniqueAlbums = useMemo(() => {
    const seen = new Set<string>()
    const out: CollectionItem[] = []
    for (const it of items) {
      const k = `${it.artist.toLowerCase()}::${it.title.toLowerCase()}`
      if (!seen.has(k)) {
        seen.add(k)
        out.push(it)
      }
    }
    return out
  }, [items])

  const coverPool = useMemo(() => uniqueAlbums.filter((x) => x.cover_url || x.thumb_url), [uniqueAlbums])
  const trackPool = useMemo(
    () => uniqueAlbums.filter((x) => x.tracklist && x.tracklist.filter((t) => t.title && t.title.trim().length > 2).length >= 1),
    [uniqueAlbums]
  )
  const multiTrackPool = useMemo(
    () => uniqueAlbums.filter((x) => x.tracklist && x.tracklist.filter((t) => t.title && t.title.trim().length > 2).length >= 4),
    [uniqueAlbums]
  )
  const timedTracks = useMemo(() => {
    const out: Array<{ key: string; album: CollectionItem; title: string; duration: string; sec: number }> = []
    for (const album of uniqueAlbums) {
      for (const tr of album.tracklist || []) {
        const sec = parseDurationSec(tr.duration)
        if (tr.title && tr.title.trim().length > 2 && sec >= 30) {
          out.push({
            key: `${album.id}::${tr.title.trim()}`,
            album,
            title: tr.title.trim(),
            duration: tr.duration.trim(),
            sec,
          })
        }
      }
    }
    return out
  }, [uniqueAlbums])
  const valuePool = useMemo(
    () => uniqueAlbums.filter((x) => x.estimated_value !== undefined && x.estimated_value > 0),
    [uniqueAlbums]
  )
  const REISSUE_RE = /\b(reissue|repress|remaster(?:ed)?|anniversary|expanded|deluxe|box\s*set|re-issue)\b/i
  const quizAlbumYear = (x: CollectionItem) =>
    x.original_year && x.original_year > 1940 ? x.original_year : x.release_year

  const yearPool = useMemo(
    () =>
      uniqueAlbums.filter((x) => {
        // Reissues are welcome once we have their true original_year; only skip
        // un-backfilled reissues whose release_year would be a trick pressing date.
        if (REISSUE_RE.test(x.format_details || '') && !(x.original_year && x.original_year > 1940)) {
          return false
        }
        const yr = quizAlbumYear(x)
        return yr !== undefined && yr > 1940
      }),
    [uniqueAlbums]
  )
  const labelPool = useMemo(
    () => uniqueAlbums.filter((x) => x.label && x.label.trim().length > 1 && x.label.toLowerCase() !== 'not on label'),
    [uniqueAlbums]
  )
  const allLabels = useMemo(
    () => Array.from(new Set(labelPool.map((x) => x.label.trim()))),
    [labelPool]
  )
  const stylePool = useMemo(
    () => uniqueAlbums.filter((x) => x.styles && x.styles.length > 0),
    [uniqueAlbums]
  )
  const styleMap = useMemo(() => {
    const m = new Map<string, CollectionItem[]>()
    for (const album of stylePool) {
      for (const s of album.styles || []) {
        const clean = s.trim()
        if (!clean) continue
        const arr = m.get(clean) || []
        arr.push(album)
        m.set(clean, arr)
      }
    }
    return m
  }, [stylePool])
  const allStyles = useMemo(() => Array.from(styleMap.keys()), [styleMap])
  const stylesWith3Plus = useMemo(
    () => allStyles.filter((s) => (styleMap.get(s)?.length || 0) >= 3 && uniqueAlbums.length - (styleMap.get(s)?.length || 0) >= 1),
    [allStyles, styleMap, uniqueAlbums.length]
  )
  const stylesForSpot = useMemo(
    () => allStyles.filter((s) => (styleMap.get(s)?.length || 0) >= 1 && uniqueAlbums.length - (styleMap.get(s)?.length || 0) >= 3),
    [allStyles, styleMap, uniqueAlbums.length]
  )

  const round = useMemo(() => {
    void roundSeed
    const availableKinds: QuestionKind[] = []
    if (coverPool.length >= 4) availableKinds.push('cover')
    if (trackPool.length >= 4) availableKinds.push('track')
    if (valuePool.length >= 2) availableKinds.push('value')
    if (new Set(yearPool.map((x) => quizAlbumYear(x))).size >= 4) availableKinds.push('order_year')
    if (valuePool.length >= 4) availableKinds.push('order_value')
    if (multiTrackPool.length >= 2) {
      availableKinds.push('odd_track')
      availableKinds.push('opener')
      availableKinds.push('closer')
    }
    if (timedTracks.length >= 4) availableKinds.push('track_length')
    if (labelPool.length >= 4 && allLabels.length >= 4) availableKinds.push('label')
    if (yearPool.length >= 4) availableKinds.push('year')
    if (stylesWith3Plus.length >= 1) availableKinds.push('odd_style')
    if (stylePool.length >= 4 && allStyles.length >= 4) availableKinds.push('guess_style')
    if (stylesForSpot.length >= 1) availableKinds.push('spot_style')

    if (availableKinds.length === 0) return null

    const nonRepeat = availableKinds.filter((k) => k !== lastKind)
    const kind = pickRandom(nonRepeat.length > 0 ? nonRepeat : availableKinds)

    const usedSet = new Set(usedIds)
    const pickUnused = (pool: CollectionItem[]) => {
      const fresh = pool.filter((x) => !usedSet.has(x.id))
      return fresh.length > 0 ? fresh : pool
    }

    if (kind === 'cover') {
      const answer = pickRandom(pickUnused(coverPool))
      const others = shuffle(coverPool.filter((x) => x.id !== answer.id)).slice(0, 3)
      const spots = [12, 22, 78, 88]
      const zoomX = pickRandom(spots) + Math.floor(Math.random() * 8 - 4)
      const zoomY = pickRandom(spots) + Math.floor(Math.random() * 8 - 4)
      return {
        kind: 'cover' as const,
        answer,
        answerKey: answer.id,
        choices: shuffle([answer, ...others]),
        zoomX,
        zoomY,
      }
    }

    if (kind === 'track') {
      const answer = pickRandom(pickUnused(trackPool))
      const others = shuffle(trackPool.filter((x) => x.id !== answer.id)).slice(0, 3)
      const validTracks = answer.tracklist.filter((t) => t.title && t.title.trim().length > 2)
      const track = pickRandom(validTracks)
      return {
        kind: 'track' as const,
        answer,
        answerKey: answer.id,
        trackTitle: track.title,
        choices: shuffle([answer, ...others]),
      }
    }

    if (kind === 'odd_track') {
      const album = pickRandom(pickUnused(multiTrackPool))
      const realTitles = Array.from(new Set(album.tracklist.map((t) => t.title.trim()).filter((t) => t.length > 2)))
      const threeReal = shuffle(realTitles).slice(0, 3)
      const otherAlbums = shuffle(trackPool.filter((x) => x.id !== album.id))
      let fakeTitle = 'Bonus Track'
      for (const oa of otherAlbums) {
        const cand = oa.tracklist
          .map((t) => t.title.trim())
          .find((t) => t.length > 2 && !realTitles.some((r) => r.toLowerCase() === t.toLowerCase()))
        if (cand) {
          fakeTitle = cand
          break
        }
      }
      return {
        kind: 'odd_track' as const,
        answer: album,
        answerKey: fakeTitle,
        textChoices: shuffle([...threeReal, fakeTitle]),
      }
    }

    if (kind === 'opener' || kind === 'closer') {
      const album = pickRandom(pickUnused(multiTrackPool))
      const valid = album.tracklist.map((t) => t.title.trim()).filter((t) => t.length > 2)
      const target = kind === 'opener' ? valid[0] : valid[valid.length - 1]
      const pool = kind === 'opener' ? valid.slice(1) : valid.slice(0, -1)
      const others = shuffle(Array.from(new Set(pool.filter((t) => t.toLowerCase() !== target.toLowerCase())))).slice(0, 3)
      return {
        kind,
        answer: album,
        answerKey: target,
        textChoices: shuffle([target, ...others]),
      }
    }

    if (kind === 'track_length') {
      const a = pickRandom(timedTracks)
      const rest = shuffle(timedTracks.filter((x) => x.key !== a.key))
      const b = rest.find((x) => Math.abs(x.sec - a.sec) >= 20 && x.title.toLowerCase() !== a.title.toLowerCase()) || rest[0]
      const winner = a.sec >= b.sec ? a : b
      return {
        kind: 'track_length' as const,
        a,
        b,
        answer: winner.album,
        answerKey: winner.key,
      }
    }

    if (kind === 'label') {
      const album = pickRandom(pickUnused(labelPool))
      const correctLabel = album.label.trim()
      const distractors = shuffle(allLabels.filter((l) => l.toLowerCase() !== correctLabel.toLowerCase())).slice(0, 3)
      return {
        kind: 'label' as const,
        answer: album,
        answerKey: correctLabel,
        textChoices: shuffle([correctLabel, ...distractors]),
      }
    }

    if (kind === 'year') {
      const album = pickRandom(pickUnused(yearPool))
      const realYr = quizAlbumYear(album) || 2000
      const maxYr = new Date().getFullYear()
      const offsets = shuffle([-6, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6])
      const distractors: number[] = []
      for (const off of offsets) {
        const cand = realYr + off
        if (cand >= 1955 && cand <= maxYr && cand !== realYr && !distractors.includes(cand)) {
          distractors.push(cand)
          if (distractors.length === 3) break
        }
      }
      const yearChoices = [realYr, ...distractors].sort((a, b) => a - b).map(String)
      return {
        kind: 'year' as const,
        answer: album,
        answerKey: String(realYr),
        textChoices: yearChoices,
      }
    }

    if (kind === 'guess_style') {
      const album = pickRandom(pickUnused(stylePool))
      const albumStylesLower = new Set((album.styles || []).map((s) => s.trim().toLowerCase()))
      const realStyle = pickRandom(album.styles.map((s) => s.trim()).filter(Boolean))
      const distractors = shuffle(allStyles.filter((s) => !albumStylesLower.has(s.toLowerCase()))).slice(0, 3)
      return {
        kind: 'guess_style' as const,
        answer: album,
        answerKey: realStyle,
        textChoices: shuffle([realStyle, ...distractors]),
      }
    }

    if (kind === 'odd_style') {
      const sharedStyle = pickRandom(stylesWith3Plus)
      const matching = shuffle(styleMap.get(sharedStyle) || []).slice(0, 3)
      const matchingIds = new Set(matching.map((x) => x.id))
      const nonMatching = shuffle(
        uniqueAlbums.filter((x) => !matchingIds.has(x.id) && !(x.styles || []).some((s) => s.trim().toLowerCase() === sharedStyle.toLowerCase()))
      )
      const imposter = nonMatching[0]
      return {
        kind: 'odd_style' as const,
        sharedStyle,
        answer: imposter,
        answerKey: imposter.id,
        choices: shuffle([...matching, imposter]),
      }
    }

    if (kind === 'spot_style') {
      const targetStyle = pickRandom(stylesForSpot)
      const matching = styleMap.get(targetStyle) || []
      const answer = pickRandom(pickUnused(matching))
      const others = shuffle(
        uniqueAlbums.filter((x) => x.id !== answer.id && !(x.styles || []).some((s) => s.trim().toLowerCase() === targetStyle.toLowerCase()))
      ).slice(0, 3)
      return {
        kind: 'spot_style' as const,
        targetStyle,
        answer,
        answerKey: answer.id,
        choices: shuffle([answer, ...others]),
      }
    }

    if (kind === 'order_year') {
      const shuffled = shuffle(yearPool)
      const picked: CollectionItem[] = []
      const usedYears = new Set<number>()
      for (const it of shuffled) {
        const yr = quizAlbumYear(it)
        if (yr && !usedYears.has(yr)) {
          usedYears.add(yr)
          picked.push(it)
          if (picked.length === 4) break
        }
      }
      const correctOrder = [...picked].sort((a, b) => (quizAlbumYear(a) || 0) - (quizAlbumYear(b) || 0))
      return {
        kind: 'order_year' as const,
        choices: shuffle(picked),
        correctOrder,
        answer: correctOrder[0],
        answerKey: correctOrder[0].id,
      }
    }

    if (kind === 'order_value') {
      const shuffled = shuffle(valuePool)
      const picked: CollectionItem[] = []
      const usedRounded = new Set<number>()
      for (const it of shuffled) {
        const rounded = Math.round(it.estimated_value || 0)
        if (!usedRounded.has(rounded)) {
          usedRounded.add(rounded)
          picked.push(it)
          if (picked.length === 4) break
        }
      }
      if (picked.length < 4) {
        for (const it of shuffled) {
          if (!picked.some((p) => p.id === it.id)) {
            picked.push(it)
            if (picked.length === 4) break
          }
        }
      }
      const correctOrder = [...picked].sort((a, b) => (a.estimated_value || 0) - (b.estimated_value || 0))
      return {
        kind: 'order_value' as const,
        choices: shuffle(picked),
        correctOrder,
        answer: correctOrder[correctOrder.length - 1],
        answerKey: correctOrder[0].id,
      }
    }

    const a = pickRandom(pickUnused(valuePool))
    const rest = shuffle(valuePool.filter((x) => x.id !== a.id))
    const b = rest.find((x) => Math.abs((x.estimated_value || 0) - (a.estimated_value || 0)) >= 1) || rest[0] || a
    const winner = (a.estimated_value || 0) >= (b.estimated_value || 0) ? a : b
    return {
      kind: 'value' as const,
      a,
      b,
      answer: winner,
      answerKey: winner.id,
    }
  }, [
    roundSeed,
    coverPool,
    trackPool,
    multiTrackPool,
    timedTracks,
    valuePool,
    yearPool,
    labelPool,
    allLabels,
    stylePool,
    styleMap,
    allStyles,
    stylesWith3Plus,
    stylesForSpot,
  ]) // eslint-disable-line react-hooks/exhaustive-deps

  function restartGame() {
    setQuestionNum(1)
    setScore(0)
    setFinished(false)
    setUsedIds([])
    setLastKind(null)
    setPickedKey(null)
    setOrderPicks([])
    setOrderSubmitted(false)
    setStartedAt(Date.now())
    setElapsedSec(0)
    setRoundSeed((s) => s + 1)
  }

  function handleGuess(choiceKey: string) {
    if (pickedKey || !round) return
    setPickedKey(choiceKey)
    setUsedIds((prev) => [...prev, round.answer.id])
    if (choiceKey === round.answerKey) {
      setScore((s) => s + 1)
    }
  }

  function toggleOrderPick(id: string) {
    if (orderSubmitted) return
    setOrderPicks((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  function submitOrder() {
    if (!round || (round.kind !== 'order_year' && round.kind !== 'order_value') || orderPicks.length !== 4 || orderSubmitted) return
    setOrderSubmitted(true)
    const isAllCorrect = round.correctOrder.every((item, idx) => orderPicks[idx] === item.id)
    if (isAllCorrect) {
      setScore((s) => s + 1)
    }
  }

  function nextRound() {
    if (questionNum >= TOTAL_QUESTIONS) {
      setElapsedSec(Math.max(1, Math.round((Date.now() - startedAt) / 1000)))
      setFinished(true)
      return
    }
    if (round) setLastKind(round.kind)
    setQuestionNum((n) => n + 1)
    setPickedKey(null)
    setOrderPicks([])
    setOrderSubmitted(false)
    setRoundSeed((s) => s + 1)
  }

  const isOrderRound = round?.kind === 'order_year' || round?.kind === 'order_value'
  const isAnswered = isOrderRound ? orderSubmitted : Boolean(pickedKey)

  function renderAlbumHeader(album: CollectionItem, hideYear = false, hideLabel = false) {
    return (
      <div className="card" style={{ background: 'var(--bg-input)', display: 'flex', alignItems: 'center', gap: 12, padding: 10 }}>
        <div style={{ width: 58, height: 58, borderRadius: 8, overflow: 'hidden', background: '#0f1015', flexShrink: 0, display: 'grid', placeItems: 'center' }}>
          {album.thumb_url || album.cover_url ? (
            <img src={album.thumb_url || album.cover_url} alt={album.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : (
            <Disc3 size={26} color="#6b7280" />
          )}
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 800, fontSize: '0.96rem' }}>{album.title}</div>
          <div style={{ color: 'var(--accent)', fontWeight: 600, fontSize: '0.84rem' }}>{album.artist}</div>
          {!hideYear && !hideLabel && (
            <div style={{ fontSize: '0.76rem', color: 'var(--text-dim)', marginTop: 2 }}>
              {[album.release_year, album.label].filter(Boolean).join(' · ')}
            </div>
          )}
          {hideYear && !hideLabel && album.label && (
            <div style={{ fontSize: '0.76rem', color: 'var(--text-dim)', marginTop: 2 }}>{album.label}</div>
          )}
          {!hideYear && hideLabel && album.release_year && (
            <div style={{ fontSize: '0.76rem', color: 'var(--text-dim)', marginTop: 2 }}>{album.release_year}</div>
          )}
        </div>
      </div>
    )
  }

  function renderAlbumChoices(
    choices: CollectionItem[],
    answerKey: string,
    showStylesOnReveal = false,
    highlightStyle?: string
  ) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {choices.map((c) => {
          const isCorrect = c.id === answerKey
          const isPicked = pickedKey === c.id
          let border = '1px solid var(--border)'
          let bg = 'var(--bg-input)'
          if (pickedKey) {
            if (isCorrect) {
              border = '1px solid #10b981'
              bg = 'rgba(16, 185, 129, 0.16)'
            } else if (isPicked) {
              border = '1px solid #ef4444'
              bg = 'rgba(239, 68, 68, 0.16)'
            }
          }
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => handleGuess(c.id)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                textAlign: 'left',
                padding: '8px 10px',
                borderRadius: 10,
                border,
                background: bg,
                cursor: pickedKey ? 'default' : 'pointer',
              }}
            >
              <div style={{ width: 40, height: 40, borderRadius: 6, overflow: 'hidden', background: '#0f1015', flexShrink: 0, display: 'grid', placeItems: 'center' }}>
                {c.thumb_url || c.cover_url ? (
                  <img src={c.thumb_url || c.cover_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <Disc3 size={20} color="#6b7280" />
                )}
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text)' }}>{c.title}</div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  {c.artist} {c.release_year ? `· ${c.release_year}` : ''}
                </div>
                {showStylesOnReveal && pickedKey && (c.styles || []).length > 0 && (
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)', marginTop: 2, lineHeight: 1.35 }}>
                    {(c.styles || []).map((st, idx) => {
                      const isMatch =
                        Boolean(highlightStyle) &&
                        st.trim().toLowerCase() === highlightStyle!.trim().toLowerCase()
                      return (
                        <span key={`${st}-${idx}`}>
                          {idx > 0 && ' · '}
                          <span style={isMatch ? { color: '#5eead4', fontWeight: 700 } : undefined}>
                            {st}
                          </span>
                        </span>
                      )
                    })}
                  </div>
                )}
              </div>
            </button>
          )
        })}
      </div>
    )
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel"
        style={{ maxWidth: 560, height: 'min(640px, 88dvh)', display: 'flex', flexDirection: 'column' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header" style={{ flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={18} color="#f59e0b" />
            <h2 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Vault Quiz</h2>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="pl-badge pl-neutral" style={{ fontSize: '0.76rem' }}>
              Q{questionNum}/{TOTAL_QUESTIONS}
            </span>
            <span className="pl-badge pl-neutral" style={{ fontSize: '0.76rem' }}>
              Score: <strong style={{ color: 'var(--accent)', marginLeft: 3 }}>{score}</strong>
            </span>
            <button onClick={onClose} aria-label="Close">
              <X size={20} />
            </button>
          </div>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14, flex: 1, overflowY: 'auto' }}>
          {finished ? (
            <div className="card" style={{ background: 'var(--bg-input)', textAlign: 'center', padding: '28px 18px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, margin: 'auto 0' }}>
              <Trophy size={42} color="#f59e0b" />
              <div style={{ fontSize: '1.4rem', fontWeight: 800 }}>
                {score} / {TOTAL_QUESTIONS}
              </div>
              <div style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>
                {score === TOTAL_QUESTIONS
                  ? 'Flawless! You know your shelves inside out.'
                  : score >= 8
                    ? 'Proper collector — impressive score!'
                    : score >= 5
                      ? 'Solid effort — time for a few more spins!'
                      : 'Time to spend an evening crate-digging your own shelves!'}
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)' }}>
                Completed in <strong>{elapsedSec}s</strong>
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                <button type="button" className="btn btn-primary" onClick={restartGame}>
                  Play Again
                </button>
                <button type="button" className="btn btn-secondary" onClick={onClose}>
                  Done
                </button>
              </div>
            </div>
          ) : !round ? (
            <div style={{ textAlign: 'center', padding: '24px 0', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
              Add a few more items with covers or tracklists to start the quiz.
            </div>
          ) : round.kind === 'cover' ? (
            <>
              <div style={{ textAlign: 'center', fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                <strong>Cover Zoom:</strong> Which album from your vault is this?
              </div>
              <div
                style={{
                  width: 'min(184px, 42vw)',
                  height: 'min(184px, 42vw)',
                  margin: '0 auto',
                  borderRadius: 14,
                  overflow: 'hidden',
                  border: '1px solid var(--border)',
                  background: '#0f1015',
                  flexShrink: 0,
                }}
              >
                <img
                  key={`${round.answer.id}-${questionNum}`}
                  src={round.answer.cover_url || round.answer.thumb_url}
                  alt="Mystery cover"
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    transform: pickedKey ? 'scale(1)' : 'scale(3.1)',
                    transformOrigin: `${round.zoomX}% ${round.zoomY}%`,
                    transition: pickedKey ? 'transform 0.4s ease' : 'none',
                  }}
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
                {round.choices.map((c) => {
                  const isCorrect = c.id === round.answerKey
                  const isPicked = pickedKey === c.id
                  let border = '1px solid var(--border)'
                  let bg = 'var(--bg-input)'
                  if (pickedKey) {
                    if (isCorrect) {
                      border = '1px solid #10b981'
                      bg = 'rgba(16, 185, 129, 0.16)'
                    } else if (isPicked) {
                      border = '1px solid #ef4444'
                      bg = 'rgba(239, 68, 68, 0.16)'
                    }
                  }
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleGuess(c.id)}
                      style={{
                        textAlign: 'left',
                        padding: '10px 12px',
                        borderRadius: 10,
                        border,
                        background: bg,
                        cursor: pickedKey ? 'default' : 'pointer',
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text)' }}>{c.title}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {c.artist} {c.release_year ? `· ${c.release_year}` : ''}
                      </div>
                    </button>
                  )
                })}
              </div>
            </>
          ) : round.kind === 'track' ? (
            <>
              <div className="card" style={{ background: 'var(--bg-input)', textAlign: 'center', padding: '18px 14px' }}>
                <div style={{ fontSize: '0.76rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-dim)' }}>
                  Name That Track — which album has:
                </div>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--accent)', marginTop: 6 }}>
                  &ldquo;{round.trackTitle}&rdquo;
                </div>
              </div>
              {renderAlbumChoices(round.choices, round.answerKey)}
            </>
          ) : round.kind === 'odd_style' ? (
            <>
              <div style={{ textAlign: 'center', fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                <strong>Odd Style Out:</strong> 3 of these share a Discogs style — which one doesn&apos;t?
              </div>
              {renderAlbumChoices(round.choices, round.answerKey, true, round.sharedStyle)}
              {pickedKey && (
                <div style={{ textAlign: 'center', fontSize: '0.84rem', color: '#5eead4', fontWeight: 600 }}>
                  Shared style on the other 3: {round.sharedStyle}
                </div>
              )}
            </>
          ) : round.kind === 'spot_style' ? (
            <>
              <div className="card" style={{ background: 'var(--bg-input)', textAlign: 'center', padding: '16px 14px' }}>
                <div style={{ fontSize: '0.76rem', textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--text-dim)' }}>
                  Spot the Style — which album is tagged as:
                </div>
                <div style={{ fontSize: '1.2rem', fontWeight: 800, color: '#5eead4', marginTop: 6 }}>
                  {round.targetStyle}
                </div>
              </div>
              {renderAlbumChoices(round.choices, round.answerKey, true, round.targetStyle)}
            </>
          ) : round.kind === 'odd_track' || round.kind === 'opener' || round.kind === 'closer' || round.kind === 'label' || round.kind === 'year' || round.kind === 'guess_style' ? (
            <>
              <div style={{ textAlign: 'center', fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                {round.kind === 'odd_track' && (
                  <><strong>Odd One Out:</strong> Which track is <strong>NOT</strong> on this album?</>
                )}
                {round.kind === 'opener' && (
                  <><strong>Opening Track:</strong> Which track opens this album?</>
                )}
                {round.kind === 'closer' && (
                  <><strong>Closing Track:</strong> Which track closes this album?</>
                )}
                {round.kind === 'label' && (
                  <><strong>Guess the Label:</strong> Which record label released this pressing?</>
                )}
                {round.kind === 'year' && (
                  <><strong>Guess the Year:</strong> What year was this pressing released?</>
                )}
                {round.kind === 'guess_style' && (
                  <><strong>Guess the Sub-Genre:</strong> Which Discogs style is this album tagged with?</>
                )}
              </div>
              {renderAlbumHeader(round.answer, round.kind === 'year', round.kind === 'label')}
              <div style={{ display: 'grid', gridTemplateColumns: round.kind === 'year' ? '1fr 1fr' : '1fr', gap: 8 }}>
                {round.textChoices.map((choice) => {
                  const isCorrect = choice === round.answerKey
                  const isPicked = pickedKey === choice
                  let border = '1px solid var(--border)'
                  let bg = 'var(--bg-input)'
                  if (pickedKey) {
                    if (isCorrect) {
                      border = '1px solid #10b981'
                      bg = 'rgba(16, 185, 129, 0.16)'
                    } else if (isPicked) {
                      border = '1px solid #ef4444'
                      bg = 'rgba(239, 68, 68, 0.16)'
                    }
                  }
                  return (
                    <button
                      key={choice}
                      type="button"
                      onClick={() => handleGuess(choice)}
                      style={{
                        textAlign: round.kind === 'year' ? 'center' : 'left',
                        padding: '11px 13px',
                        borderRadius: 10,
                        border,
                        background: bg,
                        fontWeight: 700,
                        fontSize: round.kind === 'year' ? '1.05rem' : '0.9rem',
                        color: 'var(--text)',
                        cursor: pickedKey ? 'default' : 'pointer',
                      }}
                    >
                      {choice}
                    </button>
                  )
                })}
              </div>
            </>
          ) : round.kind === 'track_length' ? (
            <>
              <div style={{ textAlign: 'center', fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                <strong>Track Length Duel:</strong> Which track is longer?
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                {[round.a, round.b].map((t) => {
                  const isCorrect = t.key === round.answerKey
                  const isPicked = pickedKey === t.key
                  let border = '1px solid var(--border)'
                  let bg = 'var(--bg-input)'
                  if (pickedKey) {
                    if (isCorrect) {
                      border = '1px solid #10b981'
                      bg = 'rgba(16, 185, 129, 0.16)'
                    } else if (isPicked) {
                      border = '1px solid #ef4444'
                      bg = 'rgba(239, 68, 68, 0.16)'
                    }
                  }
                  return (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => handleGuess(t.key)}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                        textAlign: 'left',
                        padding: 10,
                        borderRadius: 12,
                        border,
                        background: bg,
                        cursor: pickedKey ? 'default' : 'pointer',
                      }}
                    >
                      <div style={{ width: '100%', aspectRatio: '1 / 1', borderRadius: 8, overflow: 'hidden', background: '#0f1015', display: 'grid', placeItems: 'center' }}>
                        {t.album.cover_url || t.album.thumb_url ? (
                          <img src={t.album.cover_url || t.album.thumb_url} alt={t.album.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          <Disc3 size={36} color="#6b7280" />
                        )}
                      </div>
                      <div style={{ fontWeight: 800, fontSize: '0.9rem', color: 'var(--text)' }}>&ldquo;{t.title}&rdquo;</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                        {t.album.artist} · {t.album.title}
                      </div>
                      {pickedKey && (
                        <div style={{ fontSize: '1.05rem', fontWeight: 800, color: isCorrect ? '#34d399' : 'var(--accent)' }}>
                          {t.duration}
                        </div>
                      )}
                    </button>
                  )
                })}
              </div>
            </>
          ) : round.kind === 'order_year' || round.kind === 'order_value' ? (
            <>
              <div style={{ textAlign: 'center', fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                {round.kind === 'order_year' ? (
                  <><strong>Put in Order (Year):</strong> Tap from <strong>Oldest (1)</strong> → <strong>Newest (4)</strong></>
                ) : (
                  <><strong>Put in Order (Value):</strong> Tap from <strong>Lowest (1)</strong> → <strong>Highest (4)</strong> Discogs value</>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {round.choices.map((c) => {
                  const pickIdx = orderPicks.indexOf(c.id)
                  const correctIdx = round.correctOrder.findIndex((x) => x.id === c.id)
                  let border = pickIdx >= 0 ? '1px solid var(--accent)' : '1px solid var(--border)'
                  let bg = pickIdx >= 0 ? 'var(--accent-soft)' : 'var(--bg-input)'
                  if (orderSubmitted) {
                    if (pickIdx === correctIdx) {
                      border = '1px solid #10b981'
                      bg = 'rgba(16, 185, 129, 0.16)'
                    } else {
                      border = '1px solid #ef4444'
                      bg = 'rgba(239, 68, 68, 0.16)'
                    }
                  }
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleOrderPick(c.id)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        textAlign: 'left',
                        padding: '8px 10px',
                        borderRadius: 10,
                        border,
                        background: bg,
                        cursor: orderSubmitted ? 'default' : 'pointer',
                      }}
                    >
                      <div
                        style={{
                          width: 28,
                          height: 28,
                          borderRadius: '50%',
                          display: 'grid',
                          placeItems: 'center',
                          fontWeight: 800,
                          fontSize: '0.84rem',
                          flexShrink: 0,
                          background: pickIdx >= 0 ? 'var(--accent)' : 'var(--bg-card)',
                          color: pickIdx >= 0 ? '#0c0d10' : 'var(--text-dim)',
                          border: '1px solid var(--border)',
                        }}
                      >
                        {pickIdx >= 0 ? pickIdx + 1 : '·'}
                      </div>
                      <div style={{ width: 40, height: 40, borderRadius: 6, overflow: 'hidden', background: '#0f1015', flexShrink: 0, display: 'grid', placeItems: 'center' }}>
                        {c.thumb_url || c.cover_url ? (
                          <img src={c.thumb_url || c.cover_url} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          <Disc3 size={20} color="#6b7280" />
                        )}
                      </div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text)' }}>{c.title}</div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{c.artist}</div>
                      </div>
                      {orderSubmitted && (
                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          <div style={{ fontWeight: 800, fontSize: '0.9rem', color: pickIdx === correctIdx ? '#34d399' : '#f87171' }}>
                            {round.kind === 'order_year'
                              ? quizAlbumYear(c)
                              : formatMoney(c.estimated_value, c.value_currency)}
                          </div>
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)' }}>#{correctIdx + 1}</div>
                        </div>
                      )}
                    </button>
                  )
                })}
              </div>
              {!orderSubmitted && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={orderPicks.length === 0}
                    onClick={() => setOrderPicks([])}
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={orderPicks.length !== 4}
                    onClick={submitOrder}
                  >
                    Check Order ({orderPicks.length}/4)
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <div style={{ textAlign: 'center', fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                <strong>Higher or Lower:</strong> Which has the higher Discogs value?
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                {[round.a, round.b].filter((x): x is CollectionItem => Boolean(x)).map((c) => {
                  const isCorrect = c.id === round.answerKey
                  const isPicked = pickedKey === c.id
                  let border = '1px solid var(--border)'
                  let bg = 'var(--bg-input)'
                  if (pickedKey) {
                    if (isCorrect) {
                      border = '1px solid #10b981'
                      bg = 'rgba(16, 185, 129, 0.16)'
                    } else if (isPicked) {
                      border = '1px solid #ef4444'
                      bg = 'rgba(239, 68, 68, 0.16)'
                    }
                  }
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleGuess(c.id)}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 8,
                        textAlign: 'left',
                        padding: 10,
                        borderRadius: 12,
                        border,
                        background: bg,
                        cursor: pickedKey ? 'default' : 'pointer',
                      }}
                    >
                      <div style={{ width: '100%', aspectRatio: '1 / 1', borderRadius: 8, overflow: 'hidden', background: '#0f1015', display: 'grid', placeItems: 'center' }}>
                        {c.cover_url || c.thumb_url ? (
                          <img src={c.cover_url || c.thumb_url} alt={c.title} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          <Disc3 size={36} color="#6b7280" />
                        )}
                      </div>
                      <div style={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--text)' }}>{c.title}</div>
                      <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{c.artist}</div>
                      {pickedKey && (
                        <div style={{ fontSize: '1.05rem', fontWeight: 800, color: isCorrect ? '#34d399' : 'var(--accent)' }}>
                          {formatMoney(c.estimated_value, c.value_currency)}
                        </div>
                      )}
                    </button>
                  )
                })}
              </div>
            </>
          )}
        </div>

        {!finished && (
          <div
            style={{
              flexShrink: 0,
              padding: '12px 18px',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              minHeight: 58,
            }}
          >
            {isAnswered && round ? (
              <>
                {!isOrderRound ? (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      onClose()
                      onOpenRecord(round.answer)
                    }}
                  >
                    View Album
                  </button>
                ) : (
                  <span style={{ fontSize: '0.82rem', color: round.correctOrder.every((it, i) => orderPicks[i] === it.id) ? '#34d399' : '#f87171', fontWeight: 600 }}>
                    {round.correctOrder.every((it, i) => orderPicks[i] === it.id) ? 'Spot on!' : 'Not quite — check the order!'}
                  </span>
                )}
                <button type="button" className="btn btn-primary btn-sm" onClick={nextRound}>
                  {questionNum >= TOTAL_QUESTIONS ? 'See Results →' : 'Next Question →'}
                </button>
              </>
            ) : (
              <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                {isOrderRound ? 'Tap all 4 albums in order, then Check Order.' : 'Pick an answer above.'}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
