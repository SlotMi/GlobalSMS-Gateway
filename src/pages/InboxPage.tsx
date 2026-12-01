import { useEffect, useState } from 'react'
import { List, RowComponentProps } from 'react-window'
import { toast } from 'sonner'
import { useAuthStore } from '../store/auth'

export function InboxPage() {
  const token = useAuthStore((s) => s.session!.token)
  const [threads, setThreads] = useState<any[]>([])
  const [selectedPhone, setSelectedPhone] = useState<string | null>(null)
  const [messages, setMessages] = useState<any[]>([])
  const [reply, setReply] = useState('')
  const [newPhone, setNewPhone] = useState('')

  const loadThreads = async () => setThreads(await window.api.sms.threads(token))
  useEffect(() => {
    loadThreads()
    const unsub = window.api.sms.onInbound(() => {
      loadThreads()
      if (selectedPhone) {
        window.api.sms.threadMessages(token, selectedPhone).then(setMessages)
      }
    })
    return () => unsub()
  }, [token, selectedPhone])

  const openThread = async (phone: string) => {
    setSelectedPhone(phone)
    setMessages(await window.api.sms.threadMessages(token, phone))
  }

  const handleSend = async () => {
    const target = selectedPhone || newPhone.trim()
    if (!target || !reply.trim()) return toast.error('Phone and message required')
    const res = await window.api.sms.sendDirect(token, target, reply)
    if (res.status === 'sent') {
      toast.success('Sent')
      setReply('')
      setNewPhone('')
      await loadThreads()
      await openThread(target)
    } else {
      toast.error(`Send failed: ${res.error ?? res.status}`)
    }
  }

  const ThreadRow = ({ index, style }: RowComponentProps<Record<string, never>>) => {
    const t = threads[index]
    if (!t) return null
    return (
      <div
        style={{
          ...style,
          padding: '8px 10px',
          borderRadius: 8,
          cursor: 'pointer',
          background: selectedPhone === t.phone ? 'var(--surface-2)' : 'transparent',
          borderBottom: '1px solid var(--border)',
        }}
        onClick={() => openThread(t.phone)}
      >
        <strong style={{ fontSize: 13 }}>{t.phone}</strong>
        <div style={{ fontSize: 12, color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {t.last_message}
        </div>
      </div>
    )
  }

  return (
    <div>
      <h1>Two-Way SMS Inbox ({threads.length})</h1>
      <div style={{ display: 'grid', gridTemplateColumns: '300px 1fr', gap: 16 }}>
        <div className="card">
          <h3>Conversations</h3>
          <input
            style={{ marginBottom: 8 }}
            placeholder="New phone (+2010...)"
            value={newPhone}
            onChange={(e) => { setNewPhone(e.target.value); setSelectedPhone(null) }}
          />
          <List rowComponent={ThreadRow} rowCount={threads.length} rowHeight={56} rowProps={{}} style={{ height: 400, width: '100%' }} />
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', height: 520 }}>
          <h3>{selectedPhone || newPhone || 'Select a conversation'}</h3>
          <div style={{ flex: 1, overflowY: 'auto', marginBottom: 12 }}>
            {messages.map((m) => (
              <div
                key={m.id}
                style={{
                  textAlign: m.direction === 'outbound' ? 'right' : 'left',
                  margin: '8px 0',
                }}
              >
                <span
                  style={{
                    display: 'inline-block',
                    padding: '8px 12px',
                    borderRadius: 12,
                    background: m.direction === 'outbound' ? 'var(--primary)' : 'var(--surface-2)',
                    maxWidth: '75%',
                  }}
                >
                  {m.body}
                </span>
              </div>
            ))}
          </div>
          <div className="row">
            <input placeholder="Type SMS reply..." value={reply} onChange={(e) => setReply(e.target.value)} />
            <button className="btn" onClick={handleSend}>Send</button>
          </div>
        </div>
      </div>
    </div>
  )
}
