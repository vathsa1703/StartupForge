'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { api } from '../../../lib/api'
import { num } from '../../../lib/format'
import { useAuth } from '../../../components/AuthProvider'
import { Shell, Loading, ErrorBanner, Spinner } from '../../../components/ui'

const wordCount = (s) => s.trim().split(/\s+/).filter(Boolean).length

/** Counts up; the limit is a target, not a cutoff (the server does not trust client timers). */
function Timer({ limit, running }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (!running) return undefined
    const t = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [running])
  const over = seconds > limit
  return <span className={`pill ${over ? 'red' : ''}`}>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')} / {Math.floor(limit / 60)}:{String(limit % 60).padStart(2, '0')}</span>
}

function OrderInput({ items, order, setOrder, disabled }) {
  const move = (pos, dir) => {
    const next = [...order]
    const target = pos + dir
    if (target < 0 || target >= next.length) return
    ;[next[pos], next[target]] = [next[target], next[pos]]
    setOrder(next)
  }
  return (
    <div className="stack sm">
      {order.map((itemId, pos) => {
        const item = items.find((i) => i.id === itemId)
        return (
          <div key={itemId} className="card tight row between">
            <div className="row" style={{ flex: 1, flexWrap: 'nowrap', alignItems: 'flex-start' }}>
              <span className="pill amber">{pos + 1}</span>
              <div><strong>{item.title}</strong><div className="small muted">{item.detail}</div></div>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <button type="button" className="btn sm" disabled={disabled || pos === 0} onClick={() => move(pos, -1)} aria-label={`Move ${item.title} up`}>↑</button>
              <button type="button" className="btn sm" disabled={disabled || pos === order.length - 1} onClick={() => move(pos, 1)} aria-label={`Move ${item.title} down`}>↓</button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Play({ game }) {
  const { user, refresh } = useAuth()
  const [round, setRound] = useState(null) // { id, gameTitle, answerType, level, challenge }
  const [error, setError] = useState(null)
  const [answer, setAnswer] = useState('')
  const [order, setOrder] = useState([])
  const [submitting, setSubmitting] = useState(false)
  const [outcome, setOutcome] = useState(null) // { result, xp, levelChange, overview }
  const started = useRef(false)

  const start = useCallback(async () => {
    setError(null)
    setRound(null)
    setOutcome(null)
    setAnswer('')
    try {
      const r = await api.gymStart(game)
      setRound(r)
      if (r.answerType === 'order') setOrder(r.challenge.items.map((i) => i.id))
    } catch (err) {
      setError(err)
    }
  }, [game])

  useEffect(() => {
    // Guard against React strict mode starting (and paying for) two challenges.
    if (!user || started.current) return
    started.current = true
    start()
  }, [user, start])

  if (error && !round) return <div className="stack"><ErrorBanner error={error} onRetry={start} /><Link href="/gym" className="btn">Back to the gym</Link></div>
  if (!round) return <Loading label="Writing a fresh challenge…" />

  const c = round.challenge
  const type = round.answerType
  const ready = type === 'order' ? true : type === 'choice' ? answer !== '' : type === 'number' ? answer !== '' && Number.isFinite(Number(answer)) : answer.trim().length > 0
  const words = type === 'text' ? wordCount(answer) : 0

  const submit = async (e) => {
    e.preventDefault()
    if (!ready || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      const value = type === 'order' ? order : type === 'text' ? answer : Number(answer)
      const res = await api.gymAnswer(round.id, value)
      setOutcome(res)
      refresh()
    } catch (err) {
      setError(err)
    } finally {
      setSubmitting(false)
    }
  }

  const r = outcome?.result
  return (
    <form className="stack lg" onSubmit={submit}>
      <div className="row between">
        <div>
          <div className="eyebrow">{round.gameTitle} · level {round.level}</div>
          <h1 className="h1" style={{ marginTop: 8 }}>{c.title}</h1>
        </div>
        <div className="row"><Timer limit={c.timeLimitSec} running={!outcome} /><Link href="/gym" className="btn sm ghost">Exit</Link></div>
      </div>

      {(c.context || c.facts) && (
        <div className="card stack">
          {c.context && <p className="prose" style={{ whiteSpace: 'pre-wrap' }}>{c.context}</p>}
          {c.facts && <div className="row" style={{ gap: 8 }}>{c.facts.map((f) => <span key={f} className="pill">{f}</span>)}</div>}
        </div>
      )}

      <div className="stack">
        <div className="h2">{c.prompt}</div>
        {c.hint && <p className="small dim">{c.hint}</p>}

        {type === 'choice' && (
          <div className="stack sm">
            {c.options.map((opt, i) => {
              const isRight = outcome && r.correctAnswer === i
              const isWrongPick = outcome && Number(answer) === i && !isRight
              return (
                <button type="button" key={i} disabled={!!outcome} className={`card tight clickable${String(answer) === String(i) ? ' selected' : ''}`} style={isRight ? { borderColor: 'var(--green)', background: 'var(--green-dim)' } : isWrongPick ? { borderColor: 'var(--red)', background: 'var(--red-dim)' } : undefined} onClick={() => setAnswer(String(i))}>
                  {opt}
                </button>
              )
            })}
          </div>
        )}

        {type === 'number' && (
          <div className="row">
            <input className="input" style={{ maxWidth: 260 }} type="number" step="any" inputMode="decimal" value={answer} onChange={(e) => setAnswer(e.target.value)} disabled={!!outcome} autoFocus />
            <span className="muted small">{c.unit}</span>
          </div>
        )}

        {type === 'order' && <OrderInput items={c.items} order={order} setOrder={setOrder} disabled={!!outcome} />}

        {type === 'text' && (
          <div className="stack sm">
            <textarea className="textarea" value={answer} onChange={(e) => setAnswer(e.target.value)} disabled={!!outcome} maxLength={600} autoFocus />
            <span className={`tiny ${words > c.wordLimit ? 'down' : 'dim'}`}>{words} / {c.wordLimit} words{words > c.wordLimit ? ' — every extra word costs you 10%' : ''}</span>
          </div>
        )}
      </div>

      <ErrorBanner error={error} />

      {!outcome ? (
        <button className="btn primary" type="submit" disabled={!ready || submitting}>{submitting ? <><Spinner /> Checking…</> : 'Submit answer'}</button>
      ) : (
        <div className={`card stack ${r.score >= 0.75 ? 'hl' : ''}`}>
          <div className="row between">
            <div className="h2">{r.score === 1 ? 'Spot on.' : r.score >= 0.6 ? 'Close.' : r.score > 0 ? 'Partly there.' : 'Not this time.'}</div>
            <div className="row">
              <span className="pill amber">+{outcome.xp} XP</span>
              <span className="pill">🔥 {outcome.overview.streak}</span>
              {outcome.levelChange > 0 && <span className="pill green">Level up</span>}
              {outcome.levelChange < 0 && <span className="pill">Level eased down</span>}
            </div>
          </div>
          {r.correctText ? <div className="small"><span className="pill green" style={{ marginRight: 8 }}>{type === 'text' ? 'A stronger version' : 'Answer'}</span>{r.correctText}</div>
            : r.correctAnswer !== undefined && type === 'number' ? <div className="small"><span className="pill green" style={{ marginRight: 8 }}>Answer</span><span className="num">{num(r.correctAnswer)} {c.unit}</span></div> : null}
          {r.breakdown && <div className="row" style={{ gap: 6 }}><span className="pill">Clarity {r.breakdown.clarity}/10</span><span className="pill">Specificity {r.breakdown.specificity}/10</span><span className="pill">Hook {r.breakdown.hook}/10</span></div>}
          <p className="prose">{r.feedback}</p>
          <div className="row">
            <button type="button" className="btn primary" onClick={start}>Next challenge →</button>
            <Link href="/gym" className="btn">Back to the gym</Link>
          </div>
        </div>
      )}
    </form>
  )
}

export default function GamePage() {
  const { game } = useParams()
  return <Shell narrow><Play game={game} /></Shell>
}
