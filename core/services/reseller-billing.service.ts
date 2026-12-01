import { DatabaseWrapper } from '../db/database'
import { UsersRepo } from '../db/repositories/users.repo'

export interface ResellerClientRecord {
  id: string
  account_id: string
  email: string
  name: string
  resell_price_per_sms: number
  created_at: string
}

export interface ClientInvoice {
  clientId: string
  clientName: string
  clientEmail: string
  periodStart: string
  periodEnd: string
  totalSmsUsed: number
  resellPricePerSms: number
  totalOwed: number
  totalAdminCost: number
  profitMargin: number
  lineItems: Array<{ date: string; campaign: string; count: number; subtotal: number }>
}

export interface WhiteLabelSettings {
  appName: string
  logoDataUrl: string
  primaryColor: string
  supportEmail: string
}

export class ResellerBillingService {
  private usersRepo: UsersRepo

  constructor(private db: DatabaseWrapper) {
    this.usersRepo = new UsersRepo(db)
  }

  // ── Reseller Client Management ──────────────────────────────────────────────

  listClients(accountId: string): ResellerClientRecord[] {
    return this.db.all<ResellerClientRecord>(
      `SELECT u.id, u.account_id, u.email, u.name,
              COALESCE(CAST(ac.value AS REAL), 0) as resell_price_per_sms,
              u.created_at
       FROM users u
       LEFT JOIN app_config ac ON ac.key = 'reseller_price:' || u.id
       WHERE u.account_id = ? AND u.role = 'reseller_client'
       ORDER BY u.created_at DESC`,
      [accountId]
    )
  }

  setResellPrice(userId: string, pricePerSms: number): void {
    this.db.run(
      `INSERT INTO app_config (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [`reseller_price:${userId}`, String(Math.max(0, pricePerSms))]
    )
  }

  getResellPrice(userId: string): number {
    const row = this.db.get<{ value: string }>(
      'SELECT value FROM app_config WHERE key = ?',
      [`reseller_price:${userId}`]
    )
    return row ? Number(row.value) : 0
  }

  // ── Invoice Generation ───────────────────────────────────────────────────────

  generateInvoice(
    clientId: string,
    periodStart: string,
    periodEnd: string
  ): ClientInvoice {
    const user = this.usersRepo.findById(clientId)
    if (!user) throw new Error(`Client not found: ${clientId}`)

    const resellPrice = this.getResellPrice(clientId)

    // Get SMS sent by this client's account in the period
    const rows = this.db.all<{
      date: string
      campaign_id: string | null
      count: number
      admin_cost: number
    }>(
      `SELECT
         strftime('%Y-%m-%d', m.sent_at) as date,
         m.campaign_id,
         COUNT(*) as count,
         COALESCE(SUM(CAST(JSON_EXTRACT(g.config_json, '$.costPerSms') AS REAL)), 0) as admin_cost
       FROM sms_messages m
       LEFT JOIN sms_gateways g ON g.id = m.provider_or_sim
       WHERE m.account_id = ?
         AND m.status IN ('sent', 'delivered')
         AND m.sent_at >= ?
         AND m.sent_at <= ?
       GROUP BY date, m.campaign_id
       ORDER BY date ASC`,
      [user.account_id, periodStart, periodEnd]
    )

    // Look up campaign names for line items
    const campaignNames = new Map<string, string>()
    const campaignIds = [...new Set(rows.map((r) => r.campaign_id).filter(Boolean))] as string[]
    for (const cid of campaignIds) {
      const c = this.db.get<{ name: string }>(
        'SELECT name FROM campaigns WHERE id = ?',
        [cid]
      )
      if (c) campaignNames.set(cid, c.name)
    }

    let totalSms = 0
    let totalAdminCost = 0
    const lineItems: ClientInvoice['lineItems'] = []

    for (const r of rows) {
      const subtotal = Math.round(r.count * resellPrice * 10000) / 10000
      lineItems.push({
        date: r.date ?? '',
        campaign: r.campaign_id ? (campaignNames.get(r.campaign_id) ?? r.campaign_id) : 'Direct Send',
        count: r.count,
        subtotal,
      })
      totalSms += r.count
      totalAdminCost += r.admin_cost
    }

    const totalOwed = Math.round(totalSms * resellPrice * 10000) / 10000
    const profitMargin = Math.round((totalOwed - totalAdminCost) * 10000) / 10000

    return {
      clientId,
      clientName: user.name,
      clientEmail: user.email,
      periodStart,
      periodEnd,
      totalSmsUsed: totalSms,
      resellPricePerSms: resellPrice,
      totalOwed,
      totalAdminCost: Math.round(totalAdminCost * 10000) / 10000,
      profitMargin,
      lineItems,
    }
  }

  // ── White-Label Settings ─────────────────────────────────────────────────────

  getWhiteLabel(): WhiteLabelSettings {
    const get = (key: string, def = '') => {
      const r = this.db.get<{ value: string }>('SELECT value FROM app_config WHERE key = ?', [`wl:${key}`])
      return r?.value ?? def
    }
    return {
      appName: get('appName', 'Sender CRM'),
      logoDataUrl: get('logoDataUrl', ''),
      primaryColor: get('primaryColor', '#6366f1'),
      supportEmail: get('supportEmail', ''),
    }
  }

  setWhiteLabel(patch: Partial<WhiteLabelSettings>): WhiteLabelSettings {
    for (const [key, val] of Object.entries(patch)) {
      if (val !== undefined) {
        this.db.run(
          `INSERT INTO app_config (key, value) VALUES (?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
          [`wl:${key}`, String(val)]
        )
      }
    }
    return this.getWhiteLabel()
  }
}
