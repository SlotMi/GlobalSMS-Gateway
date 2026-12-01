import { ipcMain, dialog, BrowserWindow } from 'electron'
import { readFileSync, writeFileSync } from 'fs'
import { DatabaseWrapper } from '../../core/db/database'
import { AuthService } from '../../core/services/auth.service'
import { CustomersService } from '../../core/services/customers.service'
import { ImportExportService } from '../../core/services/import-export.service'
import { SegmentsService, SegmentRules } from '../../core/services/segments.service'
import { TemplatesService } from '../../core/services/templates.service'
import { CampaignsService } from '../../core/services/campaigns.service'
import { SubscriptionsService } from '../../core/services/subscriptions.service'
import { BillingService } from '../../core/services/billing.service'
import { AutomationService } from '../../core/services/automation.service'
import { AnalyticsService } from '../../core/services/analytics.service'
import { AuditService } from '../../core/services/audit.service'
import { SettingsService } from '../../core/services/settings.service'
import { AutoResponderService } from '../../core/services/autoresponder.service'
import { GatewaysRepo } from '../../core/db/repositories/gateways.repo'
import { RoutingRepo } from '../../core/db/repositories/routing.repo'
import { GatewayManager } from '../../core/gateway/gateway-manager'
import { DeviceManager } from '../../core/gateway/device-manager'
import { GsmModemDriver } from '../../core/gateway/gsm-modem.gateway'
import { AndroidAdbDriver } from '../../core/gateway/android.gateway'
import { OptOutService } from '../../core/gateway/opt-out.service'
import { encryptSecret } from '../../core/services/secrets.service'
import { QueueService } from '../../core/services/queue.service'
import { ExcelConnectorService } from '../../core/services/excel-connector.service'
import { ResellerBillingService } from '../../core/services/reseller-billing.service'
import { ScriptingService } from '../../core/services/scripting.service'
import { GatewayHealthMonitor } from '../../core/services/gateway-health-monitor'
import { liveLogger } from '../../core/services/live-logger'
import { globalThroughput } from '../../core/services/throughput-monitor'

