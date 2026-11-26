'use client'
import { useState } from 'react'
import { useParams } from 'next/navigation'
import { inr } from '../../../../lib/format'
import { useStartup } from '../../../../components/useStartup'
import { Shell, Loading, ErrorBanner } from '../../../../components/ui'
import { Chat } from '../../../../components/Chat'

function Customers({ id }) {
  const { startup, simulation, loading, error, reload } = useStartup(id)
  const [selectedId, setSelectedId] = useState(null)
  if (loading) return <Loading />
  if (error) return <ErrorBanner error={error} onRetry={reload} />

  const persona = startup.personas.find((p) => p.id === selectedId) || startup.personas[0]

  return (
    <div className="stack lg">
      <div>
        <div className="eyebrow">Customer discovery</div>
        <h1 className="h1" style={{ marginTop: 8 }}>Talk to your customers</h1>
        <p className="muted small" style={{ marginTop: 8, maxWidth: 680 }}>
          These people were generated for {startup.name}. They are polite, like real customers — so compliments mean little. Ask what they did last time they had this problem, and what they pay for today. Your current price is {inr(simulation.metrics.price)}/month.
        </p>
      </div>

      <div className="split">
        <div className="stack">
          {startup.personas.map((p) => (
            <button key={p.id} type="button" className={`card tight clickable${p.id === persona.id ? ' selected' : ''}`} onClick={() => setSelectedId(p.id)}>
              <strong>{p.name}</strong>
              <div className="small muted" style={{ marginTop: 4 }}>{p.age} · {p.occupation}</div>
              <div className="tiny dim" style={{ marginTop: 6 }}>Income {p.income}</div>
            </button>
          ))}
        </div>

        <div className="stack">
          <div className="card stack">
            <div className="row between">
              <div className="h2">{persona.name}</div>
              <span className="pill amber">Would pay up to {persona.willingnessToPay}</span>
            </div>
            <div className="small muted">What you know going in:</div>
            <div className="row" style={{ gap: 6 }}>
              {persona.painPoints.map((p) => <span key={p} className="pill">{p}</span>)}
            </div>
          </div>
          <div className="card">
            <Chat
              key={persona.id}
              startupId={id}
              kind="personas"
              targetId={persona.id}
              placeholder={`Ask ${persona.name.split(' ')[0]} something…`}
              empty={`Start the interview. ${persona.name.split(' ')[0]} will answer from their own life.`}
            />
          </div>
        </div>
      </div>
    </div>
  )
}

export default function CustomersPage() {
  const { id } = useParams()
  return <Shell startupId={id}><Customers id={id} /></Shell>
}
