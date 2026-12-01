import { DatabaseWrapper } from '../db/database'
import { liveLogger, ThroughputSnapshot } from './live-logger'

export class ThroughputMonitor {
  private window: number[] = [] // timestamps of recent sends
  private queueSize = 0
  private snapshots: ThroughputSnapshot[] = []
  private readonly WINDOW_MS = 60_000

  constructor(private db?: DatabaseWrapper) {}

  recordSend(): void {
    this.window.push(Date.now())
    this.prune()
  }

  setQueueSize(size: number): void {
    this.queueSize = size
  }

  getQueueSizeFromDb(accountId?: string): number {
    if (!this.db) return this.queueSize
    const row = this.db.get<{ c: number }>(
      accountId
        ? "SELECT COUNT(*) as c FROM sms_messages WHERE account_id = ? AND status = 'queued'"
        : "SELECT COUNT(*) as c FROM sms_messages WHERE status = 'queued'",
      accountId ? [accountId] : []
    )
    return row?.c ?? 0
  }

  prune(): void {
    const cutoff = Date.now() - this.window_ms
    this.window = this.window.filter((t) => t > cutoff)
  }

  private get window_ms() {
    return this.WINDOW_MS
  }

  getSmsPerMinute(): number {
    this.prune()
    return this.window.length
  }

  snapshot(accountId?: string): ThroughputSnapshot {
    const snap: ThroughputSnapshot = {
      ts: new Date().toISOString(),
      smsPerMinute: this.getSmsPerMinute(),
      activeQueueSize: this.db ? this.getQueueSizeFromDb(accountId) : this.queueSize,
    }
    this.snapshots.push(snap)
    if (this.snapshots.length > 60) this.snapshots.shift()
    liveLogger.info('Throughput', `${snap.smsPerMinute} SMS/min | Queue: ${snap.activeQueueSize}`)
    return snap
  }

  getHistory(): ThroughputSnapshot[] {
    return [...this.snapshots]
  }
}

export const globalThroughput = new ThroughputMonitor()
