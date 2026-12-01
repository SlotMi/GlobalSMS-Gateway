import { DatabaseWrapper } from '../db/database'

export interface OverviewKPIs {
  totalCustomers: number
  activeSubscriptions: number
  mrr: number
  pipelineValue: number
  totalCampaigns: number
  smsSent: number
  smsDelivered: number
  smsFailed: number
  optOutCount: number
}

export interface GatewayStat {
  method: string
  total: number
  delivered: number
  failed: number
}

export interface TimeSeriesPoint {
  date: string
  sent: number
  delivered: number
  failed: number
}

export interface GatewayPerformance {
  gatewayId: string
  name: string
  method: string
  total: number
  delivered: number
  failed: number
  deliveryRate: number
  estimatedCost: number
}

export interface CostSummary {
  totalBillableSms: number
  estimatedCost: number
  baselineApiCost: number
  totalSaved: number
}

export interface CountryCostStat {
  countryCode: string
  total: number
  delivered: number
  estimatedCost: number
}

export class AnalyticsService {
  constructor(private db: DatabaseWrapper) {}

  getOverview(accountId: string): OverviewKPIs {
    const totalCustomers =
      this.db.get<{ c: number }>('SELECT COUNT(*) as c FROM customers WHERE account_id = ? AND deleted_at IS NULL', [accountId])?.c ?? 0

    const activeSubscriptions =
      this.db.get<{ c: number }>("SELECT COUNT(*) as c FROM subscriptions WHERE account_id = ? AND status = 'active'", [accountId])?.c ?? 0

    const mrr =
      this.db.get<{ mrr: number }>(
        `SELECT COALESCE(SUM(
          CASE p.billing_cycle
            WHEN 'daily' THEN p.price * 30
            WHEN 'weekly' THEN p.price * 4
            WHEN 'annual' THEN p.price / 12.0
            ELSE p.price
          END
        ), 0) as mrr
         FROM subscriptions s
         JOIN subscription_plans p ON s.plan_id = p.id
         WHERE s.account_id = ? AND s.status = 'active'`,
        [accountId]
      )?.mrr ?? 0

    const pipelineValue =
      this.db.get<{ v: number }>(
        'SELECT COALESCE(SUM(deal_value), 0) as v FROM customers WHERE account_id = ? AND deleted_at IS NULL',
        [accountId]
      )?.v ?? 0

    const totalCampaigns =
      this.db.get<{ c: number }>('SELECT COUNT(*) as c FROM campaigns WHERE account_id = ?', [accountId])?.c ?? 0

    const smsSent =
      this.db.get<{ c: number }>(
        "SELECT COUNT(*) as c FROM sms_messages WHERE account_id = ? AND status IN ('sent', 'delivered')",
        [accountId]
      )?.c ?? 0

    const smsDelivered =
      this.db.get<{ c: number }>(
        "SELECT COUNT(*) as c FROM sms_messages WHERE account_id = ? AND status = 'delivered'",
        [accountId]
      )?.c ?? 0

    const smsFailed =
      this.db.get<{ c: number }>(
        "SELECT COUNT(*) as c FROM sms_messages WHERE account_id = ? AND status = 'permanently_failed'",
        [accountId]
      )?.c ?? 0

    const optOutCount =
      this.db.get<{ c: number }>('SELECT COUNT(*) as c FROM opt_out_list WHERE account_id = ?', [accountId])?.c ?? 0

    return {
      totalCustomers,
      activeSubscriptions,
      mrr: Math.round(mrr * 100) / 100,
      pipelineValue,
      totalCampaigns,
      smsSent,
      smsDelivered,
      smsFailed,
      optOutCount,
    }
  }

  getGatewayStats(accountId: string): GatewayStat[] {
    return this.db.all<GatewayStat>(
      `SELECT COALESCE(method, 'unknown') as method,
              COUNT(*) as total,
              SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) as delivered,
              SUM(CASE WHEN status = 'permanently_failed' THEN 1 ELSE 0 END) as failed
       FROM sms_messages
       WHERE account_id = ?
       GROUP BY method`,
      [accountId]
    )
  }

  getTimeSeries(accountId: string, days = 14): TimeSeriesPoint[] {
    return this.db.all<TimeSeriesPoint>(
      `SELECT substr(created_at, 1, 10) as date,
              SUM(CASE WHEN status IN ('sent', 'delivered') THEN 1 ELSE 0 END) as sent,
              SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) as delivered,
              SUM(CASE WHEN status = 'permanently_failed' THEN 1 ELSE 0 END) as failed
       FROM sms_messages
       WHERE account_id = ? AND created_at >= datetime('now', '-' || ? || ' days')
       GROUP BY substr(created_at, 1, 10)
       ORDER BY date ASC`,
      [accountId, days]
    )
  }

