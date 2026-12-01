import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useAuthStore } from '../store/auth'

export function SubscriptionsPage() {
  const token = useAuthStore((s) => s.session!.token)
  const [plans, setPlans] = useState<any[]>([])
  const [subs, setSubs] = useState<any[]>([])
  const [invoices, setInvoices] = useState<any[]>([])
  const [customers, setCustomers] = useState<any[]>([])

  const [planName, setPlanName] = useState('')
  const [planPrice, setPlanPrice] = useState('99')
  const [cycle, setCycle] = useState('monthly')

  const [custId, setCustId] = useState('')
  const [planId, setPlanId] = useState('')

  const load = async () => {
    setPlans(await window.api.subscriptions.listPlans(token))
    setSubs(await window.api.subscriptions.list(token))
    setInvoices(await window.api.billing.list(token))
    setCustomers(await window.api.customers.list(token))
  }

  useEffect(() => { load() }, [token])

  return (
    <div>
      <h1>Subscriptions &amp; Billing</h1>
      <div className="form-grid">
        <div className="card">
          <h3>Create Plan</h3>
          <input style={{ marginBottom: 8 }} placeholder="Plan Name" value={planName} onChange={(e) => setPlanName(e.target.value)} />
          <input style={{ marginBottom: 8 }} type="number" placeholder="Price" value={planPrice} onChange={(e) => setPlanPrice(e.target.value)} />
          <select style={{ marginBottom: 8 }} value={cycle} onChange={(e) => setCycle(e.target.value)}>
            <option value="monthly">Monthly</option>
            <option value="annual">Annual</option>
            <option value="weekly">Weekly</option>
            <option value="daily">Daily</option>
          </select>
          <button
            className="btn"
            onClick={async () => {
              if (!planName.trim()) return
              await window.api.subscriptions.createPlan(token, { name: planName, price: Number(planPrice), billing_cycle: cycle })
              setPlanName('')
              toast.success('Plan created')
              load()
            }}
          >
            Create Plan
          </button>
        </div>

        <div className="card">
          <h3>Subscribe Customer</h3>
          <select style={{ marginBottom: 8 }} value={custId} onChange={(e) => setCustId(e.target.value)}>
            <option value="">Select Customer...</option>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.first_name} ({c.phone})</option>)}
          </select>
          <select style={{ marginBottom: 8 }} value={planId} onChange={(e) => setPlanId(e.target.value)}>
            <option value="">Select Plan...</option>
            {plans.map((p) => <option key={p.id} value={p.id}>{p.name} — ${p.price}/{p.billing_cycle}</option>)}
          </select>
          <button
            className="btn"
            onClick={async () => {
              if (!custId || !planId) return
              await window.api.subscriptions.subscribe(token, { customer_id: custId, plan_id: planId })
              toast.success('Subscribed')
              load()
            }}
          >
            Assign Subscription
          </button>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3>Active Subscriptions</h3>
        <table>
          <thead><tr><th>Customer ID</th><th>Plan ID</th><th>Status</th><th>Next Billing</th><th>Actions</th></tr></thead>
          <tbody>
            {subs.map((s) => (
              <tr key={s.id}>
                <td>{s.customer_id.slice(0, 8)}</td>
                <td>{s.plan_id.slice(0, 8)}</td>
                <td><span className="badge badge-green">{s.status}</span></td>
                <td>{s.next_billing_date}</td>
                <td className="row">
                  <button className="btn btn-secondary" onClick={async () => { await window.api.subscriptions.renew(token, s.id); load() }}>Renew</button>
                  <button className="btn btn-danger" onClick={async () => { await window.api.subscriptions.cancel(token, s.id); load() }}>Cancel</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card">
        <h3>Invoices &amp; Payments</h3>
        <table>
          <thead><tr><th>Invoice</th><th>Amount</th><th>Status</th><th>Due Date</th><th>Action</th></tr></thead>
          <tbody>
            {invoices.map((inv) => (
              <tr key={inv.id}>
                <td>{inv.id.slice(0, 8)}</td>
                <td>${inv.amount}</td>
                <td><span className={`badge ${inv.status === 'paid' ? 'badge-green' : 'badge-yellow'}`}>{inv.status}</span></td>
                <td>{inv.due_date}</td>
                <td>
                  {inv.status !== 'paid' && (
                    <button className="btn btn-success" onClick={async () => { await window.api.billing.markPaid(token, inv.id); load() }}>
                      Mark Paid
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
