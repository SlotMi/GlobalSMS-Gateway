import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useAuthStore } from '../store/auth'

export function CampaignsPage() {
  const token = useAuthStore((s) => s.session!.token)
  const [campaigns, setCampaigns] = useState<any[]>([])
  const [templates, setTemplates] = useState<any[]>([])
  const [segments, setSegments] = useState<any[]>([])
  const [name, setName] = useState('')
  const [templateId, setTemplateId] = useState('')
  const [variantBId, setVariantBId] = useState('')
  const [segmentId, setSegmentId] = useState('')
  const [method, setMethod] = useState('hybrid')
  const [scheduledAt, setScheduledAt] = useState('')
  const [abStats, setAbStats] = useState<any>(null)

  const load = async () => {
    setCampaigns(await window.api.campaigns.list(token))
    setTemplates(await window.api.templates.list(token))
    setSegments(await window.api.segments.list(token))
  }

  useEffect(() => {
    load()
  }, [token])

  const handleCreate = async () => {
    if (!name.trim() || !templateId) return toast.error('Name and Template A are required')
    const camp = await window.api.campaigns.create(token, {
      name,
      template_id: templateId,
      variant_b_template_id: variantBId || null,
      segment_id: segmentId || null,
      sms_method: method,
    })
    if (scheduledAt) {
      await window.api.campaigns.schedule(token, camp.id, new Date(scheduledAt).toISOString())
      toast.success('Campaign scheduled')
    } else {
      toast.success('Campaign created')
    }
    setName('')
    setVariantBId('')
    load()
  }

  return (
    <div>
      <h1>SMS Campaigns &amp; A/B Testing</h1>
      <div className="card" style={{ marginBottom: 16 }}>
        <h3>Create Campaign</h3>
        <div className="form-grid">
          <input placeholder="Campaign Name" value={name} onChange={(e) => setName(e.target.value)} />
          <select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
            <option value="">Template A (Primary)...</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <select value={variantBId} onChange={(e) => setVariantBId(e.target.value)}>
            <option value="">Template B (Optional 50/50 A/B Test)</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <select value={segmentId} onChange={(e) => setSegmentId(e.target.value)}>
            <option value="">All Customers</option>
            {segments.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="hybrid">Hybrid (Modems + Android + API)</option>
            <option value="gsm_modem">GSM Modem Only</option>
            <option value="android_adb">Android Phone Only</option>
            <option value="sms_api">SMS API Only</option>
          </select>
          <input type="datetime-local" value={scheduledAt} onChange={(e) => setScheduledAt(e.target.value)} />
        </div>
        <button className="btn" onClick={handleCreate}>Save Campaign</button>
      </div>

      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Type</th>
              <th>Method</th>
              <th>Status</th>
              <th>Total / Sent / Delivered / Failed</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {campaigns.map((c) => (
              <tr key={c.id}>
                <td>{c.name}</td>
                <td><span className="badge">{c.variant_b_template_id ? 'A/B 50-50' : 'Standard'}</span></td>
                <td><span className="badge">{c.sms_method}</span></td>
                <td><span className="badge badge-green">{c.status}</span></td>
                <td>{c.total_count} / {c.sent_count} / {c.delivered_count} / {c.failed_count}</td>
                <td className="row">
                  <button
                    className="btn btn-success"
                    onClick={async () => {
                      const n = await window.api.campaigns.launch(token, c.id)
                      toast.success(`Launched & queued ${n} messages`)
                      load()
                    }}
                  >
                    Launch Now
                  </button>
                  <button
                    className="btn btn-secondary"
                    onClick={async () => {
                      await window.api.campaigns.pause(token, c.id)
                      toast.info('Paused')
                      load()
                    }}
                  >
                    Pause
                  </button>
                  {c.variant_b_template_id && (
                    <button
                      className="btn btn-secondary"
                      onClick={async () => setAbStats(await window.api.campaigns.abStats(token, c.id))}
                    >
                      A/B Stats
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {abStats && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="header-row">
            <h3>
              A/B Test Results — Winning Variant:{' '}
              <span className="badge badge-green">Variant {abStats.winningVariant}</span>
            </h3>
            <button className="btn btn-secondary" onClick={() => setAbStats(null)}>Close</button>
          </div>
          <div className="form-grid">
            <div className="card">
              <h4>Variant A</h4>
              <p>Total: {abStats.variantA.total} | Delivered: {abStats.variantA.delivered} ({abStats.variantA.deliveryRate}%)</p>
              <p>Replies: {abStats.variantA.replies} ({abStats.variantA.responseRate}% response rate)</p>
            </div>
            <div className="card">
              <h4>Variant B</h4>
              <p>Total: {abStats.variantB.total} | Delivered: {abStats.variantB.delivered} ({abStats.variantB.deliveryRate}%)</p>
              <p>Replies: {abStats.variantB.replies} ({abStats.variantB.responseRate}% response rate)</p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
