'use client'
import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { ErrorBanner, Spinner } from './ui'

/**
 * Conversation with an AI customer or investor. History is stored on the
 * server; `refreshKey` reloads it after something else adds messages (a pitch).
 */
export function Chat({ startupId, kind, targetId, placeholder, empty, refreshKey }) {
  const [messages, setMessages] = useState(null)
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState(null)
  const logRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    setMessages(null)
    setError(null)
    api.chatHistory(startupId, kind, targetId)
      .then((m) => { if (!cancelled) setMessages(m) })
      .catch((err) => { if (!cancelled) { setError(err); setMessages([]) } })
    return () => { cancelled = true }
  }, [startupId, kind, targetId, refreshKey])

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight })
  }, [messages, sending])

  const send = async (e) => {
    e.preventDefault()
    const message = text.trim()
    if (!message || sending) return
    setError(null)
    setSending(true)
    setText('')
    setMessages((m) => [...(m || []), { role: 'user', content: message }])
    try {
      const res = await api.chat(startupId, kind, targetId, message)
      setMessages(res.messages)
    } catch (err) {
      setError(err)
      setText(message) // give the message back so it isn't lost
      setMessages((m) => m.slice(0, -1))
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="chat">
      <div className="chat-log" ref={logRef} aria-live="polite">
        {messages === null && <div className="center"><Spinner /></div>}
        {messages?.length === 0 && !sending && <div className="center dim small">{empty}</div>}
        {messages?.map((m, i) => <div key={i} className={`bubble ${m.role}`}>{m.content}</div>)}
        {sending && <div className="bubble assistant"><Spinner /></div>}
      </div>
      <ErrorBanner error={error} />
      <form className="chat-form" onSubmit={send} style={{ marginTop: 10 }}>
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} maxLength={2000} disabled={sending} />
        <button className="btn primary" type="submit" disabled={sending || !text.trim()}>Send</button>
      </form>
    </div>
  )
}
