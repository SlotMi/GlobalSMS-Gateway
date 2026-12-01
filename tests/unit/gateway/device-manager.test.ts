import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  DeviceManager,
  DeviceTransport,
  DeviceStatusEvent,
  InboundSmsEvent,
} from '../../../core/gateway/device-manager'
import { GatewayRecord } from '../../../core/db/repositories/gateways.repo'

function makeGateway(overrides: Partial<GatewayRecord> = {}): GatewayRecord {
  return {
    id: 'gw-1',
    account_id: 'acc-1',
    type: 'gsm_modem',
    name: 'Modem COM3',
    com_port_or_host: 'COM3',
    config_json: '{}',
    is_active: 1,
    health_status: 'healthy',
    priority: 1,
    rate_limit_per_min: 12,
    created_at: new Date().toISOString(),
    ...overrides,
  }
}

describe('DeviceManager (Mutex, Heartbeat, Auto-Reconnect, Inbound)', () => {
  let dm: DeviceManager

  beforeEach(() => {
    dm = new DeviceManager()
  })

  afterEach(async () => {
    await dm.shutdown()
  })

  it('enforces strict per-device mutex so concurrent sends never overlap', async () => {
    const order: string[] = []
    const transport: DeviceTransport = {
      connect: vi.fn(async () => true),
      disconnect: vi.fn(async () => {}),
      ping: vi.fn(async () => true),
      sendSms: vi.fn(async (to: string) => {
        order.push(`start:${to}`)
        await new Promise((r) => setTimeout(r, 30))
        order.push(`end:${to}`)
        return { status: 'sent' as const, externalId: `id-${to}` }
      }),
      pollInbound: vi.fn(async () => []),
    }

    const gw = makeGateway()
    await dm.registerDevice(gw, transport)

    const [r1, r2] = await Promise.all([
      dm.sendThroughDevice(gw.id, '+201001', 'Msg 1'),
      dm.sendThroughDevice(gw.id, '+201002', 'Msg 2'),
    ])

    expect(r1.status).toBe('sent')
    expect(r2.status).toBe('sent')
    // Must strictly finish Msg 1 before starting Msg 2
    expect(order).toEqual(['start:+201001', 'end:+201001', 'start:+201002', 'end:+201002'])
  })

  it('transitions status Connecting -> Online -> Sending -> Online and handles Offline -> Auto-Reconnect', async () => {
    let healthy = false
    const transport: DeviceTransport = {
      connect: vi.fn(async () => healthy),
      disconnect: vi.fn(async () => {}),
      ping: vi.fn(async () => healthy),
      sendSms: vi.fn(async () => ({ status: 'sent' as const, externalId: 'ok' })),
      pollInbound: vi.fn(async () => []),
    }

    const statuses: DeviceStatusEvent[] = []
    dm.on('status', (evt) => statuses.push(evt))

    const gw = makeGateway()
    await dm.registerDevice(gw, transport)
    expect(dm.getStatus(gw.id)).toBe('Offline')

    // Now hardware comes back online
    healthy = true
    await dm.runHealthCheckOnce()
    expect(dm.getStatus(gw.id)).toBe('Online')

    await dm.sendThroughDevice(gw.id, '+201001', 'Hello')
    expect(statuses.some((s) => s.status === 'Connecting')).toBe(true)
    expect(statuses.some((s) => s.status === 'Sending')).toBe(true)
    expect(dm.getStatus(gw.id)).toBe('Online')
  })

  it('polls inbound SMS from connected devices and emits inbound events', async () => {
    const transport: DeviceTransport = {
      connect: vi.fn(async () => true),
      disconnect: vi.fn(async () => {}),
      ping: vi.fn(async () => true),
      sendSms: vi.fn(async () => ({ status: 'sent' as const })),
      pollInbound: vi.fn(async () => [
        { from: '+201009998877', body: 'STOP', receivedAt: new Date().toISOString() },
      ]),
    }

    const inboundList: InboundSmsEvent[] = []
    dm.on('inbound', (evt) => inboundList.push(evt))

    const gw = makeGateway()
    await dm.registerDevice(gw, transport)
    await dm.pollAllInboundOnce()

    expect(inboundList).toHaveLength(1)
    expect(inboundList[0].from).toBe('+201009998877')
    expect(inboundList[0].body).toBe('STOP')
    expect(inboundList[0].gatewayId).toBe(gw.id)
  })
})
