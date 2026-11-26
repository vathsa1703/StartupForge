'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { api } from '../../../../lib/api'
import { inr, num, pct, runway, signed } from '../../../../lib/format'
import { useStartup } from '../../../../components/useStartup'
import { Shell, Loading, ErrorBanner, Spinner, Stat } from '../../../../components/ui'

const CATEGORY = { marketing: 'blue', product: 'amber', team: 'green', finance: '', operations: '' }
const RISK = { Low: 'green', Medium: 'amber', High: 'red', 'Very High': 'red' }

/** Turn an effects block into short, readable expectations. */
function effectChips(e, cost, monthlyCostDelta) {
  const chips = []
  if (e.newUsers.max > 0) chips.push(`+${num(e.newUsers.min)}–${num(e.newUsers.max)} users`)
  if (e.churnDelta) chips.push(`churn ${e.churnDelta > 0 ? '+' : ''}${(e.churnDelta * 100).toFixed(1)} pts`)
  if (e.qualityDelta) chips.push(`quality ${signed(e.qualityDelta)}`)
  if (e.brandDelta) chips.push(`brand ${signed(e.brandDelta)}`)
  if (e.priceChangePct) chips.push(`price ${signed(e.priceChangePct)}%`)
  if (e.conversionDelta) chips.push(`conversion ${e.conversionDelta > 0 ? '+' : ''}${(e.conversionDelta * 100).toFixed(1)} pts`)
  if (e.teamDelta) chips.push(`team ${signed(e.teamDelta)}`)
  if (monthlyCostDelta) chips.push(`${monthlyCostDelta > 0 ? '+' : ''}${inr(monthlyCostDelta)}/mo costs`)
  return chips
}

function MoveCard({ move, selected, disabled, onClick, eventOption }) {
  return (
    <button type="button" className={`card tight clickable${selected ? ' selected' : ''}${disabled ? ' disabled' : ''}`} onClick={disabled ? undefined : onClick} aria-pressed={selected}>
      <div className="row between">
        <strong>{eventOption ? move.label : move.title}</strong>
        <span className="num small">{move.cost > 0 ? inr(move.cost) : 'Free'}</span>
      </div>
      <p className="small muted" style={{ margin: '8px 0 10px' }}>{move.description}</p>
      <div className="row" style={{ gap: 6 }}>
        {!eventOption && <span className={`pill ${CATEGORY[move.category]}`}>{move.category}</span>}
        <span className={`pill ${RISK[move.risk]}`}>{move.risk} risk · {Math.round(move.successProbability * 100)}% to work</span>
        {effectChips(move.effects, move.cost, move.monthlyCostDelta).map((c) => <span key={c} className="pill">{c}</span>)}
        {move.affordable === false && <span className="pill red">Can&apos;t afford</span>}
      </div>
    </button>
  )
}

function Result({ id, result, onNext }) {
  const { report, entry, simulation } = result
  const b = report.breakdown
  const ended = simulation.status !== 'active'
  return (
    <div className="stack lg">
      <div>
        <div className="eyebrow">Month {report.month} — results</div>
        <h1 className="h1" style={{ marginTop: 8 }}>{report.bankrupt ? 'You ran out of money.' : ended ? 'Simulation complete.' : 'Here is what happened.'}</h1>
      </div>
      <div className="card hl"><p className="prose" style={{ color: 'var(--text-primary)' }}>{entry.narrative}</p>{entry.lesson && <p className="small muted" style={{ marginTop: 10 }}>Mentor: {entry.lesson}</p>}</div>

      <div className="grid g4">
        <Stat label="Users" value={num(report.after.users)} delta={`${signed(report.after.users - report.before.users)}`} good={report.after.users >= report.before.users} />
        <Stat label="MRR" value={inr(report.after.MRR)} delta={`${report.after.MRR >= report.before.MRR ? '+' : ''}${inr(report.after.MRR - report.before.MRR)}`} good={report.after.MRR >= report.before.MRR} />
        <Stat label="Cash" value={inr(report.after.cash)} delta={inr(report.after.cash - report.before.cash)} good={report.after.cash >= report.before.cash} />
        <Stat label="Runway" value={runway(report.after)} />
      </div>

      <div className="grid g2">
        <div className="card stack">
          <div className="h2">Your moves</div>
          {report.outcomes.length === 0 && <p className="small dim">You sat this month out.</p>}
          {report.outcomes.map((o) => (
            <div key={o.id} className="row between small">
              <span>{o.kind === 'event' ? 'Event response: ' : ''}{o.title}</span>
              <span className={`pill ${o.skipped ? '' : o.success ? 'green' : 'red'}`}>{o.skipped ? 'Not affordable' : o.success ? `Worked${o.usersGained ? ` · +${num(o.usersGained)} users` : ''}` : 'Underperformed'}</span>
            </div>
          ))}
        </div>
        <div className="card stack">
          <div className="h2">Where the numbers came from</div>
          <div className="row between small"><span className="muted">Users from your moves</span><span className="num">+{num(b.usersFromMoves)}</span></div>
          <div className="row between small"><span className="muted">Word of mouth</span><span className="num">+{num(b.usersOrganic)}</span></div>
          <div className="row between small"><span className="muted">Churned ({pct(b.effectiveChurn)})</span><span className="num">−{num(b.usersChurned)}</span></div>
          <div className="row between small"><span className="muted">Revenue</span><span className="num">{inr(b.revenue)}</span></div>
          <div className="row between small"><span className="muted">Payroll + fixed costs</span><span className="num">−{inr(b.payroll + b.fixedCosts)}</span></div>
          <div className="row between small"><span className="muted">One-off spend</span><span className="num">−{inr(b.oneOffSpend)}</span></div>
        </div>
      </div>

      <div className="row">
        {ended ? (
          <Link href={`/s/${id}/postmortem`} className="btn primary">See your post-mortem →</Link>
        ) : (
          <button className="btn primary" onClick={onNext}>Plan month {simulation.month} →</button>
        )}
        <Link href={`/s/${id}`} className="btn">Back to dashboard</Link>
      </div>
    </div>
  )
}

