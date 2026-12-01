import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import * as XLSX from 'xlsx'
import axios from 'axios'
import { createDatabase, DatabaseWrapper } from '../../../core/db/database'
import { runMigrations } from '../../../core/db/migrations'
import { GatewaysRepo } from '../../../core/db/repositories/gateways.repo'
import { MessagesRepo } from '../../../core/db/repositories/messages.repo'
import { GatewayDriver, GatewayManager } from '../../../core/gateway/gateway-manager'
import { QueueService } from '../../../core/services/queue.service'
import { DlrService } from '../../../core/services/dlr.service'
import { startDlrServer } from '../../../core/gateway/dlr-server'
import { SqlConnectorService, SqlOutboxRow } from '../../../core/services/sql-connector.service'
import { EmailConnectorService, InboundEmail, parseEmailSmsPayload } from '../../../core/services/email-connector.service'
import { ExcelConnectorService } from '../../../core/services/excel-connector.service'

describe('Business System Connectors & Web Connector', () => {
  let db: DatabaseWrapper
  let gatewaysRepo: GatewaysRepo
  let messagesRepo: MessagesRepo
  let gatewayManager: GatewayManager
  let queueService: QueueService
  let tempDir: string
  const accountId = 'acc-1'

  beforeEach(async () => {
    db = await createDatabase(':memory:')
    runMigrations(db)
    db.run('INSERT INTO accounts (id, name) VALUES (?, ?)', [accountId, 'Default'])
    gatewaysRepo = new GatewaysRepo(db)
    messagesRepo = new MessagesRepo(db)

    const gw = gatewaysRepo.create({
      account_id: accountId,
      type: 'sms_api',
      name: 'Mock Gateway',
      priority: 1,
      rate_limit_per_min: 100,
    })

    const mockDriver: GatewayDriver = {
      send: async (to) => {
        if (to.endsWith('9999')) {
          return { status: 'failed', error: 'Simulated carrier failure' }
        }
        return { status: 'sent', externalId: `ext-${Date.now()}` }
      },
      checkHealth: async () => true,
    }

    gatewayManager = new GatewayManager(db, { [gw.id]: mockDriver })
    queueService = new QueueService(db, gatewayManager)
    tempDir = mkdtempSync(join(tmpdir(), 'sender-connectors-'))
  })

  afterEach(() => {
    db.close()
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('SqlConnectorService polls outbox, routes via GatewayManager, and updates row status', async () => {
    const outbox: Array<SqlOutboxRow & { status: string }> = [
      { id: 1, phone: '+201001234567', message: 'Order confirmed', status: 'pending' },
      { id: 2, phone: '+201001239999', message: 'Will fail', status: 'pending' },
    ]

    const connector = new SqlConnectorService(
      gatewayManager,
      accountId,
      { connectionString: 'mysql://localhost/test' },
      {
        query: async () => outbox.filter((r) => r.status === 'pending'),
        execute: async (_sql, params) => {
          const [status, id] = params as [string, number]
          const row = outbox.find((r) => r.id === id)
          if (row) row.status = status
        },
      }
    )

    const summary = await connector.pollOnce()
    expect(summary).toEqual({ fetched: 2, sent: 1, failed: 1 })
    expect(outbox[0].status).toBe('sent')
    expect(outbox[1].status).toBe('failed')
  })

  it('EmailConnectorService parses email payloads and dispatches via GatewayManager', async () => {
    expect(parseEmailSmsPayload('Alert', 'To: +201001234567, Msg: Server is up')).toEqual({
      to: '+201001234567',
      message: 'Server is up',
    })
    expect(parseEmailSmsPayload('SMS +14155552671', 'OTP: 4422')).toEqual({
      to: '+14155552671',
      message: 'OTP: 4422',
    })

    const inbox: InboundEmail[] = [
      { uid: 10, subject: 'Dispatch', text: 'To: +201001234567, Msg: Hello from email' },
      { uid: 11, subject: 'Newsletter', text: 'No phone number here' },
    ]
    const seenUids: Array<string | number> = []

    const emailConn = new EmailConnectorService(
      gatewayManager,
      accountId,
      { host: 'imap.example.com', user: 'bot@example.com', pass: 'secret' },
      {
        fetchUnread: async () => inbox,
        markSeen: async (uid) => {
          seenUids.push(uid)
        },
      }
    )

    const summary = await emailConn.pollOnce()
    expect(summary).toEqual({ processed: 2, sent: 1, failed: 0, skipped: 1 })
    expect(seenUids).toEqual([10, 11])
  })

  it('ExcelConnectorService reads CSV and XLSX files and queues valid rows', () => {
    const csvPath = join(tempDir, 'batch.csv')
    writeFileSync(csvPath, 'Phone,Message\n+201001234567,Hello CSV\nINVALID,Bad row\n', 'utf8')

    const excelConn = new ExcelConnectorService(queueService)
    const csvRes = excelConn.importAndQueue(csvPath, accountId)
    expect(csvRes.totalRows).toBe(2)
    expect(csvRes.enqueued).toBe(1)
    expect(csvRes.skipped).toBe(1)

    const xlsxPath = join(tempDir, 'batch.xlsx')
    const wb = XLSX.utils.book_new()
    const ws = XLSX.utils.json_to_sheet([
      { Phone: '+14155552671', Message: 'Hello XLSX' },
    ])
    XLSX.utils.book_append_sheet(wb, ws, 'Sheet1')
    XLSX.writeFile(wb, xlsxPath)

    const xlsxRes = excelConn.importAndQueue(xlsxPath, accountId)
    expect(xlsxRes.totalRows).toBe(1)
    expect(xlsxRes.enqueued).toBe(1)
  })

  it('Web Connector POST /send authenticates via API key and queues SMS', async () => {
    const dlrService = new DlrService(db)
    const port = 17788
    const server = startDlrServer(dlrService, accountId, port, {
      queueService,
      webApiKey: 'test-secret-key',
    })

    try {
      // Missing/invalid API key -> 401
      const unauth = await axios.post(
        `http://127.0.0.1:${port}/send`,
        { to: '+201001234567', message: 'Hi' },
        { validateStatus: () => true }
      )
      expect(unauth.status).toBe(401)

      // Valid API key -> 202 and queued in SQLite
      const okRes = await axios.post(
        `http://127.0.0.1:${port}/send`,
        { to: '+201001234567', message: 'Webhook SMS' },
        { headers: { 'x-api-key': 'test-secret-key' } }
      )
      expect(okRes.status).toBe(202)
      expect(okRes.data.ok).toBe(true)
      expect(okRes.data.messageId).toBeTruthy()

      const msg = messagesRepo.findById(okRes.data.messageId)
      expect(msg?.phone_to).toBe('+201001234567')
      expect(msg?.content).toBe('Webhook SMS')
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })
})
