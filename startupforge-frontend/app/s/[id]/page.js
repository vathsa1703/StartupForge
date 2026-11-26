'use client'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { inr, num, pct, runway } from '../../../lib/format'
import { useStartup } from '../../../components/useStartup'
import { Shell, Loading, ErrorBanner, Stat, LineChart } from '../../../components/ui'

function Dashboard({ id }) {
  const { startup, simulation: sim, loading, error, reload } = useStartup(id)
  if (loading) return <Loading />
  if (error) return <ErrorBanner error={error} onRetry={reload} />

  const m = sim.metrics
  const history = sim.history
  const prev = history.length > 1 ? history[history.length - 2].metrics : null
  const delta = (key, fmt = num) => (prev ? `${m[key] - prev[key] >= 0 ? '+' : ''}${fmt(m[key] - prev[key])} vs last month` : null)
  const ended = sim.status !== 'active'
  const raised = startup.investors.filter((i) => i.status === 'invested')
  const openOffers = startup.investors.filter((i) => i.offer)

  return (
    <div className="stack lg">
      <div className="row between">
        <div>
          <div className="eyebrow">{startup.industry} · {startup.market} · {startup.economics?.businessModel}</div>
          <h1 className="h1" style={{ marginTop: 8 }}>{startup.name}</h1>
          <p className="muted small" style={{ marginTop: 6, maxWidth: 640 }}>{startup.description}</p>
        </div>
        {ended ? (
          <Link href={`/s/${id}/postmortem`} className="btn primary">See the post-mortem →</Link>
        ) : (
          <Link href={`/s/${id}/simulate`} className="btn primary">Play month {sim.month} of {sim.horizon} →</Link>
        )}
      </div>

      {ended && (
        <div className={`banner ${sim.status === 'failed' ? 'error' : 'ok'}`}>
          {sim.status === 'failed' ? 'The company ran out of money.' : `You made it through all ${sim.horizon} months.`} Final score: {sim.score}/1000.
        </div>
      )}
      {openOffers.length > 0 && !ended && (
        <div className="banner info row between">
          <span>{openOffers.map((i) => i.name).join(', ')} {openOffers.length > 1 ? 'have' : 'has'} an offer waiting. Offers lapse after a month.</span>
          <Link href={`/s/${id}/investors`} className="btn sm">Review</Link>
        </div>
      )}

      <div className="grid g4">
        <Stat label="MRR" value={inr(m.MRR)} delta={delta('MRR', inr)} good={prev ? m.MRR >= prev.MRR : undefined} />
        <Stat label="Users" value={num(m.users)} delta={`${num(m.customers)} paying at ${inr(m.price)}/mo`} />
        <Stat label="Cash in bank" value={inr(m.cash)} delta={m.defaultAlive ? 'Profitable' : `Burning ${inr(m.netBurn)}/mo`} good={m.defaultAlive} />
        <Stat label="Runway" value={runway(m)} delta={m.defaultAlive ? 'Default alive' : m.runwayMonths < 4 ? 'Danger zone' : 'months of cash left'} good={m.defaultAlive || m.runwayMonths >= 6} />
        <Stat label="Monthly churn" value={pct(m.churn)} delta={prev ? `${m.churn <= prev.churn ? 'improving' : 'worsening'}` : null} good={prev ? m.churn <= prev.churn : undefined} />
        <Stat label="CAC → LTV" value={`${inr(m.CAC)} → ${inr(m.LTV)}`} delta="per user acquired → per paying customer" />
        <Stat label="Team" value={m.teamSize} delta={`${sim.capacity} moves per month`} />
        <Stat label="Your equity" value={`${m.founderEquity}%`} delta={m.totalRaised ? `${inr(m.totalRaised)} raised` : 'No outside money yet'} />
      </div>

      <div className="grid g2">
        <div className="card stack">
          <div className="row between"><div className="h2">MRR</div><span className="num muted small">{inr(m.MRR)}</span></div>
          <LineChart data={history.map((h) => h.metrics.MRR)} />
        </div>
        <div className="card stack">
          <div className="row between"><div className="h2">Cash</div><span className="num muted small">{inr(m.cash)}</span></div>
          <LineChart data={[startup.economics.startingCash, ...history.map((h) => h.metrics.cash)]} color="var(--blue)" />
        </div>
      </div>

      <div className="grid g2">
        <div className="card stack">
          <div className="h2">Product & brand</div>
          <div>
            <div className="row between small"><span className="muted">Product quality</span><span className="num">{m.quality}/100</span></div>
            <div className="bar" style={{ marginTop: 6 }}><div style={{ width: `${m.quality}%` }} /></div>
          </div>
          <div>
            <div className="row between small"><span className="muted">Brand awareness</span><span className="num">{m.brand}/100</span></div>
            <div className="bar" style={{ marginTop: 6 }}><div style={{ width: `${m.brand}%`, background: 'var(--blue)' }} /></div>
          </div>
          <p className="small dim">Quality drives word of mouth and churn. Brand makes paid acquisition cheaper. Both decay if you ignore them.</p>
        </div>
        <div className="card stack">
          <div className="row between"><div className="h2">Cap table</div><Link href={`/s/${id}/investors`} className="btn sm">Investors</Link></div>
          <div className="row between small"><span>You</span><span className="num">{m.founderEquity}%</span></div>
          {raised.map((i) => (
            <div key={i.id} className="row between small"><span className="muted">{i.name}{i.firm ? ` · ${i.firm}` : ''}</span><span className="num">{inr(i.invested.amount)} for {i.invested.equity}%</span></div>
          ))}
          {raised.length === 0 && <p className="small dim">Nobody has invested yet. Investors decide on your real numbers, so build traction before you pitch.</p>}
        </div>
      </div>

      <div className="card stack">
        <div className="h2">Month by month</div>
        {history.length === 0 && <p className="small dim">Nothing yet. Play your first month.</p>}
        {[...history].reverse().map((h) => (
          <div key={h.month} className="stack sm" style={{ paddingTop: 14, borderTop: '1px solid var(--border-subtle)' }}>
            <div className="row between">
              <span className="pill amber">Month {h.month}</span>
              <span className="num small muted">{num(h.metrics.users)} users · {inr(h.metrics.MRR)} MRR · {inr(h.metrics.cash)} cash</span>
            </div>
            <p className="prose">{h.narrative}</p>
            <div className="row">
              {h.actions.map((a) => (
                <span key={a.id} className={`pill ${a.skipped ? '' : a.success ? 'green' : 'red'}`}>{a.title}{a.skipped ? ' · not affordable' : a.success ? '' : ' · underperformed'}</span>
              ))}
              {h.event && <span className="pill blue">Event: {h.event.title} → {h.event.chosen}</span>}
            </div>
            {h.lesson && <p className="small dim">Mentor: {h.lesson}</p>}
          </div>
        ))}
      </div>

      <div className="grid g2">
        <div className="card stack">
          <div className="h2">Market</div>
          <p className="prose">{startup.marketAnalysis.summary}</p>
          {['TAM', 'SAM', 'SOM'].map((k) => (
            <div key={k} className="small"><span className="pill" style={{ marginRight: 8 }}>{k}</span><span className="muted">{startup.marketAnalysis[k]}</span></div>
          ))}
          <p className="small dim">Economics: {startup.economics.rationale}</p>
          <p className="tiny dim">The market read is an AI estimate. Check any figure you rely on before using it outside the game.</p>
        </div>
        <div className="card stack">
          <div className="h2">Competitors & risks</div>
          {startup.marketAnalysis.competitors.map((c) => (
            <div key={c.name} className="small">
              <strong>{c.name}</strong>
              <div className="muted">Strong: {c.strengths.join(', ')}. Weak: {c.weaknesses.join(', ')}.</div>
            </div>
          ))}
          {startup.marketAnalysis.risks.map((r) => (
            <div key={r.title} className="small"><span className="pill red" style={{ marginRight: 8 }}>Risk</span><strong>{r.title}</strong> <span className="muted">— {r.description}</span></div>
          ))}
        </div>
      </div>
    </div>
  )
}

export default function StartupPage() {
  const { id } = useParams()
  return <Shell startupId={id}><Dashboard id={id} /></Shell>
}
