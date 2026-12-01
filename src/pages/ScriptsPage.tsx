import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useAuthStore } from '../store/auth'

interface Script {
  id: string
  name: string
  code: string
  hook: 'onBeforeSend' | 'onMessageReceived'
  is_active: number
  created_at: string
}

interface TestResult {
  output: unknown
  error?: string
  durationMs: number
}

const HOOK_TEMPLATES: Record<string, string> = {
  onBeforeSend: `// Hook: onBeforeSend(ctx)
// ctx = { message, recipient, campaignId }
// Return: modified string to change message, false to block, or anything else to allow as-is.

function onBeforeSend(ctx) {
  // Example: append opt-out footer
  return ctx.message + ' | Reply STOP to opt-out';
}`,
  onMessageReceived: `// Hook: onMessageReceived(ctx)
// ctx = { message, sender, gateway }
// Return: a string to auto-reply, or null/undefined to ignore.

function onMessageReceived(ctx) {
  if (ctx.message.toUpperCase().includes('INFO')) {
    return 'Thanks for reaching out! Visit https://example.com for info.';
  }
  return null;
}`,
}

export function ScriptsPage() {
  const token = useAuthStore((s) => s.session!.token)
  const [scripts, setScripts] = useState<Script[]>([])
  const [name, setName] = useState('')
  const [hook, setHook] = useState<'onBeforeSend' | 'onMessageReceived'>('onBeforeSend')
  const [code, setCode] = useState(HOOK_TEMPLATES.onBeforeSend)
  const [editing, setEditing] = useState<Script | null>(null)
  const [testResult, setTestResult] = useState<TestResult | null>(null)
  const [testCtx, setTestCtx] = useState('{"message": "Hello World", "recipient": "+201001234567"}')

  const load = async () => setScripts(await window.api.scripts.list(token))

  useEffect(() => { load() }, [token])

  const handleSave = async () => {
    if (!name.trim()) return toast.error('Script name required')
    if (editing) {
      await window.api.scripts.update(token, editing.id, { name, code, hook })
      toast.success('Script updated')
    } else {
      await window.api.scripts.create(token, { name, code, hook })
      toast.success('Script created')
    }
    setEditing(null)
    setName('')
    setCode(HOOK_TEMPLATES[hook])
    load()
  }

  const handleEdit = (s: Script) => {
    setEditing(s)
    setName(s.name)
    setHook(s.hook)
    setCode(s.code)
  }

  const handleTest = async () => {
    let ctx: Record<string, unknown>
    try {
      ctx = JSON.parse(testCtx)
    } catch {
      return toast.error('Invalid JSON test context')
    }
    const result = await window.api.scripts.test(token, code, hook, ctx)
    setTestResult(result)
    if (result.error) toast.error(`Script error: ${result.error}`)
    else toast.success(`Output: ${JSON.stringify(result.output)} (${result.durationMs}ms)`)
  }

  return (
    <div>
      <h1>Scripting Engine</h1>
      <p style={{ color: 'var(--muted)', marginBottom: 20 }}>
        Write custom JavaScript hooks to modify, block, or auto-reply to messages at runtime. Scripts run in a secure sandbox (Node.js <code>vm</code> module, 1s timeout).
      </p>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
        {/* Editor */}
        <div className="card">
          <h3>{editing ? `Editing: ${editing.name}` : 'New Script'}</h3>
          <div style={{ marginBottom: 12 }}>
            <label style={{ fontSize: 12, color: 'var(--muted)' }}>Script Name</label>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Append Opt-Out Footer" />
          </div>
          <div style={{ marginBottom: 12 }}>
            <label style={{ fontSize: 12, color: 'var(--muted)' }}>Hook</label>
            <select value={hook} onChange={(e) => { const h = e.target.value as typeof hook; setHook(h); setCode(HOOK_TEMPLATES[h]) }}>
              <option value="onBeforeSend">onBeforeSend — modify or block outgoing SMS</option>
              <option value="onMessageReceived">onMessageReceived — auto-reply to inbound SMS</option>
            </select>
          </div>
          <div style={{ marginBottom: 12 }}>
            <label style={{ fontSize: 12, color: 'var(--muted)' }}>JavaScript Code</label>
            <textarea
              value={code}
              onChange={(e) => setCode(e.target.value)}
              rows={12}
              style={{
                width: '100%',
                fontFamily: 'monospace',
                fontSize: 13,
                background: '#0d1117',
                color: '#e2e8f0',
                border: '1px solid var(--border)',
                borderRadius: 6,
                padding: 12,
                resize: 'vertical',
                boxSizing: 'border-box',
              }}
            />
          </div>
          <div className="row">
            <button className="btn" onClick={handleSave}>{editing ? 'Save Changes' : 'Create Script'}</button>
            {editing && <button className="btn btn-secondary" onClick={() => { setEditing(null); setName(''); setCode(HOOK_TEMPLATES[hook]) }}>Cancel</button>}
          </div>

          {/* Live Test Panel */}
          <div style={{ marginTop: 20, borderTop: '1px solid var(--border)', paddingTop: 16 }}>
            <h4 style={{ marginBottom: 8 }}>Live Test</h4>
            <label style={{ fontSize: 12, color: 'var(--muted)' }}>Test context (JSON)</label>
            <textarea
              value={testCtx}
              onChange={(e) => setTestCtx(e.target.value)}
              rows={3}
              style={{
                width: '100%',
                fontFamily: 'monospace',
                fontSize: 12,
                background: '#0d1117',
                color: '#e2e8f0',
                border: '1px solid var(--border)',
                borderRadius: 6,
                padding: 8,
                boxSizing: 'border-box',
                marginBottom: 8,
              }}
            />
            <button className="btn btn-secondary" onClick={handleTest}>Run Test</button>
            {testResult && (
              <div style={{ marginTop: 10, fontFamily: 'monospace', fontSize: 12 }}>
                {testResult.error
                  ? <span style={{ color: 'var(--danger)' }}>Error: {testResult.error}</span>
                  : <span style={{ color: '#22c55e' }}>Output: {JSON.stringify(testResult.output)} ({testResult.durationMs}ms)</span>
                }
              </div>
            )}
          </div>
        </div>

        {/* Script list */}
        <div className="card">
          <h3>Active Scripts ({scripts.length})</h3>
          {scripts.length === 0 && <p style={{ color: 'var(--muted)' }}>No scripts yet. Create one to get started.</p>}
          {scripts.map((s) => (
            <div key={s.id} style={{ borderBottom: '1px solid var(--border)', paddingBottom: 12, marginBottom: 12 }}>
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <div>
                  <strong>{s.name}</strong>
                  <span className="badge" style={{ marginLeft: 8 }}>{s.hook}</span>
                  <span className={`badge ${s.is_active ? 'badge-green' : 'badge-red'}`} style={{ marginLeft: 4 }}>
                    {s.is_active ? 'Active' : 'Paused'}
                  </span>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <button className="btn btn-secondary" onClick={() => handleEdit(s)}>Edit</button>
                  <button className="btn btn-secondary" onClick={async () => { await window.api.scripts.toggle(token, s.id, !s.is_active); load() }}>
                    {s.is_active ? 'Pause' : 'Enable'}
                  </button>
                  <button className="btn btn-danger" onClick={async () => { await window.api.scripts.delete(token, s.id); load() }}>Del</button>
                </div>
              </div>
              <pre style={{ marginTop: 6, fontSize: 11, color: 'var(--muted)', whiteSpace: 'pre-wrap', maxHeight: 60, overflow: 'hidden' }}>
                {s.code.slice(0, 150)}{s.code.length > 150 ? '…' : ''}
              </pre>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
