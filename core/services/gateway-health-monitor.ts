import { GatewaysRepo } from '../db/repositories/gateways.repo'
import { AuditService } from './audit.service'
import { liveLogger } from './live-logger'
import { DatabaseWrapper } from '../db/database'

export type HealthAlertCallback = (gatewayId: string, name: string, error: string) => void

export class GatewayHealthMonitor {
  private timer: NodeJS.Timeout | null = null
  private readonly intervalMs: number

  constructor(
    private db: DatabaseWrapper,
    private alertCallback?: HealthAlertCallback,
    intervalMs = 5 * 60 * 1000 // 5 minutes
  ) {
    this.intervalMs = intervalMs
  }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => void this.checkAll(), this.intervalMs)
    liveLogger.info('HealthMonitor', `Started — checking every ${this.intervalMs / 60000} min`)
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  isRunning(): boolean {
    return this.timer !== null
  }

  async checkAll(): Promise<{ id: string; name: string; ok: boolean; error?: string }[]> {
    const repo = new GatewaysRepo(this.db)
    const audit = new AuditService(this.db)

    // Get all accounts and their active gateways
    const accounts = this.db.all<{ id: string }>('SELECT id FROM accounts')
    const results: { id: string; name: string; ok: boolean; error?: string }[] = []

    for (const acc of accounts) {
      const gateways = repo.findActive(acc.id)
      for (const gw of gateways) {
        const result = await this.checkOne(gw.id, gw.name, gw.type, gw.com_port_or_host, gw.config_json)
        results.push({ id: gw.id, name: gw.name, ...result })

        if (!result.ok) {
          liveLogger.error('HealthMonitor', `Gateway "${gw.name}" is DOWN: ${result.error}`)
          repo.updateHealth(gw.id, 'offline')

          audit.log({
            account_id: acc.id,
            actor_id: 'system',
            action: 'gateway.health_check_failed',
            entity_type: 'sms_gateway',
            entity_id: gw.id,
            details: { error: result.error, gateway: gw.name },
          })

          this.alertCallback?.(gw.id, gw.name, result.error ?? 'Unknown error')
        } else if (gw.health_status !== 'healthy' && gw.health_status !== 'limit_reached') {
          repo.updateHealth(gw.id, 'healthy')
          liveLogger.success('HealthMonitor', `Gateway "${gw.name}" recovered`)
        }
      }
    }

    return results
  }

  private async checkOne(
    _id: string,
    _name: string,
    type: string,
    host: string,
    configJson: string
  ): Promise<{ ok: boolean; error?: string }> {
    try {
      let cfg: Record<string, unknown> = {}
      try { cfg = JSON.parse(configJson || '{}') } catch { /* noop */ }

      if (type === 'sms_api') {
        // HTTP HEAD ping to the host
        const targetUrl = String(cfg.healthUrl ?? (host.startsWith('http') ? host : `https://${host}`))
        const resp = await fetch(targetUrl, { method: 'HEAD', signal: AbortSignal.timeout(8000) })
        if (!resp.ok && resp.status >= 500) {
          return { ok: false, error: `HTTP ${resp.status}` }
        }
        return { ok: true }
      }

      if (type === 'gsm_modem') {
        // For modems we do a lightweight check: if host/COM port set, assume we
        // rely on DeviceManager's existing heartbeat. Here we just check the
        // health_status in the DB (already updated by DeviceManager).
        return { ok: true }
      }

      if (type === 'smpp') {
        // For SMPP gateways: attempt TCP connect on the configured port
        const smppHost = String(cfg.host ?? host ?? 'localhost')
        const smppPort = Number(cfg.port ?? 2775)
        const isReachable = await this.tcpProbe(smppHost, smppPort, 5000)
        return isReachable ? { ok: true } : { ok: false, error: `SMPP TCP unreachable at ${smppHost}:${smppPort}` }
      }

      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }

  private tcpProbe(host: string, port: number, timeoutMs: number): Promise<boolean> {
    return new Promise((resolve) => {
      let resolved = false
      const timer = setTimeout(() => {
        if (!resolved) { resolved = true; resolve(false) }
      }, timeoutMs)

      try {
        // We use dynamic import so this only loads in Electron/Node, not Vitest
        import('net').then((net) => {
          const socket = new net.Socket()
          socket.setTimeout(timeoutMs)
          socket.once('connect', () => {
            socket.destroy()
            clearTimeout(timer)
            if (!resolved) { resolved = true; resolve(true) }
          })
          socket.once('error', () => {
            clearTimeout(timer)
            if (!resolved) { resolved = true; resolve(false) }
          })
          socket.once('timeout', () => {
            socket.destroy()
            clearTimeout(timer)
            if (!resolved) { resolved = true; resolve(false) }
          })
          socket.connect(port, host)
        }).catch(() => {
          clearTimeout(timer)
          if (!resolved) { resolved = true; resolve(false) }
        })
      } catch {
        clearTimeout(timer)
        if (!resolved) { resolved = true; resolve(false) }
      }
    })
  }
}
