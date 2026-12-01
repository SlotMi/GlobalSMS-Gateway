import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createDatabase, DatabaseWrapper } from '../../../core/db/database'
import { runMigrations } from '../../../core/db/migrations'
import { GatewaysRepo } from '../../../core/db/repositories/gateways.repo'
import { GatewayDriver, GatewayManager } from '../../../core/gateway/gateway-manager'

describe('Gateway Usage Limits (Daily & Monthly)', () => {
  let db: DatabaseWrapper
  let repo: GatewaysRepo
  const accountId = 'acc-1'

  beforeEach(async () => {
    db = await createDatabase(':memory:')
    runMigrations(db)
    db.run('INSERT INTO accounts (id, name) VALUES (?, ?)', [accountId, 'Default'])
    repo = new GatewaysRepo(db)
  })

  afterEach(() => {
    db.close()
  })

  it('marks gateway as limit_reached when dailyLimit is hit and fails over to next gateway', async () => {
    const gw1 = repo.create({
      account_id: accountId,
      type: 'gsm_modem',
      name: 'SIM 1',
      com_port_or_host: 'COM3',
      config: { dailyLimit: 2, monthlyLimit: 100 },
      priority: 1,
      rate_limit_per_min: 60,
    })
    const gw2 = repo.create({
      account_id: accountId,
      type: 'sms_api',
      name: 'Twilio Fallback',
      com_port_or_host: 'api.twilio.com',
      config: { dailyLimit: 0, monthlyLimit: 0 },
      priority: 2,
      rate_limit_per_min: 60,
    })

    const sentVia: string[] = []
    const drivers: Record<string, GatewayDriver> = {
      [gw1.id]: {
        send: async () => {
          sentVia.push(gw1.id)
          return { status: 'sent', externalId: `m-${sentVia.length}` }
        },
        checkHealth: async () => true,
      },
      [gw2.id]: {
        send: async () => {
          sentVia.push(gw2.id)
          return { status: 'sent', externalId: `t-${sentVia.length}` }
        },
        checkHealth: async () => true,
      },
    }

    const mgr = new GatewayManager(db, drivers)

    const r1 = await mgr.send({ account_id: accountId, to: '+201001234567', body: 'Msg 1' })
    const r2 = await mgr.send({ account_id: accountId, to: '+201001234567', body: 'Msg 2' })
    expect(r1.gatewayId).toBe(gw1.id)
    expect(r2.gatewayId).toBe(gw1.id)
    // After 2nd message, gw1 should immediately be marked limit_reached
    expect(repo.findById(gw1.id)?.health_status).toBe('limit_reached')

    // 3rd message must fail over to gw2
    const r3 = await mgr.send({ account_id: accountId, to: '+201001234567', body: 'Msg 3' })
    expect(r3.status).toBe('sent')
    expect(r3.gatewayId).toBe(gw2.id)
    expect(sentVia).toEqual([gw1.id, gw1.id, gw2.id])
  })

  it('enforces monthlyLimit even when dailyLimit is higher or unset', async () => {
    const gw1 = repo.create({
      account_id: accountId,
      type: 'gsm_modem',
      name: 'SIM Monthly',
      config: { dailyLimit: 10, monthlyLimit: 1 },
      priority: 1,
      rate_limit_per_min: 60,
    })
    const gw2 = repo.create({
      account_id: accountId,
      type: 'smpp',
      name: 'SMPP Backup',
      config: {},
      priority: 2,
      rate_limit_per_min: 60,
    })

    const drivers: Record<string, GatewayDriver> = {
      [gw1.id]: { send: async () => ({ status: 'sent', externalId: '1' }), checkHealth: async () => true },
      [gw2.id]: { send: async () => ({ status: 'sent', externalId: '2' }), checkHealth: async () => true },
    }
    const mgr = new GatewayManager(db, drivers)

    const r1 = await mgr.send({ account_id: accountId, to: '+201001234567', body: 'First' })
    expect(r1.gatewayId).toBe(gw1.id)
    expect(repo.findById(gw1.id)?.health_status).toBe('limit_reached')

    const r2 = await mgr.send({ account_id: accountId, to: '+201001234567', body: 'Second' })
    expect(r2.gatewayId).toBe(gw2.id)
  })
})
