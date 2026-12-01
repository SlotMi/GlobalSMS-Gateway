import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useAuthStore } from '../store/auth'

export function SegmentsPage() {
  const token = useAuthStore((s) => s.session!.token)
  const [segments, setSegments] = useState<any[]>([])
  const [name, setName] = useState('')
  const [field, setField] = useState('lead_status')
  const [op, setOp] = useState('eq')
  const [value, setValue] = useState('')
  const [counts, setCounts] = useState<Record<string, number>>({})

  const load = async () => setSegments(await window.api.segments.list(token))
  useEffect(() => { load() }, [token])

  const handleCreate = async () => {
    if (!name.trim()) return toast.error('Segment name required')
    await window.api.segments.create(token, name, {
      operator: 'AND',
      conditions: value ? [{ field, op, value }] : [],
    })
    setName('')
    setValue('')
    toast.success('Segment created')
    load()
  }

  return (
    <div>
      <h1>Customer Segmentation</h1>
      <div className="card" style={{ marginBottom: 16 }}>
        <h3>Create Segment</h3>
        <div className="form-grid">
          <input placeholder="Segment Name" value={name} onChange={(e) => setName(e.target.value)} />
          <input placeholder="Field (e.g. lead_status, custom.city)" value={field} onChange={(e) => setField(e.target.value)} />
          <select value={op} onChange={(e) => setOp(e.target.value)}>
            <option value="eq">Equals</option>
            <option value="neq">Not Equals</option>
            <option value="contains">Contains</option>
          </select>
          <input placeholder="Value" value={value} onChange={(e) => setValue(e.target.value)} />
        </div>
        <button className="btn" onClick={handleCreate}>Save Segment</button>
      </div>

      <div className="card">
        <table>
          <thead><tr><th>Name</th><th>Rules</th><th>Members</th><th>Actions</th></tr></thead>
          <tbody>
            {segments.map((s) => (
              <tr key={s.id}>
                <td>{s.name}</td>
                <td><code>{s.rules}</code></td>
                <td>{counts[s.id] !== undefined ? counts[s.id] : '—'}</td>
                <td className="row">
                  <button
                    className="btn btn-secondary"
                    onClick={async () => {
                      const m = await window.api.segments.evaluate(token, s.id)
                      setCounts((c) => ({ ...c, [s.id]: m.length }))
                    }}
                  >
                    Count
                  </button>
                  <button
                    className="btn btn-danger"
                    onClick={async () => { await window.api.segments.delete(token, s.id); load() }}
                  >
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
