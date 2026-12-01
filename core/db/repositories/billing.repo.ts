import { v4 as uuid } from 'uuid'
import { DatabaseWrapper } from '../database'

export interface BillingRecord {
  id: string
  account_id: string
  subscription_id: string
  customer_id: string
  amount: number
  status: 'unpaid' | 'paid' | 'overdue'
  due_date: string
  paid_at: string | null
  created_at: string
}

export class BillingRepo {
  constructor(private db: DatabaseWrapper) {}

  create(input: {
    account_id: string
    subscription_id: string
    customer_id: string
    amount: number
    due_date: string
  }): BillingRecord {
    const id = uuid()
    this.db.run(
      'INSERT INTO billing_records (id, account_id, subscription_id, customer_id, amount, due_date) VALUES (?, ?, ?, ?, ?, ?)',
      [id, input.account_id, input.subscription_id, input.customer_id, input.amount, input.due_date]
    )
    return this.findById(id)!
  }

  findById(id: string): BillingRecord | undefined {
    return this.db.get<BillingRecord>('SELECT * FROM billing_records WHERE id = ?', [id])
  }

  list(accountId: string): BillingRecord[] {
    return this.db.all<BillingRecord>('SELECT * FROM billing_records WHERE account_id = ? ORDER BY created_at DESC', [accountId])
  }

  markPaid(id: string): void {
    this.db.run("UPDATE billing_records SET status = 'paid', paid_at = datetime('now') WHERE id = ?", [id])
  }

  findOverdue(nowIso: string): BillingRecord[] {
    return this.db.all<BillingRecord>(
      "SELECT * FROM billing_records WHERE status = 'unpaid' AND due_date < ?",
      [nowIso]
    )
  }
}
