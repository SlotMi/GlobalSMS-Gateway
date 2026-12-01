import { v4 as uuid } from 'uuid'
import { DatabaseWrapper } from '../db/database'
import { CreateCustomerInput, CustomerRecord, CustomersRepo } from '../db/repositories/customers.repo'

export interface CommunicationMessage {
  id: string
  account_id: string
  customer_id: string | null
  phone: string
  direction: 'inbound' | 'outbound'
  body: string
  gateway_id: string | null
  status: string
  created_at: string
}

export class CustomersService {
  private repo: CustomersRepo

  constructor(private db: DatabaseWrapper) {
    this.repo = new CustomersRepo(db)
  }

  create(input: CreateCustomerInput): CustomerRecord {
    return this.repo.create(input)
  }

  findById(id: string): CustomerRecord | undefined {
    return this.repo.findById(id)
  }

  findByPhone(accountId: string, phone: string): CustomerRecord | undefined {
    return this.repo.findByPhone(accountId, phone)
  }

  list(accountId: string, limit = 500, offset = 0): CustomerRecord[] {
    return this.repo.list(accountId, limit, offset)
  }

  listPaginated(
    accountId: string,
    opts: { query?: string; page?: number; pageSize?: number } = {}
  ): { rows: CustomerRecord[]; total: number } {
    return this.repo.listPaginated(accountId, opts)
  }

  search(accountId: string, query: string): CustomerRecord[] {
    return this.repo.search(accountId, query)
  }

  update(id: string, patch: Partial<Omit<CreateCustomerInput, 'account_id'>>): CustomerRecord | undefined {
    return this.repo.update(id, patch)
  }

  softDelete(id: string): void {
    this.repo.softDelete(id)
  }

  logCommunication(input: {
    account_id: string
    customer_id?: string | null
    phone: string
    direction: 'inbound' | 'outbound'
    body: string
    gateway_id?: string | null
    status?: string
  }): CommunicationMessage {
    const id = uuid()
    this.db.run(
      `INSERT INTO customer_messages (id, account_id, customer_id, phone, direction, body, gateway_id, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.account_id,
        input.customer_id ?? null,
        input.phone,
        input.direction,
        input.body,
        input.gateway_id ?? null,
        input.status ?? (input.direction === 'inbound' ? 'received' : 'sent'),
      ]
    )
    return this.db.get<CommunicationMessage>('SELECT * FROM customer_messages WHERE id = ?', [id])!
  }

  getHistory(accountId: string, customerId: string): CommunicationMessage[] {
    const customer = this.repo.findById(customerId)
    if (!customer) return []
    return this.db.all<CommunicationMessage>(
      'SELECT * FROM customer_messages WHERE account_id = ? AND (customer_id = ? OR phone = ?) ORDER BY created_at DESC',
      [accountId, customerId, customer.phone]
    )
  }

  listInboxThreads(accountId: string): { phone: string; last_message: string; last_at: string; customer_id: string | null }[] {
    return this.db.all(
      `SELECT phone, body as last_message, MAX(created_at) as last_at, customer_id
       FROM customer_messages
       WHERE account_id = ?
       GROUP BY phone
       ORDER BY last_at DESC`,
      [accountId]
    )
  }

  getThreadByPhone(accountId: string, phone: string): CommunicationMessage[] {
    return this.db.all<CommunicationMessage>(
      'SELECT * FROM customer_messages WHERE account_id = ? AND phone = ? ORDER BY created_at ASC',
      [accountId, phone]
    )
  }
}
