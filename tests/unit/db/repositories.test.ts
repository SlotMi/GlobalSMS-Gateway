import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createDatabase, DatabaseWrapper } from '../../../core/db/database'
import { runMigrations } from '../../../core/db/migrations'
import { UsersRepo } from '../../../core/db/repositories/users.repo'
import { CustomersRepo } from '../../../core/db/repositories/customers.repo'
import { TemplatesRepo } from '../../../core/db/repositories/templates.repo'
import { GatewaysRepo } from '../../../core/db/repositories/gateways.repo'

describe('Repositories', () => {
  let db: DatabaseWrapper
  const accountId = 'acc-1'

  beforeEach(async () => {
    db = await createDatabase(':memory:')
    runMigrations(db)
    db.run('INSERT INTO accounts (id, name) VALUES (?, ?)', [accountId, 'Default Account'])
  })

  afterEach(() => {
    db.close()
  })

  it('UsersRepo creates and finds user by email', () => {
    const repo = new UsersRepo(db)
    const user = repo.create({
      account_id: accountId,
      email: 'admin@sender.local',
      name: 'Admin',
      role: 'account_admin',
      password_hash: 'hashed',
    })
    expect(user.id).toBeDefined()
    expect(repo.findByEmail('admin@sender.local')?.role).toBe('account_admin')
  })

  it('CustomersRepo CRUD and search', () => {
    const repo = new CustomersRepo(db)
    const c = repo.create({
      account_id: accountId,
      phone: '+201001234567',
      first_name: 'Ahmed',
      last_name: 'Ali',
      email: 'ahmed@example.com',
      custom_fields: { city: 'Cairo' },
    })
    expect(repo.findById(c.id)?.first_name).toBe('Ahmed')
    expect(repo.search(accountId, 'Cairo')).toHaveLength(1)
    repo.update(c.id, { lead_status: 'qualified', lead_score: 80 })
    expect(repo.findById(c.id)?.lead_score).toBe(80)
    repo.softDelete(c.id)
    expect(repo.findById(c.id)).toBeUndefined()
  })

  it('TemplatesRepo increments version on update', () => {
    const repo = new TemplatesRepo(db)
    const t = repo.create({ account_id: accountId, name: 'Welcome', body: 'Hi {{first_name}}' })
    expect(t.version).toBe(1)
    const updated = repo.update(t.id, { body: 'Hello {{first_name}}!' })
    expect(updated?.version).toBe(2)
  })

  it('GatewaysRepo manages gateways and health', () => {
    const repo = new GatewaysRepo(db)
    const gw = repo.create({
      account_id: accountId,
      type: 'gsm_modem',
      name: 'Modem COM3',
      com_port_or_host: 'COM3',
      priority: 1,
    })
    expect(repo.findActive(accountId)).toHaveLength(1)
    repo.updateHealth(gw.id, 'offline')
    expect(repo.findById(gw.id)?.health_status).toBe('offline')
  })
})
