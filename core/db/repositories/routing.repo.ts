import { v4 as uuid } from 'uuid'
import { DatabaseWrapper } from '../database'

export interface RoutingRuleRecord {
  id: string
  account_id: string
  country_calling_code: string
  gateway_id: string
  priority: number
  cost_per_sms: number
  is_active: number
  created_at: string
}

export class RoutingRepo {
  constructor(private db: DatabaseWrapper) {}

  create(input: {
    account_id: string
    country_calling_code: string
    gateway_id: string
    priority?: number
    cost_per_sms?: number
  }): RoutingRuleRecord {
    const id = uuid()
    const code = input.country_calling_code.trim() === '*' ? '*' : input.country_calling_code.trim()
    this.db.run(
      `INSERT INTO routing_rules (id, account_id, country_calling_code, gateway_id, priority, cost_per_sms)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, input.account_id, code, input.gateway_id, input.priority ?? 1, input.cost_per_sms ?? 0]
    )
    return this.db.get<RoutingRuleRecord>('SELECT * FROM routing_rules WHERE id = ?', [id])!
  }

  list(accountId: string): RoutingRuleRecord[] {
    return this.db.all<RoutingRuleRecord>(
      'SELECT * FROM routing_rules WHERE account_id = ? ORDER BY country_calling_code ASC, priority ASC',
      [accountId]
    )
  }

  findMatchingGateways(accountId: string, callingCode: string): RoutingRuleRecord[] {
    const exact = this.db.all<RoutingRuleRecord>(
      'SELECT * FROM routing_rules WHERE account_id = ? AND country_calling_code = ? AND is_active = 1 ORDER BY priority ASC',
      [accountId, callingCode]
    )
    if (exact.length > 0) return exact

    return this.db.all<RoutingRuleRecord>(
      "SELECT * FROM routing_rules WHERE account_id = ? AND country_calling_code = '*' AND is_active = 1 ORDER BY priority ASC",
      [accountId]
    )
  }

  toggle(id: string, isActive: boolean): void {
    this.db.run('UPDATE routing_rules SET is_active = ? WHERE id = ?', [isActive ? 1 : 0, id])
  }

  delete(id: string): void {
    this.db.run('DELETE FROM routing_rules WHERE id = ?', [id])
  }
}
