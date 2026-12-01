import { LRUCache } from 'lru-cache'
import { CountryCode } from 'libphonenumber-js'
import { DatabaseWrapper } from '../db/database'
import { GatewayRecord, GatewaysRepo } from '../db/repositories/gateways.repo'
import { RoutingRepo } from '../db/repositories/routing.repo'
import { OptOutService } from './opt-out.service'
import { GsmModemDriver } from './gsm-modem.gateway'
import { AndroidAdbDriver } from './android.gateway'
import { SmsApiDriver, SmsApiConfig } from './api.gateway'
import { SmppClientTransport, SmppConfig } from './smpp.gateway'
import { DeviceManager } from './device-manager'
import { parseAndFormatPhone } from './phone.util'

export interface SendResult {
  status:
    | 'sent'
    | 'failed'
    | 'rate_limited'
    | 'blocked_opt_out'
    | 'invalid_phone'
    | 'duplicate_skipped'
    | 'no_gateway'
  externalId?: string
  gatewayId?: string
  method?: string
  normalizedTo?: string
  countryCode?: string
  callingCode?: string
  error?: string
}

export interface GatewayDriver {
  send(to: string, body: string): Promise<SendResult>
  checkHealth(): Promise<boolean>
}

export interface SendMessageRequest {
  account_id: string
  to: string
  body: string
  defaultCountry?: CountryCode
  preferredMethod?: 'hybrid' | 'gsm_modem' | 'android_adb' | 'sms_api' | 'smpp'
  idempotencyKey?: string
}

export class GatewayManager {
  private repo: GatewaysRepo
  private routingRepo: RoutingRepo
  private optOut: OptOutService
  private customDrivers: Record<string, GatewayDriver>
  private deviceManager?: DeviceManager
  private idempotencyCache = new LRUCache<string, boolean>({ max: 50_000, ttl: 24 * 60 * 60 * 1000 })
  private rateWindows = new Map<string, number[]>()
  private lastSendAt = new Map<string, number>()
  private rrCursorByPriority = new Map<number, number>()

  constructor(
    db: DatabaseWrapper,
    customDrivers: Record<string, GatewayDriver> = {},
    deviceManager?: DeviceManager
  ) {
    this.repo = new GatewaysRepo(db)
    this.routingRepo = new RoutingRepo(db)
    this.optOut = new OptOutService(db)
    this.customDrivers = customDrivers
    this.deviceManager = deviceManager
  }

  async send(req: SendMessageRequest): Promise<SendResult> {
    // 1. Global Phone Parsing & Country Calling Code Extraction
    const parsedPhone = parseAndFormatPhone(req.to, req.defaultCountry)
    if (!parsedPhone.valid || !parsedPhone.e164) {
      return { status: 'invalid_phone', error: parsedPhone.error ?? 'Invalid phone number' }
    }
    const targetPhone = parsedPhone.e164
    const countryCode = parsedPhone.country
    const callingCode = parsedPhone.callingCode

    // 2. Mandatory Global Opt-Out Pre-flight Gate
    if (this.optOut.isOptedOut(req.account_id, targetPhone) || this.optOut.isOptedOut(req.account_id, req.to)) {
      return { status: 'blocked_opt_out', normalizedTo: targetPhone, countryCode, callingCode }
    }

    // 3. Idempotency Check
    if (req.idempotencyKey && this.idempotencyCache.has(req.idempotencyKey)) {
      return { status: 'duplicate_skipped', normalizedTo: targetPhone, countryCode, callingCode }
    }

    // 4. Candidate Gateways: Smart Country-Based Routing first, then priority + load balanced fallback
    let gateways = this.repo.findActive(req.account_id)
    if (req.preferredMethod && req.preferredMethod !== 'hybrid') {
      const filtered = gateways.filter((g) => g.type === req.preferredMethod)
      if (filtered.length > 0) gateways = filtered
    }

    if (gateways.length === 0) {
      return { status: 'no_gateway', error: 'No active SMS gateways configured', normalizedTo: targetPhone, countryCode, callingCode }
    }

    const orderedCandidates = this.orderByCountryAndLoadBalance(req.account_id, callingCode, gateways)
    let anyRateLimited = false
    let allRateLimited = true
    let lastError = 'ALL_GATEWAYS_FAILED'

    for (const gw of orderedCandidates) {
      if (this.deviceManager && !this.customDrivers[gw.id]) {
        const devStatus = this.deviceManager.getStatus(gw.id)
        if (devStatus === 'Offline') {
          allRateLimited = false
          lastError = `Gateway ${gw.name} is Offline`
          continue
        }
      }

      const cfg = this.parseConfig(gw)
      const dailyLimit = Number(cfg.dailyLimit ?? 0)
      const monthlyLimit = Number(cfg.monthlyLimit ?? 0)
      if (dailyLimit > 0 || monthlyLimit > 0) {
        const usage = this.repo.getUsage(gw.id)
        if ((dailyLimit > 0 && usage.daily >= dailyLimit) || (monthlyLimit > 0 && usage.monthly >= monthlyLimit)) {
          allRateLimited = false
          if (gw.health_status !== 'limit_reached') {
            this.repo.updateHealth(gw.id, 'limit_reached')
          }
          lastError = `Gateway ${gw.name}: Limit Reached`
          continue
        }
      }

      const minIntervalMs = Number(cfg.minIntervalMs ?? 0)
      if (!this.consumeRateSlot(gw.id, gw.rate_limit_per_min, minIntervalMs)) {
        anyRateLimited = true
        lastError = 'RATE_LIMITED'
        continue
      }

      allRateLimited = false
      const res = await this.dispatchToGateway(gw, targetPhone, req.body)

      if (res.status === 'sent') {
        if (req.idempotencyKey) {
          this.idempotencyCache.set(req.idempotencyKey, true)
        }
        const updatedUsage = this.repo.incrementUsage(gw.id)
        const hitLimit =
          (dailyLimit > 0 && updatedUsage.daily >= dailyLimit) ||
          (monthlyLimit > 0 && updatedUsage.monthly >= monthlyLimit)
        if (hitLimit) {
          this.repo.updateHealth(gw.id, 'limit_reached')
        } else if (gw.health_status !== 'healthy') {
          this.repo.updateHealth(gw.id, 'healthy')
        }
        return {
          status: 'sent',
          externalId: res.externalId,
          gatewayId: gw.id,
          method: gw.type,
          normalizedTo: targetPhone,
          countryCode,
          callingCode,
        }
      }

      if (res.status === 'rate_limited') {
        anyRateLimited = true
        lastError = res.error ?? 'RATE_LIMITED'
        continue
      }

      lastError = res.error ?? res.status
      this.repo.updateHealth(gw.id, 'degraded')
    }

    if (anyRateLimited && allRateLimited) {
      return { status: 'rate_limited', error: 'All active gateways hit rate limit', normalizedTo: targetPhone, countryCode, callingCode }
    }

    return { status: 'failed', error: lastError, normalizedTo: targetPhone, countryCode, callingCode }
  }

