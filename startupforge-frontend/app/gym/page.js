'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { api } from '../../lib/api'
import { num } from '../../lib/format'
import { useAuth } from '../../components/AuthProvider'
import { Shell, Loading, ErrorBanner } from '../../components/ui'

const BLURB = {
  unit_economics: 'Work out CAC, LTV and payback from a real-looking month of numbers.',
  red_flag: 'Find the one thing in a term sheet, contract or metrics update that should worry you.',
  says_vs_means: 'A customer says something nice. Decide what it actually tells you.',
  prioritize: 'Five things need doing and you can only start one. Order them.',
  fermi: 'Estimate a market from first principles. Order of magnitude wins.',
  pitch30: 'Compress a whole company into 30 words an investor would remember.',
}

function Gym() {
  const { user } = useAuth()
  const [overview, setOverview] = useState(null)
  const [board, setBoard] = useState(null)
  const [error, setError] = useState(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const [o, b] = await Promise.all([api.gym(), api.gymLeaderboard()])
      setOverview(o)
      setBoard(b)
    } catch (err) {
      setError(err)
    }
  }, [])

  useEffect(() => { if (user) load() }, [user, load])

  if (error) return <ErrorBanner error={error} onRetry={load} />
  if (!overview) return <Loading />

  const { rank } = overview
  return (
    <div className="stack lg">
      <div className="row between">
        <div>
          <div className="eyebrow">Founder Gym</div>
          <h1 className="h1" style={{ marginTop: 8 }}>Five minutes a day makes a sharper founder.</h1>
          <p className="muted small" style={{ marginTop: 8, maxWidth: 640 }}>
            Every drill is generated fresh, so you never see the same one twice. They get harder as you get better.
          </p>
        </div>
      </div>

      <div className="grid g4">
        <div className="card tight">
          <div className="stat-label">Daily streak</div>
          <div className="stat-value">🔥 {overview.streak}</div>
          <div className={`stat-delta ${overview.playedToday ? 'up' : 'muted'}`}>{overview.playedToday ? 'Done for today' : overview.streak ? 'Play today to keep it' : 'Start one today'}</div>
        </div>
        <div className="card tight">
          <div className="stat-label">Founder level</div>
          <div className="stat-value">{rank.level}</div>
          <div className="bar" style={{ marginTop: 8 }}><div style={{ width: `${(rank.xpIntoLevel / rank.xpForLevel) * 100}%` }} /></div>
          <div className="stat-delta muted">{num(rank.xpIntoLevel)} / {num(rank.xpForLevel)} XP</div>
        </div>
        <div className="card tight">
          <div className="stat-label">Total XP</div>
          <div className="stat-value">{num(overview.xp)}</div>
          <div className="stat-delta muted">Best streak {overview.bestStreak}</div>
        </div>
        <div className="card tight">
          <div className="stat-label">This week</div>
          <div className="stat-value">{num(overview.weeklyXp)}</div>
          <div className="stat-delta muted">XP in the weekly league</div>
        </div>
      </div>

      <div className="grid g3">
        {overview.games.map((g) => (
          <Link key={g.id} href={`/gym/${g.id}`} className="card clickable stack">
            <div className="row between">
              <span className="pill amber">{g.skill}</span>
              <span className="pill">Level {g.level}</span>
            </div>
            <div className="h2">{g.title}</div>
            <p className="small muted">{BLURB[g.id]}</p>
            <div className="tiny dim">{g.played ? `${g.played} played · ${Math.round(g.avgScore * 100)}% average` : 'Not played yet'}</div>
          </Link>
        ))}
      </div>

      <div className="card stack">
        <div className="row between"><div className="h2">Weekly league</div><span className="tiny dim">{board.week} · resets every Monday (UTC)</span></div>
        {board.entries.length === 0 ? (
          <p className="small dim">Nobody has scored this week. Play a drill and you are in first place.</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>#</th><th>Founder</th><th>Streak</th><th>XP this week</th></tr></thead>
              <tbody>
                {board.entries.map((e) => (
                  <tr key={e.rank} className={e.you ? 'me' : ''}>
                    <td className="num">{e.rank}</td><td>{e.name}{e.you ? ' (you)' : ''}</td><td className="num">🔥 {e.streak}</td><td className="num">{num(e.weeklyXp)}</td>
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

export default function GymPage() {
  return <Shell><Gym /></Shell>
}
