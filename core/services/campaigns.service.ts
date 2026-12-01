import { DatabaseWrapper } from '../db/database'
import { CampaignRecord, CampaignsRepo } from '../db/repositories/campaigns.repo'
import { TemplatesRepo } from '../db/repositories/templates.repo'
import { SegmentsService } from './segments.service'
import { CustomersService } from './customers.service'
import { renderTemplate } from './personalization.service'
import { GatewayManager } from '../gateway/gateway-manager'
import { QueueService } from './queue.service'

export interface VariantStats {
  total: number
  sent: number
  delivered: number
  replies: number
  deliveryRate: number
  responseRate: number
}

export interface AbTestStats {
  campaignId: string
  hasVariantB: boolean
  variantA: VariantStats
  variantB: VariantStats
  winningVariant: 'A' | 'B' | 'Tie'
}

export class CampaignsService {
  private repo: CampaignsRepo
  private templatesRepo: TemplatesRepo
  private segmentsSvc: SegmentsService
  private customersSvc: CustomersService
  private queue: QueueService

  constructor(private db: DatabaseWrapper, gatewayManager: GatewayManager) {
    this.repo = new CampaignsRepo(db)
    this.templatesRepo = new TemplatesRepo(db)
    this.segmentsSvc = new SegmentsService(db)
    this.customersSvc = new CustomersService(db)
    this.queue = new QueueService(db, gatewayManager)
  }

  create(input: {
    account_id: string
    name: string
    template_id?: string | null
    variant_b_template_id?: string | null
    segment_id?: string | null
    sms_method?: string
    scheduled_at?: string | null
  }): CampaignRecord {
    return this.repo.create(input)
  }

  list(accountId: string): CampaignRecord[] {
    return this.repo.list(accountId)
  }

  findById(id: string): CampaignRecord | undefined {
    return this.repo.findById(id)
  }

  schedule(campaignId: string, scheduledAtIso: string): void {
    this.db.run("UPDATE campaigns SET status = 'scheduled', scheduled_at = ? WHERE id = ?", [
      scheduledAtIso,
      campaignId,
    ])
  }

  pause(campaignId: string): void {
    this.repo.updateStatus(campaignId, 'paused')
  }

  launch(campaignId: string): number {
    const campaign = this.repo.findById(campaignId)
    if (!campaign) throw new Error('Campaign not found')
    if (!campaign.template_id) throw new Error('Campaign has no template')

    const templateA = this.templatesRepo.findById(campaign.template_id)
    if (!templateA) throw new Error('Template A not found')

    const templateB = campaign.variant_b_template_id
      ? this.templatesRepo.findById(campaign.variant_b_template_id)
      : undefined

    const recipients = campaign.segment_id
      ? this.segmentsSvc.evaluateSegment(campaign.segment_id)
      : this.customersSvc.list(campaign.account_id, 100_000, 0)

    let enqueued = 0
    this.db.transaction(() => {
      recipients.forEach((cust, idx) => {
        let customObj: Record<string, unknown> = {}
        try {
          customObj = JSON.parse(cust.custom_fields || '{}')
        } catch {
          customObj = {}
        }

        // 50/50 split when Variant B is configured
        const useB = Boolean(templateB) && idx % 2 === 1
        const chosenTemplate = useB ? templateB! : templateA
        const variant: 'A' | 'B' = useB ? 'B' : 'A'

        const body = renderTemplate(chosenTemplate.body, {
          first_name: cust.first_name,
          last_name: cust.last_name,
          phone: cust.phone,
          email: cust.email,
          custom: customObj,
        })

        const res = this.queue.enqueue({
          account_id: campaign.account_id,
          campaign_id: campaign.id,
          customer_id: cust.id,
          phone_to: cust.phone,
          content: body,
          variant: templateB ? variant : null,
          idempotency_key: `camp:${campaign.id}:cust:${cust.id}`,
        })
        if (res.enqueued) enqueued++
      })
      this.repo.updateStatus(campaign.id, 'running')
      this.repo.updateCounts(campaign.id, { total: enqueued })
    })

    return enqueued
  }

  async processQueueBatch(limit = 25): Promise<number> {
    return this.queue.processBatch(limit)
  }

  processDueScheduledCampaigns(): number {
    const due = this.repo.findScheduledDue(new Date().toISOString())
    let launched = 0
    for (const camp of due) {
      this.launch(camp.id)
      launched++
    }
    return launched
  }

  getStats(campaignId: string): CampaignRecord {
    const camp = this.repo.findById(campaignId)
    if (!camp) throw new Error('Campaign not found')
    return camp
  }

  getAbTestStats(campaignId: string): AbTestStats {
    const camp = this.getStats(campaignId)
    const calcVariant = (v: 'A' | 'B'): VariantStats => {
      const row = this.db.get<{ total: number; sent: number; delivered: number }>(
        `SELECT COUNT(*) as total,
                SUM(CASE WHEN status IN ('sent','delivered') THEN 1 ELSE 0 END) as sent,
                SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) as delivered
         FROM sms_messages
         WHERE campaign_id = ? AND variant = ?`,
        [campaignId, v]
      )
      const total = row?.total ?? 0
      const sent = row?.sent ?? 0
      const delivered = row?.delivered ?? 0

      const repliesRow = this.db.get<{ cnt: number }>(
        `SELECT COUNT(DISTINCT cm.phone) as cnt
         FROM customer_messages cm
         JOIN sms_messages sm ON cm.phone = sm.phone_to AND sm.campaign_id = ? AND sm.variant = ?
         WHERE cm.direction = 'inbound' AND cm.created_at >= sm.created_at`,
        [campaignId, v]
      )
      const replies = repliesRow?.cnt ?? 0

      return {
        total,
        sent,
        delivered,
        replies,
        deliveryRate: total > 0 ? Math.round((delivered / total) * 100) : 0,
        responseRate: total > 0 ? Math.round((replies / total) * 100) : 0,
      }
    }

    const variantA = calcVariant('A')
    const variantB = calcVariant('B')

    let winningVariant: 'A' | 'B' | 'Tie' = 'Tie'
    if (variantA.responseRate > variantB.responseRate) winningVariant = 'A'
    else if (variantB.responseRate > variantA.responseRate) winningVariant = 'B'
    else if (variantA.deliveryRate > variantB.deliveryRate) winningVariant = 'A'
    else if (variantB.deliveryRate > variantA.deliveryRate) winningVariant = 'B'

    return {
      campaignId,
      hasVariantB: Boolean(camp.variant_b_template_id),
      variantA,
      variantB,
      winningVariant,
    }
  }
}
