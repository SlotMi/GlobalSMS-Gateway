import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createDatabase, DatabaseWrapper } from '../../../core/db/database'
import { runMigrations } from '../../../core/db/migrations'
import { GatewaysRepo } from '../../../core/db/repositories/gateways.repo'
import { OptOutService } from '../../../core/gateway/opt-out.service'
import { GatewayManager, GatewayDriver, SendResult } from '../../../core/gateway/gateway-manager'

describe('Task 7: Intelligence-Grade Multi-SIM Gateway Manager', () => {
  let db: DatabaseWrapper
  const accountId = 'acc-1'

  beforeEach(async () => {
    db = await createDatabase(':memory:')
    runMigrations(db)
    db.run('INSERT INTO accounts (id, name) VALUES (?, ?)', [accountId, 'Default'])
  })

  afterEach(() => {
    vi.useRealTimers()
    db.close()
  })

  it('OptOutService blocks opted-out numbers and detects STOP keywords', () => {
    const optOut = new OptOutService(db)
    expect(optOut.isOptedOut(accountId, '+201001112233')).toBe(false)
    expect(optOut.processInboundKeyword(accountId, '+201001112233', 'STOP')).toBe(true)
    expect(optOut.isOptedOut(accountId, '+201001112233')).toBe(true)
  })

  it('GatewayManager blocks send if recipient is opted out', async () => {
    const optOut = new OptOutService(db)
    optOut.add(accountId, '+201001112233', 'STOP')

    const mgr = new GatewayManager(db)
    const res = await mgr.send({
      account_id: accountId,
      to: '+201001112233',
      body: 'Promo',
    })
    expect(res.status).toBe('blocked_opt_out')
  })

  it('GatewayManager validates phone numbers globally with libphonenumber-js', async () => {
    const mgr = new GatewayManager(db)
    const res = await mgr.send({
      account_id: accountId,
      to: 'invalid-phone-xyz',
      body: 'Hello',
    })
    expect(res.status).toBe('invalid_phone')
  })

  it('GatewayManager routes by priority and fails over when first gateway fails', async () => {
    const repo = new GatewaysRepo(db)
    const gw1 = repo.create({ account_id: accountId, type: 'gsm_modem', name: 'Modem 1', com_port_or_host: 'COM3', priority: 1 })
    const gw2 = repo.create({ account_id: accountId, type: 'sms_api', name: 'Twilio', priority: 2 })

    const failingDriver: GatewayDriver = {
      send: vi.fn(async (): Promise<SendResult> => ({ status: 'failed', error: 'AT_ERROR' })),
      checkHealth: vi.fn(async () => true),
    }
    const workingDriver: GatewayDriver = {
      send: vi.fn(async (): Promise<SendResult> => ({ status: 'sent', externalId: 'ext-123' })),
      checkHealth: vi.fn(async () => true),
    }

    const mgr = new GatewayManager(db, {
      [gw1.id]: failingDriver,
      [gw2.id]: workingDriver,
    })

    const res = await mgr.send({
      account_id: accountId,
      to: '+201099887766',
      body: 'Hello!',
      idempotencyKey: 'key-1',
    })

    expect(res.status).toBe('sent')
    expect(res.gatewayId).toBe(gw2.id)
    expect(repo.findById(gw1.id)?.health_status).toBe('degraded')

    const res2 = await mgr.send({
      account_id: accountId,
      to: '+201099887766',
      body: 'Hello!',
      idempotencyKey: 'key-1',
    })
    expect(res2.status).toBe('duplicate_skipped')
    expect(workingDriver.send).toHaveBeenCalledTimes(1)
  })

  it('Load balances across equal-priority active SIMs and enforces per-SIM minIntervalMs rate limit', async () => {
    vi.useFakeTimers()
    const repo = new GatewaysRepo(db)
    const sim1 = repo.create({
      account_id: accountId,
      type: 'gsm_modem',
      name: 'SIM 1',
      com_port_or_host: 'COM3',
      priority: 1,
      rate_limit_per_min: 12,
      config: { minIntervalMs: 5000 },
    })
    const sim2 = repo.create({
      account_id: accountId,
      type: 'gsm_modem',
      name: 'SIM 2',
      com_port_or_host: 'COM4',
      priority: 1,
      rate_limit_per_min: 12,
      config: { minIntervalMs: 5000 },
    })

    const d1: GatewayDriver = { send: vi.fn(async () => ({ status: 'sent' as const })), checkHealth: async () => true }
    const d2: GatewayDriver = { send: vi.fn(async () => ({ status: 'sent' as const })), checkHealth: async () => true }

    const mgr = new GatewayManager(db, { [sim1.id]: d1, [sim2.id]: d2 })

    const r1 = await mgr.send({ account_id: accountId, to: '+201001112233', body: 'A' })
    const r2 = await mgr.send({ account_id: accountId, to: '+201001112244', body: 'B' })
    // Both SIMs used (load balanced)
    expect(new Set([r1.gatewayId, r2.gatewayId])).toEqual(new Set([sim1.id, sim2.id]))

    // Immediate 3rd send within 5000ms should be rate limited across both SIMs
    const r3 = await mgr.send({ account_id: accountId, to: '+201001112255', body: 'C' })
    expect(r3.status).toBe('rate_limited')

    // Advance 5001ms -> SIMs are available again
    vi.advanceTimersByTime(5001)
    const r4 = await mgr.send({ account_id: accountId, to: '+201001112255', body: 'C' })
    expect(r4.status).toBe('sent')
  })
})
