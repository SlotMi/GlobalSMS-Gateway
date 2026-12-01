import { useEffect, useState } from 'react'
import { useAuthStore } from '../store/auth'

export function AuditLogPage() {
  const token = useAuthStore((s) => s.session!.token)
  const [logs, setLogs] = useState<any[]>([])

  const load = () => window.api.audit.list(token, 200).then(setLogs)
  useEffect(() => { load() }, [token])

  return (
    <div>
      <div className="header-row">
        <h1>Security Audit Log</h1>
        <button className="btn btn-secondary" onClick={load}>Refresh</button>
      </div>
      <div className="card">
        <table>
          <thead>
            <tr><th>Timestamp</th><th>Action</th><th>Entity</th><th>Actor</th><th>Details</th></tr>
          </thead>
          <tbody>
            {logs.map((l) => (
              <tr key={l.id}>
                <td>{l.created_at}</td>
                <td><span className="badge">{l.action}</span></td>
                <td>{l.entity_type} {l.entity_id ? `(${l.entity_id.slice(0, 8)})` : ''}</td>
                <td>{l.actor_id ? l.actor_id.slice(0, 8) : 'system'}</td>
                <td><code>{l.details}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
