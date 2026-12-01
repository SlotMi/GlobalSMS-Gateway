import { v4 as uuid } from 'uuid'
import { DatabaseWrapper } from '../database'
import { encryptSecret, decryptSecret } from '../../services/secrets.service'

export interface TemplateRecord {
  id: string
  account_id: string
  name: string
  body: string
  category: string
  version: number
  created_at: string
  updated_at: string
}

export class TemplatesRepo {
  constructor(private db: DatabaseWrapper) {}

  create(input: { account_id: string; name: string; body: string; category?: string }): TemplateRecord {
    const id = uuid()
    this.db.run(
      'INSERT INTO templates (id, account_id, name, body, category) VALUES (?, ?, ?, ?, ?)',
      [id, input.account_id, input.name.trim(), encryptSecret(input.body), input.category ?? 'marketing']
    )
    return this.findById(id)!
  }

  findById(id: string): TemplateRecord | undefined {
    const row = this.db.get<TemplateRecord>('SELECT * FROM templates WHERE id = ?', [id])
    return row ? this.hydrate(row) : undefined
  }

  list(accountId: string): TemplateRecord[] {
    return this.db
      .all<TemplateRecord>('SELECT * FROM templates WHERE account_id = ? ORDER BY updated_at DESC', [accountId])
      .map((r) => this.hydrate(r))
  }

  update(id: string, patch: { name?: string; body?: string; category?: string }): TemplateRecord | undefined {
    const existing = this.findById(id)
    if (!existing) return undefined
    const nextBody = patch.body !== undefined ? patch.body : existing.body
    this.db.run(
      `UPDATE templates SET name = ?, body = ?, category = ?, version = version + 1, updated_at = datetime('now') WHERE id = ?`,
      [patch.name ?? existing.name, encryptSecret(nextBody), patch.category ?? existing.category, id]
    )
    return this.findById(id)
  }

  delete(id: string): void {
    this.db.run('DELETE FROM templates WHERE id = ?', [id])
  }

  private hydrate(row: TemplateRecord): TemplateRecord {
    return { ...row, body: decryptSecret(row.body) }
  }
}
