import { v4 as uuid } from 'uuid'
import { DatabaseWrapper } from '../database'

export type UserRole = 'super_admin' | 'account_admin' | 'manager' | 'operator' | 'agent' | 'reseller_client'

export interface UserRecord {
  id: string
  account_id: string
  email: string
  name: string
  role: UserRole
  password_hash: string
  last_login: string | null
  created_at: string
}

export class UsersRepo {
  constructor(private db: DatabaseWrapper) {}

  create(input: {
    account_id: string
    email: string
    name?: string
    role?: UserRole
    password_hash: string
  }): UserRecord {
    const id = uuid()
    this.db.run(
      `INSERT INTO users (id, account_id, email, name, role, password_hash)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, input.account_id, input.email.toLowerCase().trim(), input.name ?? '', input.role ?? 'agent', input.password_hash]
    )
    return this.findById(id)!
  }

  findById(id: string): UserRecord | undefined {
    return this.db.get<UserRecord>('SELECT * FROM users WHERE id = ?', [id])
  }

  findByEmail(email: string): UserRecord | undefined {
    return this.db.get<UserRecord>('SELECT * FROM users WHERE email = ?', [email.toLowerCase().trim()])
  }

  listByAccount(accountId: string): UserRecord[] {
    return this.db.all<UserRecord>('SELECT * FROM users WHERE account_id = ? ORDER BY created_at DESC', [accountId])
  }

  updateLastLogin(id: string): void {
    this.db.run("UPDATE users SET last_login = datetime('now') WHERE id = ?", [id])
  }

  updateRole(id: string, role: UserRole): void {
    this.db.run('UPDATE users SET role = ? WHERE id = ?', [role, id])
  }

  delete(id: string): void {
    this.db.run('DELETE FROM users WHERE id = ?', [id])
  }
}
