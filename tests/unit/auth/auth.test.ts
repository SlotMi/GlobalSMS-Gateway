import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createDatabase, DatabaseWrapper } from '../../../core/db/database'
import { runMigrations } from '../../../core/db/migrations'
import { AuthService } from '../../../core/services/auth.service'
import { hasPermission, requirePermission, ForbiddenError } from '../../../core/services/rbac'

describe('Auth & RBAC', () => {
  let db: DatabaseWrapper
  let auth: AuthService
  const accountId = 'acc-1'

  beforeEach(async () => {
    db = await createDatabase(':memory:')
    runMigrations(db)
    db.run('INSERT INTO accounts (id, name) VALUES (?, ?)', [accountId, 'Default'])
    auth = new AuthService(db)
    await auth.registerUser({
      account_id: accountId,
      email: 'admin@sender.local',
      name: 'Admin',
      password: 'Password123!',
      role: 'account_admin',
    })
    await auth.registerUser({
      account_id: accountId,
      email: 'agent@sender.local',
      name: 'Agent',
      password: 'Password123!',
      role: 'agent',
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    db.close()
  })

  it('logs in with valid credentials and returns session token', async () => {
    const res = await auth.login('admin@sender.local', 'Password123!')
    expect(res).not.toBeNull()
    expect(res!.token).toBeDefined()
    expect(res!.user.role).toBe('account_admin')
    expect(auth.validateSession(res!.token)?.user.email).toBe('admin@sender.local')
  })

  it('returns null for wrong password', async () => {
    const res = await auth.login('admin@sender.local', 'WrongPass')
    expect(res).toBeNull()
  })

  it('expires session after TTL', async () => {
    vi.useFakeTimers()
    const res = await auth.login('admin@sender.local', 'Password123!')
    expect(auth.validateSession(res!.token)).not.toBeNull()
    vi.advanceTimersByTime(9 * 60 * 60 * 1000) // 9h > 8h TTL
    expect(auth.validateSession(res!.token)).toBeNull()
  })

  it('enforces RBAC permissions correctly', () => {
    expect(hasPermission('super_admin', 'campaigns:create')).toBe(true)
    expect(hasPermission('account_admin', 'gateways:manage')).toBe(true)
    expect(hasPermission('manager', 'campaigns:create')).toBe(true)
    expect(hasPermission('operator', 'sms:send')).toBe(true)
    expect(hasPermission('operator', 'campaigns:create')).toBe(false)
    expect(hasPermission('agent', 'contacts:read')).toBe(true)
    expect(hasPermission('agent', 'campaigns:create')).toBe(false)

    expect(() => requirePermission('agent', 'campaigns:create')).toThrow(ForbiddenError)
  })
})
