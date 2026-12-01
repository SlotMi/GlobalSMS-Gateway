import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createDatabase, DatabaseWrapper } from '../../../core/db/database'
import { runMigrations } from '../../../core/db/migrations'
import { CustomersService } from '../../../core/services/customers.service'
import { TemplatesService } from '../../../core/services/templates.service'
import { SegmentsService } from '../../../core/services/segments.service'
import { GatewaysRepo } from '../../../core/db/repositories/gateways.repo'
import { GatewayManager, GatewayDriver } from '../../../core/gateway/gateway-manager'
import { CampaignsService } from '../../../core/services/campaigns.service'
import { DlrService } from '../../../core/services/dlr.service'
import { SubscriptionsService } from '../../../core/services/subscriptions.service'
import { BillingService } from '../../../core/services/billing.service'
import { AutomationService } from '../../../core/services/automation.service'
import { MessagesRepo } from '../../../core/db/repositories/messages.repo'

describe('Tasks 8-12: Campaigns, DLR/Two-Way, Subscriptions, Billing, Automation', () => {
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

  it('CampaignsService launches, dispatches, and handles retries', async () => {
    const custSvc = new CustomersService(db)
    custSvc.create({ account_id: accountId, phone: '+201001234567', first_name: 'Ali' })
    custSvc.create({ account_id: accountId, phone: '+201007654321', first_name: 'Mona' })

    const tmplSvc = new TemplatesService(db)
    const tmpl = tmplSvc.create({ account_id: accountId, name: 'Offer', body: 'Hi {{first_name}}!' })

    const segSvc = new SegmentsService(db)
    const seg = segSvc.create({ account_id: accountId, name: 'All', rules: { operator: 'AND', conditions: [] } })

    const gwRepo = new GatewaysRepo(db)
    const gw = gwRepo.create({ account_id: accountId, type: 'sms_api', name: 'MockAPI', priority: 1 })

    const mockDriver: GatewayDriver = {
      send: vi.fn(async () => ({ status: 'sent' as const, externalId: 'ext-1' })),
      checkHealth: vi.fn(async () => true),
    }
    const gwMgr = new GatewayManager(db, { [gw.id]: mockDriver })
    const campSvc = new CampaignsService(db, gwMgr)

    const camp = campSvc.create({
      account_id: accountId,
      name: 'Launch 1',
      template_id: tmpl.id,
      segment_id: seg.id,
    })

    const count = campSvc.launch(camp.id)
    expect(count).toBe(2)

    const processed = await campSvc.processQueueBatch(10)
    expect(processed).toBe(2)
    expect(mockDriver.send).toHaveBeenCalledTimes(2)

    const stats = campSvc.getStats(camp.id)
    expect(stats.sent_count).toBe(2)
  })

  it('DlrService processes delivery reports and inbound STOP replies', () => {
    const custSvc = new CustomersService(db)
    const c = custSvc.create({ account_id: accountId, phone: '+201555', first_name: 'Ziad' })

    db.run(
      `INSERT INTO sms_messages (id, account_id, customer_id, phone_to, content, status, external_id)
       VALUES ('m1', ?, ?, '+201555', 'Hello', 'sent', 'ext-99')`,
      [accountId, c.id]
    )

    const dlr = new DlrService(db)
    dlr.handleDlr('ext-99', 'delivered')
    const msg = db.get<{ status: string }>('SELECT status FROM sms_messages WHERE id = ?', ['m1'])
    expect(msg?.status).toBe('delivered')

    dlr.handleInbound(accountId, '+201555', 'STOP')
    const opt = db.get<{ phone: string }>('SELECT phone FROM opt_out_list WHERE account_id = ? AND phone = ?', [
      accountId,
      '+201555',
    ])
    expect(opt?.phone).toBe('+201555')
  })

  it('SubscriptionsService, BillingService, and AutomationService trigger reminders', () => {
    const custSvc = new CustomersService(db)
    const c = custSvc.create({ account_id: accountId, phone: '+201777', first_name: 'Nour' })

    const tmplSvc = new TemplatesService(db)
    const tmpl = tmplSvc.create({
      account_id: accountId,
      name: 'SubReminder',
      body: 'Hi {{first_name}}, your {{plan_name}} expires on {{renewal_date}}',
    })

    const subSvc = new SubscriptionsService(db)
    const plan = subSvc.createPlan({ account_id: accountId, name: 'Pro', price: 99, billing_cycle: 'monthly' })

    const targetDate = new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10)
    const sub = subSvc.subscribe({
      account_id: accountId,
      customer_id: c.id,
      plan_id: plan.id,
      next_billing_date: targetDate,
    })

    const billSvc = new BillingService(db)
    const inv = billSvc.createInvoice({
      account_id: accountId,
      subscription_id: sub.id,
      customer_id: c.id,
      amount: 99,
      due_date: '2020-01-01',
    })
    expect(billSvc.findOverdue('2026-11-30').map((i) => i.id)).toContain(inv.id)

    const autoSvc = new AutomationService(db)
    autoSvc.createRule({
      account_id: accountId,
      name: '3-day expiry reminder',
      trigger_type: 'subscription.expiring_in_days',
      trigger_config: { days: 3 },
      actions: [{ type: 'sms.send', template_id: tmpl.id }],
    })

    const fired = autoSvc.runSubscriptionReminders(accountId, new Date())
    expect(fired).toBe(1)

    const queued = new MessagesRepo(db).listByCustomer(c.id)
    expect(queued).toHaveLength(1)
    expect(queued[0].content).toContain('Nour')
    expect(queued[0].content).toContain('Pro')
  })
})
