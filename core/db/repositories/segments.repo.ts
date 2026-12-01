import { v4 as uuid } from 'uuid'
import { DatabaseWrapper } from '../database'

export interface SegmentRecord {
  id: string
  account_id: string
  name: string
  rules: string
  created_at: string
}

export class SegmentsRepo {
  constructor(private db: DatabaseWrapper) {}

  create(input: { account_id: string; name: string; rules: Record<string, unknown> }): SegmentRecord {
    const id = uuid()
    this.db.run('INSERT INTO segments (id, account_id, name, rules) VALUES (?, ?, ?, ?)', [
      id,
      input.account_id,
      input.name,
      JSON.stringify(input.rules),
    ])
    return this.findById(id)!
  }

  findById(id: string): SegmentRecord | undefined {
    return this.db.get<SegmentRecord>('SELECT * FROM segments WHERE id = ?', [id])
  }

  list(accountId: string): SegmentRecord[] {
    return this.db.all<SegmentRecord>('SELECT * FROM segments WHERE account_id = ? ORDER BY created_at DESC', [accountId])
  }

  update(id: string, patch: { name?: string; rules?: Record<string, unknown> }): SegmentRecord | undefined {
    const existing = this.findById(id)
    if (!existing) return undefined
    this.db.run('UPDATE segments SET name = ?, rules = ? WHERE id = ?', [
      patch.name ?? existing.name,
      patch.rules ? JSON.stringify(patch.rules) : existing.rules,
      id,
    ])
    return this.findById(id)
  }

  delete(id: string): void {
    this.db.run('DELETE FROM segments WHERE id = ?', [id])
  }
}
