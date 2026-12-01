import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useAuthStore } from '../store/auth'

export function TemplatesPage() {
  const token = useAuthStore((s) => s.session!.token)
  const [templates, setTemplates] = useState<any[]>([])
  const [name, setName] = useState('')
  const [body, setBody] = useState('Hello {{first_name}}, ')

  const load = async () => setTemplates(await window.api.templates.list(token))
  useEffect(() => { load() }, [token])

  const insertVar = (v: string) => setBody((b) => `${b}{{${v}}}`)

  const handleSave = async () => {
    if (!name.trim() || !body.trim()) return toast.error('Name and body required')
    await window.api.templates.create(token, { name, body })
    setName('')
    setBody('Hello {{first_name}}, ')
    toast.success('Template saved')
    load()
  }

  return (
    <div>
      <h1>SMS Templates</h1>
      <div className="card" style={{ marginBottom: 16 }}>
        <h3>New Template</h3>
        <input style={{ marginBottom: 8 }} placeholder="Template Name" value={name} onChange={(e) => setName(e.target.value)} />
        <div className="row" style={{ marginBottom: 8, flexWrap: 'wrap' }}>
          {['first_name', 'last_name', 'phone', 'plan_name', 'amount', 'renewal_date'].map((v) => (
            <button key={v} className="btn btn-secondary" onClick={() => insertVar(v)}>+ {`{{${v}}}`}</button>
          ))}
        </div>
        <textarea rows={4} value={body} onChange={(e) => setBody(e.target.value)} />
        <p style={{ fontSize: 12, color: 'var(--muted)' }}>
          Characters: {body.length} ({Math.ceil(body.length / 160) || 1} SMS segment)
        </p>
        <button className="btn" onClick={handleSave}>Save Template</button>
      </div>

      <div className="card">
        <table>
          <thead><tr><th>Name</th><th>Body</th><th>Version</th><th>Actions</th></tr></thead>
          <tbody>
            {templates.map((t) => (
              <tr key={t.id}>
                <td>{t.name}</td>
                <td>{t.body}</td>
                <td>v{t.version}</td>
                <td>
                  <button className="btn btn-danger" onClick={async () => { await window.api.templates.delete(token, t.id); load() }}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
