export function inr(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '—'
  const v = Number(n)
  const sign = v < 0 ? '-' : ''
  const a = Math.abs(v)
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(a >= 1e8 ? 1 : 2)}Cr`
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(1)}L`
  if (a >= 1e3) return `${sign}₹${(a / 1e3).toFixed(a >= 1e4 ? 0 : 1)}K`
  return `${sign}₹${Math.round(a)}`
}

export const num = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('en-IN'))
export const pct = (fraction, digits = 1) => (fraction === null || fraction === undefined ? '—' : `${(Number(fraction) * 100).toFixed(digits)}%`)
export const runway = (m) => (!m ? '—' : m.defaultAlive ? 'Profitable' : `${m.runwayMonths} mo`)
export const signed = (n) => `${n > 0 ? '+' : ''}${num(n)}`