  getGatewayPerformance(accountId: string): GatewayPerformance[] {
    const gateways = this.db.all<{ id: string; name: string; type: string; config_json: string }>(
      'SELECT id, name, type, config_json FROM sms_gateways WHERE account_id = ?',
      [accountId]
    )
    const gwMap = new Map(gateways.map((g) => [g.id, g]))

    const rows = this.db.all<{
      provider_or_sim: string | null
      method: string | null
      total: number
      delivered: number
      failed: number
      sent_or_delivered: number
    }>(
      `SELECT provider_or_sim,
              COALESCE(method, 'unknown') as method,
              COUNT(*) as total,
              SUM(CASE WHEN status = 'delivered' THEN 1 ELSE 0 END) as delivered,
              SUM(CASE WHEN status = 'permanently_failed' THEN 1 ELSE 0 END) as failed,
              SUM(CASE WHEN status IN ('sent', 'delivered') THEN 1 ELSE 0 END) as sent_or_delivered
       FROM sms_messages
       WHERE account_id = ?
       GROUP BY provider_or_sim, method`,
      [accountId]
    )

    return rows.map((r) => {
      const gw = r.provider_or_sim ? gwMap.get(r.provider_or_sim) : undefined
      let costPerSms = 0
      if (gw) {
        try {
          const cfg = JSON.parse(gw.config_json || '{}') as { costPerSms?: number }
          costPerSms = Number(cfg.costPerSms ?? 0)
        } catch {
          costPerSms = 0
        }
      }
      const deliveryRate = r.total > 0 ? Math.round((r.delivered / r.total) * 100) : 0
      return {
        gatewayId: r.provider_or_sim ?? 'unknown',
        name: gw?.name ?? r.provider_or_sim ?? r.method ?? 'Unknown',
        method: r.method ?? 'unknown',
        total: r.total,
        delivered: r.delivered,
        failed: r.failed,
        deliveryRate,
        estimatedCost: Math.round(r.sent_or_delivered * costPerSms * 10000) / 10000,
      }
    })
  }

  getCostSummary(accountId: string, baselineApiCost = 0.01): CostSummary {
    const perf = this.getGatewayPerformance(accountId)
    let totalBillableSms = 0
    let estimatedCost = 0
    for (const p of perf) {
      const billable = p.total - p.failed
      totalBillableSms += Math.max(0, billable)
      estimatedCost += p.estimatedCost
    }
    const baseline = Math.round(totalBillableSms * baselineApiCost * 10000) / 10000
    const actual = Math.round(estimatedCost * 10000) / 10000
    const totalSaved = Math.max(0, Math.round((baseline - actual) * 10000) / 10000)
    return {
      totalBillableSms,
      estimatedCost: actual,
      baselineApiCost: baseline,
      totalSaved,
    }
  }

  getCostByCountry(accountId: string): CountryCostStat[] {
    const gateways = this.db.all<{ id: string; config_json: string }>(
      'SELECT id, config_json FROM sms_gateways WHERE account_id = ?',
      [accountId]
    )
    const gwCostMap = new Map<string, number>()
    for (const g of gateways) {
      try {
        const cfg = JSON.parse(g.config_json || '{}') as { costPerSms?: number }
        gwCostMap.set(g.id, Number(cfg.costPerSms ?? 0))
      } catch {
        gwCostMap.set(g.id, 0)
      }
    }

    const rows = this.db.all<{
      country_code: string | null
      provider_or_sim: string | null
      status: string
    }>(
      "SELECT COALESCE(country_code, 'UNKNOWN') as country_code, provider_or_sim, status FROM sms_messages WHERE account_id = ?",
      [accountId]
    )

    const map = new Map<string, CountryCostStat>()
    for (const r of rows) {
      const cc = r.country_code ?? 'UNKNOWN'
      const cur = map.get(cc) ?? { countryCode: cc, total: 0, delivered: 0, estimatedCost: 0 }
      cur.total++
      if (r.status === 'delivered') cur.delivered++
      if (r.status === 'sent' || r.status === 'delivered') {
        const unitCost = r.provider_or_sim ? gwCostMap.get(r.provider_or_sim) ?? 0 : 0
        cur.estimatedCost = Math.round((cur.estimatedCost + unitCost) * 10000) / 10000
      }
      map.set(cc, cur)
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total)
  }
}
