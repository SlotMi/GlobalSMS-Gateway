import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useAuthStore } from '../store/auth'

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'Online':
    case 'healthy':
      return 'badge-green'
    case 'Sending':
    case 'Connecting':
      return 'badge-yellow'
    default:
      return 'badge-red'
  }
}

export function GatewaysPage() {
  const token = useAuthStore((s) => s.session!.token)
  const [gateways, setGateways] = useState<any[]>([])
  const [routingRules, setRoutingRules] = useState<any[]>([])
  const [liveStatuses, setLiveStatuses] = useState<Record<string, { status: string; lastError?: string }>>({})
  const [comPorts, setComPorts] = useState<{ path: string; manufacturer?: string }[]>([])
  const [androidDevices, setAndroidDevices] = useState<{ id: string; type: string }[]>([])
  const [optOuts, setOptOuts] = useState<any[]>([])

  const [type, setType] = useState<'gsm_modem' | 'android_adb' | 'sms_api' | 'smpp'>('gsm_modem')
  const [name, setName] = useState('')
  const [target, setTarget] = useState('')
  const [priority, setPriority] = useState('1')
  const [rateLimit, setRateLimit] = useState('12')
  const [minIntervalSec, setMinIntervalSec] = useState('5')
  const [costPerSms, setCostPerSms] = useState('0')
  const [dailyLimit, setDailyLimit] = useState('0')
  const [monthlyLimit, setMonthlyLimit] = useState('0')

  // API Provider fields
  const [apiProvider, setApiProvider] = useState<'twilio' | 'vonage' | 'custom_http'>('twilio')
  const [accountSid, setAccountSid] = useState('')
  const [authToken, setAuthToken] = useState('')
  const [fromNumber, setFromNumber] = useState('')

  // SMPP fields
  const [smppHost, setSmppHost] = useState('')
  const [smppPort, setSmppPort] = useState('2775')
  const [smppSystemId, setSmppSystemId] = useState('')
  const [smppPassword, setSmppPassword] = useState('')
  const [smppSourceAddr, setSmppSourceAddr] = useState('SenderCRM')

  // Country Routing Rule fields
  const [ruleCountryCode, setRuleCountryCode] = useState('+20')
  const [ruleGatewayId, setRuleGatewayId] = useState('')
  const [rulePriority, setRulePriority] = useState('1')
  const [ruleCost, setRuleCost] = useState('0')

  const load = async () => {
    setGateways(await window.api.gateways.list(token))
    setRoutingRules(await window.api.routing.list(token))
    setOptOuts(await window.api.gateways.optOutList(token))
    const statuses = await window.api.gateways.statuses(token)
    const map: Record<string, { status: string; lastError?: string }> = {}
    for (const s of statuses) {
      map[s.gatewayId] = { status: s.status, lastError: s.lastError }
    }
    setLiveStatuses(map)
  }

  useEffect(() => {
    load()
    const unsub = window.api.gateways.onStatus((evt) => {
      setLiveStatuses((prev) => ({
        ...prev,
        [evt.gatewayId]: { status: evt.status, lastError: evt.lastError },
      }))
    })
    return () => unsub()
  }, [token])

  const scanHardware = async () => {
    setComPorts(await window.api.gateways.scanComPorts(token))
    setAndroidDevices(await window.api.gateways.scanAndroidDevices(token))
    toast.success('Hardware scan complete')
  }

  const handleAdd = async () => {
    if (!name.trim()) return toast.error('Gateway name required')
    const minIntervalMs = (Number(minIntervalSec) || 0) * 1000
    const parsedCost = Number(costPerSms) || 0
    const parsedDailyLimit = Math.max(0, Number(dailyLimit) || 0)
    const parsedMonthlyLimit = Math.max(0, Number(monthlyLimit) || 0)

    let config: Record<string, unknown> = {
      minIntervalMs,
      costPerSms: parsedCost,
      dailyLimit: parsedDailyLimit,
      monthlyLimit: parsedMonthlyLimit,
    }
    let comOrHost = target

    if (type === 'sms_api') {
      config =
        apiProvider === 'vonage'
          ? { provider: 'vonage', apiKey: accountSid, apiSecret: authToken, fromNumber, minIntervalMs, costPerSms: parsedCost }
          : { provider: apiProvider, accountSid, authToken, apiKey: accountSid, fromNumber, minIntervalMs, costPerSms: parsedCost }
    } else if (type === 'smpp') {
      comOrHost = `${smppHost}:${smppPort}`
      config = {
        host: smppHost,
        port: Number(smppPort) || 2775,
        systemId: smppSystemId,
        password: smppPassword,
        sourceAddr: smppSourceAddr,
        minIntervalMs,
        costPerSms: parsedCost,
      }
    }

    await window.api.gateways.create(token, {
      type,
      name,
      com_port_or_host: comOrHost,
      priority: Number(priority) || 10,
      rate_limit_per_min: Number(rateLimit) || 12,
      config,
    })
    setName('')
    setTarget('')
    toast.success('Gateway added & connecting...')
    load()
  }

  const handleAddRule = async () => {
    if (!ruleCountryCode.trim() || !ruleGatewayId) {
      return toast.error('Country code and gateway are required')
    }
    await window.api.routing.create(token, {
      country_calling_code: ruleCountryCode,
      gateway_id: ruleGatewayId,
      priority: Number(rulePriority) || 1,
      cost_per_sms: Number(ruleCost) || 0,
    })
    toast.success('Routing rule added')
    load()
  }

  return (
    <div>
      <div className="header-row">
        <h1>Global SMS Gateways &amp; Routing</h1>
        <button className="btn btn-secondary" onClick={scanHardware}>Scan USB Modems &amp; Android</button>
      </div>

      {(comPorts.length > 0 || androidDevices.length > 0) && (
        <div className="card" style={{ marginBottom: 16 }}>
          <strong>Detected COM Ports:</strong> {comPorts.map((p) => p.path).join(', ') || 'None'} |{' '}
          <strong>Android Devices:</strong> {androidDevices.map((d) => d.id).join(', ') || 'None'}
        </div>
      )}

      <div className="card" style={{ marginBottom: 16 }}>
        <h3>Add SMS Gateway</h3>
        <div className="form-grid">
          <select value={type} onChange={(e) => setType(e.target.value as any)}>
            <option value="gsm_modem">GSM Modem / SIM Card (COM Port)</option>
            <option value="android_adb">Android Phone (ADB / APK)</option>
            <option value="sms_api">Global SMS API (Twilio / Vonage / HTTP)</option>
            <option value="smpp">Enterprise SMPP Client (TRX)</option>
          </select>
          <input placeholder="Gateway Name (e.g. Twilio US, SMPP EU)" value={name} onChange={(e) => setName(e.target.value)} />
          {(type === 'gsm_modem' || type === 'android_adb') && (
            <input
              placeholder={type === 'gsm_modem' ? 'COM Port (e.g. COM3)' : 'ADB Device ID or APK URL'}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            />
          )}
          <input type="number" placeholder="Priority (1 = highest)" value={priority} onChange={(e) => setPriority(e.target.value)} />
          <input type="number" placeholder="Max SMS / Min" value={rateLimit} onChange={(e) => setRateLimit(e.target.value)} />
          <input type="number" placeholder="Min Delay (sec/SMS)" value={minIntervalSec} onChange={(e) => setMinIntervalSec(e.target.value)} />
          <input type="number" step="0.0001" placeholder="Cost per SMS ($)" value={costPerSms} onChange={(e) => setCostPerSms(e.target.value)} />
          <input type="number" placeholder="Daily Limit (0 = unlimited)" value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value)} />
          <input type="number" placeholder="Monthly Limit (0 = unlimited)" value={monthlyLimit} onChange={(e) => setMonthlyLimit(e.target.value)} />
        </div>

        {type === 'sms_api' && (
          <div className="form-grid">
            <select value={apiProvider} onChange={(e) => setApiProvider(e.target.value as any)}>
              <option value="twilio">Twilio (Global API)</option>
              <option value="vonage">Vonage / Nexmo (Global API)</option>
              <option value="custom_http">Custom HTTP API</option>
            </select>
            <input placeholder={apiProvider === 'twilio' ? 'Account SID' : 'API Key'} value={accountSid} onChange={(e) => setAccountSid(e.target.value)} />
            <input placeholder={apiProvider === 'twilio' ? 'Auth Token' : 'API Secret'} type="password" value={authToken} onChange={(e) => setAuthToken(e.target.value)} />
            <input placeholder="From Number / Sender ID" value={fromNumber} onChange={(e) => setFromNumber(e.target.value)} />
          </div>
        )}

        {type === 'smpp' && (
          <div className="form-grid">
            <input placeholder="SMPP Host (e.g. smpp.provider.com)" value={smppHost} onChange={(e) => setSmppHost(e.target.value)} />
            <input type="number" placeholder="Port (2775)" value={smppPort} onChange={(e) => setSmppPort(e.target.value)} />
            <input placeholder="System ID" value={smppSystemId} onChange={(e) => setSmppSystemId(e.target.value)} />
            <input type="password" placeholder="Password" value={smppPassword} onChange={(e) => setSmppPassword(e.target.value)} />
            <input placeholder="Source Addr / Sender ID" value={smppSourceAddr} onChange={(e) => setSmppSourceAddr(e.target.value)} />
          </div>
        )}

        <button className="btn" onClick={handleAdd}>Add Gateway</button>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3>Smart Country-Based Routing Rules</h3>
        <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 12 }}>
          Route specific country calling codes (e.g. <code>+20</code> → Local Modem, <code>+1</code> → Twilio, <code>*</code> → Any Other via SMPP).
        </p>
        <div className="form-grid">
          <input placeholder="Calling Code (+20, +1, or *)" value={ruleCountryCode} onChange={(e) => setRuleCountryCode(e.target.value)} />
          <select value={ruleGatewayId} onChange={(e) => setRuleGatewayId(e.target.value)}>
            <option value="">Select Target Gateway...</option>
            {gateways.map((g) => <option key={g.id} value={g.id}>{g.name} ({g.type})</option>)}
          </select>
          <input type="number" placeholder="Priority (1 = first)" value={rulePriority} onChange={(e) => setRulePriority(e.target.value)} />
          <input type="number" step="0.0001" placeholder="Cost/SMS ($)" value={ruleCost} onChange={(e) => setRuleCost(e.target.value)} />
        </div>
        <button className="btn" onClick={handleAddRule}>Add Routing Rule</button>

        <table style={{ marginTop: 12 }}>
          <thead>
            <tr><th>Country Code</th><th>Target Gateway</th><th>Priority</th><th>Cost/SMS</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {routingRules.map((r) => {
              const gw = gateways.find((g) => g.id === r.gateway_id)
              return (
                <tr key={r.id}>
                  <td><code>{r.country_calling_code === '*' ? '* (Any Other)' : r.country_calling_code}</code></td>
                  <td>{gw ? `${gw.name} (${gw.type})` : r.gateway_id}</td>
                  <td>#{r.priority}</td>
                  <td>${r.cost_per_sms}</td>
                  <td><span className={`badge ${r.is_active ? 'badge-green' : 'badge-red'}`}>{r.is_active ? 'Active' : 'Paused'}</span></td>
                  <td className="row">
                    <button className="btn btn-secondary" onClick={async () => { await window.api.routing.toggle(token, r.id, !r.is_active); load() }}>
                      {r.is_active ? 'Pause' : 'Enable'}
                    </button>
                    <button className="btn btn-danger" onClick={async () => { await window.api.routing.delete(token, r.id); load() }}>
                      Delete
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3>Configured Gateways (Real-Time Status)</h3>
        <table>
          <thead>
            <tr><th>Priority</th><th>Name</th><th>Type</th><th>Port / Host</th><th>Rate Limit</th><th>Live Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {gateways.map((g) => {
              const live = liveStatuses[g.id]
              const rawStatus = g.health_status === 'limit_reached' ? 'Limit Reached' : (live?.status ?? g.health_status)
              const displayStatus = rawStatus
              return (
                <tr key={g.id}>
                  <td>#{g.priority}</td>
                  <td>{g.name}</td>
                  <td><span className="badge">{g.type}</span></td>
                  <td>{g.com_port_or_host || 'Cloud API'}</td>
                  <td>{g.rate_limit_per_min}/min</td>
                  <td>
                    <span className={`badge ${statusBadgeClass(displayStatus)}`}>{displayStatus}</span>
                    {live?.lastError && (
                      <div style={{ fontSize: 11, color: 'var(--danger)', marginTop: 2 }}>{live.lastError}</div>
                    )}
                  </td>
                  <td className="row">
                    <button
                      className="btn btn-secondary"
                      onClick={async () => {
                        const ok = await window.api.gateways.reconnect(token, g.id)
                        toast[ok ? 'success' : 'error'](ok ? 'Reconnected' : 'Reconnect failed')
                      }}
                    >
                      Reconnect
                    </button>
                    <button className="btn btn-danger" onClick={async () => { await window.api.gateways.delete(token, g.id); load() }}>
                      Delete
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3>Opt-Out (STOP) Blacklist ({optOuts.length})</h3>
        {optOuts.length === 0 ? <p style={{ color: 'var(--muted)' }}>No opted-out numbers.</p> : (
          <table>
            <thead><tr><th>Phone</th><th>Reason</th><th>Date</th></tr></thead>
            <tbody>
              {optOuts.map((o) => (
                <tr key={o.id}><td>{o.phone}</td><td>{o.reason}</td><td>{o.created_at}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
