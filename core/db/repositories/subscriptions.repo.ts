import { v4 as uuid } from 'uuid'
import { DatabaseWrapper } from '../database'

export interface SubscriptionPlanRecord {
  id: string
  account_id: string
  name: string
  price: number
  billing_cycle: 'daily' | 'weekly' | 'monthly' | 'annual'
  features: string
  created_at: string
}

export interface SubscriptionRecord {
  id: string
  account_id: string
  customer_id: string
  plan_id: string
  status: 'active' | 'paused' | 'cancelled' | 'expired'
  next_billing_date: string
  created_at: string
}

export class SubscriptionsRepo {
  constructor(private db: DatabaseWrapper) {}

  createPlan(input: {
    account_id: string
    name: string
    price: number
    billing_cycle?: 'daily' | 'weekly' | 'monthly' | 'annual'
    features?: string[]
  }): SubscriptionPlanRecord {
    const id = uuid()
    this.db.run(
      'INSERT INTO subscription_plans (id, account_id, name, price, billing_cycle, features) VALUES (?, ?, ?, ?, ?, ?)',
      [id, input.account_id, input.name, input.price, input.billing_cycle ?? 'monthly', JSON.stringify(input.features ?? [])]
    )
    return this.db.get<SubscriptionPlanRecord>('SELECT * FROM subscription_plans WHERE id = ?', [id])!
  }

  listPlans(accountId: string): SubscriptionPlanRecord[] {
    return this.db.all<SubscriptionPlanRecord>('SELECT * FROM subscription_plans WHERE account_id = ?', [accountId])
  }

  findPlanById(id: string): SubscriptionPlanRecord | undefined {
    return this.db.get<SubscriptionPlanRecord>('SELECT * FROM subscription_plans WHERE id = ?', [id])
  }

  createSubscription(input: {
    account_id: string
    customer_id: string
    plan_id: string
    next_billing_date: string
  }): SubscriptionRecord {
    const id = uuid()
    this.db.run(
      'INSERT INTO subscriptions (id, account_id, customer_id, plan_id, next_billing_date) VALUES (?, ?, ?, ?, ?)',
      [id, input.account_id, input.customer_id, input.plan_id, input.next_billing_date]
    )
    return this.findById(id)!
  }

  findById(id: string): SubscriptionRecord | undefined {
    return this.db.get<SubscriptionRecord>('SELECT * FROM subscriptions WHERE id = ?', [id])
  }

  list(accountId: string): SubscriptionRecord[] {
    return this.db.all<SubscriptionRecord>('SELECT * FROM subscriptions WHERE account_id = ? ORDER BY created_at DESC', [accountId])
  }

  updateStatus(id: string, status: SubscriptionRecord['status']): void {
    this.db.run('UPDATE subscriptions SET status = ? WHERE id = ?', [status, id])
  }

  updateNextBillingDate(id: string, nextDate: string): void {
    this.db.run('UPDATE subscriptions SET next_billing_date = ? WHERE id = ?', [nextDate, id])
  }

  findExpiringOnDate(dateStr: string): SubscriptionRecord[] {
    return this.db.all<SubscriptionRecord>(
      "SELECT * FROM subscriptions WHERE status = 'active' AND substr(next_billing_date, 1, 10) = ?",
      [dateStr]
    )
  }
}
