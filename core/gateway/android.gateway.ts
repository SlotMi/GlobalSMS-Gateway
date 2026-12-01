import { execSync } from 'child_process'
import axios from 'axios'
import { GatewayDriver, SendResult } from './gateway-manager'

export class AndroidAdbDriver implements GatewayDriver {
  constructor(
    private deviceId: string,
    private apkEndpointUrl?: string
  ) {}

  async send(to: string, body: string): Promise<SendResult> {
    try {
      if (this.apkEndpointUrl) {
        const res = await axios.post(
          `${this.apkEndpointUrl.replace(/\/$/, '')}/send`,
          { to, message: body },
          { timeout: 10000 }
        )
        return { status: 'sent', externalId: String(res.data?.id ?? '') }
      }

      const safeBody = body.replace(/"/g, '\\"')
      const cmd = `adb -s ${this.deviceId} shell "service call isms 7 i32 0 s16 \\"com.android.mms.service\\" s16 \\"${to}\\" s16 \\"null\\" s16 \\"${safeBody}\\" s16 \\"null\\" s16 \\"null\\""`
      const rawOut = execSync(cmd, { encoding: 'utf8', timeout: 8000 }).trim()

      if (/Exception|Error|fffffff[0-9a-f]|not fully consumed|not found/i.test(rawOut)) {
        return { status: 'failed', error: `ADB service call isms rejected: ${rawOut}` }
      }

      return { status: 'sent', externalId: `adb-${Date.now()}` }
    } catch (err) {
      return { status: 'failed', error: err instanceof Error ? err.message : String(err) }
    }
  }

  async checkHealth(): Promise<boolean> {
    try {
      if (this.apkEndpointUrl) {
        const res = await axios.get(`${this.apkEndpointUrl.replace(/\/$/, '')}/health`, { timeout: 3000 })
        return res.status === 200
      }
      const devices = await AndroidAdbDriver.listDevices()
      return devices.some((d) => d.id === this.deviceId && d.type !== 'offline')
    } catch {
      return false
    }
  }

  static async listDevices(): Promise<{ id: string; type: string }[]> {
    try {
      const output = execSync('adb devices', { encoding: 'utf8', timeout: 8000 })
      return output
        .split(/\r?\n/)
        .slice(1)
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith('*'))
        .map((line) => {
          const [id, type] = line.split(/\s+/)
          return { id: id ?? '', type: type ?? 'unknown' }
        })
        .filter((d) => Boolean(d.id))
    } catch {
      return []
    }
  }
}
