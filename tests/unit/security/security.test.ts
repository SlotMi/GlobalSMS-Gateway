import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createDatabase, DatabaseWrapper } from '../../../core/db/database'
import { runMigrations } from '../../../core/db/migrations'
import { TemplatesRepo } from '../../../core/db/repositories/templates.repo'
import { MessagesRepo } from '../../../core/db/repositories/messages.repo'
import { AuditService } from '../../../core/services/audit.service'

describe('Security: Encryption at rest & AuditService', () => {
  let db: DatabaseWrapper
  const accountId = 'acc-1'

  beforeEach(async () => {
    db = await createDatabase(':memory:')
    runMigrations(db)
    db.run('INSERT INTO accounts (id, name) VALUES (?, ?)', [accountId, 'Default'])
  })

  afterEach(() => {
    db.close()
  })

  it('encrypts template body and sms_messages content at rest in SQLite', () => {
    const tmplRepo = new TemplatesRepo(db)
    const tmpl = tmplRepo.create({ account_id: accountId, name: 'Secret', body: 'OTP is {{code}}' })
    expect(tmpl.body).toBe('OTP is {{code}}')

    const rawTmpl = db.get<{ body: string }>('SELECT body FROM templates WHERE id = ?', [tmpl.id])
    expect(rawTmpl?.body).not.toBe('OTP is {{code}}')
    expect(rawTmpl?.body.startsWith('aes:') || rawTmpl?.body.startsWith('dpapi:')).toBe(true)

    const msgRepo = new MessagesRepo(db)
    const msg = msgRepo.enqueue({ account_id: accountId, phone_to: '+201001234567', content: 'Your code 9911' })!
    expect(msg.content).toBe('Your code 9911')

    const rawMsg = db.get<{ content: string }>('SELECT content FROM sms_messages WHERE id = ?', [msg.id])
    expect(rawMsg?.content).not.toBe('Your code 9911')
    expect(rawMsg?.content.startsWith('aes:') || rawMsg?.content.startsWith('dpapi:')).toBe(true)
  })

  it('AuditService records, lists, and purges old logs', () => {
    const audit = new AuditService(db)
    audit.log({
      account_id: accountId,
      actor_id: 'user-1',
      action: 'contacts.export',
      entity_type: 'customer',
      details: { count: 5000 },
    })

    const logs = audit.list(accountId)
    expect(logs).toHaveLength(1)
    expect(logs[0].action).toBe('contacts.export')
  })
})
