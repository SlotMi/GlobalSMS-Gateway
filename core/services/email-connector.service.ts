import { GatewayManager } from '../gateway/gateway-manager'

export interface InboundEmail {
  uid: string | number
  subject: string
  text: string
  from?: string
}

export interface ImapAdapter {
  fetchUnread(): Promise<InboundEmail[]>
  markSeen(uid: string | number): Promise<void>
  close?(): Promise<void>
}

export interface EmailConnectorConfig {
  host: string
  port?: number
  user: string
  pass: string
  tls?: boolean
  mailbox?: string
  pollIntervalMs?: number
}

export interface EmailPollSummary {
  processed: number
  sent: number
  failed: number
  skipped: number
}

export function parseEmailSmsPayload(subject: string, body: string): { to: string; message: string } | null {
  const combined = `${subject}\n${body}`

  // Pattern 1: "To: +201234567890, Msg: Hello" or multi-line "To: ...\nMsg: ..." / "Message: ..."
  const toMatch = combined.match(/(?:^|[\n,;])\s*to\s*:\s*([+\d][\d\s-]{5,20})/i)
  const msgMatch = combined.match(/(?:^|[\n,;])\s*(?:msg|message)\s*:\s*([\s\S]+)/i)

  if (toMatch && msgMatch) {
    const to = toMatch[1].replace(/[\s-]/g, '').trim()
    const message = msgMatch[1].trim()
    if (to && message) return { to, message }
  }

  // Pattern 2: Subject is phone number (e.g. "+201234567890" or "SMS +201234567890") and body is message
  const subjectPhone = subject.match(/(\+\d{7,15})/)
  if (subjectPhone && body.trim()) {
    return { to: subjectPhone[1], message: body.trim() }
  }

  return null
}

export class EmailConnectorService {
  private timer: NodeJS.Timeout | null = null
  private isPolling = false

  constructor(
    private gatewayManager: GatewayManager,
    private accountId: string,
    private config: EmailConnectorConfig,
    private adapter?: ImapAdapter
  ) {}

  isRunning(): boolean {
    return this.timer !== null
  }

  start(): void {
    if (this.timer) return
    const interval = Math.max(2000, this.config.pollIntervalMs ?? 15_000)
    this.timer = setInterval(() => {
      void this.pollOnce()
    }, interval)
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    if (this.adapter?.close) {
      await this.adapter.close()
    }
  }

  private async resolveAdapter(): Promise<ImapAdapter> {
    if (this.adapter) return this.adapter
    const { ImapFlow } = await import(/* @vite-ignore */ 'imapflow' as string)
    const client = new ImapFlow({
      host: this.config.host,
      port: this.config.port ?? 993,
      secure: this.config.tls ?? true,
      auth: { user: this.config.user, pass: this.config.pass },
    })
    await client.connect()
    const mailbox = this.config.mailbox ?? 'INBOX'
    this.adapter = {
      fetchUnread: async () => {
        const lock = await client.getMailboxLock(mailbox)
        try {
          const emails: InboundEmail[] = []
          for await (const msg of client.fetch({ seen: false }, { envelope: true, source: true })) {
            const raw = msg.source ? msg.source.toString('utf8') : ''
            emails.push({
              uid: msg.uid,
              subject: msg.envelope?.subject ?? '',
              text: raw,
            })
          }
          return emails
        } finally {
          lock.release()
        }
      },
      markSeen: async (uid: string | number) => {
        const lock = await client.getMailboxLock(mailbox)
        try {
          await client.messageFlagsAdd({ uid }, ['\\Seen'], { uid: true })
        } finally {
          lock.release()
        }
      },
      close: async () => {
        await client.logout()
      },
    }
    return this.adapter
  }

  async pollOnce(): Promise<EmailPollSummary> {
    if (this.isPolling) return { processed: 0, sent: 0, failed: 0, skipped: 0 }
    this.isPolling = true
    try {
      const adapter = await this.resolveAdapter()
      const unread = await adapter.fetchUnread()
      let sent = 0
      let failed = 0
      let skipped = 0

      for (const email of unread) {
        const parsed = parseEmailSmsPayload(email.subject, email.text)
        if (!parsed) {
          skipped++
          await adapter.markSeen(email.uid)
          continue
        }
        const res = await this.gatewayManager.send({
          account_id: this.accountId,
          to: parsed.to,
          body: parsed.message,
        })
        await adapter.markSeen(email.uid)
        if (res.status === 'sent') sent++
        else failed++
      }

      return { processed: unread.length, sent, failed, skipped }
    } finally {
      this.isPolling = false
    }
  }
}
