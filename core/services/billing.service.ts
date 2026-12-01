import { DatabaseWrapper } from '../db/database'
import { BillingRecord, BillingRepo } from '../db/repositories/billing.repo'

export class BillingService {
  private repo: BillingRepo

  constructor(db: DatabaseWrapper) {
    this.repo = new BillingRepo(db)
  }

  createInvoice(input: {
    account_id: string
    subscription_id: string
    customer_id: string
    amount: number
    due_date: string
  }): BillingRecord {
    return this.repo.create(input)
  }

  list(accountId: string): BillingRecord[] {
    return this.repo.list(accountId)
  }

  markPaid(invoiceId: string): void {
    this.repo.markPaid(invoiceId)
  }

  findOverdue(nowIso = new Date().toISOString()): BillingRecord[] {
    return this.repo.findOverdue(nowIso)
  }
}
