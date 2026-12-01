import { v4 as uuid } from 'uuid'
import { DatabaseWrapper } from '../database'

export interface CustomerRecord {
  id: string
  account_id: string
  phone: string
  first_name: string
  last_name: string
  email: string
  lead_status: string
  lead_score: number
  pipeline_stage: string
  deal_value: number
  tags: string
  custom_fields: string
  deleted_at: string | null
  created_at: string
  updated_at: string
}

export interface CreateCustomerInput {
  account_id: string
  phone: string
  first_name?: string
  last_name?: string
  email?: string
  lead_status?: string
  lead_score?: number
  pipeline_stage?: string
  deal_value?: number
  tags?: string[]
  custom_fields?: Record<string, unknown>
}

export class CustomersRepo {
  constructor(private db: DatabaseWrapper) {}

  create(input: CreateCustomerInput): CustomerRecord {
    const id = uuid()
    this.db.run(
      `INSERT INTO customers (id, account_id, phone, first_name, last_name, email, lead_status, lead_score, pipeline_stage, deal_value, tags, custom_fields)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.account_id,
        input.phone.trim(),
        input.first_name ?? '',
        input.last_name ?? '',
        input.email ?? '',
        input.lead_status ?? 'lead',
        input.lead_score ?? 0,
        input.pipeline_stage ?? 'new',
        input.deal_value ?? 0,
        JSON.stringify(input.tags ?? []),
        JSON.stringify(input.custom_fields ?? {}),
      ]
    )
    return this.findById(id)!
  }

  findById(id: string): CustomerRecord | undefined {
    return this.db.get<CustomerRecord>('SELECT * FROM customers WHERE id = ? AND deleted_at IS NULL', [id])
  }

  findByPhone(accountId: string, phone: string): CustomerRecord | undefined {
    return this.db.get<CustomerRecord>(
      'SELECT * FROM customers WHERE account_id = ? AND phone = ? AND deleted_at IS NULL',
      [accountId, phone.trim()]
    )
  }

  list(accountId: string, limit = 500, offset = 0): CustomerRecord[] {
    return this.db.all<CustomerRecord>(
      'SELECT * FROM customers WHERE account_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT ? OFFSET ?',
      [accountId, limit, offset]
    )
  }

  listPaginated(
    accountId: string,
    opts: { query?: string; page?: number; pageSize?: number } = {}
  ): { rows: CustomerRecord[]; total: number } {
    const page = Math.max(1, opts.page ?? 1)
    const pageSize = Math.max(1, Math.min(1000, opts.pageSize ?? 50))
    const offset = (page - 1) * pageSize
    const q = opts.query?.trim()

    if (q) {
      const like = `%${q}%`
      const total =
        this.db.get<{ cnt: number }>(
          `SELECT COUNT(*) as cnt FROM customers
           WHERE account_id = ? AND deleted_at IS NULL
             AND (phone LIKE ? OR first_name LIKE ? OR last_name LIKE ? OR email LIKE ? OR tags LIKE ?)`,
          [accountId, like, like, like, like, like]
        )?.cnt ?? 0

      const rows = this.db.all<CustomerRecord>(
        `SELECT * FROM customers
         WHERE account_id = ? AND deleted_at IS NULL
           AND (phone LIKE ? OR first_name LIKE ? OR last_name LIKE ? OR email LIKE ? OR tags LIKE ?)
         ORDER BY created_at DESC LIMIT ? OFFSET ?`,
        [accountId, like, like, like, like, like, pageSize, offset]
      )
      return { rows, total }
    }

    const total = this.count(accountId)
    const rows = this.list(accountId, pageSize, offset)
    return { rows, total }
  }

  search(accountId: string, query: string): CustomerRecord[] {
    const like = `%${query.trim()}%`
    return this.db.all<CustomerRecord>(
      `SELECT * FROM customers
       WHERE account_id = ? AND deleted_at IS NULL
         AND (phone LIKE ? OR first_name LIKE ? OR last_name LIKE ? OR email LIKE ? OR tags LIKE ? OR custom_fields LIKE ?)
       ORDER BY created_at DESC`,
      [accountId, like, like, like, like, like, like]
    )
  }

  update(
    id: string,
    patch: Partial<Omit<CreateCustomerInput, 'account_id'>>
  ): CustomerRecord | undefined {
    const existing = this.findById(id)
    if (!existing) return undefined

    this.db.run(
      `UPDATE customers SET
        phone = ?, first_name = ?, last_name = ?, email = ?,
        lead_status = ?, lead_score = ?, pipeline_stage = ?, deal_value = ?,
        tags = ?, custom_fields = ?, updated_at = datetime('now')
       WHERE id = ?`,
      [
        patch.phone?.trim() ?? existing.phone,
        patch.first_name ?? existing.first_name,
        patch.last_name ?? existing.last_name,
        patch.email ?? existing.email,
        patch.lead_status ?? existing.lead_status,
        patch.lead_score ?? existing.lead_score,
        patch.pipeline_stage ?? existing.pipeline_stage,
        patch.deal_value ?? existing.deal_value,
        patch.tags !== undefined ? JSON.stringify(patch.tags) : existing.tags,
        patch.custom_fields !== undefined ? JSON.stringify(patch.custom_fields) : existing.custom_fields,
        id,
      ]
    )
    return this.findById(id)
  }

  softDelete(id: string): void {
    this.db.run("UPDATE customers SET deleted_at = datetime('now') WHERE id = ?", [id])
  }

  count(accountId: string): number {
    const row = this.db.get<{ cnt: number }>(
      'SELECT COUNT(*) as cnt FROM customers WHERE account_id = ? AND deleted_at IS NULL',
      [accountId]
    )
    return row?.cnt ?? 0
  }
}
