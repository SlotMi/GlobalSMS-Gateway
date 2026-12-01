import { GatewayManager } from '../gateway/gateway-manager'

export interface SqlOutboxRow {
  id: string | number
  phone: string
  message: string
}

export interface SqlAdapter {
  query(sql: string): Promise<SqlOutboxRow[]>
  execute(sql: string, params: unknown[]): Promise<void>
  close?(): Promise<void>
}

export interface SqlConnectorConfig {
  connectionString: string
  pollQuery?: string
  updateQuery?: string
  intervalMs?: number
}

export interface SqlPollSummary {
  fetched: number
  sent: number
  failed: number
}

export class SqlConnectorService {
  private timer: NodeJS.Timeout | null = null
  private isPolling = false

  constructor(
    private gatewayManager: GatewayManager,
    private accountId: string,
    private config: SqlConnectorConfig,
    private adapter?: SqlAdapter
  ) {}

  updateConfig(config: Partial<SqlConnectorConfig>): void {
    this.config = { ...this.config, ...config }
  }

  isRunning(): boolean {
    return this.timer !== null
  }

  start(): void {
    if (this.timer) return
    const interval = Math.max(1000, this.config.intervalMs ?? 10_000)
    this.timer = setInterval(() => {
      void this.pollOnce()
    }, interval)
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
    if (this.adapter?.close) {
      await this.adapter.close()
    }
  }

  private async resolveAdapter(): Promise<SqlAdapter> {
    if (this.adapter) return this.adapter
    const conn = this.config.connectionString.trim()
    if (conn.startsWith('mysql://')) {
      // Dynamic optional driver
      const mysql = await import(/* @vite-ignore */ 'mysql2/promise' as string)
      const pool = mysql.createPool(conn)
      this.adapter = {
        query: async (sql: string) => {
          const [rows] = await pool.query(sql)
          return rows as SqlOutboxRow[]
        },
        execute: async (sql: string, params: unknown[]) => {
          await pool.execute(sql, params)
        },
        close: async () => {
          await pool.end()
        },
      }
      return this.adapter
    }
    if (conn.startsWith('postgres://') || conn.startsWith('postgresql://')) {
      const pg = await import(/* @vite-ignore */ 'pg' as string)
      const pool = new pg.Pool({ connectionString: conn })
      this.adapter = {
        query: async (sql: string) => {
          const res = await pool.query(sql)
          return res.rows as SqlOutboxRow[]
        },
        execute: async (sql: string, params: unknown[]) => {
          let idx = 0
          const pgSql = sql.replace(/\?/g, () => `$${++idx}`)
          await pool.query(pgSql, params)
        },
        close: async () => {
          await pool.end()
        },
      }
      return this.adapter
    }
    throw new Error(`Unsupported or unconfigured SQL connection string: ${conn.split(':')[0]}`)
  }

  async pollOnce(): Promise<SqlPollSummary> {
    if (this.isPolling) return { fetched: 0, sent: 0, failed: 0 }
    this.isPolling = true
    try {
      const adapter = await this.resolveAdapter()
      const pollQuery =
        this.config.pollQuery?.trim() || "SELECT id, phone, message FROM outbox WHERE status='pending'"
      const updateQuery =
        this.config.updateQuery?.trim() || 'UPDATE outbox SET status = ? WHERE id = ?'

      const rows = await adapter.query(pollQuery)
      let sent = 0
      let failed = 0

      for (const row of rows) {
        try {
          const res = await this.gatewayManager.send({
            account_id: this.accountId,
            to: String(row.phone),
            body: String(row.message),
          })
          const nextStatus = res.status === 'sent' ? 'sent' : 'failed'
          await adapter.execute(updateQuery, [nextStatus, row.id])
          if (nextStatus === 'sent') sent++
          else failed++
        } catch {
          await adapter.execute(updateQuery, ['failed', row.id])
          failed++
        }
      }

      return { fetched: rows.length, sent, failed }
    } finally {
      this.isPolling = false
    }
  }
}
