import * as XLSX from 'xlsx'
import { CountryCode } from 'libphonenumber-js'
import { QueueService } from './queue.service'

export interface ExcelConnectorResult {
  totalRows: number
  enqueued: number
  skipped: number
  errors: string[]
}

export class ExcelConnectorService {
  constructor(private queueService: QueueService) {}

  importAndQueue(
    filePath: string,
    accountId: string,
    defaultCountry?: CountryCode
  ): ExcelConnectorResult {
    const workbook = XLSX.readFile(filePath, { raw: true })
    const firstSheetName = workbook.SheetNames[0]
    if (!firstSheetName) {
      return { totalRows: 0, enqueued: 0, skipped: 0, errors: ['Workbook has no sheets'] }
    }

    const sheet = workbook.Sheets[firstSheetName]
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' })

    let enqueued = 0
    let skipped = 0
    const errors: string[] = []

    for (let i = 0; i < rows.length; i++) {
      const normalized: Record<string, string> = {}
      for (const [k, v] of Object.entries(rows[i])) {
        normalized[k.trim().toLowerCase()] = String(v ?? '').trim()
      }

      const phone =
        normalized.phone ||
        normalized.phone_to ||
        normalized.mobile ||
        normalized.number ||
        ''
      const message =
        normalized.message ||
        normalized.body ||
        normalized.text ||
        normalized.sms ||
        ''

      if (!phone || !message) {
        skipped++
        errors.push(`Row ${i + 2}: missing phone or message`)
        continue
      }

      const res = this.queueService.enqueue({
        account_id: accountId,
        phone_to: phone,
        defaultCountry,
        content: message,
      })

      if (res.enqueued) {
        enqueued++
      } else {
        skipped++
        errors.push(`Row ${i + 2} (${phone}): ${res.ruleReason ?? res.reason ?? 'rejected'}`)
      }
    }

    return {
      totalRows: rows.length,
      enqueued,
      skipped,
      errors,
    }
  }
}
