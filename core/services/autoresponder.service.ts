import { v4 as uuid } from 'uuid'
import { DatabaseWrapper } from '../db/database'
import { TemplatesRepo } from '../db/repositories/templates.repo'
import { CustomersRepo } from '../db/repositories/customers.repo'
import { CustomersService } from './customers.service'
import { renderTemplate } from './personalization.service'
import { GatewayManager } from '../gateway/gateway-manager'
import { OptOutService } from '../gateway/opt-out.service'

export interface AutoResponderRule {
  id: string
  account_id: string
  name: string
  keyword: string
  match_type: 'contains' | 'exact'
  template_id: string
  is_active: number
  created_at: string
}

const OPT_OUT_CONFIRMATION =
  'You have been unsubscribed and will no longer receive messages from us.'

export class AutoResponderService {
  private templatesRepo: TemplatesRepo
  private customersRepo: CustomersRepo
  private customersSvc: CustomersService
  private optOut: OptOutService

  constructor(private db: DatabaseWrapper, private gatewayManager: GatewayManager) {
    this.templatesRepo = new TemplatesRepo(db)
    this.customersRepo = new CustomersRepo(db)
    this.customersSvc = new CustomersService(db)
    this.optOut = new OptOutService(db)
  }

  createRule(input: {
    account_id: string
    name: string
    keyword: string
    match_type?: 'contains' | 'exact'
    template_id: string
  }): AutoResponderRule {
    const id = uuid()
    this.db.run(
      `INSERT INTO autoresponder_rules (id, account_id, name, keyword, match_type, template_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, input.account_id, input.name.trim(), input.keyword.trim(), input.match_type ?? 'contains', input.template_id]
    )
    return this.db.get<AutoResponderRule>('SELECT * FROM autoresponder_rules WHERE id = ?', [id])!
  }

  listRules(accountId: string): AutoResponderRule[] {
    return this.db.all<AutoResponderRule>(
      'SELECT * FROM autoresponder_rules WHERE account_id = ? ORDER BY created_at DESC',
      [accountId]
    )
  }

  toggleRule(id: string, isActive: boolean): void {
    this.db.run('UPDATE autoresponder_rules SET is_active = ? WHERE id = ?', [isActive ? 1 : 0, id])
  }

  deleteRule(id: string): void {
    this.db.run('DELETE FROM autoresponder_rules WHERE id = ?', [id])
  }

  async processInbound(accountId: string, fromPhone: string, body: string): Promise<{ action: string }> {
    const normalized = body.trim().toUpperCase()
    const firstWord = normalized.split(/\s+/)[0] ?? ''

    // 1. Opt-out keywords -> send confirmation FIRST, then add to opt_out_list
    if (['STOP', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'STOPALL'].includes(firstWord)) {
      if (!this.optOut.isOptedOut(accountId, fromPhone)) {
        const res = await this.gatewayManager.send({
          account_id: accountId,
          to: fromPhone,
          body: OPT_OUT_CONFIRMATION,
        })
        if (res.status === 'sent') {
          this.customersSvc.logCommunication({
            account_id: accountId,
            phone: fromPhone,
            direction: 'outbound',
            body: OPT_OUT_CONFIRMATION,
            gateway_id: res.gatewayId,
            status: 'sent',
          })
        }
        this.optOut.add(accountId, fromPhone, firstWord)
      }
      return { action: 'opt_out_confirmed' }
    }

    // 2. Evaluate active keyword rules
    const rules = this.db.all<AutoResponderRule>(
      'SELECT * FROM autoresponder_rules WHERE account_id = ? AND is_active = 1',
      [accountId]
    )

    for (const rule of rules) {
      const kw = rule.keyword.trim().toUpperCase()
      const matched = rule.match_type === 'exact' ? normalized === kw : normalized.includes(kw)
      if (!matched) continue

      const tmpl = this.templatesRepo.findById(rule.template_id)
      if (!tmpl) continue

      const cust = this.customersRepo.findByPhone(accountId, fromPhone)
      const replyBody = renderTemplate(tmpl.body, {
        first_name: cust?.first_name ?? '',
        last_name: cust?.last_name ?? '',
        phone: fromPhone,
        email: cust?.email ?? '',
      })

      const res = await this.gatewayManager.send({
        account_id: accountId,
        to: fromPhone,
        body: replyBody,
      })

      if (res.status === 'sent') {
        this.customersSvc.logCommunication({
          account_id: accountId,
          customer_id: cust?.id ?? null,
          phone: fromPhone,
          direction: 'outbound',
          body: replyBody,
          gateway_id: res.gatewayId,
          status: 'sent',
        })
      }
      return { action: `replied:${rule.keyword}` }
    }

    return { action: 'none' }
  }
}
