import { v4 as uuid } from 'uuid'
import { DatabaseWrapper } from '../db/database'

const OPT_OUT_KEYWORDS = new Set(['STOP', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'STOPALL'])

export class OptOutService {
  constructor(private db: DatabaseWrapper) {}

  isOptedOut(accountId: string, phone: string): boolean {
    const row = this.db.get<{ id: string }>(
      'SELECT id FROM opt_out_list WHERE account_id = ? AND phone = ?',
      [accountId, phone.trim()]
    )
    return Boolean(row)
  }

  add(accountId: string, phone: string, reason = 'STOP'): void {
    this.db.run(
      `INSERT OR IGNORE INTO opt_out_list (id, account_id, phone, reason) VALUES (?, ?, ?, ?)`,
      [uuid(), accountId, phone.trim(), reason]
    )
  }

  remove(accountId: string, phone: string): void {
    this.db.run('DELETE FROM opt_out_list WHERE account_id = ? AND phone = ?', [accountId, phone.trim()])
  }

  list(accountId: string): { id: string; phone: string; reason: string; created_at: string }[] {
    return this.db.all('SELECT id, phone, reason, created_at FROM opt_out_list WHERE account_id = ? ORDER BY created_at DESC', [
      accountId,
    ])
  }

  processInboundKeyword(accountId: string, phone: string, body: string): boolean {
    const normalized = body.trim().toUpperCase().split(/\s+/)[0] ?? ''
    if (OPT_OUT_KEYWORDS.has(normalized)) {
      this.add(accountId, phone, normalized)
      return true
    }
    return false
  }
}
