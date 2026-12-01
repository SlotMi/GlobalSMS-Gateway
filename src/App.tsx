import { useState, useEffect, Component, ReactNode } from 'react'
import { Toaster, toast } from 'sonner'
import { useAuthStore } from './store/auth'
import { LoginPage } from './pages/LoginPage'
import { DashboardPage } from './pages/DashboardPage'
import { CustomersPage } from './pages/CustomersPage'
import { CampaignsPage } from './pages/CampaignsPage'
import { TemplatesPage } from './pages/TemplatesPage'
import { SegmentsPage } from './pages/SegmentsPage'
import { InboxPage } from './pages/InboxPage'
import { SubscriptionsPage } from './pages/SubscriptionsPage'
import { AutomationPage } from './pages/AutomationPage'
import { GatewaysPage } from './pages/GatewaysPage'
import { DiagnosticsPage } from './pages/DiagnosticsPage'
import { AuditLogPage } from './pages/AuditLogPage'
import { SettingsPage } from './pages/SettingsPage'
import { LiveLogsPage } from './pages/LiveLogsPage'
import { ScriptsPage } from './pages/ScriptsPage'
import { ResellerPage } from './pages/ResellerPage'

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (this.state.error) {
      return (
        <div className="card" style={{ margin: 24 }}>
          <h2>Something went wrong</h2>
          <p style={{ color: 'var(--danger)' }}>{this.state.error.message}</p>
          <button className="btn" onClick={() => this.setState({ error: null })}>Retry</button>
        </div>
      )
    }
    return this.props.children
  }
}

type TabKey =
  | 'dashboard'
  | 'customers'
  | 'segments'
  | 'templates'
  | 'campaigns'
  | 'inbox'
  | 'subscriptions'
  | 'automation'
  | 'gateways'
  | 'diagnostics'
  | 'audit'
  | 'settings'
  | 'live-logs'
  | 'scripts'
  | 'reseller'

const NAV_ITEMS: { key: TabKey; label: string }[] = [
  { key: 'dashboard', label: 'Dashboard & Analytics' },
  { key: 'customers', label: 'Customers & CRM' },
  { key: 'segments', label: 'Segmentation' },
  { key: 'templates', label: 'SMS Templates' },
  { key: 'campaigns', label: 'SMS Campaigns' },
  { key: 'inbox', label: 'Two-Way SMS Inbox' },
  { key: 'subscriptions', label: 'Subscriptions & Billing' },
  { key: 'automation', label: 'Automation Flows' },
  { key: 'gateways', label: 'SMS Gateways (SIM/API)' },
  { key: 'diagnostics', label: 'Hardware Diagnostics' },
  { key: 'live-logs', label: '📡 Live Monitoring Logs' },
  { key: 'scripts', label: '⚙ Scripting Engine' },
  { key: 'reseller', label: '🏷 Reseller & White-Label' },
  { key: 'audit', label: 'Audit Log' },
  { key: 'settings', label: 'Global Settings' },
]

export default function App() {
  const session = useAuthStore((s) => s.session)
  const logout = useAuthStore((s) => s.logout)
  const [tab, setTab] = useState<TabKey>('dashboard')

  useEffect(() => {
    if (!session) return
    const unsubStatus = window.api.gateways.onStatus((evt) => {
      if (evt.status === 'Offline' || evt.status === 'Error') {
        toast.error(`Gateway Alert: ${evt.name} is ${evt.status}${evt.lastError ? ` (${evt.lastError})` : ''}`)
      }
    })
    const unsubInbound = window.api.sms.onInbound((evt) => {
      toast.info(`New SMS from ${evt.from}: ${String(evt.body).slice(0, 60)}`)
    })
    return () => {
      unsubStatus()
      unsubInbound()
    }
  }, [session])

  return (
    <>
      <Toaster position="top-right" richColors />
      {!session ? (
        <LoginPage />
      ) : (
        <div className="layout">
          <aside className="sidebar">
            <div className="brand">Sender CRM</div>
            {NAV_ITEMS.map((item) => (
              <button
                key={item.key}
                className={`nav-btn ${tab === item.key ? 'active' : ''}`}
                onClick={() => setTab(item.key)}
              >
                {item.label}
              </button>
            ))}
            <div style={{ marginTop: 'auto', paddingTop: 12, borderTop: '1px solid var(--border)' }}>
              <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>
                {session.user.email} ({session.user.role})
              </div>
              <button className="btn btn-secondary" style={{ width: '100%' }} onClick={logout}>
                Sign Out
              </button>
            </div>
          </aside>

          <main className="main">
            <ErrorBoundary>
              {tab === 'dashboard' && <DashboardPage />}
              {tab === 'customers' && <CustomersPage />}
              {tab === 'segments' && <SegmentsPage />}
              {tab === 'templates' && <TemplatesPage />}
              {tab === 'campaigns' && <CampaignsPage />}
              {tab === 'inbox' && <InboxPage />}
              {tab === 'subscriptions' && <SubscriptionsPage />}
              {tab === 'automation' && <AutomationPage />}
              {tab === 'gateways' && <GatewaysPage />}
              {tab === 'diagnostics' && <DiagnosticsPage />}
              {tab === 'live-logs' && <LiveLogsPage />}
              {tab === 'scripts' && <ScriptsPage />}
              {tab === 'reseller' && <ResellerPage />}
              {tab === 'audit' && <AuditLogPage />}
              {tab === 'settings' && <SettingsPage />}
            </ErrorBoundary>
          </main>
        </div>
      )}
    </>
  )
}
