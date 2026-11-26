'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { api } from '../../lib/api'
import { inr, num, runway } from '../../lib/format'
import { useAuth } from '../../components/AuthProvider'
import { Shell, Loading, ErrorBanner } from '../../components/ui'

const STATUS = {
  active: { label: 'Running', cls: 'amber' },
  completed: { label: 'Completed', cls: 'green' },
  failed: { label: 'Ran out of money', cls: 'red' },
}

function StartupList() {
  const { user } = useAuth()
  const [startups, setStartups] = useState(null)
  const [error, setError] = useState(null)
  const [deleting, setDeleting] = useState(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      setStartups(await api.listStartups())
    } catch (err) {
      setError(err)
    }
  }, [])

  useEffect(() => { if (user) load() }, [user, load])

  const remove = async (s) => {
    if (!window.confirm(`Delete "${s.name}" and its whole simulation? This cannot be undone.`)) return
    setDeleting(s.id)
    try {
      await api.deleteStartup(s.id)
      setStartups((list) => list.filter((x) => x.id !== s.id))
    } catch (err) {
      setError(err)
    } finally {
      setDeleting(null)
    }
  }

  if (!startups && !error) return <Loading label="Loading your startups…" />

  return (
    <div className="stack lg">
      <div className="row between">
        <div>
          <div className="eyebrow">Your portfolio</div>
          <h1 className="h1" style={{ marginTop: 8 }}>My startups</h1>
        </div>
        <Link href="/create" className="btn primary">+ New startup</Link>
      </div>

      <ErrorBanner error={error} onRetry={load} />

      {startups?.length === 0 && (
        <div className="card center">
          <div className="h2">No startups yet</div>
          <p className="muted small" style={{ maxWidth: 420 }}>
            Describe an idea and StartupForge builds its market, customers, investors and economics, then lets you run it month by month.
          </p>
          <Link href="/create" className="btn primary">Create your first startup</Link>
        </div>
      )}

      <div className="grid g2">
        {startups?.map((s) => {
          const st = STATUS[s.status] || STATUS.active
          const href = s.status === 'active' ? `/s/${s.id}` : `/s/${s.id}/postmortem`
          return (
            <div key={s.id} className="card stack">
              <div className="row between">
                <Link href={`/s/${s.id}`} className="h2">{s.name}</Link>
                <span className={`pill ${st.cls}`}>{st.label}</span>
              </div>
              <p className="muted small">{s.description}</p>
              <div className="row tiny dim">
                <span>{s.industry}</span><span>·</span><span>{s.market}</span><span>·</span>
                <span>Month {Math.min(s.month, s.horizon)} of {s.horizon}</span>
              </div>
              {s.metrics && (
                <div className="grid g4">
                  <div><div className="stat-label">MRR</div><div className="num">{inr(s.metrics.MRR)}</div></div>
                  <div><div className="stat-label">Users</div><div className="num">{num(s.metrics.users)}</div></div>
                  <div><div className="stat-label">Cash</div><div className="num">{inr(s.metrics.cash)}</div></div>
                  <div><div className="stat-label">{s.score != null ? 'Score' : 'Runway'}</div><div className="num">{s.score != null ? `${s.score}/1000` : runway(s.metrics)}</div></div>
                </div>
              )}
              <div className="row between">
                <Link href={href} className="btn sm primary">{s.status === 'active' ? 'Continue' : 'See result'}</Link>
                <button className="btn sm danger" disabled={deleting === s.id} onClick={() => remove(s)}>
                  {deleting === s.id ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export default function StartupsPage() {
  return <Shell><StartupList /></Shell>
}
