'use client'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { api } from '../../lib/api'
import { Shell, Field, Spinner } from '../../components/ui'

const FUNDING = [
  { id: 'bootstrapped', label: 'Bootstrapped', detail: '₹5 lakh of your own savings. Every rupee counts.' },
  { id: 'friends_family', label: 'Friends & family', detail: '₹25 lakh to get going. Tight but workable.' },
  { id: 'pre_seed', label: 'Pre-seed round', detail: '₹75 lakh in the bank. Room to experiment.' },
]

const HORIZONS = [12, 18, 24]

function CreateForm() {
  const router = useRouter()
  const [form, setForm] = useState({ name: '', description: '', industry: '', targetAudience: '', market: 'India', fundingPreset: 'friends_family', horizon: 12 })
  const [errors, setErrors] = useState({})
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  const submit = async (e) => {
    e.preventDefault()
    setError(null)
    setErrors({})
    setBusy(true)
    try {
      const { startup } = await api.createStartup(form)
      router.push(`/s/${startup.id}`)
    } catch (err) {
      if (err.details?.length) setErrors(Object.fromEntries(err.details.map((d) => [d.field, d.message])))
      setError(err)
      setBusy(false)
    }
  }

  return (
    <form className="stack lg" onSubmit={submit}>
      <div>
        <div className="eyebrow">New simulation</div>
        <h1 className="h1" style={{ marginTop: 8 }}>What are you building?</h1>
        <p className="muted small" style={{ marginTop: 8 }}>
          Be specific. Everything that follows — the market read, your customers, the investors you meet and the moves on offer each month — is generated from what you write here.
        </p>
      </div>

      <div className="card stack">
        <Field label="Startup name" error={errors.name}>
          <input className="input" value={form.name} onChange={set('name')} maxLength={80} required />
        </Field>
        <Field label="What does it do?" error={errors.description} hint="Who has the problem, what you do about it, and how you make money.">
          <textarea className="textarea" value={form.description} onChange={set('description')} maxLength={1000} required />
        </Field>
        <div className="grid g2">
          <Field label="Industry" error={errors.industry}>
            <input className="input" value={form.industry} onChange={set('industry')} maxLength={80} required />
          </Field>
          <Field label="Market / geography" error={errors.market}>
            <input className="input" value={form.market} onChange={set('market')} maxLength={80} required />
          </Field>
        </div>
        <Field label="Target customers" error={errors.targetAudience}>
          <input className="input" value={form.targetAudience} onChange={set('targetAudience')} maxLength={300} required />
        </Field>
      </div>

      <div className="stack">
        <div className="h2">Starting capital</div>
        <div className="grid g3">
          {FUNDING.map((f) => (
            <button type="button" key={f.id} className={`card tight clickable${form.fundingPreset === f.id ? ' selected' : ''}`} onClick={() => setForm((x) => ({ ...x, fundingPreset: f.id }))}>
              <div style={{ fontWeight: 700 }}>{f.label}</div>
              <div className="small muted" style={{ marginTop: 6 }}>{f.detail}</div>
            </button>
          ))}
        </div>
      </div>

      <div className="stack">
        <div className="h2">How long will you run it?</div>
        <div className="row">
          {HORIZONS.map((h) => (
            <button type="button" key={h} className={`btn${form.horizon === h ? ' primary' : ''}`} onClick={() => setForm((x) => ({ ...x, horizon: h }))}>
              {h} months
            </button>
          ))}
        </div>
      </div>

      {error && !error.details?.length && <div className="banner error" role="alert">{error.message}</div>}

      <button className="btn primary" type="submit" disabled={busy}>
        {busy ? <><Spinner /> Analysing your market and building the simulation… (about 15 seconds)</> : 'Build my simulation →'}
      </button>
    </form>
  )
}

export default function CreatePage() {
  return <Shell narrow><CreateForm /></Shell>
}
