import { GatewayDriver, SendResult } from './gateway-manager'

const portMutexes = new Map<string, Promise<unknown>>()

function withPortMutex<T>(port: string, fn: () => Promise<T>): Promise<T> {
  const prev = portMutexes.get(port) ?? Promise.resolve()
  const next = prev.then(fn, fn)
  portMutexes.set(port, next)
  return next
}

export class GsmModemDriver implements GatewayDriver {
  constructor(
    private comPort: string,
    private baudRate = 115200,
    private onDisconnect?: () => void
  ) {}

  async send(to: string, body: string): Promise<SendResult> {
    return withPortMutex(this.comPort, async () => {
      try {
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const { SerialPort } = require('serialport')
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const { ReadlineParser } = require('@serialport/parser-readline')

        return await new Promise<SendResult>((resolve) => {
          const port = new SerialPort({ path: this.comPort, baudRate: this.baudRate, autoOpen: false })
          const parser = port.pipe(new ReadlineParser({ delimiter: '\r\n' }))
          let settled = false
          let stage: 'init' | 'cmgs_prompt' | 'sending' = 'init'
          let externalId: string | undefined

          const finish = (res: SendResult) => {
            if (settled) return
            settled = true
            clearTimeout(timer)
            try {
              if (port.isOpen) port.close()
            } catch {
              // ignore
            }
            resolve(res)
          }

          const timer = setTimeout(() => {
            finish({ status: 'failed', error: 'AT_TIMEOUT' })
          }, 15000)

          port.on('close', () => {
            if (!settled) {
              this.onDisconnect?.()
              finish({ status: 'failed', error: 'PORT_DISCONNECTED' })
            }
          })

          port.on('error', (err: Error) => {
            this.onDisconnect?.()
            finish({ status: 'failed', error: err.message })
          })

          parser.on('data', (line: string) => {
            const trimmed = line.trim()
            if (!trimmed) return

            if (trimmed.includes('ERROR')) {
              finish({ status: 'failed', error: trimmed })
              return
            }

            if (stage === 'init' && trimmed === 'OK') {
              stage = 'cmgs_prompt'
              port.write(`AT+CMGS="${to}"\r`)
              setTimeout(() => {
                if (!settled && stage === 'cmgs_prompt') {
                  stage = 'sending'
                  port.write(`${body}\x1A`)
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
          })

          port.open((err: Error | null) => {
            if (err) {
              this.onDisconnect?.()
              finish({ status: 'failed', error: err.message })
              return
            }
            port.write('AT+CMGF=1\r')
          })
        })
      } catch (err) {
        return { status: 'failed', error: err instanceof Error ? err.message : String(err) }
      }
    })
  }

  async checkHealth(): Promise<boolean> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { SerialPort } = require('serialport')
      const ports: { path: string }[] = await SerialPort.list()
      return ports.some((p) => p.path.toLowerCase() === this.comPort.toLowerCase())
    } catch {
      return false
    }
  }

  static async listComPorts(): Promise<{ path: string; manufacturer?: string }[]> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { SerialPort } = require('serialport')
      const ports: { path: string; manufacturer?: string }[] = await SerialPort.list()
      return ports.map((p) => ({ path: p.path, manufacturer: p.manufacturer }))
    } catch {
      return []
    }
  }
}
