/**
 * Standalone Hardware Verification Script (NO MOCKS, NO ELECTRON, NO REACT)
 * Run with: npx ts-node test-hardware.ts
 */
import { execSync } from 'child_process'
import { SerialPort } from 'serialport'
import { ReadlineParser } from '@serialport/parser-readline'

function parseCsq(line: string): string {
  const match = line.match(/\+CSQ:\s*(\d+)/)
  if (!match) return line
  const rssi = Number(match[1])
  if (rssi === 99 || rssi < 0 || rssi > 31) return `RSSI=${rssi} (No Signal)`
  const dbm = -113 + rssi * 2
  const percent = Math.round((rssi / 31) * 100)
  return `RSSI=${rssi} (${dbm} dBm, ~${percent}%)`
}

async function sendAtCommand(
  port: SerialPort,
  parser: ReadlineParser,
  command: string,
  timeoutMs = 4000
): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const lines: string[] = []
    let settled = false

    const finish = (err?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      parser.off('data', onData)
      if (err) reject(err)
      else resolve(lines)
    }

    const timer = setTimeout(() => {
      finish(new Error(`Timeout waiting for response to "${command.trim()}"`))
    }, timeoutMs)

    const onData = (raw: string) => {
      const line = raw.trim()
      if (!line) return
      lines.push(line)
      if (line === 'OK') finish()
      else if (line.includes('ERROR')) finish(new Error(`Modem returned error: ${line}`))
    }

    parser.on('data', onData)
    port.write(command, (err) => {
      if (err) finish(err)
    })
  })
}

async function testGsmModem(): Promise<void> {
  console.log('\n=== 1. GSM MODEM (SERIAL / COM PORT) CHECK ===')
  let ports: Awaited<ReturnType<typeof SerialPort.list>> = []
  try {
    ports = await SerialPort.list()
  } catch (err) {
    console.error('Failed to enumerate COM ports:', err instanceof Error ? err.message : err)
    return
  }

  if (ports.length === 0) {
    console.log('No COM ports detected.')
    console.log('-> Action: Plug in your USB GSM modem, install its Windows CH340/CP210x/FTDI driver, and verify it appears in Device Manager under "Ports (COM & LPT)".')
    return
  }

  console.log(`Found ${ports.length} COM port(s):`)
  for (const p of ports) {
    console.log(`  - ${p.path}${p.manufacturer ? ` (${p.manufacturer})` : ''}${p.friendlyName ? ` [${p.friendlyName}]` : ''}`)
  }

  const targetPort = ports[0].path
  console.log(`\nAttempting to open ${targetPort} at 115200 baud...`)

  const port = new SerialPort({ path: targetPort, baudRate: 115200, autoOpen: false })
  const parser = port.pipe(new ReadlineParser({ delimiter: '\r\n' }))

  try {
    await new Promise<void>((resolve, reject) => {
      port.open((err) => (err ? reject(err) : resolve()))
    })
    console.log(`Opened ${targetPort} successfully. Sending AT...`)

    const atResp = await sendAtCommand(port, parser, 'AT\r\n')
    console.log('AT Response:', atResp.join(' | '))

    if (atResp.includes('OK')) {
      console.log('Modem handshake OK! Querying signal strength (AT+CSQ)...')
      const csqResp = await sendAtCommand(port, parser, 'AT+CSQ\r\n')
      const csqLine = csqResp.find((l) => l.includes('+CSQ:'))
      console.log('AT+CSQ Response:', csqResp.join(' | '))
      if (csqLine) {
        console.log('Parsed Signal:', parseCsq(csqLine))
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error(`Modem test failed on ${targetPort}: ${msg}`)
    console.log('-> Action: Close any other software using the COM port (PuTTY, Modem Manager), verify the baud rate (115200 or 9600), or try another COM port.')
  } finally {
    if (port.isOpen) {
      await new Promise<void>((resolve) => port.close(() => resolve()))
    }
  }
}

function testAndroidAdb(): void {
  console.log('\n=== 2. ANDROID ADB CHECK ===')
  let output = ''
  try {
    output = execSync('adb devices', { encoding: 'utf8', timeout: 8000 })
    console.log('`adb devices` output:\n' + output.trim())
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    console.error('Failed to run `adb devices`:', msg)
    console.log('-> Action: Install Android Platform Tools and ensure `adb` is added to your system PATH.')
    return
  }

  const connectedIds = output
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.trim())
    .filter((line) => line.endsWith('\tdevice') || /\s+device$/.test(line))
    .map((line) => line.split(/\s+/)[0])

  if (connectedIds.length === 0) {
    console.log('No authorized Android devices connected.')
    console.log('-> Action: Enable "USB Debugging" in Developer Options on your phone, connect via USB, and tap "Allow" on the RSA fingerprint prompt.')
    return
  }

  for (const id of connectedIds) {
    try {
      const model = execSync(`adb -s ${id} shell getprop ro.product.model`, {
        encoding: 'utf8',
        timeout: 5000,
      }).trim()
      console.log(`Connected Device [${id}] Model: ${model}`)
    } catch (err) {
      console.error(`Failed to query model for ${id}:`, err instanceof Error ? err.message : err)
    }
  }
}

async function main(): Promise<void> {
  console.log('Sender CRM — Standalone Hardware Verification')
  await testGsmModem()
  testAndroidAdb()
  console.log('\nHardware verification finished.')
}

main().catch((err) => {
  console.error('Unexpected error:', err)
  process.exit(1)
})
