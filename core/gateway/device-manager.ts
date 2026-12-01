import { EventEmitter } from 'events'
import axios from 'axios'
import { GatewayRecord } from '../db/repositories/gateways.repo'
import { SmsApiDriver, SmsApiConfig } from './api.gateway'
import { SmppClientTransport, SmppConfig } from './smpp.gateway'

export type DeviceStatus = 'Connecting' | 'Online' | 'Sending' | 'Offline' | 'Error'

export interface DeviceStatusEvent {
  gatewayId: string
  name: string
  type: GatewayRecord['type']
  status: DeviceStatus
  lastError?: string
  updatedAt: string
}

export interface InboundSmsMessage {
  from: string
  body: string
  receivedAt: string
}

export interface InboundSmsEvent extends InboundSmsMessage {
  gatewayId: string
  accountId: string
}

export interface TransportSendResult {
  status: 'sent' | 'failed' | 'rate_limited'
  externalId?: string
  error?: string
}

export interface SignalInfo {
  rssi: number
  dbm: number | null
  percent: number
  quality: 'Excellent' | 'Good' | 'Fair' | 'Poor' | 'No Signal'
}

export interface DeviceDiagnostics {
  gatewayId: string
  signal?: SignalInfo
  imsi?: string
  carrier?: string
  checkedAt: string
}

export interface AtLogEvent {
  gatewayId: string
  port: string
  direction: 'TX' | 'RX'
  data: string
  timestamp: string
}

export interface DiscoveredModem {
  port: string
  manufacturer?: string
  baudRate: number
  carrier?: string
  signalPercent?: number
}

export function parseCsqResponse(line: string): SignalInfo {
  const match = line.match(/\+CSQ:\s*(\d+)/)
  const rssi = match ? Number(match[1]) : 99
  if (rssi === 99 || rssi < 0 || rssi > 31) {
    return { rssi: 99, dbm: null, percent: 0, quality: 'No Signal' }
  }
  const dbm = -113 + rssi * 2
  const percent = Math.min(100, Math.max(0, Math.round((rssi / 31) * 100)))
  const quality: SignalInfo['quality'] =
    percent >= 80 ? 'Excellent' : percent >= 60 ? 'Good' : percent >= 35 ? 'Fair' : 'Poor'
  return { rssi, dbm, percent, quality }
}

export function parseCopsResponse(line: string): string {
  const match = line.match(/\+COPS:\s*\d+,\d+,"([^"]+)"/)
  return match?.[1]?.trim() || 'Unknown'
}

export interface DeviceTransport {
  connect(): Promise<boolean>
  disconnect(): Promise<void>
  ping(): Promise<boolean>
  sendSms(to: string, body: string): Promise<TransportSendResult>
  pollInbound(): Promise<InboundSmsMessage[]>
  executeAt?(command: string): Promise<string[]>
}

interface ManagedDevice {
  record: GatewayRecord
  transport: DeviceTransport
  status: DeviceStatus
  lastError?: string
  updatedAt: string
  mutex: Promise<unknown>
}

export class SerialModemTransport implements DeviceTransport {
  private port: any = null
  private parser: any = null
  private onAtLog?: (direction: 'TX' | 'RX', data: string) => void

  constructor(
    private comPort: string,
    private baudRate = 115200,
    onAtLog?: (direction: 'TX' | 'RX', data: string) => void
  ) {
    this.onAtLog = onAtLog
  }

  private writePort(data: string): void {
    this.onAtLog?.('TX', data.replace(/\r/g, '').replace(/\x1A/g, '<CTRL-Z>'))
    this.port?.write(data)
  }

