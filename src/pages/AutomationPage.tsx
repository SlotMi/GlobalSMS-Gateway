import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useAuthStore } from '../store/auth'

export function AutomationPage() {
  const token = useAuthStore((s) => s.session!.token)
  const [rules, setRules] = useState<any[]>([])
  const [autoRespRules, setAutoRespRules] = useState<any[]>([])
  const [templates, setTemplates] = useState<any[]>([])

  const [name, setName] = useState('')
  const [days, setDays] = useState('3')
  const [templateId, setTemplateId] = useState('')

  const [arName, setArName] = useState('')
  const [arKeyword, setArKeyword] = useState('')
  const [arMatchType, setArMatchType] = useState<'contains' | 'exact'>('contains')
  const [arTemplateId, setArTemplateId] = useState('')

  const load = async () => {
    setRules(await window.api.automation.listRules(token))
    setAutoRespRules(await window.api.autoresponder.list(token))
    setTemplates(await window.api.templates.list(token))
  }

  useEffect(() => { load() }, [token])

  return (
    <div>
      <h1>Smart SMS Automation &amp; Auto-Responder</h1>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3>Two-Way Keyword Auto-Responder</h3>
        <div className="form-grid">
          <input placeholder="Rule Name (e.g. Price Inquiry)" value={arName} onChange={(e) => setArName(e.target.value)} />
          <input placeholder="Incoming Keyword (e.g. INFO, PRICE)" value={arKeyword} onChange={(e) => setArKeyword(e.target.value)} />
          <select value={arMatchType} onChange={(e) => setArMatchType(e.target.value as any)}>
            <option value="contains">Contains Keyword</option>
            <option value="exact">Exact Match</option>
          </select>
          <select value={arTemplateId} onChange={(e) => setArTemplateId(e.target.value)}>
            <option value="">Reply With Template...</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
        <button
          className="btn"
          onClick={async () => {
            if (!arName.trim() || !arKeyword.trim() || !arTemplateId) {
              return toast.error('Name, keyword, and template are required')
            }
            await window.api.autoresponder.create(token, {
              name: arName,
              keyword: arKeyword,
              match_type: arMatchType,
              template_id: arTemplateId,
            })
            setArName('')
            setArKeyword('')
            toast.success('Auto-responder rule added')
            load()
          }}
        >
          Add Auto-Responder Rule
        </button>

        <table style={{ marginTop: 12 }}>
          <thead><tr><th>Name</th><th>Keyword</th><th>Match</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {autoRespRules.map((r) => (
              <tr key={r.id}>
                <td>{r.name}</td>
                <td><span className="badge">{r.keyword}</span></td>
                <td>{r.match_type}</td>
                <td>
                  <span className={`badge ${r.is_active ? 'badge-green' : 'badge-red'}`}>
                    {r.is_active ? 'Active' : 'Paused'}
                  </span>
                </td>
                <td className="row">
                  <button
                    className="btn btn-secondary"
                    onClick={async () => {
                      await window.api.autoresponder.toggle(token, r.id, !r.is_active)
                      load()
                    }}
                  >
                    {r.is_active ? 'Pause' : 'Enable'}
                  </button>
                  <button
                    className="btn btn-danger"
                    onClick={async () => {
                      await window.api.autoresponder.delete(token, r.id)
                      load()
                    }}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3>Subscription Reminder Rule</h3>
        <div className="form-grid">
          <input placeholder="Rule Name" value={name} onChange={(e) => setName(e.target.value)} />
          <input type="number" placeholder="Days Before Expiry" value={days} onChange={(e) => setDays(e.target.value)} />
          <select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
            <option value="">Select SMS Template...</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
        <button
          className="btn"
          onClick={async () => {
            if (!name.trim() || !templateId) return toast.error('Name and template required')
            await window.api.automation.createRule(token, {
              name,
              trigger_type: 'subscription.expiring_in_days',
              trigger_config: { days: Number(days) || 3 },
              actions: [{ type: 'sms.send', template_id: templateId }],
            })
            setName('')
            toast.success('Automation rule created')
            load()
          }}
        >
          Save Reminder Rule
        </button>

        <table style={{ marginTop: 12 }}>
          <thead><tr><th>Name</th><th>Trigger</th><th>Config</th><th>Action</th></tr></thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.id}>
                <td>{r.name}</td>
                <td><span className="badge">{r.trigger_type}</span></td>
                <td><code>{r.trigger_config}</code></td>
                <td>
                  <button className="btn btn-danger" onClick={async () => { await window.api.automation.deleteRule(token, r.id); load() }}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
