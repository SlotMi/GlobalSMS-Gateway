import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createDatabase, DatabaseWrapper } from '../../../core/db/database'
import { runMigrations } from '../../../core/db/migrations'
import { renderTemplate, resolveSpintax } from '../../../core/services/personalization.service'
import { QueueService } from '../../../core/services/queue.service'
import { OptOutService } from '../../../core/gateway/opt-out.service'
import { GatewaysRepo } from '../../../core/db/repositories/gateways.repo'
import { GatewayManager, GatewayDriver } from '../../../core/gateway/gateway-manager'

describe('Spintax Personalization & QueueService', () => {
  let db: DatabaseWrapper
  const accountId = 'acc-1'

  beforeEach(async () => {
    db = await createDatabase(':memory:')
    runMigrations(db)
    db.run('INSERT INTO accounts (id, name) VALUES (?, ?)', [accountId, 'Default'])
  })

  afterEach(() => {
    db.close()
  })

  it('resolves simple and nested Spintax + variables', () => {
    const options = new Set<string>()
    for (let i = 0; i < 30; i++) {
      const out = renderTemplate('{Hello|Hi} {{first_name}}!', { first_name: 'Ali' })
      expect(out === 'Hello Ali!' || out === 'Hi Ali!').toBe(true)
      options.add(out)
    }
    expect(options.size).toBe(2)

    const nested = resolveSpintax('{A {1|2}|B}')
    expect(['A 1', 'A 2', 'B']).toContain(nested)
  })

  it('QueueService blocks opted-out numbers pre-flight and logs to audit_log', () => {
    const optOut = new OptOutService(db)
    optOut.add(accountId, '+201001112233', 'STOP')

    const gwMgr = new GatewayManager(db)
    const queue = new QueueService(db, gwMgr)

    const res = queue.enqueue({
      account_id: accountId,
      phone_to: '+201001112233',
      content: 'Promo',
    })

    expect(res.enqueued).toBe(false)
    expect(res.reason).toBe('opt_out')

    const msgs = db.all('SELECT * FROM sms_messages')
    expect(msgs).toHaveLength(0)

    const audits = db.all<{ action: string }>('SELECT action FROM audit_log')
    expect(audits.some((a) => a.action === 'sms.blocked_opt_out')).toBe(true)
  })

  it('QueueService retries failed messages with exponential backoff until permanently_failed', async () => {
    const repo = new GatewaysRepo(db)
    const gw = repo.create({ account_id: accountId, type: 'sms_api', name: 'Mock', priority: 1 })
    const failDriver: GatewayDriver = {
      send: vi.fn(async () => ({ status: 'failed' as const, error: 'NETWORK_BLIP' })),
      checkHealth: async () => true,
    }

    const gwMgr = new GatewayManager(db, { [gw.id]: failDriver })
    const queue = new QueueService(db, gwMgr)

    const enq = queue.enqueue({
      account_id: accountId,
      phone_to: '+201099887766',
      content: 'Test backoff',
      max_retries: 3,
    })
    expect(enq.enqueued).toBe(true)

    // Attempt 1 -> retry_pending (retry_count = 1)
    await queue.processBatch(10)
    let row = db.get<{ status: string; retry_count: number }>('SELECT status, retry_count FROM sms_messages WHERE id = ?', [
      enq.messageId!,
    ])
    expect(row?.status).toBe('retry_pending')
    expect(row?.retry_count).toBe(1)

    // Force next_retry_at to past for Attempt 2 -> retry_count = 2
    db.run("UPDATE sms_messages SET next_retry_at = datetime('now', '-1 second') WHERE id = ?", [enq.messageId!])
    await queue.processBatch(10)
    row = db.get('SELECT status, retry_count FROM sms_messages WHERE id = ?', [enq.messageId!])
    expect(row?.status).toBe('retry_pending')
    expect(row?.retry_count).toBe(2)

    // Attempt 3 -> permanently_failed
    db.run("UPDATE sms_messages SET next_retry_at = datetime('now', '-1 second') WHERE id = ?", [enq.messageId!])
    await queue.processBatch(10)
    row = db.get('SELECT status, retry_count FROM sms_messages WHERE id = ?', [enq.messageId!])
    expect(row?.status).toBe('permanently_failed')
    expect(row?.retry_count).toBe(3)
  })
})