  async connect(): Promise<boolean> {
    if (this.port?.isOpen) return true
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { SerialPort } = require('serialport')
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { ReadlineParser } = require('@serialport/parser-readline')

      return await new Promise<boolean>((resolve) => {
        const port = new SerialPort({ path: this.comPort, baudRate: this.baudRate, autoOpen: false })
        const parser = port.pipe(new ReadlineParser({ delimiter: '\r\n' }))

        port.open((err: Error | null) => {
          if (err) {
            resolve(false)
            return
          }
          this.port = port
          this.parser = parser
          port.write('AT+CMGF=1\r')
          resolve(true)
        })

        port.on('error', () => {
          this.port = null
          this.parser = null
        })
        port.on('close', () => {
          this.port = null
          this.parser = null
        })
      })
    } catch {
      return false
    }
  }

  async disconnect(): Promise<void> {
    if (this.port?.isOpen) {
      await new Promise<void>((resolve) => this.port.close(() => resolve()))
    }
    this.port = null
    this.parser = null
  }

  async ping(): Promise<boolean> {
    if (!this.port?.isOpen) {
      return await this.connect()
    }
    return await new Promise<boolean>((resolve) => {
      let done = false
      const timer = setTimeout(() => {
        if (!done) {
          done = true
          this.parser?.off('data', onData)
          resolve(false)
        }
      }, 3000)

      const onData = (line: string) => {
        if (line.trim() === 'OK' && !done) {
          done = true
          clearTimeout(timer)
          this.parser?.off('data', onData)
          resolve(true)
        }
      }
      this.parser.on('data', onData)
      this.port.write('AT\r')
    })
  }

  async sendSms(to: string, body: string): Promise<TransportSendResult> {
    const ok = await this.connect()
    if (!ok || !this.port?.isOpen) {
      return { status: 'failed', error: `Modem ${this.comPort} is offline` }
    }

    return await new Promise<TransportSendResult>((resolve) => {
      let settled = false
      let stage: 'init' | 'cmgs_prompt' | 'sending' = 'init'
      let externalId: string | undefined

      const finish = (res: TransportSendResult) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        this.parser?.off('data', onData)
        resolve(res)
      }

      const timer = setTimeout(() => finish({ status: 'failed', error: 'AT_TIMEOUT' }), 15000)

      const onData = (line: string) => {
        const trimmed = line.trim()
        if (!trimmed) return
        if (trimmed.includes('ERROR')) {
          finish({ status: 'failed', error: trimmed })
          return
        }
        if (stage === 'init' && trimmed === 'OK') {
          stage = 'cmgs_prompt'
          this.port.write(`AT+CMGS="${to}"\r`)
          setTimeout(() => {
            if (!settled && stage === 'cmgs_prompt') {
              stage = 'sending'
              this.port.write(`${body}\x1A`)
            }
          }, 300)
          return
        }
        if (trimmed.startsWith('+CMGS:')) {
          externalId = trimmed.replace('+CMGS:', '').trim()
        }
        if (stage === 'sending' && trimmed === 'OK') {
          finish({ status: 'sent', externalId })
        }
      }

      this.parser.on('data', onData)
      this.port.write('AT+CMGF=1\r')
    })
  }

  async pollInbound(): Promise<InboundSmsMessage[]> {
    if (!this.port?.isOpen) return []

    return await new Promise<InboundSmsMessage[]>((resolve) => {
      const messages: InboundSmsMessage[] = []
      const indicesToDelete: string[] = []
      let currentHeader: { index: string; from: string; receivedAt: string } | null = null
      let settled = false

      const finish = () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        this.parser?.off('data', onData)
        for (const idx of indicesToDelete) {
          this.port?.write(`AT+CMGD=${idx}\r`)
        }
        resolve(messages)
      }

      const timer = setTimeout(finish, 3000)

      const onData = (line: string) => {
        const trimmed = line.trim()
        if (trimmed.startsWith('+CMGL:')) {
          // Format: +CMGL: <index>,"REC UNREAD","+201001234567","","26/11/30,21:00:00+08"
          const match = trimmed.match(/^\+CMGL:\s*(\d+),"[^"]*","([^"]*)"(?:,"[^"]*","([^"]*)")?/)
          if (match) {
            currentHeader = {
              index: match[1],
              from: match[2],
              receivedAt: match[3] || new Date().toISOString(),
            }
            indicesToDelete.push(match[1])
          }
          return
        }
        if (trimmed === 'OK' || trimmed.includes('ERROR')) {
          finish()
          return
        }
        if (currentHeader && trimmed) {
          messages.push({
            from: currentHeader.from,
            body: trimmed,
            receivedAt: currentHeader.receivedAt,
          })
          currentHeader = null
        }
      }

      this.parser.on('data', onData)
      this.writePort('AT+CMGL="ALL"\r')
    })
  }

  async executeAt(command: string): Promise<string[]> {
    const ok = await this.connect()
    if (!ok || !this.port?.isOpen) {
      return ['ERROR: Modem offline']
    }
    return await new Promise<string[]>((resolve) => {
      const lines: string[] = []
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        this.parser?.off('data', onData)
        resolve(lines)
      }
      const timer = setTimeout(finish, 4000)
      const onData = (line: string) => {
        const trimmed = line.trim()
        if (!trimmed) return
        this.onAtLog?.('RX', trimmed)
        lines.push(trimmed)
        if (trimmed === 'OK' || trimmed.includes('ERROR')) {
          finish()
        }
      }
      this.parser.on('data', onData)
      this.writePort(`${command.trim()}\r`)
    })
  }
}

