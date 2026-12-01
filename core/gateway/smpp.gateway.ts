import { decryptSecret } from '../services/secrets.service'
import { DeviceTransport, InboundSmsMessage, TransportSendResult } from './device-manager'

export interface SmppConfig {
  host: string
  port: number
  systemId: string
  password: string
  sourceAddr?: string
  systemType?: string
}

export class SmppClientTransport implements DeviceTransport {
  private session: any = null
  private connected = false
  private inboundBuffer: InboundSmsMessage[] = []

  constructor(private config: SmppConfig) {}

  async connect(): Promise<boolean> {
    if (this.connected && this.session) return true
    try {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const smpp = require('smpp')
      const url = `smpp://${this.config.host}:${this.config.port || 2775}`
      const plainPassword = this.config.password ? decryptSecret(this.config.password) : ''

      return await new Promise<boolean>((resolve) => {
        const session = smpp.connect({ url, auto_enquire_link_period: 30000 })
        const timer = setTimeout(() => {
          resolve(false)
        }, 10000)

        session.on('connect', () => {
          session.bind_transceiver(
            {
              system_id: this.config.systemId,
              password: plainPassword,
              system_type: this.config.systemType ?? '',
            },
            (pdu: { command_status: number }) => {
              clearTimeout(timer)
              if (pdu.command_status === 0) {
                this.session = session
                this.connected = true
                resolve(true)
              } else {
                session.close()
                resolve(false)
              }
            }
          )
        })

        session.on('deliver_sm', (pdu: { source_addr?: string; short_message?: { message?: string } }) => {
          const from = String(pdu.source_addr ?? '')
          const body = String(pdu.short_message?.message ?? '')
          if (from && body) {
            this.inboundBuffer.push({ from, body, receivedAt: new Date().toISOString() })
          }
          session.send?.(pdu)
        })

        session.on('error', () => {
          clearTimeout(timer)
          this.connected = false
          resolve(false)
        })

        session.on('close', () => {
          this.connected = false
          this.session = null
        })
      })
    } catch {
      return false
    }
  }

  async disconnect(): Promise<void> {
    if (this.session) {
      try {
        this.session.unbind?.()
        this.session.close?.()
      } catch {
        // ignore
      }
    }
    this.session = null
    this.connected = false
  }

  async ping(): Promise<boolean> {
    if (!this.connected || !this.session) return this.connect()
    return await new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 4000)
      try {
        this.session.enquire_link((pdu: { command_status: number }) => {
          clearTimeout(timer)
          resolve(pdu.command_status === 0)
        })
      } catch {
        clearTimeout(timer)
        resolve(false)
      }
    })
  }

  async sendSms(to: string, body: string): Promise<TransportSendResult> {
    const ok = await this.connect()
    if (!ok || !this.session) {
      return { status: 'failed', error: 'SMPP session offline' }
    }

    return await new Promise<TransportSendResult>((resolve) => {
      const timer = setTimeout(() => resolve({ status: 'failed', error: 'SMPP_TIMEOUT' }), 10000)
      try {
        this.session.submit_sm(
          {
            source_addr: this.config.sourceAddr ?? 'SenderCRM',
            destination_addr: to.replace(/^\+/, ''),
            short_message: body,
          },
          (pdu: { command_status: number; message_id?: string }) => {
            clearTimeout(timer)
            if (pdu.command_status === 0) {
              resolve({ status: 'sent', externalId: String(pdu.message_id ?? `smpp-${Date.now()}`) })
            } else {
              resolve({ status: 'failed', error: `SMPP_STATUS_${pdu.command_status}` })
            }
          }
        )
      } catch (err) {
        clearTimeout(timer)
        resolve({ status: 'failed', error: err instanceof Error ? err.message : String(err) })
      }
    })
  }

  async pollInbound(): Promise<InboundSmsMessage[]> {
    if (this.inboundBuffer.length === 0) return []
    const items = [...this.inboundBuffer]
    this.inboundBuffer = []
    return items
  }
}
