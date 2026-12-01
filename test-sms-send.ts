/**
 * Standalone Android SMS Send Verification Script (NO MOCKS)
 * Replace TEST_PHONE with your actual phone number before running.
 * Run with: npx ts-node -P tsconfig.electron.json test-sms-send.ts
 */
import { execSync } from 'child_process'
import { AndroidAdbDriver } from './core/gateway/android.gateway'

const TEST_PHONE = '+201000000000' // <-- Replace with your real test number
const TEST_MESSAGE = 'Sender CRM real hardware ADB SMS test'

async function main(): Promise<void> {
  console.log('=== Sender CRM — Android SMS Send Verification ===')

  const devices = await AndroidAdbDriver.listDevices()
  const active = devices.find((d) => d.type === 'device')

  if (!active) {
    console.error('No authorized Android device found via ADB.')
    console.log('Available devices:', devices)
    process.exit(1)
  }

  const deviceId = active.id
  console.log(`Using connected Android device: ${deviceId}`)
  console.log(`Target phone: ${TEST_PHONE}`)

  const driver = new AndroidAdbDriver(deviceId)
  const healthy = await driver.checkHealth()
  console.log(`Driver checkHealth(): ${healthy}`)

  console.log('\nCalling AndroidAdbDriver.send()...')
  const result = await driver.send(TEST_PHONE, TEST_MESSAGE)
  console.log('Exact AndroidAdbDriver response:', JSON.stringify(result, null, 2))

  if (result.status !== 'sent') {
    console.error('\nADB Direct Send Failed. APK Endpoint Required.')
    process.exit(1)
  }

  // Note: `service call isms` often exits 0 while printing a Binder SecurityException/NullPointerException Parcel.
  // Verify the actual Binder reply from Android's `isms` service:
  try {
    const safeBody = TEST_MESSAGE.replace(/"/g, '\\"')
    const rawOut = execSync(
      `adb -s ${deviceId} shell "service call isms 7 i32 0 s16 \\"com.android.mms.service\\" s16 \\"${TEST_PHONE}\\" s16 \\"null\\" s16 \\"${safeBody}\\" s16 \\"null\\" s16 \\"null\\""`,
      { encoding: 'utf8', timeout: 8000 }
    ).trim()
    console.log('\nRaw ADB `service call isms` output:\n' + rawOut)

    if (/Exception|Error|fffffff[0-9a-f]|not fully consumed|not found/i.test(rawOut)) {
      console.error('\nADB Direct Send Failed. APK Endpoint Required.')
      process.exit(1)
    }
  } catch (err) {
    console.error('\nADB shell verification error:', err instanceof Error ? err.message : err)
    console.error('ADB Direct Send Failed. APK Endpoint Required.')
    process.exit(1)
  }

  console.log('\nSMS command accepted by device. Please check your target phone inbox.')
}

main().catch((err) => {
  console.error('Unexpected error:', err)
  console.error('ADB Direct Send Failed. APK Endpoint Required.')
  process.exit(1)
})
