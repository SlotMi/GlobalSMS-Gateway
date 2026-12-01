import { v4 as uuid } from 'uuid'
import { CountryCode } from 'libphonenumber-js'
import { DatabaseWrapper } from '../db/database'
import { MessagesRepo } from '../db/repositories/messages.repo'
import { CampaignsRepo } from '../db/repositories/campaigns.repo'
import { OptOutService } from '../gateway/opt-out.service'
import { GatewayManager } from '../gateway/gateway-manager'
import { CustomersService } from './customers.service'
import { parseAndFormatPhone } from '../gateway/phone.util'
import { CustomRulesEngine, defaultCustomRules } from './custom-rules'

export interface EnqueueOptions {
  account_id: string
  campaign_id?: string | null
  customer_id?: string | null
  phone_to: string
  defaultCountry?: CountryCode
  content: string
  variant?: 'A' | 'B' | null
  idempotency_key?: string
  max_retries?: number
}

export interface EnqueueResult {
  enqueued: boolean
  messageId?: string
  reason?: 'opt_out' | 'invalid_phone' | 'duplicate' | 'blocked_by_rule'
  ruleReason?: string
}

export class QueueService {
  private messagesRepo: MessagesRepo
  private campaignsRepo: CampaignsRepo
  private optOut: OptOutService
  private customersSvc: CustomersService
  private customRules: CustomRulesEngine

  constructor(
    private db: DatabaseWrapper,
    private gatewayManager: GatewayManager,
    customRules: CustomRulesEngine = defaultCustomRules
  ) {
    this.messagesRepo = new MessagesRepo(db)
    this.campaignsRepo = new CampaignsRepo(db)
    this.optOut = new OptOutService(db)
    this.customersSvc = new CustomersService(db)
    this.customRules = customRules
  }

  enqueue(opts: EnqueueOptions): EnqueueResult {
    const parsed = parseAndFormatPhone(opts.phone_to, opts.defaultCountry)
    const normalizedPhone = parsed.valid && parsed.e164 ? parsed.e164 : opts.phone_to.trim()

    // Mandatory Pre-flight Opt-Out Check
    if (this.optOut.isOptedOut(opts.account_id, normalizedPhone) || this.optOut.isOptedOut(opts.account_id, opts.phone_to)) {
      this.db.run(
        `INSERT INTO audit_log (id, account_id, action, entity_type, entity_id, details)
         VALUES (?, ?, 'sms.blocked_opt_out', 'sms_message', ?, ?)`,
        [
          uuid(),
          opts.account_id,
          opts.customer_id ?? null,
          JSON.stringify({ phone: normalizedPhone, campaign_id: opts.campaign_id ?? null }),
        ]
      )
      return { enqueued: false, reason: 'opt_out' }
    }

    if (!parsed.valid) {
      return { enqueued: false, reason: 'invalid_phone' }
    }

    // Pre-Send Custom Scripting / Automation Hook
    const ruleResult = this.customRules.evaluate({
      account_id: opts.account_id,
      phone_to: normalizedPhone,
      content: opts.content,
      campaign_id: opts.campaign_id,
      customer_id: opts.customer_id,
    })
    if (!ruleResult.allow) {
      this.db.run(
        `INSERT INTO audit_log (id, account_id, action, entity_type, entity_id, details)
         VALUES (?, ?, 'sms.blocked_by_rule', 'sms_message', ?, ?)`,
        [
          uuid(),
          opts.account_id,
          opts.customer_id ?? null,
          JSON.stringify({ phone: normalizedPhone, reason: ruleResult.reason }),
        ]
      )
      return { enqueued: false, reason: 'blocked_by_rule', ruleReason: ruleResult.reason }
    }

    const msg = this.messagesRepo.enqueue({
      account_id: opts.account_id,
      campaign_id: opts.campaign_id,
      customer_id: opts.customer_id,
      phone_to: normalizedPhone,
      content: ruleResult.content,
      variant: opts.variant,
      idempotency_key: opts.idempotency_key,
      max_retries: opts.max_retries ?? 3,
    })

    if (!msg) {
      return { enqueued: false, reason: 'duplicate' }
    }

    return { enqueued: true, messageId: msg.id }
  }

  async processBatch(limit = 25, baseBackoffSec = 30): Promise<number> {
    const batch = this.messagesRepo.fetchPendingBatch(limit)
    let processed = 0

    for (const msg of batch) {
      let preferredMethod: 'hybrid' | 'gsm_modem' | 'android_adb' | 'sms_api' = 'hybrid'
      if (msg.campaign_id) {
        const camp = this.campaignsRepo.findById(msg.campaign_id)
        if (camp?.status === 'paused') continue
        if (camp?.sms_method) {
          preferredMethod = camp.sms_method as typeof preferredMethod
        }
      }

      const res = await this.gatewayManager.send({
        account_id: msg.account_id,
        to: msg.phone_to,
        body: msg.content,
        preferredMethod,
        idempotencyKey: msg.idempotency_key ?? undefined,
      })

      if (res.status === 'sent') {
        this.messagesRepo.markSent(msg.id, res.method ?? 'unknown', res.gatewayId ?? 'unknown', res.externalId)
        if (res.countryCode) {
          this.db.run('UPDATE sms_messages SET country_code = ? WHERE id = ?', [res.countryCode, msg.id])
        }
        this.customersSvc.logCommunication({
          account_id: msg.account_id,
          customer_id: msg.customer_id,
          phone: msg.phone_to,
          direction: 'outbound',
          body: msg.content,
          gateway_id: res.gatewayId,
          status: 'sent',
        })
        if (msg.campaign_id) {
          this.db.run('UPDATE campaigns SET sent_count = sent_count + 1 WHERE id = ?', [msg.campaign_id])
        }
      } else if (res.status === 'rate_limited') {
        // Re-schedule shortly without burning retry_count
        this.db.run(
          `UPDATE sms_messages SET status = 'retry_pending', next_retry_at = datetime('now', '+5 seconds') WHERE id = ?`,
          [msg.id]
        )
      } else if (res.status === 'blocked_opt_out' || res.status === 'duplicate_skipped' || res.status === 'invalid_phone') {
        this.db.run('UPDATE sms_messages SET status = ?, error_message = ? WHERE id = ?', [
          res.status,
          res.error ?? res.status,
          msg.id,
        ])
      } else {
        // Exponential backoff: base * 2^(retry_count)
        const delaySec = baseBackoffSec * Math.pow(2, msg.retry_count)
        this.messagesRepo.markRetryOrFailed(msg.id, res.error ?? res.status, delaySec)
        const updated = this.messagesRepo.findById(msg.id)
        if (updated?.status === 'permanently_failed' && msg.campaign_id) {
          this.db.run('UPDATE campaigns SET failed_count = failed_count + 1 WHERE id = ?', [msg.campaign_id])
        }
      }

      processed++
    }

    return processed
  }
}
