import { useEffect, useState } from 'react'
import {
  BarChart,
  Bar,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts'
import { useAuthStore } from '../store/auth'

export function DashboardPage() {
  const token = useAuthStore((s) => s.session!.token)
  const [kpi, setKpi] = useState<any>(null)
  const [timeSeries, setTimeSeries] = useState<any[]>([])
  const [gwPerf, setGwPerf] = useState<any[]>([])
  const [cost, setCost] = useState<any>(null)
  const [countryCosts, setCountryCosts] = useState<any[]>([])

  useEffect(() => {
    window.api.analytics.overview(token).then(setKpi)
    window.api.analytics.timeSeries(token, 14).then(setTimeSeries)
    window.api.analytics.gatewayPerformance(token).then(setGwPerf)
    window.api.analytics.costSummary(token).then(setCost)
    window.api.analytics.costByCountry(token).then(setCountryCosts)
  }, [token])

  if (!kpi) return <p>Loading dashboard...</p>

  const deliveryRate = kpi.smsSent > 0 ? Math.round((kpi.smsDelivered / kpi.smsSent) * 100) : 0

  return (
    <div>
      <div className="header-row">
        <h1>Dashboard &amp; Cost Analytics</h1>
      </div>

      <div className="grid-4">
        <div className="card">
          <div className="kpi-label">Total Customers</div>
          <div className="kpi-val">{kpi.totalCustomers}</div>
        </div>
        <div className="card">
          <div className="kpi-label">Active Subscriptions</div>
          <div className="kpi-val">{kpi.activeSubscriptions}</div>
        </div>
        <div className="card">
          <div className="kpi-label">MRR</div>
          <div className="kpi-val">${kpi.mrr}</div>
        </div>
        <div className="card">
          <div className="kpi-label">Delivery Rate</div>
          <div className="kpi-val">{deliveryRate}%</div>
        </div>
        <div className="card">
          <div className="kpi-label">SMS Sent / Delivered</div>
          <div className="kpi-val">{kpi.smsSent} / {kpi.smsDelivered}</div>
        </div>
        <div className="card">
          <div className="kpi-label">Estimated Cost</div>
          <div className="kpi-val">${cost ? cost.estimatedCost.toFixed(2) : '0.00'}</div>
        </div>
        <div className="card">
          <div className="kpi-label">Total Saved (Local SIMs)</div>
          <div className="kpi-val" style={{ color: 'var(--success)' }}>
            ${cost ? cost.totalSaved.toFixed(2) : '0.00'}
          </div>
        </div>
        <div className="card">
          <div className="kpi-label">Opt-Out Blacklist</div>
          <div className="kpi-val">{kpi.optOutCount}</div>
        </div>
      </div>

      <div className="form-grid" style={{ marginBottom: 16 }}>
        <div className="card">
          <h3>SMS Volume Over Time (14 Days)</h3>
          <div style={{ width: '100%', height: 260 }}>
            <ResponsiveContainer>
              <AreaChart data={timeSeries}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                <XAxis dataKey="date" stroke="#94a3b8" />
                <YAxis stroke="#94a3b8" />
                <Tooltip />
                <Area type="monotone" dataKey="sent" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.2} name="Sent" />
                <Area type="monotone" dataKey="delivered" stroke="#10b981" fill="#10b981" fillOpacity={0.2} name="Delivered" />
                <Area type="monotone" dataKey="failed" stroke="#ef4444" fill="#ef4444" fillOpacity={0.2} name="Failed" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <h3>Gateway Performance &amp; Delivery Rate</h3>
          <div style={{ width: '100%', height: 260 }}>
            <ResponsiveContainer>
              <BarChart data={gwPerf}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
                <XAxis dataKey="name" stroke="#94a3b8" />
                <YAxis stroke="#94a3b8" />
                <Tooltip />
                <Bar dataKey="delivered" fill="#10b981" name="Delivered" />
                <Bar dataKey="failed" fill="#ef4444" name="Failed" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="form-grid">
        <div className="card">
          <h3>Cost &amp; Delivery Breakdown by Gateway</h3>
          <table>
            <thead>
              <tr><th>Gateway</th><th>Method</th><th>Total</th><th>Delivered</th><th>Rate</th><th>Est. Cost</th></tr>
            </thead>
            <tbody>
              {gwPerf.map((g) => (
                <tr key={g.gatewayId}>
                  <td>{g.name}</td>
                  <td><span className="badge">{g.method}</span></td>
                  <td>{g.total}</td>
                  <td>{g.delivered}</td>
                  <td>{g.deliveryRate}%</td>
                  <td>${g.estimatedCost.toFixed(4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card">
          <h3>Global Cost by Country</h3>
          <table>
            <thead>
              <tr><th>Country</th><th>Messages</th><th>Delivered</th><th>Est. Cost</th></tr>
            </thead>
            <tbody>
              {countryCosts.map((c) => (
                <tr key={c.countryCode}>
                  <td><span className="badge">{c.countryCode}</span></td>
                  <td>{c.total}</td>
                  <td>{c.delivered}</td>
                  <td>${c.estimatedCost.toFixed(4)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
