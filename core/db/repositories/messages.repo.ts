import { v4 as uuid } from 'uuid'
import { DatabaseWrapper } from '../database'
import { encryptSecret, decryptSecret } from '../../services/secrets.service'

export interface SmsMessageRecord {
  id: string
  account_id: string
  campaign_id: string | null
  customer_id: string | null
  phone_to: string
  content: string
  status: string
  method: string | null
  provider_or_sim: string | null
  external_id: string | null
  idempotency_key: string | null
  retry_count: number
  max_retries: number
  error_message: string | null
  next_retry_at: string | null
  sent_at: string | null
  delivered_at: string | null
  created_at: string
}

export class MessagesRepo {
  constructor(private db: DatabaseWrapper) {}

  enqueue(input: {
    account_id: string
    campaign_id?: string | null
    customer_id?: string | null
    phone_to: string
    content: string
    variant?: 'A' | 'B' | null
    idempotency_key?: string
    max_retries?: number
  }): SmsMessageRecord | null {
    if (input.idempotency_key) {
      const existing = this.db.get<SmsMessageRecord>(
        'SELECT * FROM sms_messages WHERE idempotency_key = ?',
        [input.idempotency_key]
      )
      if (existing) return null
    }
    const id = uuid()
    this.db.run(
      `INSERT INTO sms_messages (id, account_id, campaign_id, customer_id, phone_to, content, variant, idempotency_key, max_retries)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.account_id,
        input.campaign_id ?? null,
        input.customer_id ?? null,
        input.phone_to,
        encryptSecret(input.content),
        input.variant ?? null,
        input.idempotency_key ?? null,
        input.max_retries ?? 3,
      ]
    )
    return this.findById(id)!
  }

  findById(id: string): SmsMessageRecord | undefined {
    const row = this.db.get<SmsMessageRecord>('SELECT * FROM sms_messages WHERE id = ?', [id])
    return row ? this.hydrate(row) : undefined
  }

  findByExternalId(externalId: string): SmsMessageRecord | undefined {
    const row = this.db.get<SmsMessageRecord>('SELECT * FROM sms_messages WHERE external_id = ?', [externalId])
    return row ? this.hydrate(row) : undefined
  }

  fetchPendingBatch(limit = 20): SmsMessageRecord[] {
    return this.db
      .all<SmsMessageRecord>(
        `SELECT * FROM sms_messages
         WHERE status = 'queued'
            OR (status = 'retry_pending' AND (next_retry_at IS NULL OR next_retry_at <= datetime('now')))
         ORDER BY created_at ASC LIMIT ?`,
        [limit]
      )
      .map((r) => this.hydrate(r))
  }

  markSent(id: string, method: string, providerOrSim: string, externalId?: string): void {
    this.db.run(
      `UPDATE sms_messages SET status = 'sent', method = ?, provider_or_sim = ?, external_id = ?, sent_at = datetime('now') WHERE id = ?`,
      [method, providerOrSim, externalId ?? null, id]
    )
  }

  markDelivered(id: string): void {
    this.db.run(`UPDATE sms_messages SET status = 'delivered', delivered_at = datetime('now') WHERE id = ?`, [id])
  }

  markRetryOrFailed(id: string, errorMessage: string, retryDelaySec = 60): void {
    const msg = this.findById(id)
    if (!msg) return
    const nextRetry = msg.retry_count + 1
    if (nextRetry >= msg.max_retries) {
      this.db.run(
        `UPDATE sms_messages SET status = 'permanently_failed', retry_count = ?, error_message = ? WHERE id = ?`,
        [nextRetry, errorMessage, id]
      )
    } else {
      this.db.run(
        `UPDATE sms_messages SET status = 'retry_pending', retry_count = ?, error_message = ?, next_retry_at = datetime('now', '+' || ? || ' seconds') WHERE id = ?`,
        [nextRetry, errorMessage, retryDelaySec, id]
      )
    }
  }

  listByCampaign(campaignId: string): SmsMessageRecord[] {
    return this.db
      .all<SmsMessageRecord>('SELECT * FROM sms_messages WHERE campaign_id = ? ORDER BY created_at DESC', [campaignId])
      .map((r) => this.hydrate(r))
  }

  listByCustomer(customerId: string): SmsMessageRecord[] {
    return this.db
      .all<SmsMessageRecord>('SELECT * FROM sms_messages WHERE customer_id = ? ORDER BY created_at DESC', [customerId])
      .map((r) => this.hydrate(r))
  }

  private hydrate(row: SmsMessageRecord): SmsMessageRecord {
    return { ...row, content: decryptSecret(row.content) }
  }
}
