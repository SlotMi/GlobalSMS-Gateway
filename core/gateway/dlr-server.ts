import express from 'express'
import { Server } from 'http'
import { DlrService } from '../services/dlr.service'
import { QueueService } from '../services/queue.service'

export interface DlrServerCallbacks {
  onDlr?: (payload: { externalId: string; status: 'delivered' | 'failed' }) => void
  onInbound?: (payload: { accountId: string; from: string; body: string }) => void
  queueService?: QueueService
  webApiKey?: string
}

export function startDlrServer(
  dlrService: DlrService,
  defaultAccountId: string,
  port = 7788,
  callbacks: DlrServerCallbacks = {}
): Server {
  const app = express()
  app.use(express.json())
  app.use(express.urlencoded({ extended: true }))

  const processDlr = (externalId: string, rawStatus: string, error?: string) => {
    const lower = rawStatus.toLowerCase()
    const status: 'delivered' | 'failed' = lower === 'delivered' ? 'delivered' : 'failed'
    if (externalId) {
      dlrService.handleDlr(externalId, status, error)
      callbacks.onDlr?.({ externalId, status })
    }
  }

  const processInbound = (accountId: string, from: string, body: string) => {
    if (from && body) {
      dlrService.handleInbound(accountId, from, body)
      callbacks.onInbound?.({ accountId, from, body })
    }
  }

  // Generic endpoints
  app.post('/dlr', (req, res) => {
    const externalId = String(req.body.MessageSid ?? req.body.message_id ?? req.body.messageId ?? '')
    const rawStatus = String(req.body.MessageStatus ?? req.body.status ?? '')
    processDlr(externalId, rawStatus, req.body.ErrorMessage ?? req.body.error)
    res.status(200).json({ ok: true })
  })

  app.post('/inbound', (req, res) => {
    const from = String(req.body.From ?? req.body.from ?? req.body.msisdn ?? '')
    const body = String(req.body.Body ?? req.body.text ?? req.body.message ?? '')
    const accountId = String(req.body.account_id ?? defaultAccountId)
    processInbound(accountId, from, body)
    res.status(200).json({ ok: true })
  })

  // Twilio-specific webhooks
  app.post('/dlr/twilio', (req, res) => {
    processDlr(String(req.body.MessageSid ?? ''), String(req.body.MessageStatus ?? ''), req.body.ErrorCode)
    res.status(200).send('<Response/>')
  })

  app.post('/inbound/twilio', (req, res) => {
    processInbound(defaultAccountId, String(req.body.From ?? ''), String(req.body.Body ?? ''))
    res.status(200).send('<Response/>')
  })

  // Vonage-specific webhooks (GET or POST)
  app.all('/dlr/vonage', (req, res) => {
    const payload = { ...req.query, ...req.body }
    processDlr(String(payload.messageId ?? ''), String(payload.status ?? ''), String(payload['err-code'] ?? ''))
    res.status(200).json({ ok: true })
  })

  app.all('/inbound/vonage', (req, res) => {
    const payload = { ...req.query, ...req.body }
    processInbound(defaultAccountId, String(payload.msisdn ?? ''), String(payload.text ?? ''))
    res.status(200).json({ ok: true })
  })

  // Web Connector: POST /send { to, message, accountId? }
  app.post('/send', (req, res) => {
    if (callbacks.webApiKey) {
      const headerKey =
        (req.headers['x-api-key'] as string | undefined) ??
        (typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
          ? req.headers.authorization.slice(7).trim()
          : undefined)
      if (!headerKey || headerKey !== callbacks.webApiKey) {
        res.status(401).json({ ok: false, error: 'Unauthorized: invalid API key' })
        return
      }
    }

    if (!callbacks.queueService) {
      res.status(503).json({ ok: false, error: 'QueueService not attached' })
      return
    }

    const to = typeof req.body?.to === 'string' ? req.body.to.trim() : ''
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : ''
    const accountId = typeof req.body?.accountId === 'string' ? req.body.accountId : defaultAccountId

    if (!to || !message) {
      res.status(400).json({ ok: false, error: 'Missing required fields: to, message' })
      return
    }

    const result = callbacks.queueService.enqueue({
      account_id: accountId,
      phone_to: to,
      content: message,
    })

    if (!result.enqueued) {
      res.status(422).json({ ok: false, reason: result.reason, error: result.ruleReason ?? result.reason })
      return
    }

    res.status(202).json({ ok: true, messageId: result.messageId })
  })

  return app.listen(port, '127.0.0.1')
}
