'use client'
import { useCallback, useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { inr } from '../../lib/format'
import { useAuth } from '../../components/AuthProvider'
import { Shell, Loading, ErrorBanner } from '../../components/ui'

function Leaderboard() {
  const { user } = useAuth()
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      setRows(await api.leaderboard())
    } catch (err) {
      setError(err)
    }
  }, [])

  useEffect(() => { if (user) load() }, [user, load])

  if (error) return <ErrorBanner error={error} onRetry={load} />
  if (!rows) return <Loading />

  return (
    <div className="stack lg">
      <div>
        <div className="eyebrow">Hall of founders</div>
        <h1 className="h1" style={{ marginTop: 8 }}>Leaderboard</h1>
        <p className="muted small" style={{ marginTop: 8, maxWidth: 640 }}>
          Finished simulations, ranked by Forge Score. Scores are computed from each run&apos;s actual numbers, so they are comparable across startups.
        </p>
      </div>
      <div className="card">
        {rows.length === 0 ? (
          <p className="small dim">No finished simulations yet. Complete one to claim first place.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>#</th><th>Founder</th><th>Startup</th><th>Industry</th><th>Outcome</th><th>Final MRR</th><th>Forge Score</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.rank} className={r.founder === user.name ? 'me' : ''}>
                    <td className="num">{r.rank}</td>
                    <td>{r.founder}</td>
                    <td>{r.startup}</td>
                    <td className="muted">{r.industry}</td>
                    <td><span className={`pill ${r.status === 'failed' ? 'red' : 'green'}`}>{r.status === 'failed' ? `Failed in month ${r.months}` : `Survived ${r.months} months`}</span></td>
                    <td className="num">{inr(r.MRR)}</td>
                    <td className="num"><strong>{r.score}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

export default function LeaderboardPage() {
  return <Shell><Leaderboard /></Shell>
}
