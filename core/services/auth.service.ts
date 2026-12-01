import bcrypt from 'bcryptjs'
import { v4 as uuid } from 'uuid'
import { DatabaseWrapper } from '../db/database'
import { UsersRepo, UserRecord, UserRole } from '../db/repositories/users.repo'
import { requirePermission, UnauthorizedError } from './rbac'

export interface PublicUser {
  id: string
  account_id: string
  email: string
  name: string
  role: UserRole
}

export interface SessionData {
  token: string
  user: PublicUser
  expiresAt: number
}

const SESSION_TTL_MS = 8 * 60 * 60 * 1000 // 8 hours

export class AuthService {
  private usersRepo: UsersRepo
  private sessions = new Map<string, SessionData>()

  constructor(private db: DatabaseWrapper) {
    this.usersRepo = new UsersRepo(db)
  }

  async registerUser(input: {
    account_id: string
    email: string
    name?: string
    password: string
    role?: UserRole
  }): Promise<PublicUser> {
    const hash = await bcrypt.hash(input.password, 10)
    const user = this.usersRepo.create({
      account_id: input.account_id,
      email: input.email,
      name: input.name,
      role: input.role ?? 'agent',
      password_hash: hash,
    })
    return this.toPublicUser(user)
  }

  async login(email: string, password: string): Promise<SessionData | null> {
    const user = this.usersRepo.findByEmail(email)
    if (!user) return null

    const valid = await bcrypt.compare(password, user.password_hash)
    if (!valid) return null

    this.usersRepo.updateLastLogin(user.id)

    const token = uuid()
    const session: SessionData = {
      token,
      user: this.toPublicUser(user),
      expiresAt: Date.now() + SESSION_TTL_MS,
    }
    this.sessions.set(token, session)
    return session
  }

  logout(token: string): void {
    this.sessions.delete(token)
  }

  validateSession(token: string): SessionData | null {
    const session = this.sessions.get(token)
    if (!session) return null
    if (Date.now() > session.expiresAt) {
      this.sessions.delete(token)
      return null
    }
    return session
  }

  authorize(token: string, permission: string): SessionData {
    const session = this.validateSession(token)
    if (!session) {
      throw new UnauthorizedError()
    }
    requirePermission(session.user.role, permission)
    return session
  }

  ensureDefaultAdmin(): { accountId: string; seeded: boolean } {
    const existingAcc = this.db.get<{ id: string }>('SELECT id FROM accounts LIMIT 1')
    if (existingAcc) {
      return { accountId: existingAcc.id, seeded: false }
    }
    const accountId = uuid()
    this.db.run('INSERT INTO accounts (id, name, plan_tier) VALUES (?, ?, ?)', [
      accountId,
      'Default Workspace',
      'enterprise',
    ])
    const hash = bcrypt.hashSync('admin123', 10)
    this.usersRepo.create({
      account_id: accountId,
      email: 'admin@sender.local',
      name: 'Administrator',
      role: 'account_admin',
      password_hash: hash,
    })
    return { accountId, seeded: true }
  }

  private toPublicUser(u: UserRecord): PublicUser {
    return {
      id: u.id,
      account_id: u.account_id,
      email: u.email,
      name: u.name,
      role: u.role,
    }
  }
}
