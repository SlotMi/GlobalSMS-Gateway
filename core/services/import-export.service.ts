import { readFileSync, writeFileSync } from 'fs'
import { extname } from 'path'
import * as XLSX from 'xlsx'
import { parse as parseCsv } from 'csv-parse/sync'
import { stringify as stringifyCsv } from 'csv-stringify/sync'
import { CountryCode } from 'libphonenumber-js'
import { DatabaseWrapper } from '../db/database'
import { CustomersRepo } from '../db/repositories/customers.repo'
import { parseAndFormatPhone } from '../gateway/phone.util'

export interface ImportReport {
  total: number
  imported: number
  duplicates: number
  errors: number
  errorDetails: { row: number; reason: string }[]
}

export class ImportExportService {
  private repo: CustomersRepo

  constructor(private db: DatabaseWrapper) {
    this.repo = new CustomersRepo(db)
  }

  importFromFile(
    accountId: string,
    filePath: string,
    onProgress?: (done: number, total: number) => void,
    options: { deepClean?: boolean; defaultCountry?: CountryCode } = {}
  ): ImportReport {
    const ext = extname(filePath).toLowerCase()
    let rows: Record<string, unknown>[] = []

    if (ext === '.csv') {
      const content = readFileSync(filePath, 'utf8')
      rows = parseCsv(content, { columns: true, skip_empty_lines: true, trim: true })
    } else if (ext === '.xlsx' || ext === '.xls') {
      const wb = XLSX.readFile(filePath)
      const sheetName = wb.SheetNames[0]
      if (sheetName) {
        rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName], { defval: '' })
      }
    } else {
      throw new Error(`Unsupported file format: ${ext}`)
    }

    const report: ImportReport = {
      total: rows.length,
      imported: 0,
      duplicates: 0,
      errors: 0,
      errorDetails: [],
    }

    const seenPhones = new Set<string>()

    this.db.transaction(() => {
      rows.forEach((raw, idx) => {
        let phone = String(raw.phone ?? raw.Phone ?? raw.mobile ?? raw.Mobile ?? '').trim()
        if (!phone) {
          report.errors++
          report.errorDetails.push({ row: idx + 2, reason: 'Missing phone number' })
          return
        }

        if (options.deepClean) {
          const parsed = parseAndFormatPhone(phone, options.defaultCountry ?? 'EG')
          if (!parsed.valid || !parsed.e164) {
            report.errors++
            report.errorDetails.push({ row: idx + 2, reason: `Invalid phone (${phone})` })
            return
          }
          phone = parsed.e164
        }

        if (seenPhones.has(phone) || this.repo.findByPhone(accountId, phone)) {
          report.duplicates++
          return
        }
        seenPhones.add(phone)

        const first_name = String(raw.first_name ?? raw.FirstName ?? raw.name ?? '').trim()
        const last_name = String(raw.last_name ?? raw.LastName ?? '').trim()
        const email = String(raw.email ?? raw.Email ?? '').trim()

        const knownKeys = new Set(['phone', 'Phone', 'mobile', 'Mobile', 'first_name', 'FirstName', 'name', 'last_name', 'LastName', 'email', 'Email'])
        const custom_fields: Record<string, unknown> = {}
        for (const [k, v] of Object.entries(raw)) {
          if (!knownKeys.has(k) && v !== '') {
            custom_fields[k] = v
          }
        }

        this.repo.create({
          account_id: accountId,
          phone,
          first_name,
          last_name,
          email,
          custom_fields,
        })
        report.imported++

        if (onProgress && (idx % 25 === 0 || idx === rows.length - 1)) {
          onProgress(idx + 1, rows.length)
        }
      })
    })

    return report
  }

  exportToFile(accountId: string, outputPath: string, format: 'csv' | 'xlsx'): number {
    const customers = this.repo.list(accountId, 100_000, 0)
    const records = customers.map((c) => ({
      phone: c.phone,
      first_name: c.first_name,
      last_name: c.last_name,
      email: c.email,
      lead_status: c.lead_status,
      pipeline_stage: c.pipeline_stage,
      deal_value: c.deal_value,
      created_at: c.created_at,
    }))

    if (format === 'csv') {
      const csv = stringifyCsv(records, { header: true })
      writeFileSync(outputPath, csv, 'utf8')
    } else {
      const ws = XLSX.utils.json_to_sheet(records)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Contacts')
      XLSX.writeFile(wb, outputPath)
    }

    return records.length
  }
}
