import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createDatabase, DatabaseWrapper } from '../../../core/db/database'
import { runMigrations } from '../../../core/db/migrations'
import { AnalyticsService } from '../../../core/services/analytics.service'
import { SubscriptionsService } from '../../../core/services/subscriptions.service'
import { CustomersService } from '../../../core/services/customers.service'
import { GatewaysRepo } from '../../../core/db/repositories/gateways.repo'

describe('Task 13: Advanced Analytics & Cost Management', () => {
  let db: DatabaseWrapper
  const accountId = 'acc-1'

  beforeEach(async () => {
    db = await createDatabase(':memory:')
    runMigrations(db)
    db.run('INSERT INTO accounts (id, name) VALUES (?, ?)', [accountId, 'Default'])
  })

  afterEach(() => {
    db.close()
  })

  it('computes overview KPIs, MRR, time series, gateway delivery rates, and cost savings', () => {
    const custSvc = new CustomersService(db)
    const c = custSvc.create({ account_id: accountId, phone: '+201001234567', first_name: 'Sam', deal_value: 500 })

    const subSvc = new SubscriptionsService(db)
    const plan = subSvc.createPlan({ account_id: accountId, name: 'Gold', price: 150, billing_cycle: 'monthly' })
    subSvc.subscribe({ account_id: accountId, customer_id: c.id, plan_id: plan.id })

    const gwRepo = new GatewaysRepo(db)
    const simGw = gwRepo.create({
      account_id: accountId,
      type: 'gsm_modem',
      name: 'Local SIM 1',
      com_port_or_host: 'COM3',
      config: { costPerSms: 0 },
    })
    const apiGw = gwRepo.create({
      account_id: accountId,
      type: 'sms_api',
      name: 'Twilio',
      config: { costPerSms: 0.01 },
    })

    db.run(
      `INSERT INTO sms_messages (id, account_id, phone_to, content, status, method, provider_or_sim)
       VALUES ('s1', ?, '+201001234567', 'hi', 'delivered', 'gsm_modem', ?)`,
      [accountId, simGw.id]
    )
    db.run(
      `INSERT INTO sms_messages (id, account_id, phone_to, content, status, method, provider_or_sim)
       VALUES ('s2', ?, '+201001234567', 'hi2', 'permanently_failed', 'gsm_modem', ?)`,
      [accountId, simGw.id]
    )
    db.run(
      `INSERT INTO sms_messages (id, account_id, phone_to, content, status, method, provider_or_sim)
       VALUES ('s3', ?, '+201001234567', 'hi3', 'delivered', 'sms_api', ?)`,
      [accountId, apiGw.id]
    )

    const analytics = new AnalyticsService(db)
    const kpis = analytics.getOverview(accountId)
    expect(kpis.totalCustomers).toBe(1)
    expect(kpis.activeSubscriptions).toBe(1)
    expect(kpis.mrr).toBe(150)
    expect(kpis.smsDelivered).toBe(2)
    expect(kpis.smsFailed).toBe(1)

    const series = analytics.getTimeSeries(accountId, 7)
    expect(series.length).toBeGreaterThanOrEqual(1)
    expect(series[series.length - 1].delivered).toBe(2)

    const perf = analytics.getGatewayPerformance(accountId)
    expect(perf).toHaveLength(2)

    const cost = analytics.getCostSummary(accountId, 0.01)
    // 1 SIM delivered ($0.00) + 1 API delivered ($0.01) = $0.01 actual vs $0.02 baseline -> $0.01 saved
    expect(cost.estimatedCost).toBeCloseTo(0.01, 4)
    expect(cost.totalSaved).toBeCloseTo(0.01, 4)
  })
})
