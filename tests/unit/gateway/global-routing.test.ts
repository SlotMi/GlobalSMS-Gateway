import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createDatabase, DatabaseWrapper } from '../../../core/db/database'
import { runMigrations } from '../../../core/db/migrations'
import { GatewaysRepo } from '../../../core/db/repositories/gateways.repo'
import { RoutingRepo } from '../../../core/db/repositories/routing.repo'
import { GatewayManager, GatewayDriver } from '../../../core/gateway/gateway-manager'
import { OptOutService } from '../../../core/gateway/opt-out.service'
import { AnalyticsService } from '../../../core/services/analytics.service'
import { QueueService } from '../../../core/services/queue.service'

describe('Global Hybrid Router: Country-Based Routing, SMPP & Cost Analytics', () => {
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

  it('routes +20 to Local Modem, +1 to Twilio, and * (other) to SMPP with failover', async () => {
    const gwRepo = new GatewaysRepo(db)
    const modem = gwRepo.create({ account_id: accountId, type: 'gsm_modem', name: 'Egypt Modem', com_port_or_host: 'COM3', priority: 1 })
    const twilio = gwRepo.create({ account_id: accountId, type: 'sms_api', name: 'Twilio US', priority: 2 })
    const smpp = gwRepo.create({ account_id: accountId, type: 'smpp', name: 'SMPP Global', com_port_or_host: 'smpp.example.com:2775', priority: 3 })

    const routingRepo = new RoutingRepo(db)
    routingRepo.create({ account_id: accountId, country_calling_code: '+20', gateway_id: modem.id, priority: 1, cost_per_sms: 0 })
    routingRepo.create({ account_id: accountId, country_calling_code: '+1', gateway_id: twilio.id, priority: 1, cost_per_sms: 0.0075 })
    routingRepo.create({ account_id: accountId, country_calling_code: '*', gateway_id: smpp.id, priority: 1, cost_per_sms: 0.004 })

    const modemDriver: GatewayDriver = { send: vi.fn(async () => ({ status: 'sent' as const, externalId: 'm-1' })), checkHealth: async () => true }
    const twilioDriver: GatewayDriver = { send: vi.fn(async () => ({ status: 'sent' as const, externalId: 't-1' })), checkHealth: async () => true }
    const smppDriver: GatewayDriver = { send: vi.fn(async () => ({ status: 'sent' as const, externalId: 's-1' })), checkHealth: async () => true }

    const mgr = new GatewayManager(db, {
      [modem.id]: modemDriver,
      [twilio.id]: twilioDriver,
      [smpp.id]: smppDriver,
    })

    const rEg = await mgr.send({ account_id: accountId, to: '+201001234567', body: 'Hi Egypt' })
    expect(rEg.status).toBe('sent')
    expect(rEg.gatewayId).toBe(modem.id)
    expect(rEg.countryCode).toBe('EG')

    const rUs = await mgr.send({ account_id: accountId, to: '+14155552671', body: 'Hi US' })
    expect(rUs.status).toBe('sent')
    expect(rUs.gatewayId).toBe(twilio.id)
    expect(rUs.countryCode).toBe('US')

    const rDe = await mgr.send({ account_id: accountId, to: '+4915123456789', body: 'Hi DE' })
    expect(rDe.status).toBe('sent')
    expect(rDe.gatewayId).toBe(smpp.id)
    expect(rDe.countryCode).toBe('DE')

    // Opt-out blocks globally even with routing rule
    new OptOutService(db).add(accountId, '+14155552671', 'STOP')
    const rBlocked = await mgr.send({ account_id: accountId, to: '+14155552671', body: 'Blocked' })
    expect(rBlocked.status).toBe('blocked_opt_out')
  })

  it('tracks country_code in QueueService and computes global cost by country', async () => {
    const gwRepo = new GatewaysRepo(db)
    const twilio = gwRepo.create({
      account_id: accountId,
      type: 'sms_api',
      name: 'Twilio US',
      config: { costPerSms: 0.0075 },
    })
    new RoutingRepo(db).create({
      account_id: accountId,
      country_calling_code: '+1',
      gateway_id: twilio.id,
      cost_per_sms: 0.0075,
    })

    const driver: GatewayDriver = {
      send: vi.fn(async () => ({ status: 'sent' as const, externalId: 't-99' })),
      checkHealth: async () => true,
    }
    const mgr = new GatewayManager(db, { [twilio.id]: driver })
    const queue = new QueueService(db, mgr)

    queue.enqueue({ account_id: accountId, phone_to: '+14155552671', content: 'US msg' })
    await queue.processBatch(10)

    const analytics = new AnalyticsService(db)
    const byCountry = analytics.getCostByCountry(accountId)
    expect(byCountry).toHaveLength(1)
    expect(byCountry[0].countryCode).toBe('US')
    expect(byCountry[0].estimatedCost).toBeCloseTo(0.0075, 4)
  })
})
