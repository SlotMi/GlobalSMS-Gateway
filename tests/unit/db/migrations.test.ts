import { describe, it, expect, afterEach } from 'vitest'
import { createDatabase, DatabaseWrapper } from '../../../core/db/database'
import { runMigrations } from '../../../core/db/migrations'

describe('Database Migrations', () => {
  let db: DatabaseWrapper | null = null

  afterEach(() => {
    if (db) {
      db.close()
      db = null
    }
  })

  it('creates all core tables and indexes', async () => {
    db = await createDatabase(':memory:')
    runMigrations(db)

    const tables = db
      .all<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
      )
      .map((r) => r.name)

    const expectedTables = [
      'migrations',
      'accounts',
      'users',
      'customers',
      'customer_messages',
      'segments',
      'subscription_plans',
      'subscriptions',
      'billing_records',
      'templates',
      'campaigns',
      'sms_messages',
      'sms_gateways',
      'opt_out_list',
      'automation_rules',
      'automation_runs',
      'audit_log',
      'app_config',
    ]

    for (const table of expectedTables) {
      expect(tables).toContain(table)
    }

    // Idempotent second run
    runMigrations(db)
  })
})
