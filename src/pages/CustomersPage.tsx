import { useEffect, useState } from 'react'
import { List, RowComponentProps } from 'react-window'
import { toast } from 'sonner'
import { useAuthStore } from '../store/auth'

const PAGE_SIZE = 200

export function CustomersPage() {
  const token = useAuthStore((s) => s.session!.token)
  const [customers, setCustomers] = useState<any[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [query, setQuery] = useState('')
  const [deepClean, setDeepClean] = useState(true)

  const [phone, setPhone] = useState('')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [dealValue, setDealValue] = useState('0')
  const [history, setHistory] = useState<any[] | null>(null)

  const load = async (q = query, p = page) => {
    const res = await window.api.customers.listPaginated(token, { query: q || undefined, page: p, pageSize: PAGE_SIZE })
    setCustomers(res.rows)
    setTotal(res.total)
  }

  useEffect(() => {
    load(query, page)
  }, [token, page])

  const handleAdd = async () => {
    if (!phone.trim()) return toast.error('Phone is required')
    await window.api.customers.create(token, {
      phone,
      first_name: firstName,
      last_name: lastName,
      email,
      deal_value: Number(dealValue) || 0,
    })
    setPhone('')
    setFirstName('')
    setLastName('')
    setEmail('')
    setDealValue('0')
    toast.success('Customer added')
    load(query, 1)
  }

  const handleImport = async () => {
    const res = await window.api.contacts.importFile(token, { deepClean })
    if (res) {
      toast.success(`Imported: ${res.imported}, Duplicates: ${res.duplicates}, Dropped/Errors: ${res.errors}`)
      setPage(1)
      load(query, 1)
    }
  }

  const handleExport = async (fmt: 'csv' | 'xlsx') => {
    const count = await window.api.contacts.exportFile(token, fmt)
    if (count !== null) toast.success(`Exported ${count} contacts to ${fmt.toUpperCase()}`)
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const Row = ({ index, style }: RowComponentProps<Record<string, never>>) => {
    const c = customers[index]
    if (!c) return null
    return (
      <div
        style={{
          ...style,
          display: 'grid',
          gridTemplateColumns: '160px 180px 180px 100px 90px 160px',
          alignItems: 'center',
          padding: '0 12px',
          borderBottom: '1px solid var(--border)',
          fontSize: 13,
        }}
      >
        <span>{c.phone}</span>
        <span>{c.first_name} {c.last_name}</span>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.email}</span>
        <span><span className="badge">{c.pipeline_stage}</span></span>
        <span>${c.deal_value}</span>
        <span className="row">
          <button
            className="btn btn-secondary"
            onClick={async () => setHistory(await window.api.customers.history(token, c.id))}
          >
            History
          </button>
          <button
            className="btn btn-danger"
            onClick={async () => {
              await window.api.customers.delete(token, c.id)
              toast.success('Deleted')
              load(query, page)
            }}
          >
            Delete
          </button>
        </span>
      </div>
    )
  }

  return (
    <div>
      <div className="header-row">
        <h1>Customers &amp; CRM ({total.toLocaleString()})</h1>
        <div className="row">
          <label className="row" style={{ fontSize: 12, color: 'var(--muted)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              style={{ width: 'auto' }}
              checked={deepClean}
              onChange={(e) => setDeepClean(e.target.checked)}
            />
            Deep Clean (E.164)
          </label>
          <button className="btn btn-secondary" onClick={handleImport}>Import CSV/Excel</button>
          <button className="btn btn-secondary" onClick={() => handleExport('csv')}>Export CSV</button>
          <button className="btn btn-secondary" onClick={() => handleExport('xlsx')}>Export Excel</button>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3>Add Customer</h3>
        <div className="form-grid">
          <input placeholder="Phone (+2010...)" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <input placeholder="First Name" value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          <input placeholder="Last Name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
          <input placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <input placeholder="Deal Value" type="number" value={dealValue} onChange={(e) => setDealValue(e.target.value)} />
        </div>
        <button className="btn" onClick={handleAdd}>Add Customer</button>
      </div>

      <div className="card">
        <div className="header-row">
          <input
            style={{ maxWidth: 320 }}
            placeholder="Server-side search (phone, name, email)..."
            value={query}
            onChange={(e) => {
              const v = e.target.value
              setQuery(v)
              setPage(1)
              load(v, 1)
            }}
          />
          <div className="row">
            <button className="btn btn-secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</button>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>Page {page} / {totalPages}</span>
            <button className="btn btn-secondary" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '160px 180px 180px 100px 90px 160px',
            padding: '10px 12px',
            borderBottom: '1px solid var(--border)',
            color: 'var(--muted)',
            fontWeight: 600,
            fontSize: 13,
          }}
        >
          <span>Phone</span><span>Name</span><span>Email</span><span>Stage</span><span>Deal</span><span>Actions</span>
        </div>

        <List rowComponent={Row} rowCount={customers.length} rowHeight={48} rowProps={{}} style={{ height: 380, width: '100%' }} />
      </div>

      {history && (
        <div className="card" style={{ marginTop: 16 }}>
          <div className="header-row">
            <h3>Communication History</h3>
            <button className="btn btn-secondary" onClick={() => setHistory(null)}>Close</button>
          </div>
          {history.length === 0 ? <p>No messages yet.</p> : history.map((m) => (
            <div key={m.id} style={{ padding: '8px 0', borderBottom: '1px solid var(--border)' }}>
              <span className="badge">{m.direction}</span> <strong>{m.created_at}</strong> — {m.body}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
