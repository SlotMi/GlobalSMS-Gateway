import { v4 as uuid } from 'uuid'
import { DatabaseWrapper } from '../database'

export type GatewayType = 'gsm_modem' | 'android_adb' | 'sms_api' | 'smpp'
export type GatewayHealth = 'healthy' | 'degraded' | 'offline' | 'limit_reached'

export interface GatewayRecord {
  id: string
  account_id: string
  type: GatewayType
  name: string
  com_port_or_host: string
  config_json: string
  is_active: number
  health_status: GatewayHealth
  priority: number
  rate_limit_per_min: number
  created_at: string
}

export class GatewaysRepo {
  constructor(private db: DatabaseWrapper) {}

  create(input: {
    account_id: string
    type: GatewayType
    name: string
    com_port_or_host?: string
    config?: Record<string, unknown>
    priority?: number
    rate_limit_per_min?: number
  }): GatewayRecord {
    const id = uuid()
    this.db.run(
      `INSERT INTO sms_gateways (id, account_id, type, name, com_port_or_host, config_json, priority, rate_limit_per_min)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.account_id,
        input.type,
        input.name,
        input.com_port_or_host ?? '',
        JSON.stringify(input.config ?? {}),
        input.priority ?? 10,
        input.rate_limit_per_min ?? 20,
      ]
    )
    return this.findById(id)!
  }

  findById(id: string): GatewayRecord | undefined {
    return this.db.get<GatewayRecord>('SELECT * FROM sms_gateways WHERE id = ?', [id])
  }

  list(accountId: string): GatewayRecord[] {
    return this.db.all<GatewayRecord>(
      'SELECT * FROM sms_gateways WHERE account_id = ? ORDER BY priority ASC, created_at ASC',
      [accountId]
    )
  }

  findActive(accountId: string): GatewayRecord[] {
    return this.db.all<GatewayRecord>(
      "SELECT * FROM sms_gateways WHERE account_id = ? AND is_active = 1 AND health_status != 'offline' ORDER BY priority ASC",
      [accountId]
    )
  }

  updateHealth(id: string, health: GatewayHealth): void {
    this.db.run('UPDATE sms_gateways SET health_status = ? WHERE id = ?', [health, id])
  }

  setActive(id: string, active: boolean): void {
    this.db.run('UPDATE sms_gateways SET is_active = ? WHERE id = ?', [active ? 1 : 0, id])
  }

  delete(id: string): void {
    this.db.run('DELETE FROM sms_gateways WHERE id = ?', [id])
  }

  getUsage(gatewayId: string, now = new Date()): { daily: number; monthly: number } {
    const dayKey = now.toISOString().slice(0, 10)
    const monthKey = now.toISOString().slice(0, 7)
    const dailyRow = this.db.get<{ sent_count: number }>(
      "SELECT sent_count FROM gateway_usage WHERE gateway_id = ? AND period_type = 'daily' AND period_key = ?",
      [gatewayId, dayKey]
    )
    const monthlyRow = this.db.get<{ sent_count: number }>(
      "SELECT sent_count FROM gateway_usage WHERE gateway_id = ? AND period_type = 'monthly' AND period_key = ?",
      [gatewayId, monthKey]
    )
    return {
      daily: dailyRow?.sent_count ?? 0,
      monthly: monthlyRow?.sent_count ?? 0,
    }
  }

  incrementUsage(gatewayId: string, now = new Date()): { daily: number; monthly: number } {
    const dayKey = now.toISOString().slice(0, 10)
    const monthKey = now.toISOString().slice(0, 7)
    this.db.run(
      `INSERT INTO gateway_usage (gateway_id, period_type, period_key, sent_count)
       VALUES (?, 'daily', ?, 1)
       ON CONFLICT(gateway_id, period_type, period_key) DO UPDATE SET sent_count = sent_count + 1`,
      [gatewayId, dayKey]
    )
    this.db.run(
      `INSERT INTO gateway_usage (gateway_id, period_type, period_key, sent_count)
       VALUES (?, 'monthly', ?, 1)
       ON CONFLICT(gateway_id, period_type, period_key) DO UPDATE SET sent_count = sent_count + 1`,
      [gatewayId, monthKey]
    )
    return this.getUsage(gatewayId, now)
  }
}
