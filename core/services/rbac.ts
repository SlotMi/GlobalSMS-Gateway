import { UserRole } from '../db/repositories/users.repo'

export class ForbiddenError extends Error {
  constructor(message = 'Forbidden: insufficient permissions') {
    super(message)
    this.name = 'ForbiddenError'
  }
}

export class UnauthorizedError extends Error {
  constructor(message = 'Unauthorized: invalid or expired session') {
    super(message)
    this.name = 'UnauthorizedError'
  }
}

const ROLE_PERMISSIONS: Record<UserRole, string[]> = {
  super_admin: ['*'],
  account_admin: ['*'],
  manager: [
    'campaigns:*',
    'contacts:*',
    'templates:*',
    'segments:*',
    'subscriptions:*',
    'billing:*',
    'analytics:read',
    'sms:*',
    'automation:*',
  ],
  operator: [
    'contacts:read',
    'contacts:update',
    'sms:send',
    'sms:read',
    'templates:read',
    'campaigns:read',
  ],
  agent: ['contacts:read', 'sms:read', 'templates:read'],
  reseller_client: [
    'contacts:read',
    'contacts:create',
    'contacts:update',
    'templates:read',
    'templates:create',
    'campaigns:read',
    'campaigns:create',
    'sms:send',
    'sms:read',
    'analytics:read',
  ],
}

export function hasPermission(role: UserRole, permission: string): boolean {
  const perms = ROLE_PERMISSIONS[role] ?? []
  if (perms.includes('*')) return true
  if (perms.includes(permission)) return true

  const [domain] = permission.split(':')
  if (domain && perms.includes(`${domain}:*`)) return true

  return false
}

export function requirePermission(role: UserRole, permission: string): void {
  if (!hasPermission(role, permission)) {
    throw new ForbiddenError(`Role "${role}" lacks permission "${permission}"`)
  }
}
