import axios from 'axios'
import { decryptSecret } from '../services/secrets.service'
import { GatewayDriver, SendResult } from './gateway-manager'

export interface SmsApiConfig {
  provider: 'twilio' | 'vonage' | 'custom_http'
  accountSid?: string
  authToken?: string
  apiKey?: string
  apiSecret?: string
  fromNumber?: string
  endpointUrl?: string
}

export class SmsApiDriver implements GatewayDriver {
  constructor(private config: SmsApiConfig) {}

  async send(to: string, body: string): Promise<SendResult> {
    try {
      if (this.config.provider === 'twilio') {
        const sid = this.config.accountSid ?? ''
        const token = this.config.authToken ? decryptSecret(this.config.authToken) : ''
        // eslint-disable-next-line @typescript-eslint/no-var-requires
        const twilio = require('twilio')
        const client = twilio(sid, token)
        const msg = await client.messages.create({
          to,
          from: this.config.fromNumber,
          body,
        })
        return { status: 'sent', externalId: msg.sid }
      }

      if (this.config.provider === 'vonage') {
        const apiKey = this.config.apiKey ?? ''
        const apiSecret = this.config.apiSecret ? decryptSecret(this.config.apiSecret) : ''
        const res = await axios.post(
          'https://rest.nexmo.com/sms/json',
          {
            api_key: apiKey,
            api_secret: apiSecret,
            from: this.config.fromNumber ?? 'SenderCRM',
            to,
            text: body,
          },
          { timeout: 10000 }
        )
        const msg = res.data?.messages?.[0]
        if (msg?.status === '0') {
          return { status: 'sent', externalId: msg['message-id'] }
        }
        return { status: 'failed', error: msg?.['error-text'] ?? 'VONAGE_ERROR' }
      }

      // Generic HTTP POST
      const url = this.config.endpointUrl ?? ''
      if (!url) return { status: 'failed', error: 'MISSING_ENDPOINT_URL' }
      const token = this.config.apiKey ? decryptSecret(this.config.apiKey) : ''
      const res = await axios.post(
        url,
        { to, from: this.config.fromNumber, message: body },
        {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          timeout: 10000,
        }
      )
      return { status: 'sent', externalId: String(res.data?.id ?? res.data?.message_id ?? '') }
    } catch (err: unknown) {
      if (axios.isAxiosError(err) && err.response?.status === 429) {
        return { status: 'rate_limited', error: 'HTTP_429' }
      }
      return { status: 'failed', error: err instanceof Error ? err.message : String(err) }
    }
  }

  async checkHealth(): Promise<boolean> {
    return true
  }
}
