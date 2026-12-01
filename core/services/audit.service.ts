import { v4 as uuid } from 'uuid'
import { DatabaseWrapper } from '../db/database'

export interface AuditLogRecord {
  id: string
  account_id: string
  actor_id: string | null
  action: string
  entity_type: string
  entity_id: string | null
  details: string
  created_at: string
}

export class AuditService {
  constructor(private db: DatabaseWrapper) {}

  log(input: {
    account_id: string
    actor_id?: string | null
    action: string
    entity_type: string
    entity_id?: string | null
    details?: Record<string, unknown>
  }): void {
    this.db.run(
      `INSERT INTO audit_log (id, account_id, actor_id, action, entity_type, entity_id, details)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        uuid(),
        input.account_id,
        input.actor_id ?? null,
        input.action,
        input.entity_type,
        input.entity_id ?? null,
        JSON.stringify(input.details ?? {}),
      ]
    )
  }

  list(accountId: string, limit = 200): AuditLogRecord[] {
    return this.db.all<AuditLogRecord>(
      'SELECT * FROM audit_log WHERE account_id = ? ORDER BY created_at DESC LIMIT ?',
      [accountId, limit]
    )
  }

  purgeOlderThanDays(days: number): number {
    if (days <= 0) return 0
    const res1 = this.db.run(
      "DELETE FROM audit_log WHERE created_at < datetime('now', '-' || ? || ' days')",
      [days]
    )
    const res2 = this.db.run(
      "DELETE FROM sms_messages WHERE created_at < datetime('now', '-' || ? || ' days')",
      [days]
    )
    return res1.changes + res2.changes
  }
}
