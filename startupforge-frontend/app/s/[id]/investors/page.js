'use client'
import { useState } from 'react'
import { useParams } from 'next/navigation'
import { api } from '../../../../lib/api'
import { inr } from '../../../../lib/format'
import { useStartup } from '../../../../components/useStartup'
import { Shell, Loading, ErrorBanner, Spinner } from '../../../../components/ui'
import { Chat } from '../../../../components/Chat'

const STATUS = {
  not_pitched: { label: 'Not pitched', cls: '' },
  rejected: { label: 'Passed', cls: 'red' },
  soft_pass: { label: 'Not yet', cls: 'amber' },
  counter_offer: { label: 'Counter-offer', cls: 'blue' },
  term_sheet: { label: 'Term sheet', cls: 'green' },
  invested: { label: 'Invested', cls: 'green' },
  declined: { label: 'You declined', cls: '' },
}

const TYPE = { angel: 'Angel', seed_vc: 'Seed VC', impact: 'Impact investor', strategic: 'Strategic investor', growth: 'Growth fund' }

function Investors({ id }) {
  const { startup, simulation: sim, loading, error, reload, setStartup, setSimulation } = useStartup(id)
  const [selectedId, setSelectedId] = useState(null)
  const [pitch, setPitch] = useState('')
  const [busy, setBusy] = useState(null) // 'pitch' | 'accept' | 'decline'
  const [actionError, setActionError] = useState(null)
  const [chatVersion, setChatVersion] = useState(0)

  if (loading) return <Loading />
  if (error) return <ErrorBanner error={error} onRetry={reload} />

  const investor = startup.investors.find((i) => i.id === selectedId) || startup.investors[0]
  const st = STATUS[investor.status] || STATUS.not_pitched
  const active = sim.status === 'active'
  const pitchedThisMonth = investor.lastPitchMonth === sim.month
  const canPitch = active && investor.status !== 'invested' && !investor.offer && !pitchedThisMonth

  const updateInvestor = (next) => setStartup({ ...startup, investors: startup.investors.map((i) => (i.id === next.id ? next : i)) })

  const sendPitch = async (e) => {
    e.preventDefault()
    setBusy('pitch')
    setActionError(null)
    try {
      const res = await api.pitch(id, investor.id, pitch)
      updateInvestor(res.investor)
      setPitch('')
      setChatVersion((v) => v + 1)
    } catch (err) {
      setActionError(err)
    } finally {
      setBusy(null)
    }
  }

  const respond = async (accept) => {
    if (accept && !window.confirm(`Take ${inr(investor.offer.amount)} from ${investor.name} for ${investor.offer.equity}% of the company?`)) return
    setBusy(accept ? 'accept' : 'decline')
    setActionError(null)
    try {
      const res = await api.respondToOffer(id, investor.id, accept)
      updateInvestor(res.investor)
      setSimulation(res.simulation)
    } catch (err) {
      setActionError(err)
      if (err.status === 409) reload()
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="stack lg">
      <div className="row between">
        <div>
          <div className="eyebrow">Fundraising</div>
          <h1 className="h1" style={{ marginTop: 8 }}>Investors</h1>
          <p className="muted small" style={{ marginTop: 8, maxWidth: 680 }}>
            These investors were generated for {startup.name}. Chat freely to learn what they care about. A formal pitch gets a real decision, made from your actual numbers — one pitch per investor per month.
          </p>
        </div>
        <div className="row">
          <span className="pill">Cash {inr(sim.metrics.cash)}</span>
          <span className="pill">You own {sim.metrics.founderEquity}%</span>
        </div>
      </div>

      <div className="split">
        <div className="stack">
          {startup.investors.map((i) => {
            const s = STATUS[i.status] || STATUS.not_pitched
            return (
              <button key={i.id} type="button" className={`card tight clickable${i.id === investor.id ? ' selected' : ''}`} onClick={() => { setSelectedId(i.id); setActionError(null) }}>
                <div className="row between"><strong>{i.name}</strong><span className={`pill ${s.cls}`}>{s.label}</span></div>
                <div className="small muted" style={{ marginTop: 4 }}>{TYPE[i.type]}{i.firm ? ` · ${i.firm}` : ''}</div>
                <div className="tiny dim" style={{ marginTop: 6 }}>Cheques {inr(i.checkMin)} – {inr(i.checkMax)}</div>
              </button>
            )
          })}
        </div>

        <div className="stack">
          <div className="card stack">
            <div className="row between">
              <div className="h2">{investor.name}</div>
              <span className={`pill ${st.cls}`}>{st.label}</span>
            </div>
            <p className="prose">{investor.thesis}</p>
            <div className="small muted">Personality: {investor.personality}</div>
            {investor.redFlags?.length > 0 && (
              <div className="row" style={{ gap: 6 }}>{investor.redFlags.map((r) => <span key={r} className="pill red">{r}</span>)}</div>
            )}
          </div>

          {investor.offer && (
            <div className="card hl stack">
              <div className="h2">Offer on the table</div>
              <div className="grid g3">
                <div><div className="stat-label">Investment</div><div className="stat-value">{inr(investor.offer.amount)}</div></div>
                <div><div className="stat-label">For</div><div className="stat-value">{investor.offer.equity}%</div></div>
                <div><div className="stat-label">Pre-money</div><div className="stat-value">{inr(investor.offer.preMoney)}</div></div>
              </div>
              <p className="small muted">Accepting adds the cash immediately and dilutes you to about {(sim.metrics.founderEquity * (1 - investor.offer.equity / 100)).toFixed(1)}%. The offer lapses if you leave it for more than a month.</p>
              <div className="row">
                <button className="btn primary" disabled={!!busy || !active} onClick={() => respond(true)}>{busy === 'accept' ? <Spinner /> : null} Accept</button>
                <button className="btn" disabled={!!busy || !active} onClick={() => respond(false)}>{busy === 'decline' ? <Spinner /> : null} Decline</button>
              </div>
            </div>
          )}

          {investor.invested && (
            <div className="banner ok">{investor.name} invested {inr(investor.invested.amount)} for {investor.invested.equity}% in month {investor.invested.month}.</div>
          )}

          {investor.lastFeedback && !investor.invested && (
            <div className="card stack">
              <div className="h2">Feedback on your last pitch</div>
              <div className="small"><span className="pill green" style={{ marginRight: 8 }}>Strongest</span>{investor.lastFeedback.strongestPoint}</div>
              <div className="small"><span className="pill red" style={{ marginRight: 8 }}>Weakest</span>{investor.lastFeedback.weakestPoint}</div>
              {investor.lastFeedback.missing?.length > 0 && (
                <div className="small muted">Wanted to see: {investor.lastFeedback.missing.join(' · ')}</div>
              )}
            </div>
          )}

          <ErrorBanner error={actionError} />

          <div className="card">
            <Chat
              key={`${investor.id}-${chatVersion}`}
              startupId={id}
              kind="investors"
              targetId={investor.id}
              placeholder={`Ask ${investor.name.split(' ')[0]} a question…`}
              empty={`Nothing said yet. Ask ${investor.name.split(' ')[0]} what they look for before you pitch.`}
            />
          </div>

          {canPitch ? (
            <form className="card stack" onSubmit={sendPitch}>
              <div className="h2">Make a formal pitch</div>
              <p className="small muted">State your numbers honestly — the investor can see the real ones. Say what you are raising and what it will prove.</p>
              <textarea className="textarea" value={pitch} onChange={(e) => setPitch(e.target.value)} minLength={40} maxLength={3000} required style={{ minHeight: 140 }} />
              <div className="row between">
                <span className="tiny dim">{pitch.trim().length < 40 ? `${40 - pitch.trim().length} more characters` : `${pitch.length}/3000`}</span>
                <button className="btn primary" type="submit" disabled={!!busy || pitch.trim().length < 40}>{busy === 'pitch' ? <><Spinner /> They are deciding…</> : 'Send pitch'}</button>
              </div>
            </form>
          ) : (
            active && !investor.offer && investor.status !== 'invested' && (
              <div className="banner info">You pitched {investor.name} this month. Move the numbers, then pitch again next month.</div>
            )
          )}
        </div>
      </div>
    </div>
  )
}

export default function InvestorsPage() {
  const { id } = useParams()
  return <Shell startupId={id}><Investors id={id} /></Shell>
}