export class AndroidDeviceTransport implements DeviceTransport {
  constructor(private deviceId: string, private apkEndpointUrl?: string) {}

  async connect(): Promise<boolean> {
    return this.ping()
  }

  async disconnect(): Promise<void> {}

  async ping(): Promise<boolean> {
    try {
      if (this.apkEndpointUrl) {
        const res = await axios.get(`${this.apkEndpointUrl.replace(/\/$/, '')}/health`, { timeout: 3000 })
        return res.status === 200
      }
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const Adb = require('@devicefarmer/adbkit')
      const client = Adb.createClient()
      const devices: { id: string; type: string }[] = await client.listDevices()
      return devices.some((d) => d.id === this.deviceId && d.type !== 'offline')
    } catch {
      return false
    }
  }

  async sendSms(to: string, body: string): Promise<TransportSendResult> {
    try {
      if (this.apkEndpointUrl) {
        const res = await axios.post(
          `${this.apkEndpointUrl.replace(/\/$/, '')}/send`,
          { to, message: body },
          { timeout: 10000 }
        )
        return { status: 'sent', externalId: String(res.data?.id ?? `apk-${Date.now()}`) }
      }
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const Adb = require('@devicefarmer/adbkit')
      const client = Adb.createClient()
      const device = client.getDevice(this.deviceId)
      const safeBody = body.replace(/"/g, '\\"')
      await device.shell(
        `service call isms 7 i32 0 s16 "com.android.mms.service" s16 "${to}" s16 "null" s16 "${safeBody}" s16 "null" s16 "null"`
      )
      return { status: 'sent', externalId: `adb-${Date.now()}` }
    } catch (err) {
      return { status: 'failed', error: err instanceof Error ? err.message : String(err) }
    }
  }

  async pollInbound(): Promise<InboundSmsMessage[]> {
    if (!this.apkEndpointUrl) return []
    try {
      const res = await axios.get(`${this.apkEndpointUrl.replace(/\/$/, '')}/inbound`, { timeout: 3000 })
      const list = Array.isArray(res.data) ? res.data : []
      return list.map((m: { from: string; message?: string; body?: string; receivedAt?: string }) => ({
        from: String(m.from),
        body: String(m.message ?? m.body ?? ''),
        receivedAt: m.receivedAt ?? new Date().toISOString(),
      }))
    } catch {
      return []
    }
  }
}

export class ApiDeviceTransport implements DeviceTransport {
  private driver: SmsApiDriver

  constructor(config: SmsApiConfig) {
    this.driver = new SmsApiDriver(config)
  }

  async connect(): Promise<boolean> {
    return true
  }
  async disconnect(): Promise<void> {}
  async ping(): Promise<boolean> {
    return true
  }
  async sendSms(to: string, body: string): Promise<TransportSendResult> {
    const res = await this.driver.send(to, body)
    if (res.status === 'sent') return { status: 'sent', externalId: res.externalId }
    if (res.status === 'rate_limited') return { status: 'rate_limited', error: res.error }
    return { status: 'failed', error: res.error }
  }
  async pollInbound(): Promise<InboundSmsMessage[]> {
    return []
  }
}

export class DeviceManager extends EventEmitter {
  private devices = new Map<string, ManagedDevice>()
  private healthTimer: NodeJS.Timeout | null = null
  private inboundTimer: NodeJS.Timeout | null = null

  async registerDevice(record: GatewayRecord, customTransport?: DeviceTransport): Promise<void> {
    const transport = customTransport ?? this.createTransport(record)
    const managed: ManagedDevice = {
      record,
      transport,
      status: 'Connecting',
      updatedAt: new Date().toISOString(),
      mutex: Promise.resolve(),
    }
    this.devices.set(record.id, managed)
    this.emitStatus(managed)

    const ok = await this.runExclusive(record.id, () => transport.connect())
    managed.status = ok ? 'Online' : 'Offline'
    managed.lastError = ok ? undefined : 'Failed initial connection'
    managed.updatedAt = new Date().toISOString()
    this.emitStatus(managed)
  }

