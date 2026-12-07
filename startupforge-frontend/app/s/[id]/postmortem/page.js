'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { api } from '../../../../lib/api'
import { inr, num, pct } from '../../../../lib/format'
import { useStartup } from '../../../../components/useStartup'
import { Shell, Loading, ErrorBanner, Stat, LineChart } from '../../../../components/ui'

const SCORES = [
  ['productInstinct', 'Product instinct'],
  ['financialDiscipline', 'Financial discipline'],
  ['marketAwareness', 'Market awareness'],
  ['resilience', 'Resilience'],
  ['pitchQuality', 'Pitch quality'],
]

function PostMortem({ id }) {
  const { startup, simulation: sim, loading, error, reload } = useStartup(id)
  const [pm, setPm] = useState(null)
  const [pmError, setPmError] = useState(null)
  const ended = sim && sim.status !== 'active'

  const load = useCallback(async () => {
    setPmError(null)
    try {
      setPm(await api.postMortem(id))
    } catch (err) {
      setPmError(err)
    }
  }, [id])

  useEffect(() => { if (ended) load() }, [ended, load])

  if (loading) return <Loading />
  if (error) return <ErrorBanner error={error} onRetry={reload} />
  if (!ended) {
    return (
      <div className="card center">
        <div className="h2">The simulation is still running.</div>
        <p className="muted small">Your post-mortem appears once you finish month {sim.horizon} or run out of money.</p>
        <Link href={`/s/${id}/simulate`} className="btn primary">Play month {sim.month}</Link>
      </div>
    )
  }
  if (pmError) return <ErrorBanner error={pmError} onRetry={load} />
  if (!pm) return <Loading label="Writing your post-mortem…" />

  const { scorecard, text } = pm
  const m = sim.metrics
  const failed = sim.status === 'failed'

  return (
    <div className="stack lg">
      <div>
        <div className="eyebrow" style={{ color: failed ? 'var(--red)' : 'var(--green)' }}>Forge Report · {failed ? 'Ran out of money' : 'Simulation complete'} · {scorecard.stats.monthsSurvived} months</div>
        <h1 className="h1" style={{ marginTop: 8 }}>{startup.name}: the post-mortem</h1>
      </div>

      <div className="card hl stack">
        <div className="row between">
          <div>
            <div className="stat-label">Forge Score</div>
            <div className="stat-value" style={{ fontSize: 44 }}>{scorecard.overall}<span className="muted" style={{ fontSize: 18 }}> / 1000</span></div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="stat-label">Real-world odds</div>
            <div className="stat-value">{scorecard.realWorldProbability}%</div>
          </div>
        </div>
        {text ? <p className="serif" style={{ fontSize: 22, lineHeight: 1.35 }}>&ldquo;{text.verdict}&rdquo;</p> : <p className="small muted">The written verdict is unavailable right now. Your scores below are final. <button className="btn sm" onClick={load}>Retry</button></p>}
      </div>

      <div className="grid g4">
        <Stat label="Final MRR" value={inr(m.MRR)} delta={`${inr(m.ARR)} ARR`} />
        <Stat label="Users" value={num(m.users)} delta={`${pct(m.churn)} monthly churn`} />
        <Stat label="Cash left" value={inr(m.cash)} delta={m.totalRaised ? `${inr(m.totalRaised)} raised` : 'No outside funding'} />
        <Stat label="You still own" value={`${m.founderEquity}%`} delta={`LTV:CAC ${scorecard.stats.ltvToCac}x`} />
      </div>

      <div className="grid g2">
        <div className="card stack">
          <div className="h2">How you did as a founder</div>
          {SCORES.map(([key, label]) => {
            const v = scorecard.founderScore[key]
            return (
              <div key={key}>
                <div className="row between small"><span className="muted">{label}</span><span className="num">{v == null ? 'never pitched' : `${v}/10`}</span></div>
                <div className="bar" style={{ marginTop: 6 }}><div style={{ width: `${(v || 0) * 10}%`, background: v >= 7 ? 'var(--green)' : v >= 4 ? 'var(--amber)' : 'var(--red)' }} /></div>
              </div>
            )
          })}
          <p className="small dim">Scores are calculated from what happened in your simulation, not from opinion: lowest runway {scorecard.stats.minRunwayMonths} months, {pct(scorecard.stats.monthlyUserGrowth)} average monthly user growth.</p>
        </div>
        <div className="card stack">
          <div className="h2">MRR over time</div>
          <LineChart data={sim.history.map((h) => h.metrics.MRR)} height={170} />
        </div>
      </div>

      {text && (
        <div className="grid g2">
          <div className="card stack">
            <div className="h2">What happened</div>
            <p className="prose">{text.summary}</p>
            <div className="small"><span className="pill green" style={{ marginRight: 8 }}>Best call</span>{text.bestDecision}</div>
            <div className="small"><span className="pill red" style={{ marginRight: 8 }}>Worst call</span>{text.worstDecision}</div>
          </div>
          <div className="card stack">
            <div className="h2">Next time</div>
            {text.nextTime.map((t, i) => <div key={i} className="small"><span className="pill amber" style={{ marginRight: 8 }}>{i + 1}</span>{t}</div>)}
          </div>
        </div>
      )}

      <div className="row">
        <Link href="/create" className="btn primary">Start a new startup</Link>
        <Link href="/gym" className="btn">Train in the Founder Gym</Link>
        <Link href="/leaderboard" className="btn">Leaderboard</Link>
      </div>
    </div>
  )
}

export default function PostMortemPage() {
  const { id } = useParams()
  return <Shell startupId={id}><PostMortem id={id} /></Shell>
}
