import { v4 as uuid } from 'uuid'
import { DatabaseWrapper } from '../database'

export interface CampaignRecord {
  id: string
  account_id: string
  name: string
  status: string
  scheduled_at: string | null
  template_id: string | null
  variant_b_template_id: string | null
  segment_id: string | null
  sms_method: string
  total_count: number
  sent_count: number
  delivered_count: number
  failed_count: number
  created_at: string
}

export class CampaignsRepo {
  constructor(private db: DatabaseWrapper) {}

  create(input: {
    account_id: string
    name: string
    template_id?: string | null
    variant_b_template_id?: string | null
    segment_id?: string | null
    sms_method?: string
    scheduled_at?: string | null
  }): CampaignRecord {
    const id = uuid()
    this.db.run(
      `INSERT INTO campaigns (id, account_id, name, template_id, variant_b_template_id, segment_id, sms_method, scheduled_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.account_id,
        input.name,
        input.template_id ?? null,
        input.variant_b_template_id ?? null,
        input.segment_id ?? null,
        input.sms_method ?? 'hybrid',
        input.scheduled_at ?? null,
      ]
    )
    return this.findById(id)!
  }

  findById(id: string): CampaignRecord | undefined {
    return this.db.get<CampaignRecord>('SELECT * FROM campaigns WHERE id = ?', [id])
  }

  list(accountId: string): CampaignRecord[] {
    return this.db.all<CampaignRecord>('SELECT * FROM campaigns WHERE account_id = ? ORDER BY created_at DESC', [accountId])
  }

  updateStatus(id: string, status: string): void {
    this.db.run('UPDATE campaigns SET status = ? WHERE id = ?', [status, id])
  }

  updateCounts(id: string, counts: { total?: number; sent?: number; delivered?: number; failed?: number }): void {
    const existing = this.findById(id)
    if (!existing) return
    this.db.run(
      'UPDATE campaigns SET total_count = ?, sent_count = ?, delivered_count = ?, failed_count = ? WHERE id = ?',
      [
        counts.total ?? existing.total_count,
        counts.sent ?? existing.sent_count,
        counts.delivered ?? existing.delivered_count,
        counts.failed ?? existing.failed_count,
        id,
      ]
    )
  }

  findScheduledDue(nowIso: string): CampaignRecord[] {
    return this.db.all<CampaignRecord>(
      "SELECT * FROM campaigns WHERE status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= ?",
      [nowIso]
    )
  }
}
