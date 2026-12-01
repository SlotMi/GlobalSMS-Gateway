import { app, BrowserWindow, Menu, Tray, nativeImage } from 'electron'
import { join } from 'path'
import log from 'electron-log'
import cron from 'node-cron'
import { autoUpdater } from 'electron-updater'
import { getDatabase, closeSingletonDatabase } from '../core/db/database'
import { runMigrations } from '../core/db/migrations'
import { GatewaysRepo } from '../core/db/repositories/gateways.repo'
import { registerAllIpcHandlers } from './ipc/register-all'
import { DlrService } from '../core/services/dlr.service'
import { startDlrServer } from '../core/gateway/dlr-server'

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false

process.on('unhandledRejection', (reason) => {
  log.error('Unhandled Rejection:', reason)
})

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1080,
    minHeight: 700,
    title: 'Sender CRM — SMS Marketing Automation',
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  if (process.env.NODE_ENV === 'development') {
    mainWindow.loadURL('http://localhost:5173')
  } else {
    mainWindow.loadFile(join(__dirname, '../../renderer/index.html'))
  }

  mainWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault()
      mainWindow?.hide()
    }
  })

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

function createTray() {
  const icon = nativeImage.createEmpty()
  tray = new Tray(icon)
  tray.setToolTip('Sender CRM')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Sender CRM', click: () => mainWindow?.show() },
      { type: 'separator' },
      {
        label: 'Quit',
        click: () => {
          isQuitting = true
          app.quit()
        },
      },
    ])
  )
  tray.on('double-click', () => mainWindow?.show())
}

app.whenReady().then(async () => {
  const dbPath = join(app.getPath('userData'), 'sender-crm.db')
  const db = await getDatabase(dbPath)
  runMigrations(db)

  const { auth, campaigns, automation, billing, audit, settings, autoResponder, deviceManager } =
    registerAllIpcHandlers(db, () => mainWindow)
  const { accountId } = auth.ensureDefaultAdmin()
  const gatewaysRepo = new GatewaysRepo(db)
  const dlrService = new DlrService(db, autoResponder)

  // Register all configured gateways in DeviceManager
  const existingGateways = gatewaysRepo.list(accountId)
  for (const gw of existingGateways) {
    if (gw.is_active) {
      await deviceManager.registerDevice(gw)
    }
  }

  // Forward real-time device status to DB and Renderer UI
  deviceManager.on('status', (evt) => {
    const dbHealth =
      evt.status === 'Online' || evt.status === 'Sending'
        ? 'healthy'
        : evt.status === 'Error'
        ? 'degraded'
        : 'offline'
    gatewaysRepo.updateHealth(evt.gatewayId, dbHealth)
    mainWindow?.webContents.send('gateways:status', evt)
  })

  // Forward inbound SMS from Modems/Android to DLR/CRM + Renderer UI
  deviceManager.on('inbound', (evt) => {
    dlrService.handleInbound(evt.accountId, evt.from, evt.body, evt.gatewayId)
    mainWindow?.webContents.send('sms:inbound', evt)
  })

  // Forward live AT command logs to Diagnostic Console
  deviceManager.on('at_log', (evt) => {
    mainWindow?.webContents.send('gateways:atLog', evt)
  })

  deviceManager.startMonitors(30_000, 15_000)

  // Local HTTP webhook listener for SMS API DLR & inbound
  startDlrServer(dlrService, accountId, 7788, {
    onDlr: (payload) => mainWindow?.webContents.send('sms:dlr', payload),
    onInbound: (payload) => mainWindow?.webContents.send('sms:inbound', payload),
  })

  // Background queue & scheduled campaigns worker (every 15 seconds)
  cron.schedule('*/15 * * * * *', async () => {
    try {
      const cfg = settings.get()
      const batchLimit = Math.max(1, Math.min(100, cfg.maxThroughputPerSec * 15))
      campaigns.processDueScheduledCampaigns()
      await campaigns.processQueueBatch(batchLimit)
    } catch (err) {
      log.error('Dispatcher tick error:', err)
    }
  })

  // Daily data retention cleanup (3:00 AM)
  cron.schedule('0 3 * * *', () => {
    try {
      const days = settings.get().retentionDays
      const deleted = audit.purgeOlderThanDays(days)
      if (deleted > 0) log.info(`Retention policy purged ${deleted} records older than ${days} days`)
    } catch (err) {
      log.error('Retention cleanup error:', err)
    }
  })

  // Background automation, subscription reminders, and overdue billing checks (every hour)
  cron.schedule('0 * * * *', () => {
    try {
      automation.runSubscriptionReminders(accountId)
      const overdue = billing.findOverdue()
      if (overdue.length > 0) {
        log.info(`Found ${overdue.length} overdue invoices`)
      }
    } catch (err) {
      log.error('Automation tick error:', err)
    }
  })

  app.on('before-quit', () => {
    void deviceManager.shutdown()
  })

  createWindow()
  createTray()

  if (process.env.NODE_ENV !== 'development') {
    autoUpdater.checkForUpdatesAndNotify().catch((err) => log.warn('AutoUpdater skipped:', err.message))
  }
})

app.on('before-quit', () => {
  isQuitting = true
  closeSingletonDatabase()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit()
  }
})
