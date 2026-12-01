import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useAuthStore } from '../store/auth'

interface LogEntry {
  id: string
  ts: string
  level: 'info' | 'warn' | 'error' | 'success'
  source: string
  message: string
}

interface ThroughputSnap {
  ts: string
  smsPerMinute: number
  activeQueueSize: number
}

function levelColor(level: string): string {
  switch (level) {
    case 'success': return '#22c55e'
    case 'warn': return '#f59e0b'
    case 'error': return '#ef4444'
    default: return '#94a3b8'
  }
}

export function LiveLogsPage() {
  const token = useAuthStore((s) => s.session!.token)
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [throughput, setThroughput] = useState<ThroughputSnap | null>(null)
  const [filterLevel, setFilterLevel] = useState<'all' | 'info' | 'warn' | 'error' | 'success'>('all')
  const [filterSource, setFilterSource] = useState('')
  const [autoScroll, setAutoScroll] = useState(true)
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // Load buffer from backend on mount
    window.api.logs.getBuffer(token).then((buf: any[]) => {
      setLogs(buf.slice(-500))
    }).catch(() => {})

    window.api.throughput.getHistory(token).then((hist: any[]) => {
      if (hist.length > 0) setThroughput(hist.at(-1))
    }).catch(() => {})

    // Subscribe to live entries
    const unsubLog = window.api.logs.onEntry((entry: any) => {
      setLogs((prev) => {
        const next = [...prev, entry]
        return next.length > 500 ? next.slice(-500) : next
      })
    })
    const unsubThru = window.api.throughput.onSnapshot((snap: any) => {
      setThroughput(snap)
    })
    const unsubAlert = window.api.health.onAlert((alert: any) => {
      toast.error(`⚠ Gateway "${alert.name}" DOWN: ${alert.error}`)
    })
    return () => { unsubLog(); unsubThru(); unsubAlert() }
  }, [token])

  useEffect(() => {
    if (autoScroll) bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [logs, autoScroll])

  const filtered = logs.filter((l) => {
    if (filterLevel !== 'all' && l.level !== filterLevel) return false
    if (filterSource && !l.source.toLowerCase().includes(filterSource.toLowerCase())) return false
    return true
  })

  const handleClear = async () => {
    await window.api.logs.clearBuffer(token)
    setLogs([])
    toast.success('Log buffer cleared')
  }

  const handleHealthCheck = async () => {
    toast.info('Running gateway health checks…')
    const results = await window.api.health.checkAll(token)
    const down = results.filter((r: any) => !r.ok)
    if (down.length === 0) toast.success(`All ${results.length} gateways healthy`)
    else toast.error(`${down.length} gateway(s) DOWN: ${down.map((r: any) => r.name).join(', ')}`)
  }

  return (
    <div>
      <h1>Live Monitoring Logs</h1>

      {/* Throughput widget */}
      <div style={{ display: 'flex', gap: 16, marginBottom: 20 }}>
        <div className="card" style={{ flex: 1, textAlign: 'center', padding: '12px 24px' }}>
          <div style={{ fontSize: 32, fontWeight: 700, color: 'var(--accent)' }}>
            {throughput?.smsPerMinute ?? 0}
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>SMS / min</div>
        </div>
        <div className="card" style={{ flex: 1, textAlign: 'center', padding: '12px 24px' }}>
          <div style={{ fontSize: 32, fontWeight: 700, color: 'var(--warning, #f59e0b)' }}>
            {throughput?.activeQueueSize ?? 0}
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>Queue size</div>
        </div>
        <div className="card" style={{ flex: 1, textAlign: 'center', padding: '12px 24px' }}>
          <div style={{ fontSize: 24, fontWeight: 600 }}>{filtered.length}</div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>Log entries</div>
        </div>
      </div>

      {/* Controls */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          <select value={filterLevel} onChange={(e) => setFilterLevel(e.target.value as any)} style={{ width: 120 }}>
            <option value="all">All Levels</option>
            <option value="info">Info</option>
            <option value="success">Success</option>
            <option value="warn">Warning</option>
            <option value="error">Error</option>
          </select>
          <input
            placeholder="Filter by source…"
            value={filterSource}
            onChange={(e) => setFilterSource(e.target.value)}
            style={{ width: 180 }}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
            <input type="checkbox" checked={autoScroll} onChange={(e) => setAutoScroll(e.target.checked)} />
            Auto-scroll
          </label>
          <button className="btn btn-secondary" onClick={handleClear}>Clear Buffer</button>
          <button className="btn" onClick={handleHealthCheck}>Run Health Check Now</button>
        </div>
      </div>

      {/* Log terminal */}
      <div
        style={{
          background: '#0d1117',
          borderRadius: 8,
          padding: 16,
          fontFamily: 'monospace',
          fontSize: 12,
          height: 460,
          overflowY: 'auto',
          border: '1px solid var(--border)',
        }}
        onScroll={(e) => {
          const el = e.currentTarget
          const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40
          if (!atBottom) setAutoScroll(false)
        }}
      >
        {filtered.length === 0 && (
          <div style={{ color: '#475569', padding: '40px 0', textAlign: 'center' }}>
            Waiting for log entries…
          </div>
        )}
        {filtered.map((log) => (
          <div key={log.id} style={{ marginBottom: 4, lineHeight: 1.5 }}>
            <span style={{ color: '#475569' }}>{log.ts.slice(11, 19)}</span>
            {' '}
            <span style={{ color: levelColor(log.level), fontWeight: 600 }}>[{log.level.toUpperCase()}]</span>
            {' '}
            <span style={{ color: '#93c5fd' }}>{log.source}</span>
            {' '}
            <span style={{ color: '#e2e8f0' }}>{log.message}</span>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
    </div>
  )
}
