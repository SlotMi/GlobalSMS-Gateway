import { EventEmitter } from 'events'

export type LogLevel = 'info' | 'warn' | 'error' | 'success'

export interface LiveLogEntry {
  id: string
  ts: string
  level: LogLevel
  source: string
  message: string
}

export interface ThroughputSnapshot {
  ts: string
  smsPerMinute: number
  activeQueueSize: number
}

let _entryCounter = 0

/**
 * Global singleton event bus for real-time backend → renderer log streaming.
 * Any service can call `liveLogger.emit(...)` and the Electron IPC layer
 * forwards it to the renderer via `webContents.send('logs:entry', entry)`.
 */
class LiveLoggerBus extends EventEmitter {
  private buffer: LiveLogEntry[] = []
  private readonly MAX_BUFFER = 500

  log(level: LogLevel, source: string, message: string): LiveLogEntry {
    const entry: LiveLogEntry = {
      id: `log-${++_entryCounter}`,
      ts: new Date().toISOString(),
      level,
      source,
      message,
    }
    this.buffer.push(entry)
    if (this.buffer.length > this.MAX_BUFFER) {
      this.buffer.shift()
    }
    this.emit('entry', entry)
    return entry
  }

  info(source: string, message: string): LiveLogEntry {
    return this.log('info', source, message)
  }
  warn(source: string, message: string): LiveLogEntry {
    return this.log('warn', source, message)
  }
  error(source: string, message: string): LiveLogEntry {
    return this.log('error', source, message)
  }
  success(source: string, message: string): LiveLogEntry {
    return this.log('success', source, message)
  }

  getBuffer(): LiveLogEntry[] {
    return [...this.buffer]
  }

  clearBuffer(): void {
    this.buffer = []
  }
}

export const liveLogger = new LiveLoggerBus()
