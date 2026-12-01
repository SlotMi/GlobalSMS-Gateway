import vm from 'vm'
import { v4 as uuid } from 'uuid'
import { DatabaseWrapper } from '../db/database'
import { liveLogger } from './live-logger'

export interface ScriptRecord {
  id: string
  account_id: string
  name: string
  code: string
  hook: 'onBeforeSend' | 'onMessageReceived'
  is_active: number
  created_at: string
}

export interface ScriptRunResult {
  scriptId: string
  hook: string
  durationMs: number
  output: unknown
  error?: string
}

export interface BeforeSendContext {
  message: string
  recipient: string
  campaignId?: string | null
}

export interface MessageReceivedContext {
  message: string
  sender: string
  gateway: string
}

export class ScriptingService {
  private scriptCache = new Map<string, vm.Script>()

  constructor(private db: DatabaseWrapper) {}

  // ── Script CRUD ──────────────────────────────────────────────────────────────

  create(input: { account_id: string; name: string; code: string; hook: ScriptRecord['hook'] }): ScriptRecord {
    const id = uuid()
    this.db.run(
      `INSERT INTO user_scripts (id, account_id, name, code, hook) VALUES (?, ?, ?, ?, ?)`,
      [id, input.account_id, input.name, input.code, input.hook]
    )
    this.scriptCache.delete(id)
    return this.findById(id)!
  }

  update(id: string, patch: Partial<Pick<ScriptRecord, 'name' | 'code' | 'hook'>>): ScriptRecord {
    if (patch.name !== undefined) {
      this.db.run('UPDATE user_scripts SET name = ? WHERE id = ?', [patch.name, id])
    }
    if (patch.code !== undefined) {
      this.db.run('UPDATE user_scripts SET code = ? WHERE id = ?', [patch.code, id])
      this.scriptCache.delete(id)
    }
    if (patch.hook !== undefined) {
      this.db.run('UPDATE user_scripts SET hook = ? WHERE id = ?', [patch.hook, id])
    }
    return this.findById(id)!
  }

  toggle(id: string, isActive: boolean): void {
    this.db.run('UPDATE user_scripts SET is_active = ? WHERE id = ?', [isActive ? 1 : 0, id])
  }

  delete(id: string): void {
    this.db.run('DELETE FROM user_scripts WHERE id = ?', [id])
    this.scriptCache.delete(id)
  }

  findById(id: string): ScriptRecord | undefined {
    return this.db.get<ScriptRecord>('SELECT * FROM user_scripts WHERE id = ?', [id])
  }

  list(accountId: string): ScriptRecord[] {
    return this.db.all<ScriptRecord>(
      'SELECT * FROM user_scripts WHERE account_id = ? ORDER BY created_at DESC',
      [accountId]
    )
  }

  listActiveByHook(accountId: string, hook: ScriptRecord['hook']): ScriptRecord[] {
    return this.db.all<ScriptRecord>(
      'SELECT * FROM user_scripts WHERE account_id = ? AND hook = ? AND is_active = 1',
      [accountId, hook]
    )
  }

  // ── Execution ────────────────────────────────────────────────────────────────

  private compile(script: ScriptRecord): vm.Script {
    const cached = this.scriptCache.get(script.id)
    if (cached) return cached

    // Wrap user code in an IIFE that captures the named hook function
    const wrapped = `
(function() {
  ${script.code}
  if (typeof ${script.hook} === 'function') {
    return ${script.hook}(ctx);
  }
  return undefined;
})()
`
    const compiled = new vm.Script(wrapped, { filename: `script:${script.id}` })
    this.scriptCache.set(script.id, compiled)
    return compiled
  }

  private runSandboxed(script: ScriptRecord, ctx: Record<string, unknown>): ScriptRunResult {
    const start = Date.now()
    const sandbox = { ctx, console: { log: () => {}, error: () => {}, warn: () => {} }, result: undefined as unknown }
    vm.createContext(sandbox)

    try {
      const compiled = this.compile(script)
      sandbox.result = compiled.runInContext(sandbox as unknown as vm.Context, { timeout: 1000 })
      const durationMs = Date.now() - start
      liveLogger.success('ScriptEngine', `Script "${script.name}" ran in ${durationMs}ms`)
      return { scriptId: script.id, hook: script.hook, durationMs, output: sandbox.result }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      liveLogger.error('ScriptEngine', `Script "${script.name}" error: ${msg}`)
      return { scriptId: script.id, hook: script.hook, durationMs: Date.now() - start, output: undefined, error: msg }
    }
  }

  /**
   * Run all active `onBeforeSend` scripts for an account.
   * Returns the (possibly modified) message string, or null to block sending.
   */
  runBeforeSend(accountId: string, ctx: BeforeSendContext): { allow: boolean; message: string; reason?: string } {
    const scripts = this.listActiveByHook(accountId, 'onBeforeSend')
    let currentMsg = ctx.message

    for (const script of scripts) {
      const res = this.runSandboxed(script, { ...ctx, message: currentMsg })
      if (res.error) continue // skip errored scripts, don't block

      if (res.output === false) {
        return { allow: false, message: currentMsg, reason: `Blocked by script: ${script.name}` }
      }
      if (typeof res.output === 'string') {
        currentMsg = res.output
      }
    }
    return { allow: true, message: currentMsg }
  }

  /**
   * Run all active `onMessageReceived` scripts for an account.
   * Returns auto-reply string, or null to ignore.
   */
  runOnMessageReceived(accountId: string, ctx: MessageReceivedContext): string | null {
    const scripts = this.listActiveByHook(accountId, 'onMessageReceived')

    for (const script of scripts) {
      const res = this.runSandboxed(script, { ...ctx })
      if (res.error) continue
      if (typeof res.output === 'string' && res.output.trim()) {
        return res.output.trim()
      }
    }
    return null
  }

  /**
   * Run a single script snippet in test mode (without saving).
   */
  testSnippet(
    code: string,
    hook: ScriptRecord['hook'],
    ctx: Record<string, unknown>
  ): ScriptRunResult {
    const tempScript: ScriptRecord = {
      id: 'test',
      account_id: '',
      name: 'test-snippet',
      code,
      hook,
      is_active: 1,
      created_at: new Date().toISOString(),
    }
    this.scriptCache.delete('test')
    return this.runSandboxed(tempScript, ctx)
  }
}