function Simulate({ id }) {
  const { simulation: sim, loading, error, reload, setSimulation } = useStartup(id)
  const [plan, setPlan] = useState(null)
  const [planError, setPlanError] = useState(null)
  const [picked, setPicked] = useState([])
  const [eventChoice, setEventChoice] = useState(null)
  const [busy, setBusy] = useState(false)
  const [runError, setRunError] = useState(null)
  const [result, setResult] = useState(null)

  const active = sim?.status === 'active'

  const loadPlan = useCallback(async () => {
    setPlanError(null)
    setPlan(null)
    setPicked([])
    setEventChoice(null)
    try {
      setPlan(await api.getPlan(id))
    } catch (err) {
      setPlanError(err)
    }
  }, [id])

  useEffect(() => { if (active && !result) loadPlan() }, [active, result, loadPlan])

  if (loading) return <Loading />
  if (error) return <ErrorBanner error={error} onRetry={reload} />
  if (result) return <Result id={id} result={result} onNext={() => setResult(null)} />
  if (!active) {
    return (
      <div className="card center">
        <div className="h2">This simulation has ended.</div>
        <Link href={`/s/${id}/postmortem`} className="btn primary">See the post-mortem</Link>
      </div>
    )
  }
  if (planError) return <ErrorBanner error={planError} onRetry={loadPlan} />
  if (!plan) return <Loading label={`Working out what's on the table for month ${sim.month}…`} />

  const toggle = (moveId) => setPicked((p) => (p.includes(moveId) ? p.filter((x) => x !== moveId) : p.length >= plan.capacity ? p : [...p, moveId]))
  const spend = plan.actions.filter((a) => picked.includes(a.id)).reduce((s, a) => s + a.cost, 0) + (plan.event?.options.find((o) => o.id === eventChoice)?.cost || 0)
  const overBudget = spend > sim.metrics.cash
  const needsEvent = plan.event && !eventChoice

  const run = async () => {
    setBusy(true)
    setRunError(null)
    try {
      const res = await api.advance(id, { actionIds: picked, eventOptionId: eventChoice })
      setSimulation(res.simulation)
      setResult(res)
    } catch (err) {
      setRunError(err)
      if (err.status === 409) reload()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stack lg">
      <div className="row between">
        <div>
          <div className="eyebrow">Month {plan.month} of {sim.horizon}</div>
          <h1 className="h1" style={{ marginTop: 8 }}>What will you do this month?</h1>
        </div>
        <div className="row">
          <span className="pill">Cash {inr(sim.metrics.cash)}</span>
          <span className="pill">Runway {runway(sim.metrics)}</span>
          <span className="pill">{num(sim.metrics.users)} users</span>
        </div>
      </div>

      <div className="card hl"><p className="prose" style={{ color: 'var(--text-primary)' }}>{plan.briefing}</p></div>

      {plan.event && (
        <div className="card stack" style={{ borderColor: plan.event.severity === 'negative' ? 'var(--red)' : plan.event.severity === 'positive' ? 'var(--green)' : 'var(--blue)' }}>
          <div className="row"><span className={`pill ${plan.event.severity === 'negative' ? 'red' : plan.event.severity === 'positive' ? 'green' : 'blue'}`}>Something happened</span><div className="h2">{plan.event.title}</div></div>
          <p className="prose">{plan.event.description}</p>
          <div className="grid g2">
            {plan.event.options.map((o) => (
              <MoveCard key={o.id} move={o} eventOption selected={eventChoice === o.id} onClick={() => setEventChoice(o.id)} />
            ))}
          </div>
        </div>
      )}

      <div className="stack">
        <div className="row between">
          <div className="h2">Moves on the table</div>
          <span className="small muted">Pick up to {plan.capacity} · {picked.length} chosen · your team size sets this limit</span>
        </div>
        <div className="grid g2">
          {plan.actions.map((a) => {
            const selected = picked.includes(a.id)
            return <MoveCard key={a.id} move={a} selected={selected} disabled={!selected && (picked.length >= plan.capacity || !a.affordable)} onClick={() => toggle(a.id)} />
          })}
        </div>
      </div>

      <ErrorBanner error={runError} />
      {overBudget && <div className="banner error">These choices cost {inr(spend)}, more than the {inr(sim.metrics.cash)} you have. Moves you can&apos;t pay for won&apos;t happen.</div>}

      <div className="row between card tight" style={{ position: 'sticky', bottom: 12 }}>
        <span className="small muted">
          {needsEvent ? 'Decide how to respond to the event first.' : `Spending ${inr(spend)} this month${picked.length === 0 ? ' — doing nothing is allowed, but costs still run' : ''}.`}
        </span>
        <button className="btn primary" disabled={busy || needsEvent} onClick={run}>
          {busy ? <><Spinner /> Running month {plan.month}…</> : `Run month ${plan.month} →`}
        </button>
      </div>
    </div>
  )
}

export default function SimulatePage() {
  const { id } = useParams()
  return <Shell startupId={id}><Simulate id={id} /></Shell>
}