export function registerAllIpcHandlers(
  db: DatabaseWrapper,
  getMainWindow: () => BrowserWindow | null
): {
  auth: AuthService
  campaigns: CampaignsService
  automation: AutomationService
  billing: BillingService
  audit: AuditService
  settings: SettingsService
  autoResponder: AutoResponderService
  gatewayManager: GatewayManager
  deviceManager: DeviceManager
} {
  const auth = new AuthService(db)
  const customers = new CustomersService(db)
  const imex = new ImportExportService(db)
  const segments = new SegmentsService(db)
  const templates = new TemplatesService(db)
  const deviceManager = new DeviceManager()
  const gatewayManager = new GatewayManager(db, {}, deviceManager)
  const campaigns = new CampaignsService(db, gatewayManager)
  const subscriptions = new SubscriptionsService(db)
  const billing = new BillingService(db)
  const automation = new AutomationService(db)
  const analytics = new AnalyticsService(db)
  const audit = new AuditService(db)
  const settings = new SettingsService(db)
  const autoResponder = new AutoResponderService(db, gatewayManager)
  const resellerBilling = new ResellerBillingService(db)
  const scripting = new ScriptingService(db)
  const gatewaysRepo = new GatewaysRepo(db)
  const routingRepo = new RoutingRepo(db)
  const optOut = new OptOutService(db)

  // Auth
  ipcMain.handle('auth:login', async (_e, email: string, password: string) => {
    return auth.login(email, password)
  })
  ipcMain.handle('auth:logout', async (_e, token: string) => {
    auth.logout(token)
    return true
  })
  ipcMain.handle('auth:checkSession', async (_e, token: string) => {
    return auth.validateSession(token)
  })

  // Customers / CRM
  ipcMain.handle('customers:list', async (_e, token: string, query?: string) => {
    const s = auth.authorize(token, 'contacts:read')
    return query ? customers.search(s.user.account_id, query) : customers.list(s.user.account_id)
  })
  ipcMain.handle(
    'customers:listPaginated',
    async (_e, token: string, opts: { query?: string; page?: number; pageSize?: number }) => {
      const s = auth.authorize(token, 'contacts:read')
      return customers.listPaginated(s.user.account_id, opts)
    }
  )
  ipcMain.handle('customers:create', async (_e, token: string, data: Record<string, unknown>) => {
    const s = auth.authorize(token, 'contacts:create')
    return customers.create({ ...data, account_id: s.user.account_id } as never)
  })
  ipcMain.handle('customers:update', async (_e, token: string, id: string, patch: Record<string, unknown>) => {
    auth.authorize(token, 'contacts:update')
    return customers.update(id, patch as never)
  })
  ipcMain.handle('customers:delete', async (_e, token: string, id: string) => {
    auth.authorize(token, 'contacts:delete')
    customers.softDelete(id)
    return true
  })
  ipcMain.handle('customers:history', async (_e, token: string, customerId: string) => {
    const s = auth.authorize(token, 'contacts:read')
    return customers.getHistory(s.user.account_id, customerId)
  })

  // Import / Export
  ipcMain.handle('contacts:import', async (_e, token: string, opts?: { deepClean?: boolean }) => {
    const s = auth.authorize(token, 'contacts:create')
    const win = getMainWindow()
    const res = await dialog.showOpenDialog(win!, {
      properties: ['openFile'],
      filters: [{ name: 'Spreadsheets', extensions: ['csv', 'xlsx', 'xls'] }],
    })
    if (res.canceled || res.filePaths.length === 0) return null
    const cfg = settings.get()
    return imex.importFromFile(
      s.user.account_id,
      res.filePaths[0],
      (done, total) => {
        win?.webContents.send('import:progress', { done, total })
      },
      { deepClean: opts?.deepClean, defaultCountry: cfg.defaultCountry }
    )
  })
  ipcMain.handle('contacts:export', async (_e, token: string, format: 'csv' | 'xlsx') => {
    const s = auth.authorize(token, 'contacts:read')
    const win = getMainWindow()
    const res = await dialog.showSaveDialog(win!, {
      defaultPath: `contacts.${format}`,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    })
    if (res.canceled || !res.filePath) return null
    const exported = imex.exportToFile(s.user.account_id, res.filePath, format)
    audit.log({
      account_id: s.user.account_id,
      actor_id: s.user.id,
      action: 'contacts.export',
      entity_type: 'customer',
      details: { format, count: exported },
    })
    return exported
  })

  // Segments
  ipcMain.handle('segments:list', async (_e, token: string) => {
    const s = auth.authorize(token, 'segments:read')
    return segments.list(s.user.account_id)
  })
  ipcMain.handle('segments:create', async (_e, token: string, name: string, rules: SegmentRules) => {
    const s = auth.authorize(token, 'segments:create')
    return segments.create({ account_id: s.user.account_id, name, rules })
  })
  ipcMain.handle('segments:evaluate', async (_e, token: string, id: string) => {
    auth.authorize(token, 'segments:read')
    return segments.evaluateSegment(id)
  })
  ipcMain.handle('segments:delete', async (_e, token: string, id: string) => {
    auth.authorize(token, 'segments:delete')
    segments.delete(id)
    return true
  })

  // Templates
  ipcMain.handle('templates:list', async (_e, token: string) => {
    const s = auth.authorize(token, 'templates:read')
    return templates.list(s.user.account_id)
  })
  ipcMain.handle('templates:create', async (_e, token: string, data: { name: string; body: string; category?: string }) => {
    const s = auth.authorize(token, 'templates:create')
    return templates.create({ account_id: s.user.account_id, ...data })
  })
  ipcMain.handle('templates:update', async (_e, token: string, id: string, data: { name?: string; body?: string; category?: string }) => {
    auth.authorize(token, 'templates:update')
    return templates.update(id, data)
  })
  ipcMain.handle('templates:delete', async (_e, token: string, id: string) => {
    auth.authorize(token, 'templates:delete')
    templates.delete(id)
    return true
  })

  // Campaigns
  ipcMain.handle('campaigns:list', async (_e, token: string) => {
    const s = auth.authorize(token, 'campaigns:read')
    return campaigns.list(s.user.account_id)
  })
  ipcMain.handle('campaigns:create', async (_e, token: string, data: Record<string, unknown>) => {
    const s = auth.authorize(token, 'campaigns:create')
    return campaigns.create({ ...data, account_id: s.user.account_id } as never)
  })
  ipcMain.handle('campaigns:launch', async (_e, token: string, id: string) => {
    const s = auth.authorize(token, 'campaigns:create')
    const count = campaigns.launch(id)
    audit.log({
      account_id: s.user.account_id,
      actor_id: s.user.id,
      action: 'campaigns.launch',
      entity_type: 'campaign',
      entity_id: id,
      details: { enqueued: count },
    })
    await campaigns.processQueueBatch(50)
    return count
  })
  ipcMain.handle('campaigns:schedule', async (_e, token: string, id: string, scheduledAt: string) => {
    auth.authorize(token, 'campaigns:create')
    campaigns.schedule(id, scheduledAt)
    return true
  })
  ipcMain.handle('campaigns:pause', async (_e, token: string, id: string) => {
    auth.authorize(token, 'campaigns:update')
    campaigns.pause(id)
    return true
  })
  ipcMain.handle('campaigns:abStats', async (_e, token: string, id: string) => {
    auth.authorize(token, 'campaigns:read')
    return campaigns.getAbTestStats(id)
  })

  // Two-Way SMS & Single Send
  ipcMain.handle('sms:threads', async (_e, token: string) => {
    const s = auth.authorize(token, 'sms:read')
    return customers.listInboxThreads(s.user.account_id)
  })
  ipcMain.handle('sms:threadMessages', async (_e, token: string, phone: string) => {
    const s = auth.authorize(token, 'sms:read')
    return customers.getThreadByPhone(s.user.account_id, phone)
  })
  ipcMain.handle('sms:sendDirect', async (_e, token: string, phone: string, body: string) => {
    const s = auth.authorize(token, 'sms:send')
    const res = await gatewayManager.send({ account_id: s.user.account_id, to: phone, body })
    if (res.status === 'sent') {
      customers.logCommunication({
        account_id: s.user.account_id,
        phone,
        direction: 'outbound',
        body,
        gateway_id: res.gatewayId,
        status: 'sent',
      })
    }
    return res
  })

  // Gateways (Modem, Android, SMS API)
  ipcMain.handle('gateways:list', async (_e, token: string) => {
    const s = auth.authorize(token, 'gateways:manage')
    return gatewaysRepo.list(s.user.account_id)
  })
  ipcMain.handle('gateways:create', async (_e, token: string, data: Record<string, unknown>) => {
    const s = auth.authorize(token, 'gateways:manage')
    const config = (data.config as Record<string, unknown>) ?? {}
    if (typeof config.authToken === 'string' && config.authToken) {
      config.authToken = encryptSecret(config.authToken)
    }
    if (typeof config.apiKey === 'string' && config.apiKey) {
      config.apiKey = encryptSecret(config.apiKey)
    }
    if (typeof config.apiSecret === 'string' && config.apiSecret) {
      config.apiSecret = encryptSecret(config.apiSecret)
    }
    if (typeof config.password === 'string' && config.password) {
      config.password = encryptSecret(config.password)
    }
    const created = gatewaysRepo.create({
      account_id: s.user.account_id,
      type: data.type as never,
      name: String(data.name ?? 'Gateway'),
      com_port_or_host: String(data.com_port_or_host ?? ''),
      config,
      priority: Number(data.priority ?? 10),
      rate_limit_per_min: Number(data.rate_limit_per_min ?? 20),
    })
    void deviceManager.registerDevice(created)
    return created
  })
  ipcMain.handle('gateways:delete', async (_e, token: string, id: string) => {
    auth.authorize(token, 'gateways:manage')
    await deviceManager.unregisterDevice(id)
    gatewaysRepo.delete(id)
    return true
  })
  ipcMain.handle('gateways:statuses', async (_e, token: string) => {
    auth.authorize(token, 'gateways:manage')
    return deviceManager.getAllStatuses()
  })
  ipcMain.handle('gateways:reconnect', async (_e, token: string, id: string) => {
    auth.authorize(token, 'gateways:manage')
    return deviceManager.reconnectDevice(id)
  })
  ipcMain.handle('gateways:autoScan', async (_e, token: string) => {
    auth.authorize(token, 'gateways:manage')
    return DeviceManager.autoDiscoverModems()
  })
  ipcMain.handle('gateways:diagnostics', async (_e, token: string, id: string) => {
    auth.authorize(token, 'gateways:manage')
    return deviceManager.getDeviceDiagnostics(id)
  })
  ipcMain.handle('gateways:sendAt', async (_e, token: string, id: string, cmd: string) => {
    auth.authorize(token, 'gateways:manage')
    return deviceManager.sendAtCommand(id, cmd)
  })
  ipcMain.handle('gateways:usage', async (_e, token: string, id: string) => {
    auth.authorize(token, 'gateways:manage')
    return gatewaysRepo.getUsage(id)
  })
  ipcMain.handle('routing:list', async (_e, token: string) => {
    const s = auth.authorize(token, 'gateways:manage')
    return routingRepo.list(s.user.account_id)
  })
  ipcMain.handle('routing:create', async (_e, token: string, data: Record<string, unknown>) => {
    const s = auth.authorize(token, 'gateways:manage')
    return routingRepo.create({
      account_id: s.user.account_id,
      country_calling_code: String(data.country_calling_code ?? '*'),
      gateway_id: String(data.gateway_id),
      priority: Number(data.priority ?? 1),
      cost_per_sms: Number(data.cost_per_sms ?? 0),
    })
  })
  ipcMain.handle('routing:toggle', async (_e, token: string, id: string, isActive: boolean) => {
    auth.authorize(token, 'gateways:manage')
    routingRepo.toggle(id, isActive)
    return true
  })
  ipcMain.handle('routing:delete', async (_e, token: string, id: string) => {
    auth.authorize(token, 'gateways:manage')
    routingRepo.delete(id)
    return true
  })
  ipcMain.handle('gateways:scanComPorts', async (_e, token: string) => {
    auth.authorize(token, 'gateways:manage')
    return GsmModemDriver.listComPorts()
  })
  ipcMain.handle('gateways:scanAndroidDevices', async (_e, token: string) => {
    auth.authorize(token, 'gateways:manage')
    return AndroidAdbDriver.listDevices()
  })
  ipcMain.handle('optout:list', async (_e, token: string) => {
    const s = auth.authorize(token, 'sms:read')
    return optOut.list(s.user.account_id)
  })

  // Subscriptions & Billing
  ipcMain.handle('subscriptions:listPlans', async (_e, token: string) => {
    const s = auth.authorize(token, 'subscriptions:read')
    return subscriptions.listPlans(s.user.account_id)
  })
  ipcMain.handle('subscriptions:createPlan', async (_e, token: string, data: Record<string, unknown>) => {
    const s = auth.authorize(token, 'subscriptions:create')
    return subscriptions.createPlan({ ...data, account_id: s.user.account_id } as never)
  })
  ipcMain.handle('subscriptions:list', async (_e, token: string) => {
    const s = auth.authorize(token, 'subscriptions:read')
    return subscriptions.list(s.user.account_id)
  })
  ipcMain.handle('subscriptions:subscribe', async (_e, token: string, data: Record<string, unknown>) => {
    const s = auth.authorize(token, 'subscriptions:create')
    return subscriptions.subscribe({ ...data, account_id: s.user.account_id } as never)
  })
  ipcMain.handle('subscriptions:renew', async (_e, token: string, id: string) => {
    auth.authorize(token, 'subscriptions:update')
    return subscriptions.renew(id)
  })
  ipcMain.handle('subscriptions:cancel', async (_e, token: string, id: string) => {
    auth.authorize(token, 'subscriptions:update')
    subscriptions.cancel(id)
    return true
  })
  ipcMain.handle('billing:list', async (_e, token: string) => {
    const s = auth.authorize(token, 'billing:read')
    return billing.list(s.user.account_id)
  })
  ipcMain.handle('billing:markPaid', async (_e, token: string, id: string) => {
    auth.authorize(token, 'billing:update')
    billing.markPaid(id)
    return true
  })

  // Automation
  ipcMain.handle('automation:listRules', async (_e, token: string) => {
    const s = auth.authorize(token, 'automation:read')
    return automation.listRules(s.user.account_id)
  })
  ipcMain.handle('automation:createRule', async (_e, token: string, data: Record<string, unknown>) => {
    const s = auth.authorize(token, 'automation:create')
    return automation.createRule({ ...data, account_id: s.user.account_id } as never)
  })
  ipcMain.handle('automation:deleteRule', async (_e, token: string, id: string) => {
    auth.authorize(token, 'automation:delete')
    automation.deleteRule(id)
    return true
  })

  // Analytics
  ipcMain.handle('analytics:overview', async (_e, token: string) => {
    const s = auth.authorize(token, 'analytics:read')
    return analytics.getOverview(s.user.account_id)
  })
  ipcMain.handle('analytics:gateways', async (_e, token: string) => {
    const s = auth.authorize(token, 'analytics:read')
    return analytics.getGatewayStats(s.user.account_id)
  })
  ipcMain.handle('analytics:timeSeries', async (_e, token: string, days = 14) => {
    const s = auth.authorize(token, 'analytics:read')
    return analytics.getTimeSeries(s.user.account_id, days)
  })
  ipcMain.handle('analytics:gatewayPerformance', async (_e, token: string) => {
    const s = auth.authorize(token, 'analytics:read')
    return analytics.getGatewayPerformance(s.user.account_id)
  })
  ipcMain.handle('analytics:costSummary', async (_e, token: string) => {
    const s = auth.authorize(token, 'analytics:read')
    const cfg = settings.get()
    return analytics.getCostSummary(s.user.account_id, cfg.baselineApiCost)
  })
  ipcMain.handle('analytics:costByCountry', async (_e, token: string) => {
    const s = auth.authorize(token, 'analytics:read')
    return analytics.getCostByCountry(s.user.account_id)
  })

  // Audit Log
  ipcMain.handle('audit:list', async (_e, token: string, limit = 200) => {
    const s = auth.authorize(token, 'analytics:read')
    return audit.list(s.user.account_id, limit)
  })

  // Auto-Responder
  ipcMain.handle('autoresponder:list', async (_e, token: string) => {
    const s = auth.authorize(token, 'automation:read')
    return autoResponder.listRules(s.user.account_id)
  })
  ipcMain.handle('autoresponder:create', async (_e, token: string, data: Record<string, unknown>) => {
    const s = auth.authorize(token, 'automation:create')
    return autoResponder.createRule({ ...data, account_id: s.user.account_id } as never)
  })
  ipcMain.handle('autoresponder:toggle', async (_e, token: string, id: string, isActive: boolean) => {
    auth.authorize(token, 'automation:update')
    autoResponder.toggleRule(id, isActive)
    return true
  })
  ipcMain.handle('autoresponder:delete', async (_e, token: string, id: string) => {
    auth.authorize(token, 'automation:delete')
    autoResponder.deleteRule(id)
    return true
  })

  // Global Settings & Backup/Restore
  ipcMain.handle('settings:get', async (_e, token: string) => {
    auth.authorize(token, 'gateways:manage')
    return settings.get()
  })
  ipcMain.handle('settings:update', async (_e, token: string, patch: Record<string, unknown>) => {
    const s = auth.authorize(token, 'gateways:manage')
    const updated = settings.update(patch as never)
    audit.log({
      account_id: s.user.account_id,
      actor_id: s.user.id,
      action: 'settings.update',
      entity_type: 'app_config',
      details: patch,
    })
    return updated
  })
  ipcMain.handle('settings:backup', async (_e, token: string) => {
    const s = auth.authorize(token, 'gateways:manage')
    const win = getMainWindow()
    const res = await dialog.showSaveDialog(win!, {
      defaultPath: `sender-crm-backup-${new Date().toISOString().slice(0, 10)}.db`,
      filters: [{ name: 'SQLite Database', extensions: ['db'] }],
    })
    if (res.canceled || !res.filePath) return null
    const bytes = settings.backupDatabase(res.filePath)
    audit.log({
      account_id: s.user.account_id,
      actor_id: s.user.id,
      action: 'database.backup',
      entity_type: 'database',
      details: { bytes },
    })
    return bytes
  })
  ipcMain.handle('settings:restore', async (_e, token: string) => {
    const s = auth.authorize(token, 'gateways:manage')
    const win = getMainWindow()
    const res = await dialog.showOpenDialog(win!, {
      properties: ['openFile'],
      filters: [{ name: 'SQLite Database', extensions: ['db'] }],
    })
    if (res.canceled || res.filePaths.length === 0) return false
    await settings.restoreDatabase(res.filePaths[0])
    audit.log({
      account_id: s.user.account_id,
      actor_id: s.user.id,
      action: 'database.restore',
      entity_type: 'database',
    })
    return true
  })

  // Configuration Backup & Restore (JSON / XML)
  ipcMain.handle('settings:exportConfig', async (_e, token: string, format: 'json' | 'xml' = 'json') => {
    const s = auth.authorize(token, 'gateways:manage')
    const win = getMainWindow()
    const ext = format === 'xml' ? 'xml' : 'json'
    const res = await dialog.showSaveDialog(win!, {
      defaultPath: `sender-config-${new Date().toISOString().slice(0, 10)}.${ext}`,
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    })
    if (res.canceled || !res.filePath) return null
    const content = settings.exportConfig(s.user.account_id, format)
    writeFileSync(res.filePath, content, 'utf8')
    audit.log({
      account_id: s.user.account_id,
      actor_id: s.user.id,
      action: 'config.export',
      entity_type: 'app_config',
      details: { format },
    })
    return res.filePath
  })
  ipcMain.handle('settings:importConfig', async (_e, token: string, format: 'json' | 'xml' = 'json') => {
    const s = auth.authorize(token, 'gateways:manage')
    const win = getMainWindow()
    const ext = format === 'xml' ? 'xml' : 'json'
    const res = await dialog.showOpenDialog(win!, {
      properties: ['openFile'],
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    })
    if (res.canceled || res.filePaths.length === 0) return null
    const content = readFileSync(res.filePaths[0], 'utf8')
    const summary = settings.importConfig(s.user.account_id, content, format)
    audit.log({
      account_id: s.user.account_id,
      actor_id: s.user.id,
      action: 'config.import',
      entity_type: 'app_config',
      details: { format, summary },
    })
    return summary
  })

  // Business System Connectors
  const queueService = new QueueService(db, gatewayManager)
  const excelConnector = new ExcelConnectorService(queueService)

  // Start gateway health monitor (5-min interval in production)
  const healthMonitor = new GatewayHealthMonitor(db, (gwId, name, error) => {
    const win = getMainWindow()
    if (win) {
      win.webContents.send('health:alert', { gatewayId: gwId, name, error })
    }
    liveLogger.error('HealthMonitor', `ALERT: Gateway "${name}" DOWN — ${error}`)
  })
  healthMonitor.start()

  // Forward live log entries to renderer
  liveLogger.on('entry', (entry) => {
    const win = getMainWindow()
    win?.webContents.send('logs:entry', entry)
  })

  // Throughput snapshot every 60 seconds
  setInterval(() => {
    globalThroughput.snapshot()
    const win = getMainWindow()
    win?.webContents.send('throughput:snapshot', globalThroughput.getHistory().at(-1))
  }, 60_000)

  ipcMain.handle('connectors:getConfig', async (_e, token: string, name: string) => {
    auth.authorize(token, 'gateways:manage')
    return settings.getConnectorConfig(name)
  })
  ipcMain.handle('connectors:setConfig', async (_e, token: string, name: string, cfg: Record<string, unknown>) => {
    const s = auth.authorize(token, 'gateways:manage')
    settings.setConnectorConfig(name, cfg)
    audit.log({
      account_id: s.user.account_id,
      actor_id: s.user.id,
      action: 'connector.configure',
      entity_type: 'app_config',
      details: { name },
    })
    return true
  })
  ipcMain.handle('connectors:excelImport', async (_e, token: string) => {
    const s = auth.authorize(token, 'campaigns:create')
    const win = getMainWindow()
    const res = await dialog.showOpenDialog(win!, {
      properties: ['openFile'],
      filters: [{ name: 'Excel / CSV', extensions: ['xlsx', 'xls', 'csv'] }],
    })
    if (res.canceled || res.filePaths.length === 0) return null
    const summary = excelConnector.importAndQueue(res.filePaths[0], s.user.account_id, settings.get().defaultCountry)
    audit.log({
      account_id: s.user.account_id,
      actor_id: s.user.id,
      action: 'connector.excel_import',
      entity_type: 'sms_message',
      details: { ...summary },
    })
    return summary
  })

  // ── Reseller Billing & White-Label ──────────────────────────────────────────
  ipcMain.handle('reseller:listClients', async (_e, token: string) => {
    const s = auth.authorize(token, 'gateways:manage')
    return resellerBilling.listClients(s.user.account_id)
  })
  ipcMain.handle('reseller:setPrice', async (_e, token: string, userId: string, price: number) => {
    auth.authorize(token, 'gateways:manage')
    resellerBilling.setResellPrice(userId, price)
    return true
  })
  ipcMain.handle('reseller:generateInvoice', async (_e, token: string, clientId: string, periodStart: string, periodEnd: string) => {
    auth.authorize(token, 'gateways:manage')
    return resellerBilling.generateInvoice(clientId, periodStart, periodEnd)
  })
  ipcMain.handle('reseller:getWhiteLabel', async (_e, token: string) => {
    auth.authorize(token, 'gateways:manage')
    return resellerBilling.getWhiteLabel()
  })
  ipcMain.handle('reseller:setWhiteLabel', async (_e, token: string, patch: Record<string, string>) => {
    auth.authorize(token, 'gateways:manage')
    return resellerBilling.setWhiteLabel(patch)
  })

  // ── Scripting Engine ────────────────────────────────────────────────────────
  ipcMain.handle('scripts:list', async (_e, token: string) => {
    const s = auth.authorize(token, 'gateways:manage')
    return scripting.list(s.user.account_id)
  })
  ipcMain.handle('scripts:create', async (_e, token: string, data: Record<string, unknown>) => {
    const s = auth.authorize(token, 'gateways:manage')
    return scripting.create({
      account_id: s.user.account_id,
      name: String(data.name ?? 'Script'),
      code: String(data.code ?? ''),
      hook: (data.hook as 'onBeforeSend' | 'onMessageReceived') ?? 'onBeforeSend',
    })
  })
  ipcMain.handle('scripts:update', async (_e, token: string, id: string, patch: Record<string, unknown>) => {
    auth.authorize(token, 'gateways:manage')
    return scripting.update(id, {
      name: patch.name !== undefined ? String(patch.name) : undefined,
      code: patch.code !== undefined ? String(patch.code) : undefined,
      hook: patch.hook as 'onBeforeSend' | 'onMessageReceived' | undefined,
    })
  })
  ipcMain.handle('scripts:toggle', async (_e, token: string, id: string, isActive: boolean) => {
    auth.authorize(token, 'gateways:manage')
    scripting.toggle(id, isActive)
    return true
  })
  ipcMain.handle('scripts:delete', async (_e, token: string, id: string) => {
    auth.authorize(token, 'gateways:manage')
    scripting.delete(id)
    return true
  })
  ipcMain.handle('scripts:test', async (_e, token: string, code: string, hook: string, ctx: Record<string, unknown>) => {
    auth.authorize(token, 'gateways:manage')
    return scripting.testSnippet(code, hook as 'onBeforeSend' | 'onMessageReceived', ctx)
  })

  // ── Live Logs & Throughput ──────────────────────────────────────────────────
  ipcMain.handle('logs:getBuffer', async (_e, token: string) => {
    auth.authorize(token, 'analytics:read')
    return liveLogger.getBuffer()
  })
  ipcMain.handle('logs:clearBuffer', async (_e, token: string) => {
    auth.authorize(token, 'gateways:manage')
    liveLogger.clearBuffer()
    return true
  })
  ipcMain.handle('throughput:getHistory', async (_e, token: string) => {
    auth.authorize(token, 'analytics:read')
    return globalThroughput.getHistory()
  })
  ipcMain.handle('health:checkAll', async (_e, token: string) => {
    auth.authorize(token, 'gateways:manage')
    return healthMonitor.checkAll()
  })

  return { auth, campaigns, automation, billing, audit, settings, autoResponder, gatewayManager, deviceManager }
}
