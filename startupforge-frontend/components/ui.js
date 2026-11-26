'use client'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useAuth, useRequireAuth } from './AuthProvider'

export function Spinner() {
  return <span className="spinner" aria-label="Loading" />
}

export function Loading({ label = 'Loading…' }) {
  return (
    <div className="center">
      <Spinner />
      <span className="muted small">{label}</span>
    </div>
  )
}

export function ErrorBanner({ error, onRetry }) {
  if (!error) return null
  return (
    <div className="banner error row between" role="alert">
      <span>{error.message || String(error)}</span>
      {onRetry && <button className="btn sm" onClick={onRetry}>Try again</button>}
    </div>
  )
}

export function Stat({ label, value, delta, good }) {
  return (
    <div className="card tight">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {delta ? <div className={`stat-delta ${good === undefined ? 'muted' : good ? 'up' : 'down'}`}>{delta}</div> : null}
    </div>
  )
}

export function Field({ label, error, hint, children }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      {children}
      {hint && !error ? <span className="tiny dim">{hint}</span> : null}
      {error ? <span className="field-error">{error}</span> : null}
    </label>
  )
}

/** Simple line chart, no dependencies. */
export function LineChart({ data, color = 'var(--amber)', height = 120 }) {
  if (!data || data.length < 2) {
    return <div className="center dim small" style={{ padding: 24, height }}>Play a month to see this chart.</div>
  }
  const w = 600
  const max = Math.max(...data)
  const min = Math.min(...data, 0)
  const range = max - min || 1
  const pts = data.map((v, i) => [(i / (data.length - 1)) * w, height - 8 - ((v - min) / range) * (height - 16)])
  const line = pts.map((p) => p.join(',')).join(' ')
  return (
    <svg viewBox={`0 0 ${w} ${height}`} width="100%" height={height} preserveAspectRatio="none" role="img">
      <polygon points={`0,${height} ${line} ${w},${height}`} fill={color} opacity="0.08" />
      <polyline points={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function NavLink({ href, exact, children }) {
  const pathname = usePathname()
  const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`)
  return <Link href={href} className={`navlink${active ? ' active' : ''}`}>{children}</Link>
}

/**
 * Frame for every signed-in page: top navigation, optional per-startup
 * sub-navigation, and the sign-in guard.
 */
export function Shell({ children, startupId, narrow }) {
  const { user, loading } = useRequireAuth()
  const { logout } = useAuth()
  const router = useRouter()
  if (loading || !user) return <Loading />
  const base = startupId ? `/s/${startupId}` : null
  return (
    <div className="shell">
      <nav className="topnav">
        <Link href="/startups" className="brand">Startup<span>Forge</span></Link>
        <div className="navlinks">
          <NavLink href="/startups">My startups</NavLink>
          <NavLink href="/gym">Founder Gym</NavLink>
          <NavLink href="/leaderboard">Leaderboard</NavLink>
        </div>
        <span className="small muted">{user.name}</span>
        <button className="btn sm ghost" onClick={async () => { await logout(); router.replace('/') }}>Sign out</button>
      </nav>
      {base && (
        <div className="subnav">
          <NavLink href={base} exact>Dashboard</NavLink>
          <NavLink href={`${base}/simulate`}>Run month</NavLink>
          <NavLink href={`${base}/customers`}>Customers</NavLink>
          <NavLink href={`${base}/investors`}>Investors</NavLink>
          <NavLink href={`${base}/postmortem`}>Post-mortem</NavLink>
        </div>
      )}
      <main className={`page${narrow ? ' narrow' : ''}`}>{children}</main>
    </div>
  )
}
