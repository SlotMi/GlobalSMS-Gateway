import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useAuthStore } from '../store/auth'

export function SettingsPage() {
  const token = useAuthStore((s) => s.session!.token)
  const [defaultCountry, setDefaultCountry] = useState('EG')
  const [maxThroughputPerSec, setMaxThroughputPerSec] = useState('10')
  const [retentionDays, setRetentionDays] = useState('90')
  const [baselineApiCost, setBaselineApiCost] = useState('0.01')

  useEffect(() => {
    window.api.settings.get(token).then((cfg) => {
      setDefaultCountry(cfg.defaultCountry ?? 'EG')
      setMaxThroughputPerSec(String(cfg.maxThroughputPerSec ?? 10))
      setRetentionDays(String(cfg.retentionDays ?? 90))
      setBaselineApiCost(String(cfg.baselineApiCost ?? 0.01))
    })
  }, [token])

  const handleSave = async () => {
    await window.api.settings.update(token, {
      defaultCountry: defaultCountry.toUpperCase(),
      maxThroughputPerSec: Number(maxThroughputPerSec) || 10,
      retentionDays: Number(retentionDays) || 90,
      baselineApiCost: Number(baselineApiCost) || 0.01,
    })
    toast.success('Global settings saved')
  }

  const handleBackup = async () => {
    const bytes = await window.api.settings.backup(token)
    if (bytes !== null) {
      toast.success(`Database backup saved (${Math.round(bytes / 1024)} KB)`)
    }
  }

  const handleRestore = async () => {
    try {
      const ok = await window.api.settings.restore(token)
      if (ok) toast.success('Database restored successfully')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Restore failed')
    }
  }

  const handleExportConfig = async (format: 'json' | 'xml') => {
    const filePath = await window.api.settings.exportConfig(token, format)
    if (filePath) toast.success(`Configuration exported (${format.toUpperCase()})`)
  }

  const handleImportConfig = async (format: 'json' | 'xml') => {
    try {
      const res = await window.api.settings.importConfig(token, format)
      if (res) {
        toast.success(
          `Imported: ${res.imported.gateways} gateways, ${res.imported.routingRules} rules, ${res.imported.templates} templates`
        )
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Config import failed')
    }
  }

  const handleExcelImport = async () => {
    const res = await window.api.connectors.excelImport(token)
    if (res) {
      toast.success(`Excel/CSV queued ${res.enqueued}/${res.totalRows} SMS (${res.skipped} skipped)`)
    }
  }

  return (
    <div>
      <h1>Global Settings &amp; Data Portability</h1>
      <div className="form-grid">
        <div className="card">
          <h3>System Configuration</h3>
          <div style={{ marginBottom: 12 }}>
            <label style={{ fontSize: 12, color: 'var(--muted)' }}>
              Default Country Code (ISO 3166-1 alpha-2, e.g. EG, US, SA, AE)
            </label>
            <input value={defaultCountry} onChange={(e) => setDefaultCountry(e.target.value)} maxLength={2} />
          </div>
          <div style={{ marginBottom: 12 }}>
            <label style={{ fontSize: 12, color: 'var(--muted)' }}>
              Max Global Throughput (messages / second)
            </label>
            <input type="number" value={maxThroughputPerSec} onChange={(e) => setMaxThroughputPerSec(e.target.value)} />
          </div>
          <div style={{ marginBottom: 12 }}>
            <label style={{ fontSize: 12, color: 'var(--muted)' }}>
              Data Retention Policy (auto-purge logs &amp; messages older than X days)
            </label>
            <input type="number" value={retentionDays} onChange={(e) => setRetentionDays(e.target.value)} />
          </div>
          <div style={{ marginBottom: 16 }}>
            <label style={{ fontSize: 12, color: 'var(--muted)' }}>
              Baseline Cloud API Cost per SMS ($)
            </label>
            <input type="number" step="0.001" value={baselineApiCost} onChange={(e) => setBaselineApiCost(e.target.value)} />
          </div>
          <button className="btn" onClick={handleSave}>Save Global Settings</button>
        </div>

        <div className="card">
          <h3>Full Database Backup &amp; Restore</h3>
          <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 16 }}>
            Export the entire SQLite database (contacts, templates, campaigns, gateways, and history) to a portable `.db` file, or restore from a previous backup.
          </p>
          <div className="row" style={{ marginBottom: 16 }}>
            <button className="btn" onClick={handleBackup}>Export Full Backup (.db)</button>
            <button className="btn btn-secondary" onClick={handleRestore}>Restore from Backup</button>
          </div>

          <h4 style={{ marginTop: 16, marginBottom: 8 }}>Configuration Backup &amp; Restore (JSON / XML)</h4>
          <p style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 12 }}>
            Export or import Gateways, Routing Rules, Templates, and Connector settings with duplicate prevention.
          </p>
          <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
            <button className="btn" onClick={() => handleExportConfig('json')}>Export config.json</button>
            <button className="btn btn-secondary" onClick={() => handleImportConfig('json')}>Import config.json</button>
            <button className="btn" onClick={() => handleExportConfig('xml')}>Export config.xml</button>
            <button className="btn btn-secondary" onClick={() => handleImportConfig('xml')}>Import config.xml</button>
          </div>

          <h4 style={{ marginTop: 16, marginBottom: 8 }}>Excel / CSV Connector</h4>
          <button className="btn btn-secondary" onClick={handleExcelImport}>Queue SMS from Excel / CSV</button>
        </div>
      </div>
    </div>
  )
}
