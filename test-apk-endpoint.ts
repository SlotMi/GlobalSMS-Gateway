/**
 * Standalone APK HTTP Endpoint Verification Script (NO MOCKS)
 * Prerequisite:
 *   1. Install & start the SenderSMS APK on your Android phone
 *   2. Run: adb forward tcp:8080 tcp:8080
 *   3. Replace TEST_PHONE below with your real number
 * Run with: npx ts-node -P tsconfig.electron.json test-apk-endpoint.ts
 */
import { execSync } from 'child_process'
import { AndroidAdbDriver } from './core/gateway/android.gateway'

const APK_ENDPOINT = 'http://127.0.0.1:8080'
const TEST_PHONE = '+201000000000' // <-- Replace with your real test number
const TEST_MESSAGE = 'Sender CRM Android APK HTTP Endpoint Test'

async function main(): Promise<void> {
  console.log('=== Sender CRM — Android APK Endpoint Verification ===')

  try {
    console.log('Setting up ADB port forward: tcp:8080 -> tcp:8080 ...')
    execSync('adb forward tcp:8080 tcp:8080', { encoding: 'utf8', timeout: 5000 })
  } catch (err) {
    console.warn('Warning: `adb forward` failed:', err instanceof Error ? err.message : err)
  }

  const driver = new AndroidAdbDriver('FY2433610157', APK_ENDPOINT)

  console.log(`Checking GET ${APK_ENDPOINT}/health ...`)
  const healthy = await driver.checkHealth()
  console.log(`checkHealth(): ${healthy}`)

  if (!healthy) {
    console.error('APK Endpoint is NOT reachable at http://127.0.0.1:8080.')
    console.error('Make sure the SenderSMS app is open, Foreground Service is running, and `adb forward tcp:8080 tcp:8080` succeeded.')
    process.exit(1)
  }

  console.log(`\nSending POST ${APK_ENDPOINT}/send to ${TEST_PHONE} ...`)
  const res = await driver.send(TEST_PHONE, TEST_MESSAGE)
  console.log('Response:', JSON.stringify(res, null, 2))
}

main().catch((err) => {
  console.error('Error:', err)
  process.exit(1)
})
