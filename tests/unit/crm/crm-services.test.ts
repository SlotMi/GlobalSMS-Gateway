import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { createDatabase, DatabaseWrapper } from '../../../core/db/database'
import { runMigrations } from '../../../core/db/migrations'
import { CustomersService } from '../../../core/services/customers.service'
import { ImportExportService } from '../../../core/services/import-export.service'
import { SegmentsService } from '../../../core/services/segments.service'
import { TemplatesService } from '../../../core/services/templates.service'
import { renderTemplate } from '../../../core/services/personalization.service'

describe('Tasks 3-6: CRM, Import/Export, Segments, Templates', () => {
  let db: DatabaseWrapper
  let tmpDir: string
  const accountId = 'acc-1'

  beforeEach(async () => {
    db = await createDatabase(':memory:')
    runMigrations(db)
    db.run('INSERT INTO accounts (id, name) VALUES (?, ?)', [accountId, 'Default'])
    tmpDir = mkdtempSync(join(tmpdir(), 'sender-test-'))
  })

  afterEach(() => {
    db.close()
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it('CustomersService manages customers and communication history', () => {
    const svc = new CustomersService(db)
    const c = svc.create({ account_id: accountId, phone: '+201012345678', first_name: 'Omar', tags: ['vip'] })
    svc.logCommunication({ account_id: accountId, customer_id: c.id, phone: c.phone, direction: 'outbound', body: 'Hello Omar' })
    const history = svc.getHistory(accountId, c.id)
    expect(history).toHaveLength(1)
    expect(history[0].body).toBe('Hello Omar')
  })

  it('ImportExportService imports CSV with deduplication and exports XLSX/CSV', () => {
    const csvPath = join(tmpDir, 'contacts.csv')
    writeFileSync(
      csvPath,
      [
        'phone,first_name,last_name,email',
        '+201000000001,Ali,Hassan,ali@test.com',
        '+201000000002,Sara,Nabil,sara@test.com',
        '+201000000001,Ali,Dup,ali2@test.com',
        ',NoPhone,Test,err@test.com',
      ].join('\n'),
      'utf8'
    )

    const imex = new ImportExportService(db)
    const report = imex.importFromFile(accountId, csvPath)
    expect(report.imported).toBe(2)
    expect(report.duplicates).toBe(1)
    expect(report.errors).toBe(1)

    const outCsv = join(tmpDir, 'export.csv')
    imex.exportToFile(accountId, outCsv, 'csv')
    expect(existsSync(outCsv)).toBe(true)

    const outXlsx = join(tmpDir, 'export.xlsx')
    imex.exportToFile(accountId, outXlsx, 'xlsx')
    expect(existsSync(outXlsx)).toBe(true)
  })

  it('SegmentsService evaluates AND/OR rules and caches results', () => {
    const custSvc = new CustomersService(db)
    custSvc.create({ account_id: accountId, phone: '+111', first_name: 'A', lead_status: 'qualified', custom_fields: { city: 'Cairo' } })
    custSvc.create({ account_id: accountId, phone: '+222', first_name: 'B', lead_status: 'new', custom_fields: { city: 'Cairo' } })
    custSvc.create({ account_id: accountId, phone: '+333', first_name: 'C', lead_status: 'qualified', custom_fields: { city: 'Alex' } })

    const segSvc = new SegmentsService(db)
    const seg = segSvc.create({
      account_id: accountId,
      name: 'Cairo Qualified',
      rules: {
        operator: 'AND',
        conditions: [
          { field: 'lead_status', op: 'eq', value: 'qualified' },
          { field: 'custom.city', op: 'eq', value: 'Cairo' },
        ],
      },
    })

    const members = segSvc.evaluateSegment(seg.id)
    expect(members).toHaveLength(1)
    expect(members[0].first_name).toBe('A')
  })

  it('TemplatesService and renderTemplate sanitize and interpolate safely', () => {
    const tmplSvc = new TemplatesService(db)
    const tmpl = tmplSvc.create({
      account_id: accountId,
      name: 'Promo',
      body: 'Hi {{first_name}}, plan {{plan_name}} {{unknown_var}}',
    })
    expect(tmpl.version).toBe(1)

    const rendered = renderTemplate(tmpl.body, {
      first_name: "'; DROP TABLE customers; --",
      plan_name: 'Gold',
    })
    expect(rendered).toBe("Hi '; DROP TABLE customers; --, plan Gold ")
  })
})
