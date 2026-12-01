import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createDatabase, DatabaseWrapper } from '../../../core/db/database'
import { runMigrations } from '../../../core/db/migrations'
import { CustomersService } from '../../../core/services/customers.service'
import { ImportExportService } from '../../../core/services/import-export.service'
import { SettingsService } from '../../../core/services/settings.service'

describe('Phase 4: Pagination, Deep Clean Import, Backup & Restore', () => {
  let db: DatabaseWrapper
  let tmpDir: string
  const accountId = 'acc-1'

  beforeEach(async () => {
    db = await createDatabase(':memory:')
    runMigrations(db)
    db.run('INSERT INTO accounts (id, name) VALUES (?, ?)', [accountId, 'Default'])
    tmpDir = mkdtempSync(join(tmpdir(), 'sender-p4-'))
  })

  afterEach(() => {
    db.close()
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it('CustomersService.listPaginated returns exact page slice and total count', () => {
    const cust = new CustomersService(db)
    for (let i = 1; i <= 15; i++) {
      cust.create({ account_id: accountId, phone: `+2010000000${String(i).padStart(2, '0')}`, first_name: `User${i}` })
    }

    const p1 = cust.listPaginated(accountId, { page: 1, pageSize: 5 })
    expect(p1.total).toBe(15)
    expect(p1.rows).toHaveLength(5)

    const p3 = cust.listPaginated(accountId, { page: 3, pageSize: 5 })
    expect(p3.rows).toHaveLength(5)

    const filtered = cust.listPaginated(accountId, { query: 'User12', page: 1, pageSize: 5 })
    expect(filtered.total).toBe(1)
    expect(filtered.rows[0].first_name).toBe('User12')
  })

  it('ImportExportService deepClean drops invalid numbers and normalizes to E.164', () => {
    const csvPath = join(tmpDir, 'dirty.csv')
    writeFileSync(
      csvPath,
      [
        'phone,first_name',
        '01001234567,Ahmed',
        '+20 100 123 4567,AhmedDup',
        '12345,InvalidShort',
        'not-a-number,Bad',
      ].join('\n'),
      'utf8'
    )

    const imex = new ImportExportService(db)
    const report = imex.importFromFile(accountId, csvPath, undefined, { deepClean: true, defaultCountry: 'EG' })
    expect(report.imported).toBe(1)
    expect(report.duplicates).toBe(1)
    expect(report.errors).toBe(2)

    const rows = new CustomersService(db).list(accountId)
    expect(rows[0].phone).toBe('+201001234567')
  })

  it('SettingsService backs up and restores SQLite database safely', async () => {
    const cust = new CustomersService(db)
    cust.create({ account_id: accountId, phone: '+201009998877', first_name: 'BackupUser' })

    const settings = new SettingsService(db)
    const backupFile = join(tmpDir, 'backup.db')
    const bytesWritten = settings.backupDatabase(backupFile)
    expect(bytesWritten).toBeGreaterThan(0)
    expect(existsSync(backupFile)).toBe(true)

    // Delete customer from live DB
    db.run('DELETE FROM customers')
    expect(cust.list(accountId)).toHaveLength(0)

    // Restore from backup
    await settings.restoreDatabase(backupFile)
    expect(cust.list(accountId)).toHaveLength(1)
    expect(cust.list(accountId)[0].first_name).toBe('BackupUser')

    // Reject invalid file
    const badFile = join(tmpDir, 'bad.db')
    writeFileSync(badFile, 'not-sqlite', 'utf8')
    await expect(settings.restoreDatabase(badFile)).rejects.toThrow(/Invalid backup file/)
  })
})
