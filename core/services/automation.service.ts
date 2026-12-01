import { v4 as uuid } from 'uuid'
import { DatabaseWrapper } from '../db/database'
import { SubscriptionsService } from './subscriptions.service'
import { CustomersRepo } from '../db/repositories/customers.repo'
import { TemplatesRepo } from '../db/repositories/templates.repo'
import { MessagesRepo } from '../db/repositories/messages.repo'
import { SubscriptionsRepo } from '../db/repositories/subscriptions.repo'
import { renderTemplate } from './personalization.service'

export interface AutomationRuleRecord {
  id: string
  account_id: string
  name: string
  trigger_type: string
  trigger_config: string
  conditions_json: string
  actions_json: string
  is_active: number
  created_at: string
}

export class AutomationService {
  private subsSvc: SubscriptionsService
  private subsRepo: SubscriptionsRepo
  private customersRepo: CustomersRepo
  private templatesRepo: TemplatesRepo
  private messagesRepo: MessagesRepo

  constructor(private db: DatabaseWrapper) {
    this.subsSvc = new SubscriptionsService(db)
    this.subsRepo = new SubscriptionsRepo(db)
    this.customersRepo = new CustomersRepo(db)
    this.templatesRepo = new TemplatesRepo(db)
    this.messagesRepo = new MessagesRepo(db)
  }

  createRule(input: {
    account_id: string
    name: string
    trigger_type: string
    trigger_config?: Record<string, unknown>
    conditions?: unknown[]
    actions: { type: string; template_id?: string; days?: number }[]
  }): AutomationRuleRecord {
    const id = uuid()
    this.db.run(
      `INSERT INTO automation_rules (id, account_id, name, trigger_type, trigger_config, conditions_json, actions_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.account_id,
        input.name,
        input.trigger_type,
        JSON.stringify(input.trigger_config ?? {}),
        JSON.stringify(input.conditions ?? []),
        JSON.stringify(input.actions),
      ]
    )
    return this.db.get<AutomationRuleRecord>('SELECT * FROM automation_rules WHERE id = ?', [id])!
  }

  listRules(accountId: string): AutomationRuleRecord[] {
    return this.db.all<AutomationRuleRecord>(
      'SELECT * FROM automation_rules WHERE account_id = ? ORDER BY created_at DESC',
      [accountId]
    )
  }

  deleteRule(id: string): void {
    this.db.run('DELETE FROM automation_rules WHERE id = ?', [id])
  }

  runSubscriptionReminders(accountId: string, now = new Date()): number {
    const rules = this.db.all<AutomationRuleRecord>(
      "SELECT * FROM automation_rules WHERE account_id = ? AND is_active = 1 AND trigger_type = 'subscription.expiring_in_days'",
      [accountId]
    )

    let fired = 0
    const dateKey = now.toISOString().slice(0, 10)

    for (const rule of rules) {
      const cfg = JSON.parse(rule.trigger_config || '{}') as { days?: number }
      const days = cfg.days ?? 3
      const actions = JSON.parse(rule.actions_json || '[]') as { type: string; template_id?: string }[]

      const expiring = this.subsSvc.findExpiringInDays(days, now)
      for (const sub of expiring) {
        if (sub.account_id !== accountId) continue
        const cust = this.customersRepo.findById(sub.customer_id)
        const plan = this.subsRepo.findPlanById(sub.plan_id)
        if (!cust || !plan) continue

        for (const action of actions) {
          if (action.type === 'sms.send' && action.template_id) {
            const tmpl = this.templatesRepo.findById(action.template_id)
            if (!tmpl) continue
            const body = renderTemplate(tmpl.body, {
              first_name: cust.first_name,
              last_name: cust.last_name,
              phone: cust.phone,
              plan_name: plan.name,
              amount: plan.price,
              renewal_date: sub.next_billing_date,
            })

            const msg = this.messagesRepo.enqueue({
              account_id: accountId,
              customer_id: cust.id,
              phone_to: cust.phone,
              content: body,
              idempotency_key: `auto:${rule.id}:sub:${sub.id}:${dateKey}`,
            })
            if (msg) fired++
          }
        }
      }
    }

    return fired
  }
}