  async unregisterDevice(gatewayId: string): Promise<void> {
    const dev = this.devices.get(gatewayId)
    if (!dev) return
    await this.runExclusive(gatewayId, () => dev.transport.disconnect())
    this.devices.delete(gatewayId)
  }

  getStatus(gatewayId: string): DeviceStatus {
    return this.devices.get(gatewayId)?.status ?? 'Offline'
  }

  getAllStatuses(): DeviceStatusEvent[] {
    return Array.from(this.devices.values()).map((d) => ({
      gatewayId: d.record.id,
      name: d.record.name,
      type: d.record.type,
      status: d.status,
      lastError: d.lastError,
      updatedAt: d.updatedAt,
    }))
  }

  async sendThroughDevice(gatewayId: string, to: string, body: string): Promise<TransportSendResult> {
    const dev = this.devices.get(gatewayId)
    if (!dev) {
      return { status: 'failed', error: `Device ${gatewayId} not registered` }
    }

    return this.runExclusive(gatewayId, async () => {
      dev.status = 'Sending'
      dev.updatedAt = new Date().toISOString()
      this.emitStatus(dev)

      const res = await dev.transport.sendSms(to, body)

      if (res.status === 'sent') {
        dev.status = 'Online'
        dev.lastError = undefined
      } else if (res.error?.includes('DISCONNECTED') || res.error?.includes('offline')) {
        dev.status = 'Offline'
        dev.lastError = res.error
      } else {
        dev.status = 'Error'
        dev.lastError = res.error
      }
      dev.updatedAt = new Date().toISOString()
      this.emitStatus(dev)
      return res
    })
  }

  async reconnectDevice(gatewayId: string): Promise<boolean> {
    const dev = this.devices.get(gatewayId)
    if (!dev) return false
    return this.runExclusive(gatewayId, async () => {
      dev.status = 'Connecting'
      dev.updatedAt = new Date().toISOString()
      this.emitStatus(dev)

      const ok = await dev.transport.connect()
      dev.status = ok ? 'Online' : 'Offline'
      dev.lastError = ok ? undefined : 'Reconnect failed'
      dev.updatedAt = new Date().toISOString()
      this.emitStatus(dev)
      return ok
    })
  }

  async runHealthCheckOnce(): Promise<void> {
    for (const dev of this.devices.values()) {
      if (dev.status === 'Sending') continue
      await this.runExclusive(dev.record.id, async () => {
        const ok = await dev.transport.ping()
        const nextStatus: DeviceStatus = ok ? 'Online' : 'Offline'
        if (dev.status !== nextStatus) {
          dev.status = nextStatus
          dev.lastError = ok ? undefined : 'Heartbeat failed'
          dev.updatedAt = new Date().toISOString()
          this.emitStatus(dev)
        }
      })
    }
  }

  async pollAllInboundOnce(): Promise<void> {
    for (const dev of this.devices.values()) {
      if (dev.status !== 'Online') continue
      const msgs = await this.runExclusive(dev.record.id, () => dev.transport.pollInbound())
      for (const msg of msgs) {
        const evt: InboundSmsEvent = {
          ...msg,
          gatewayId: dev.record.id,
          accountId: dev.record.account_id,
        }
        this.emit('inbound', evt)
      }
    }
  }

  startMonitors(healthIntervalMs = 30_000, inboundIntervalMs = 15_000): void {
    this.stopMonitors()
    this.healthTimer = setInterval(() => {
      void this.runHealthCheckOnce()
    }, healthIntervalMs)
    this.inboundTimer = setInterval(() => {
      void this.pollAllInboundOnce()
    }, inboundIntervalMs)
  }

  stopMonitors(): void {
    if (this.healthTimer) {
      clearInterval(this.healthTimer)
      this.healthTimer = null
    }
    if (this.inboundTimer) {
      clearInterval(this.inboundTimer)
      this.inboundTimer = null
    }
  }

  async shutdown(): Promise<void> {
    this.stopMonitors()
    for (const id of Array.from(this.devices.keys())) {
      await this.unregisterDevice(id)
    }
  }

