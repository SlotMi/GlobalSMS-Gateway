import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import {
  DeviceManager,
  DeviceTransport,
  parseCsqResponse,
  parseCopsResponse,
  AtLogEvent,
} from '../../../core/gateway/device-manager'
import { GatewayRecord } from '../../../core/db/repositories/gateways.repo'

function makeGateway(overrides: Partial<GatewayRecord> = {}): GatewayRecord {
  return {
    id: 'gw-diag-1',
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

describe('Hardware Diagnostics (AT+CSQ, AT+COPS?, AT Console)', () => {
  let dm: DeviceManager

  beforeEach(() => {
    dm = new DeviceManager()
  })

  afterEach(async () => {
    await dm.shutdown()
  })

  it('parses AT+CSQ signal strength and AT+COPS? carrier responses accurately', () => {
    expect(parseCsqResponse('+CSQ: 24,0')).toEqual({
      rssi: 24,
      dbm: -65,
      percent: 77,
      quality: 'Good',
    })
    expect(parseCsqResponse('+CSQ: 99,99')).toEqual({
      rssi: 99,
      dbm: null,
      percent: 0,
      quality: 'No Signal',
    })
    expect(parseCopsResponse('+COPS: 0,0,"Vodafone EG",7')).toBe('Vodafone EG')
    expect(parseCopsResponse('+COPS: 0')).toBe('Unknown')
  })

  it('executes manual AT commands, fetches diagnostics, and emits at_log events', async () => {
    const transport: DeviceTransport = {
      connect: vi.fn(async () => true),
      disconnect: vi.fn(async () => {}),
      ping: vi.fn(async () => true),
      sendSms: vi.fn(async () => ({ status: 'sent' as const })),
      pollInbound: vi.fn(async () => []),
      executeAt: vi.fn(async (cmd: string) => {
        if (cmd.startsWith('AT+CSQ')) return ['+CSQ: 20,0', 'OK']
        if (cmd.startsWith('AT+CIMI')) return ['602021234567890', 'OK']
        if (cmd.startsWith('AT+COPS')) return ['+COPS: 0,0,"Orange EG",7', 'OK']
        return ['OK']
      }),
    }

    const logs: AtLogEvent[] = []
    dm.on('at_log', (evt) => logs.push(evt))

    const gw = makeGateway()
    await dm.registerDevice(gw, transport)

    const diag = await dm.getDeviceDiagnostics(gw.id)
    expect(diag.signal?.rssi).toBe(20)
    expect(diag.signal?.percent).toBe(65)
    expect(diag.imsi).toBe('602021234567890')
    expect(diag.carrier).toBe('Orange EG')

    const manual = await dm.sendAtCommand(gw.id, 'AT+CGMI')
    expect(manual).toEqual(['OK'])
    expect(logs.some((l) => l.direction === 'TX' && l.data === 'AT+CGMI')).toBe(true)
    expect(logs.some((l) => l.direction === 'RX' && l.data === 'OK')).toBe(true)
  })
})
