import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useAuthStore } from '../store/auth'

interface Client {
  id: string
  name: string
  email: string
  resell_price_per_sms: number
  created_at: string
}

interface WhiteLabel {
  appName: string
  logoDataUrl: string
  primaryColor: string
  supportEmail: string
}

interface Invoice {
  clientName: string
  clientEmail: string
  periodStart: string
  periodEnd: string
  totalSmsUsed: number
  resellPricePerSms: number
  totalOwed: number
  totalAdminCost: number
  profitMargin: number
  lineItems: Array<{ date: string; campaign: string; count: number; subtotal: number }>
}

export function ResellerPage() {
  const token = useAuthStore((s) => s.session!.token)
  const [clients, setClients] = useState<Client[]>([])
  const [wl, setWl] = useState<WhiteLabel>({ appName: '', logoDataUrl: '', primaryColor: '#6366f1', supportEmail: '' })
  const [invoice, setInvoice] = useState<Invoice | null>(null)
  const [invoiceClientId, setInvoiceClientId] = useState('')
  const [periodStart, setPeriodStart] = useState(new Date().toISOString().slice(0, 7) + '-01')
  const [periodEnd, setPeriodEnd] = useState(new Date().toISOString().slice(0, 10))
  const [editingPrice, setEditingPrice] = useState<Record<string, string>>({})

  const load = async () => {
    const c = await window.api.reseller.listClients(token)
    setClients(c)
    const w = await window.api.reseller.getWhiteLabel(token)
    setWl(w)
  }

  useEffect(() => { load() }, [token])

  const handleSavePrice = async (clientId: string) => {
    const price = Number(editingPrice[clientId] ?? 0)
    if (isNaN(price) || price < 0) return toast.error('Invalid price')
    await window.api.reseller.setPrice(token, clientId, price)
    toast.success('Resell price updated')
    load()
  }

  const handleGenerateInvoice = async () => {
    if (!invoiceClientId) return toast.error('Select a client')
    const inv = await window.api.reseller.generateInvoice(token, invoiceClientId, periodStart, periodEnd)
    setInvoice(inv)
  }

  const handleSaveWl = async () => {
    await window.api.reseller.setWhiteLabel(token, {
      appName: wl.appName,
      primaryColor: wl.primaryColor,
      supportEmail: wl.supportEmail,
      logoDataUrl: wl.logoDataUrl,
    })
    toast.success('White-label settings saved')
  }

  return (
    <div>
      <h1>Reseller & White-Label</h1>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, marginBottom: 20 }}>

        {/* White-Label Settings */}
        <div className="card">
          <h3>White-Label Branding</h3>
          <div style={{ marginBottom: 10 }}>
            <label style={{ fontSize: 12, color: 'var(--muted)' }}>Application Name</label>
            <input value={wl.appName} onChange={(e) => setWl({ ...wl, appName: e.target.value })} placeholder="My SMS Platform" />
          </div>
          <div style={{ marginBottom: 10 }}>
            <label style={{ fontSize: 12, color: 'var(--muted)' }}>Support Email</label>
            <input value={wl.supportEmail} onChange={(e) => setWl({ ...wl, supportEmail: e.target.value })} placeholder="support@mybrand.com" />
          </div>
          <div style={{ marginBottom: 10 }}>
            <label style={{ fontSize: 12, color: 'var(--muted)' }}>Primary Accent Color</label>
            <div className="row">
              <input type="color" value={wl.primaryColor} onChange={(e) => setWl({ ...wl, primaryColor: e.target.value })} style={{ width: 48, height: 36, padding: 2, cursor: 'pointer' }} />
              <input value={wl.primaryColor} onChange={(e) => setWl({ ...wl, primaryColor: e.target.value })} style={{ flex: 1 }} />
            </div>
          </div>
          <div style={{ marginBottom: 16 }}>
            <label style={{ fontSize: 12, color: 'var(--muted)' }}>Logo (paste Base64 Data URL)</label>
            <textarea
              value={wl.logoDataUrl}
              onChange={(e) => setWl({ ...wl, logoDataUrl: e.target.value })}
              placeholder="data:image/png;base64,..."
              rows={2}
              style={{ width: '100%', fontFamily: 'monospace', fontSize: 11, boxSizing: 'border-box' }}
            />
            {wl.logoDataUrl && <img src={wl.logoDataUrl} alt="Logo Preview" style={{ maxHeight: 48, marginTop: 8, borderRadius: 4 }} />}
          </div>
          <button className="btn" onClick={handleSaveWl}>Save Branding</button>
        </div>

        {/* Client List */}
        <div className="card">
          <h3>Reseller Clients ({clients.length})</h3>
          {clients.length === 0 && (
            <p style={{ color: 'var(--muted)' }}>No clients yet. Create a user with role <code>reseller_client</code> to get started.</p>
          )}
          {clients.map((c) => (
            <div key={c.id} style={{ borderBottom: '1px solid var(--border)', paddingBottom: 12, marginBottom: 12 }}>
              <div><strong>{c.name}</strong> <span style={{ fontSize: 12, color: 'var(--muted)' }}>{c.email}</span></div>
              <div className="row" style={{ marginTop: 6, gap: 6 }}>
                <span style={{ fontSize: 13, color: 'var(--muted)' }}>Resell price:</span>
                <input
                  type="number"
                  step="0.001"
                  value={editingPrice[c.id] ?? String(c.resell_price_per_sms)}
                  onChange={(e) => setEditingPrice({ ...editingPrice, [c.id]: e.target.value })}
                  style={{ width: 90 }}
                />
                <span style={{ fontSize: 13 }}>$/SMS</span>
                <button className="btn btn-secondary" onClick={() => handleSavePrice(c.id)}>Save</button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Invoice Generator */}
      <div className="card">
        <h3>Generate Client Invoice</h3>
        <div className="form-grid" style={{ marginBottom: 16 }}>
          <select value={invoiceClientId} onChange={(e) => setInvoiceClientId(e.target.value)}>
            <option value="">Select client…</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.email})</option>)}
          </select>
          <input type="date" value={periodStart} onChange={(e) => setPeriodStart(e.target.value)} />
          <input type="date" value={periodEnd} onChange={(e) => setPeriodEnd(e.target.value)} />
          <button className="btn" onClick={handleGenerateInvoice}>Generate Invoice</button>
        </div>

        {invoice && (
          <div style={{ marginTop: 16 }}>
            <div style={{ display: 'flex', gap: 16, marginBottom: 16, flexWrap: 'wrap' }}>
              {[
                { label: 'Client', value: invoice.clientName },
                { label: 'SMS Used', value: invoice.totalSmsUsed.toLocaleString() },
                { label: 'Price/SMS', value: `$${invoice.resellPricePerSms}` },
                { label: 'Total Owed', value: `$${invoice.totalOwed}`, highlight: true },
                { label: 'Admin Cost', value: `$${invoice.totalAdminCost}` },
                { label: 'Profit Margin', value: `$${invoice.profitMargin}`, highlight: true },
              ].map((kpi) => (
                <div key={kpi.label} className="card" style={{ padding: '10px 20px', textAlign: 'center', flex: '1 1 100px' }}>
                  <div style={{ fontSize: 20, fontWeight: 700, color: kpi.highlight ? 'var(--accent)' : undefined }}>{kpi.value}</div>
                  <div style={{ fontSize: 11, color: 'var(--muted)' }}>{kpi.label}</div>
                </div>
              ))}
            </div>
            {invoice.lineItems.length > 0 && (
              <table>
                <thead><tr><th>Date</th><th>Campaign</th><th>SMS Count</th><th>Subtotal</th></tr></thead>
                <tbody>
                  {invoice.lineItems.map((li, i) => (
                    <tr key={i}>
                      <td>{li.date}</td>
                      <td>{li.campaign}</td>
                      <td>{li.count}</td>
                      <td>${li.subtotal}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
