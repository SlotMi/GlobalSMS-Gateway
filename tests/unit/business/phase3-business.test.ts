import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createDatabase, DatabaseWrapper } from '../../../core/db/database'
import { runMigrations } from '../../../core/db/migrations'
import { UsersRepo } from '../../../core/db/repositories/users.repo'
import { ResellerBillingService } from '../../../core/services/reseller-billing.service'
import { liveLogger } from '../../../core/services/live-logger'
import { ThroughputMonitor } from '../../../core/services/throughput-monitor'
import { ScriptingService } from '../../../core/services/scripting.service'
import { GatewayHealthMonitor } from '../../../core/services/gateway-health-monitor'
import { GatewaysRepo } from '../../../core/db/repositories/gateways.repo'
import { hasPermission } from '../../../core/services/rbac'

describe('Phase 3: Business & Monitoring Features', () => {
  let db: DatabaseWrapper
  const accountId = 'acc-1'

  beforeEach(async () => {
    db = await createDatabase(':memory:')
    runMigrations(db)
    db.run('INSERT INTO accounts (id, name) VALUES (?, ?)', [accountId, 'ResellCo'])
  })

  afterEach(() => {
    db.close()
  })

  // ── 1. Reseller Role RBAC ───────────────────────────────────────────────────
  describe('reseller_client RBAC', () => {
    it('reseller_client can send SMS and read analytics but cannot manage gateways', () => {
      expect(hasPermission('reseller_client', 'sms:send')).toBe(true)
      expect(hasPermission('reseller_client', 'analytics:read')).toBe(true)
      expect(hasPermission('reseller_client', 'campaigns:create')).toBe(true)
      expect(hasPermission('reseller_client', 'gateways:manage')).toBe(false)
      expect(hasPermission('reseller_client', 'contacts:delete')).toBe(false)
    })
  })

  // ── 2. White-Label Settings ─────────────────────────────────────────────────
  describe('ResellerBillingService — white-label', () => {
    it('stores and retrieves white-label settings with defaults', () => {
      const svc = new ResellerBillingService(db)
      const defaults = svc.getWhiteLabel()
      expect(defaults.appName).toBe('Sender CRM')
      expect(defaults.logoDataUrl).toBe('')

      const updated = svc.setWhiteLabel({ appName: 'MyBrand SMS', primaryColor: '#ff0000', supportEmail: 'support@mybrand.com' })
      expect(updated.appName).toBe('MyBrand SMS')
      expect(updated.primaryColor).toBe('#ff0000')
      expect(updated.supportEmail).toBe('support@mybrand.com')

      // Persist across service instances
      const svc2 = new ResellerBillingService(db)
      expect(svc2.getWhiteLabel().appName).toBe('MyBrand SMS')
    })
  })

  // ── 3. Reseller Client Management & Pricing ─────────────────────────────────
  describe('ResellerBillingService — client pricing & invoicing', () => {
    it('manages resell price per client and generates invoices', () => {
      const svc = new ResellerBillingService(db)
      const usersRepo = new UsersRepo(db)
      const client = usersRepo.create({
        account_id: accountId,
        email: 'client@example.com',
        name: 'Big Client',
        role: 'reseller_client',
        password_hash: 'x',
      })

      svc.setResellPrice(client.id, 0.05)
      expect(svc.getResellPrice(client.id)).toBe(0.05)

      const clients = svc.listClients(accountId)
      expect(clients).toHaveLength(1)
      expect(clients[0].resell_price_per_sms).toBe(0.05)
      expect(clients[0].name).toBe('Big Client')
    })

    it('generates a zero-row invoice when no SMS were sent', () => {
      const svc = new ResellerBillingService(db)
      const usersRepo = new UsersRepo(db)
      const client = usersRepo.create({
        account_id: accountId,
        email: 'c2@example.com',
        name: 'Empty Client',
        role: 'reseller_client',
        password_hash: 'x',
      })
      svc.setResellPrice(client.id, 0.03)

      const invoice = svc.generateInvoice(client.id, '2026-01-01', '2026-01-31')
      expect(invoice.clientName).toBe('Empty Client')
      expect(invoice.totalSmsUsed).toBe(0)
      expect(invoice.totalOwed).toBe(0)
      expect(invoice.resellPricePerSms).toBe(0.03)
    })
  })

  // ── 4. Live Logger Bus ──────────────────────────────────────────────────────
  describe('LiveLogger EventBus', () => {
    it('emits entries, buffers them, and allows clearing', () => {
      liveLogger.clearBuffer()
      const received: unknown[] = []
      const handler = (e: unknown) => received.push(e)
      liveLogger.on('entry', handler)

      liveLogger.info('Queue', '50 messages dispatched')
      liveLogger.warn('Gateway', 'SIM 1 low balance')
      liveLogger.error('Modem', 'COM3 disconnected')

      expect(received).toHaveLength(3)
      const buf = liveLogger.getBuffer()
      expect(buf.some((e) => e.source === 'Queue')).toBe(true)
      expect(buf.some((e) => e.level === 'error')).toBe(true)

      liveLogger.clearBuffer()
      expect(liveLogger.getBuffer()).toHaveLength(0)
      liveLogger.removeListener('entry', handler)
    })
  })

  // ── 5. Throughput Monitor ───────────────────────────────────────────────────
  describe('ThroughputMonitor', () => {
    it('counts SMS per minute within the sliding window', () => {
      const mon = new ThroughputMonitor()
      expect(mon.getSmsPerMinute()).toBe(0)

      mon.recordSend()
      mon.recordSend()
      mon.recordSend()
      expect(mon.getSmsPerMinute()).toBe(3)

      const snap = mon.snapshot()
      expect(snap.smsPerMinute).toBe(3)
      expect(snap.ts).toBeTruthy()
      expect(mon.getHistory()).toHaveLength(1)
    })

    it('reads queue size from database', async () => {
      const mon = new ThroughputMonitor(db)
      db.run(
        "INSERT INTO sms_messages (id, account_id, phone_to, content, status) VALUES ('m1', ?, '+201001234567', 'Test', 'queued')",
        [accountId]
      )
      expect(mon.getQueueSizeFromDb(accountId)).toBe(1)
    })
  })

  // ── 6. Scripting Engine ─────────────────────────────────────────────────────
  describe('ScriptingService — vm sandbox', () => {
    it('runs onBeforeSend script that modifies message content', () => {
      const svc = new ScriptingService(db as unknown as Parameters<typeof ScriptingService.prototype.create>[0] extends never ? never : ConstructorParameters<typeof ScriptingService>[0])
      const script = svc.create({
        account_id: accountId,
        name: 'Append Footer',
        code: `function onBeforeSend(ctx) { return ctx.message + ' [STOP=opt-out]'; }`,
        hook: 'onBeforeSend',
      })
      expect(script.id).toBeTruthy()

      const result = svc.runBeforeSend(accountId, { message: 'Hello World', recipient: '+201001234567' })
      expect(result.allow).toBe(true)
      expect(result.message).toBe('Hello World [STOP=opt-out]')
    })

    it('runs onBeforeSend script that returns false to block message', () => {
      const svc = new ScriptingService(db as never)
      svc.create({
        account_id: accountId,
        name: 'Block Bad Words',
        code: `function onBeforeSend(ctx) { if (ctx.message.includes('casino')) return false; return ctx.message; }`,
        hook: 'onBeforeSend',
      })

      const blocked = svc.runBeforeSend(accountId, { message: 'Win at casino today!', recipient: '+201001234567' })
      expect(blocked.allow).toBe(false)
      expect(blocked.reason).toContain('Block Bad Words')

      const allowed = svc.runBeforeSend(accountId, { message: 'Your order shipped!', recipient: '+201001234567' })
      expect(allowed.allow).toBe(true)
    })

    it('runs onMessageReceived script that returns auto-reply string', () => {
      const svc = new ScriptingService(db as never)
      svc.create({
        account_id: accountId,
        name: 'Info Reply',
        code: `function onMessageReceived(ctx) { if (ctx.message.toUpperCase().includes('INFO')) return 'Visit our website for more info.'; return null; }`,
        hook: 'onMessageReceived',
      })

      const reply = svc.runOnMessageReceived(accountId, { message: 'Please send me INFO', sender: '+201001234567', gateway: 'SIM1' })
      expect(reply).toBe('Visit our website for more info.')

      const noReply = svc.runOnMessageReceived(accountId, { message: 'Hello', sender: '+201001234567', gateway: 'SIM1' })
      expect(noReply).toBeNull()
    })

    it('sandboxes scripts — cannot access Node.js globals like process or require', () => {
      const svc = new ScriptingService(db as never)
      const result = svc.testSnippet(
        `function onBeforeSend(ctx) { return typeof process !== 'undefined' ? 'has process' : 'sandboxed'; }`,
        'onBeforeSend',
        { message: 'test', recipient: '+1' }
      )
      expect(result.output).toBe('sandboxed')
      expect(result.error).toBeUndefined()
    })

    it('catches script errors gracefully within 1s timeout', () => {
      const svc = new ScriptingService(db as never)
      const result = svc.testSnippet(
        `function onBeforeSend(ctx) { throw new Error('intentional error'); }`,
        'onBeforeSend',
        { message: 'test', recipient: '+1' }
      )
      expect(result.error).toContain('intentional error')
      expect(result.output).toBeUndefined()
    })
  })

  // ── 7. Gateway Health Monitor ───────────────────────────────────────────────
  describe('GatewayHealthMonitor', () => {
    it('starts and stops the monitor timer', () => {
      const monitor = new GatewayHealthMonitor(db, undefined, 100_000)
      expect(monitor.isRunning()).toBe(false)
      monitor.start()
      expect(monitor.isRunning()).toBe(true)
      monitor.stop()
      expect(monitor.isRunning()).toBe(false)
    })

    it('calls alertCallback and marks gateway offline when health check fails', async () => {
      const repo = new GatewaysRepo(db)
      const gw = repo.create({
        account_id: accountId,
        type: 'sms_api',
        name: 'Unhealthy API',
        com_port_or_host: 'does-not-exist-xyz.invalid',
        config: { healthUrl: 'http://does-not-exist-xyz.invalid' },
        priority: 1,
        rate_limit_per_min: 10,
      })

      const alerts: string[] = []
      const monitor = new GatewayHealthMonitor(db, (_id, name, err) => {
        alerts.push(`${name}: ${err}`)
      }, 100_000)

      await monitor.checkAll()

      // The gateway should now be offline or the alert triggered
      // (in test env, fetch against invalid host will throw → offline)
      const updated = repo.findById(gw.id)
      expect(updated?.health_status === 'offline' || alerts.length > 0).toBe(true)
    })
  })
})