  async sendAtCommand(gatewayId: string, command: string): Promise<string[]> {
    const dev = this.devices.get(gatewayId)
    if (!dev) return ['ERROR: Device not registered']
    if (!dev.transport.executeAt) return ['ERROR: AT commands not supported on this gateway type']

    return this.runExclusive(gatewayId, async () => {
      const cleanCmd = command.trim()
      this.emit('at_log', {
        gatewayId,
        port: dev.record.com_port_or_host,
        direction: 'TX',
        data: cleanCmd,
        timestamp: new Date().toISOString(),
      } satisfies AtLogEvent)

      const lines = await dev.transport.executeAt!(cleanCmd)
      for (const line of lines) {
        this.emit('at_log', {
          gatewayId,
          port: dev.record.com_port_or_host,
          direction: 'RX',
          data: line,
          timestamp: new Date().toISOString(),
        } satisfies AtLogEvent)
      }
      return lines
    })
  }

  async getDeviceDiagnostics(gatewayId: string): Promise<DeviceDiagnostics> {
    const dev = this.devices.get(gatewayId)
    const checkedAt = new Date().toISOString()
    if (!dev || !dev.transport.executeAt) {
      return { gatewayId, checkedAt }
    }

    const csqLines = await this.sendAtCommand(gatewayId, 'AT+CSQ')
    const csqLine = csqLines.find((l) => l.startsWith('+CSQ:'))
    const signal = csqLine ? parseCsqResponse(csqLine) : undefined

    const cimiLines = await this.sendAtCommand(gatewayId, 'AT+CIMI')
    const imsi = cimiLines.find((l) => /^\d{10,16}$/.test(l))

    const copsLines = await this.sendAtCommand(gatewayId, 'AT+COPS?')
    const copsLine = copsLines.find((l) => l.startsWith('+COPS:'))
    const carrier = copsLine ? parseCopsResponse(copsLine) : undefined

    return { gatewayId, signal, imsi, carrier, checkedAt }
  }

  static async autoDiscoverModems(): Promise<DiscoveredModem[]> {
    const discovered: DiscoveredModem[] = []
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { SerialPort } = require('serialport')
      const ports: { path: string; manufacturer?: string }[] = await SerialPort.list()
      const baudRates = [115200, 9600, 57600, 38400]

      for (const p of ports) {
        for (const baud of baudRates) {
          const transport = new SerialModemTransport(p.path, baud)
          const connected = await transport.connect()
          if (!connected) continue
          const pingOk = await transport.ping()
          if (pingOk) {
            const csqLines = await transport.executeAt('AT+CSQ')
            const copsLines = await transport.executeAt('AT+COPS?')
            const csqLine = csqLines.find((l) => l.startsWith('+CSQ:'))
            const copsLine = copsLines.find((l) => l.startsWith('+COPS:'))
            await transport.disconnect()

            discovered.push({
              port: p.path,
              manufacturer: p.manufacturer,
              baudRate: baud,
              signalPercent: csqLine ? parseCsqResponse(csqLine).percent : undefined,
              carrier: copsLine ? parseCopsResponse(copsLine) : undefined,
            })
            break
          }
          await transport.disconnect()
        }
      }
    } catch {
      // SerialPort unavailable
    }
    return discovered
  }

  private runExclusive<T>(gatewayId: string, fn: () => Promise<T>): Promise<T> {
    const dev = this.devices.get(gatewayId)
    if (!dev) return fn()
    const next = dev.mutex.then(fn, fn)
    dev.mutex = next.catch(() => {})
    return next
  }

  private emitStatus(dev: ManagedDevice): void {
    const evt: DeviceStatusEvent = {
      gatewayId: dev.record.id,
      name: dev.record.name,
      type: dev.record.type,
      status: dev.status,
      lastError: dev.lastError,
      updatedAt: dev.updatedAt,
    }
    this.emit('status', evt)
  }

  private createTransport(record: GatewayRecord): DeviceTransport {
    const cfg = JSON.parse(record.config_json || '{}') as Record<string, unknown>
    if (record.type === 'gsm_modem') {
      return new SerialModemTransport(record.com_port_or_host, Number(cfg.baudRate ?? 115200), (direction, data) => {
        this.emit('at_log', {
          gatewayId: record.id,
          port: record.com_port_or_host,
          direction,
          data,
          timestamp: new Date().toISOString(),
        } satisfies AtLogEvent)
      })
    }
    if (record.type === 'android_adb') {
      return new AndroidDeviceTransport(record.com_port_or_host, cfg.apkEndpointUrl as string | undefined)
    }
    if (record.type === 'smpp') {
      return new SmppClientTransport(cfg as unknown as SmppConfig)
    }
    return new ApiDeviceTransport(cfg as unknown as SmsApiConfig)
  }
}
