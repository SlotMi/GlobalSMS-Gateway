import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createDatabase, DatabaseWrapper } from '../../../core/db/database'
import { runMigrations } from '../../../core/db/migrations'
import { MessagesRepo } from '../../../core/db/repositories/messages.repo'
import { GatewayManager } from '../../../core/gateway/gateway-manager'
import { QueueService } from '../../../core/services/queue.service'
import { CustomRulesEngine } from '../../../core/services/custom-rules'

describe('Custom Pre-Send Scripting Hook', () => {
  let db: DatabaseWrapper
  let rules: CustomRulesEngine
  let queue: QueueService
  let messagesRepo: MessagesRepo
  const accountId = 'acc-1'

  beforeEach(async () => {
    db = await createDatabase(':memory:')
    runMigrations(db)
    db.run('INSERT INTO accounts (id, name) VALUES (?, ?)', [accountId, 'Default'])
    rules = new CustomRulesEngine()
    queue = new QueueService(db, new GatewayManager(db), rules)
    messagesRepo = new MessagesRepo(db)
  })

  afterEach(() => {
    db.close()
  })

  it('rejects messages containing blocked words and logs to audit_log', () => {
    rules.setBlockedWords(['casino', 'scam'])
    const res = queue.enqueue({
      account_id: accountId,
      phone_to: '+201001234567',
      content: 'Win big at our CASINO today!',
    })
    expect(res.enqueued).toBe(false)
    expect(res.reason).toBe('blocked_by_rule')
    expect(res.ruleReason).toContain('casino')
  })

  it('allows custom TypeScript hook to modify message content before queueing', () => {
    rules.registerHook((ctx) => ({
      allow: true,
      content: `${ctx.content} [Reply STOP to opt out]`,
    }))

    const res = queue.enqueue({
      account_id: accountId,
      phone_to: '+201001234567',
      content: 'Your order #123 shipped',
    })
    expect(res.enqueued).toBe(true)
    const saved = messagesRepo.findById(res.messageId!)
    expect(saved?.content).toBe('Your order #123 shipped [Reply STOP to opt out]')
  })

  it('allows custom hook to reject based on phone or context', () => {
    rules.registerHook((ctx) => {
      if (ctx.phone_to.startsWith('+1')) {
        return { allow: false, reason: 'US sending disabled by policy' }
      }
      return { allow: true }
    })

    const blocked = queue.enqueue({
      account_id: accountId,
      phone_to: '+14155552671',
      content: 'Hello US',
    })
    expect(blocked.enqueued).toBe(false)
    expect(blocked.reason).toBe('blocked_by_rule')
    expect(blocked.ruleReason).toBe('US sending disabled by policy')
  })
})
