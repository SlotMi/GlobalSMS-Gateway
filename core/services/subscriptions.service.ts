import { DatabaseWrapper } from '../db/database'
import { SubscriptionPlanRecord, SubscriptionRecord, SubscriptionsRepo } from '../db/repositories/subscriptions.repo'

export class SubscriptionsService {
  private repo: SubscriptionsRepo

  constructor(db: DatabaseWrapper) {
    this.repo = new SubscriptionsRepo(db)
  }

  createPlan(input: {
    account_id: string
    name: string
    price: number
    billing_cycle?: 'daily' | 'weekly' | 'monthly' | 'annual'
    features?: string[]
  }): SubscriptionPlanRecord {
    return this.repo.createPlan(input)
  }

  listPlans(accountId: string): SubscriptionPlanRecord[] {
    return this.repo.listPlans(accountId)
  }

  subscribe(input: {
    account_id: string
    customer_id: string
    plan_id: string
    next_billing_date?: string
  }): SubscriptionRecord {
    const plan = this.repo.findPlanById(input.plan_id)
    if (!plan) throw new Error('Subscription plan not found')

    const nextDate = input.next_billing_date ?? this.computeNextDate(new Date(), plan.billing_cycle)
    return this.repo.createSubscription({
      account_id: input.account_id,
      customer_id: input.customer_id,
      plan_id: input.plan_id,
      next_billing_date: nextDate,
    })
  }

  list(accountId: string): SubscriptionRecord[] {
    return this.repo.list(accountId)
  }

  renew(subscriptionId: string): SubscriptionRecord {
    const sub = this.repo.findById(subscriptionId)
    if (!sub) throw new Error('Subscription not found')
    const plan = this.repo.findPlanById(sub.plan_id)
    if (!plan) throw new Error('Plan not found')

    const next = this.computeNextDate(new Date(sub.next_billing_date), plan.billing_cycle)
    this.repo.updateNextBillingDate(sub.id, next)
    this.repo.updateStatus(sub.id, 'active')
    return this.repo.findById(sub.id)!
  }

  cancel(subscriptionId: string): void {
    this.repo.updateStatus(subscriptionId, 'cancelled')
  }

  pause(subscriptionId: string): void {
    this.repo.updateStatus(subscriptionId, 'paused')
  }

  findExpiringInDays(days: number, now = new Date()): SubscriptionRecord[] {
    const target = new Date(now.getTime() + days * 86400_000).toISOString().slice(0, 10)
    return this.repo.findExpiringOnDate(target)
  }

  private computeNextDate(from: Date, cycle: SubscriptionPlanRecord['billing_cycle']): string {
    const d = new Date(from)
    if (cycle === 'daily') d.setDate(d.getDate() + 1)
    else if (cycle === 'weekly') d.setDate(d.getDate() + 7)
    else if (cycle === 'annual') d.setFullYear(d.getFullYear() + 1)
    else d.setMonth(d.getMonth() + 1)
    return d.toISOString().slice(0, 10)
  }
}