  private orderByCountryAndLoadBalance(
    accountId: string,
    callingCode: string | undefined,
    activeGateways: GatewayRecord[]
  ): GatewayRecord[] {
    const gwMap = new Map(activeGateways.map((g) => [g.id, g]))
    const matchedOrdered: GatewayRecord[] = []
    const matchedIds = new Set<string>()

    if (callingCode) {
      const rules = this.routingRepo.findMatchingGateways(accountId, callingCode)
      for (const rule of rules) {
        const gw = gwMap.get(rule.gateway_id)
        if (gw && !matchedIds.has(gw.id)) {
          matchedOrdered.push(gw)
          matchedIds.add(gw.id)
        }
      }
    }

    const remaining = activeGateways.filter((g) => !matchedIds.has(g.id))
    return [...matchedOrdered, ...this.orderWithLoadBalancing(remaining)]
  }

  private orderWithLoadBalancing(gateways: GatewayRecord[]): GatewayRecord[] {
    const tiers = new Map<number, GatewayRecord[]>()
    for (const gw of gateways) {
      const list = tiers.get(gw.priority) ?? []
      list.push(gw)
      tiers.set(gw.priority, list)
    }

    const sortedPriorities = Array.from(tiers.keys()).sort((a, b) => a - b)
    const result: GatewayRecord[] = []

    for (const p of sortedPriorities) {
      const group = tiers.get(p)!
      if (group.length === 1) {
        result.push(group[0])
      } else {
        const cursor = (this.rrCursorByPriority.get(p) ?? 0) % group.length
        const rotated = [...group.slice(cursor), ...group.slice(0, cursor)]
        this.rrCursorByPriority.set(p, (cursor + 1) % group.length)
        result.push(...rotated)
      }
    }

    return result
  }

  private async dispatchToGateway(gw: GatewayRecord, to: string, body: string): Promise<SendResult> {
    if (this.customDrivers[gw.id]) {
      return this.customDrivers[gw.id].send(to, body)
    }
    if (this.deviceManager) {
      const res = await this.deviceManager.sendThroughDevice(gw.id, to, body)
      return {
        status: res.status,
        externalId: res.externalId,
        error: res.error,
      }
    }
    return this.getFallbackDriver(gw).send(to, body)
  }

  private consumeRateSlot(gatewayId: string, limitPerMin: number, minIntervalMs: number): boolean {
    const now = Date.now()
    if (minIntervalMs > 0) {
      const last = this.lastSendAt.get(gatewayId) ?? 0
      if (now - last < minIntervalMs) {
        return false
      }
    }

    const windowStart = now - 60_000
    const timestamps = (this.rateWindows.get(gatewayId) ?? []).filter((t) => t > windowStart)
    if (timestamps.length >= limitPerMin) {
      this.rateWindows.set(gatewayId, timestamps)
      return false
    }

    timestamps.push(now)
    this.rateWindows.set(gatewayId, timestamps)
    this.lastSendAt.set(gatewayId, now)
    return true
  }

  private parseConfig(gw: GatewayRecord): Record<string, unknown> {
    try {
      return JSON.parse(gw.config_json || '{}') as Record<string, unknown>
    } catch {
      return {}
    }
  }

  private getFallbackDriver(gw: GatewayRecord): GatewayDriver {
    const cfg = this.parseConfig(gw)
    if (gw.type === 'gsm_modem') {
      return new GsmModemDriver(gw.com_port_or_host, Number(cfg.baudRate ?? 115200), () => {
        this.repo.updateHealth(gw.id, 'offline')
      })
    }
    if (gw.type === 'android_adb') {
      return new AndroidAdbDriver(gw.com_port_or_host, cfg.apkEndpointUrl as string | undefined)
    }
    if (gw.type === 'smpp') {
      const transport = new SmppClientTransport(cfg as unknown as SmppConfig)
      return {
        send: async (to, body) => transport.sendSms(to, body),
        checkHealth: () => transport.ping(),
      }
    }
    return new SmsApiDriver(cfg as unknown as SmsApiConfig)
  }
}
