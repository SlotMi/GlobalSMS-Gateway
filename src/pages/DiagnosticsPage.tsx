import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useAuthStore } from '../store/auth'

export function DiagnosticsPage() {
  const token = useAuthStore((s) => s.session!.token)
  const [gateways, setGateways] = useState<any[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [diag, setDiag] = useState<any>(null)
  const [discovered, setDiscovered] = useState<any[]>([])
  const [scanning, setScanning] = useState(false)
  const [atCmd, setAtCmd] = useState('AT+CSQ')
  const [logs, setLogs] = useState<{ timestamp: string; port: string; direction: string; data: string }[]>([])

  useEffect(() => {
    window.api.gateways.list(token).then((list) => {
      const modems = list.filter((g) => g.type === 'gsm_modem')
      setGateways(modems)
      if (modems.length > 0) setSelectedId(modems[0].id)
    })

    const unsub = window.api.gateways.onAtLog((evt) => {
      setLogs((prev) => [...prev.slice(-199), evt])
    })
    return () => unsub()
  }, [token])

  const handleAutoScan = async () => {
    setScanning(true)
    try {
      const found = await window.api.gateways.autoScan(token)
      setDiscovered(found)
      toast.success(`Auto-scan complete: ${found.length} modem(s) detected`)
    } finally {
      setScanning(false)
    }
  }

  const handleFetchDiag = async () => {
    if (!selectedId) return toast.error('Select a GSM modem gateway first')
    const res = await window.api.gateways.diagnostics(token, selectedId)
    setDiag(res)
  }

  const handleSendAt = async () => {
    if (!selectedId || !atCmd.trim()) return
    await window.api.gateways.sendAt(token, selectedId, atCmd)
  }

  return (
    <div>
      <div className="header-row">
        <h1>Hardware Diagnostics &amp; AT Console</h1>
        <button className="btn" onClick={handleAutoScan} disabled={scanning}>
          {scanning ? 'Scanning COM Ports & Baud Rates...' : 'Auto-Discover Modems'}
        </button>
      </div>

      {discovered.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h3>Discovered GSM Modems</h3>
          <table>
            <thead>
              <tr><th>COM Port</th><th>Baud Rate</th><th>Manufacturer</th><th>Carrier</th><th>Signal</th></tr>
            </thead>
            <tbody>
              {discovered.map((d) => (
                <tr key={d.port}>
                  <td><strong>{d.port}</strong></td>
                  <td>{d.baudRate}</td>
                  <td>{d.manufacturer || 'Generic'}</td>
                  <td>{d.carrier || '—'}</td>
                  <td>{d.signalPercent !== undefined ? `${d.signalPercent}%` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <h3>SIM &amp; Signal Health (AT+CSQ / AT+CIMI / AT+COPS?)</h3>
        <div className="row" style={{ marginBottom: 12 }}>
          <select style={{ maxWidth: 320 }} value={selectedId} onChange={(e) => setSelectedId(e.target.value)}>
            <option value="">Select GSM Modem...</option>
            {gateways.map((g) => (
              <option key={g.id} value={g.id}>{g.name} ({g.com_port_or_host})</option>
            ))}
          </select>
          <button className="btn" onClick={handleFetchDiag}>Read SIM &amp; Signal</button>
        </div>

        {diag && (
          <div className="grid-4" style={{ marginBottom: 0 }}>
            <div className="card">
              <div className="kpi-label">Signal Quality</div>
              <div className="kpi-val" style={{ fontSize: 22 }}>
                {diag.signal ? `${diag.signal.percent}% (${diag.signal.quality})` : 'N/A'}
              </div>
              <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                {diag.signal?.dbm !== null && diag.signal?.dbm !== undefined ? `${diag.signal.dbm} dBm` : ''}
              </div>
            </div>
            <div className="card">
              <div className="kpi-label">Carrier / Operator</div>
              <div className="kpi-val" style={{ fontSize: 22 }}>{diag.carrier || 'Unknown'}</div>
            </div>
            <div className="card">
              <div className="kpi-label">SIM IMSI</div>
              <div className="kpi-val" style={{ fontSize: 18 }}>{diag.imsi || 'Unavailable'}</div>
            </div>
          </div>
        )}
      </div>

      <div className="card">
        <div className="header-row">
          <h3>Live AT Command Console</h3>
          <button className="btn btn-secondary" onClick={() => setLogs([])}>Clear Log</button>
        </div>
        <div
          style={{
            background: '#020617',
            border: '1px solid var(--border)',
            borderRadius: 8,
            padding: 12,
            height: 280,
            overflowY: 'auto',
            fontFamily: 'Consolas, monospace',
            fontSize: 12,
            marginBottom: 12,
          }}
        >
          {logs.length === 0 ? (
            <div style={{ color: 'var(--muted)' }}>Waiting for AT command traffic...</div>
          ) : (
            logs.map((l, idx) => (
              <div key={idx} style={{ color: l.direction === 'TX' ? '#60a5fa' : '#34d399', marginBottom: 2 }}>
                [{l.timestamp.slice(11, 19)}] [{l.port}] {l.direction} &gt; {l.data}
              </div>
            ))
          )}
        </div>
        <div className="row">
          <input
            placeholder="Enter AT command (e.g. AT+CSQ, AT+COPS?, AT+CMGF=1)"
            value={atCmd}
            onChange={(e) => setAtCmd(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSendAt()}
          />
          <button className="btn" onClick={handleSendAt}>Send AT</button>
        </div>
      </div>
    </div>
  )
}
