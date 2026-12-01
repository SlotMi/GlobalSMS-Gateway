import { contextBridge, ipcRenderer } from 'electron'

const invoke = (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args)

contextBridge.exposeInMainWorld('api', {
  auth: {
    login: (email: string, password: string) => invoke('auth:login', email, password),
    logout: (token: string) => invoke('auth:logout', token),
    checkSession: (token: string) => invoke('auth:checkSession', token),
  },
  customers: {
    list: (token: string, query?: string) => invoke('customers:list', token, query),
    listPaginated: (token: string, opts: { query?: string; page?: number; pageSize?: number }) =>
      invoke('customers:listPaginated', token, opts),
    create: (token: string, data: Record<string, unknown>) => invoke('customers:create', token, data),
    update: (token: string, id: string, patch: Record<string, unknown>) => invoke('customers:update', token, id, patch),
    delete: (token: string, id: string) => invoke('customers:delete', token, id),
    history: (token: string, id: string) => invoke('customers:history', token, id),
  },
  contacts: {
    importFile: (token: string, opts?: { deepClean?: boolean }) => invoke('contacts:import', token, opts),
    exportFile: (token: string, format: 'csv' | 'xlsx') => invoke('contacts:export', token, format),
  },
  segments: {
    list: (token: string) => invoke('segments:list', token),
    create: (token: string, name: string, rules: unknown) => invoke('segments:create', token, name, rules),
    evaluate: (token: string, id: string) => invoke('segments:evaluate', token, id),
    delete: (token: string, id: string) => invoke('segments:delete', token, id),
  },
  templates: {
    list: (token: string) => invoke('templates:list', token),
    create: (token: string, data: unknown) => invoke('templates:create', token, data),
    update: (token: string, id: string, data: unknown) => invoke('templates:update', token, id, data),
    delete: (token: string, id: string) => invoke('templates:delete', token, id),
  },
  campaigns: {
    list: (token: string) => invoke('campaigns:list', token),
    create: (token: string, data: unknown) => invoke('campaigns:create', token, data),
    launch: (token: string, id: string) => invoke('campaigns:launch', token, id),
    schedule: (token: string, id: string, scheduledAt: string) => invoke('campaigns:schedule', token, id, scheduledAt),
    pause: (token: string, id: string) => invoke('campaigns:pause', token, id),
    abStats: (token: string, id: string) => invoke('campaigns:abStats', token, id),
  },
  sms: {
    threads: (token: string) => invoke('sms:threads', token),
    threadMessages: (token: string, phone: string) => invoke('sms:threadMessages', token, phone),
    sendDirect: (token: string, phone: string, body: string) => invoke('sms:sendDirect', token, phone, body),
    onInbound: (cb: (evt: unknown) => void) => {
      const listener = (_e: unknown, payload: unknown) => cb(payload)
      ipcRenderer.on('sms:inbound', listener)
      return () => ipcRenderer.removeListener('sms:inbound', listener)
    },
    onDlr: (cb: (evt: unknown) => void) => {
      const listener = (_e: unknown, payload: unknown) => cb(payload)
      ipcRenderer.on('sms:dlr', listener)
      return () => ipcRenderer.removeListener('sms:dlr', listener)
    },
  },
  gateways: {
    list: (token: string) => invoke('gateways:list', token),
    create: (token: string, data: unknown) => invoke('gateways:create', token, data),
    delete: (token: string, id: string) => invoke('gateways:delete', token, id),
    scanComPorts: (token: string) => invoke('gateways:scanComPorts', token),
    scanAndroidDevices: (token: string) => invoke('gateways:scanAndroidDevices', token),
    optOutList: (token: string) => invoke('optout:list', token),
    statuses: (token: string) => invoke('gateways:statuses', token),
    reconnect: (token: string, id: string) => invoke('gateways:reconnect', token, id),
    autoScan: (token: string) => invoke('gateways:autoScan', token),
    diagnostics: (token: string, id: string) => invoke('gateways:diagnostics', token, id),
    sendAt: (token: string, id: string, cmd: string) => invoke('gateways:sendAt', token, id, cmd),
    usage: (token: string, id: string) => invoke('gateways:usage', token, id),
    onStatus: (cb: (evt: unknown) => void) => {
      const listener = (_e: unknown, payload: unknown) => cb(payload)
      ipcRenderer.on('gateways:status', listener)
      return () => ipcRenderer.removeListener('gateways:status', listener)
    },
    onAtLog: (cb: (evt: unknown) => void) => {
      const listener = (_e: unknown, payload: unknown) => cb(payload)
      ipcRenderer.on('gateways:atLog', listener)
      return () => ipcRenderer.removeListener('gateways:atLog', listener)
    },
  },
  routing: {
    list: (token: string) => invoke('routing:list', token),
    create: (token: string, data: unknown) => invoke('routing:create', token, data),
    toggle: (token: string, id: string, isActive: boolean) => invoke('routing:toggle', token, id, isActive),
    delete: (token: string, id: string) => invoke('routing:delete', token, id),
  },
  subscriptions: {
    listPlans: (token: string) => invoke('subscriptions:listPlans', token),
    createPlan: (token: string, data: unknown) => invoke('subscriptions:createPlan', token, data),
    list: (token: string) => invoke('subscriptions:list', token),
    subscribe: (token: string, data: unknown) => invoke('subscriptions:subscribe', token, data),
    renew: (token: string, id: string) => invoke('subscriptions:renew', token, id),
    cancel: (token: string, id: string) => invoke('subscriptions:cancel', token, id),
  },
  billing: {
    list: (token: string) => invoke('billing:list', token),
    markPaid: (token: string, id: string) => invoke('billing:markPaid', token, id),
  },
  automation: {
    listRules: (token: string) => invoke('automation:listRules', token),
    createRule: (token: string, data: unknown) => invoke('automation:createRule', token, data),
    deleteRule: (token: string, id: string) => invoke('automation:deleteRule', token, id),
  },
  analytics: {
    overview: (token: string) => invoke('analytics:overview', token),
    gateways: (token: string) => invoke('analytics:gateways', token),
    timeSeries: (token: string, days?: number) => invoke('analytics:timeSeries', token, days),
    gatewayPerformance: (token: string) => invoke('analytics:gatewayPerformance', token),
    costSummary: (token: string) => invoke('analytics:costSummary', token),
    costByCountry: (token: string) => invoke('analytics:costByCountry', token),
  },
  audit: {
    list: (token: string, limit?: number) => invoke('audit:list', token, limit),
  },
  autoresponder: {
    list: (token: string) => invoke('autoresponder:list', token),
    create: (token: string, data: unknown) => invoke('autoresponder:create', token, data),
    toggle: (token: string, id: string, isActive: boolean) => invoke('autoresponder:toggle', token, id, isActive),
    delete: (token: string, id: string) => invoke('autoresponder:delete', token, id),
  },
  settings: {
    get: (token: string) => invoke('settings:get', token),
    update: (token: string, patch: Record<string, unknown>) => invoke('settings:update', token, patch),
    backup: (token: string) => invoke('settings:backup', token),
    restore: (token: string) => invoke('settings:restore', token),
    exportConfig: (token: string, format: 'json' | 'xml') => invoke('settings:exportConfig', token, format),
    importConfig: (token: string, format: 'json' | 'xml') => invoke('settings:importConfig', token, format),
  },
  connectors: {
    getConfig: (token: string, name: string) => invoke('connectors:getConfig', token, name),
    setConfig: (token: string, name: string, cfg: Record<string, unknown>) => invoke('connectors:setConfig', token, name, cfg),
    excelImport: (token: string) => invoke('connectors:excelImport', token),
  },
  reseller: {
    listClients: (token: string) => invoke('reseller:listClients', token),
    setPrice: (token: string, userId: string, price: number) => invoke('reseller:setPrice', token, userId, price),
    generateInvoice: (token: string, clientId: string, periodStart: string, periodEnd: string) =>
      invoke('reseller:generateInvoice', token, clientId, periodStart, periodEnd),
    getWhiteLabel: (token: string) => invoke('reseller:getWhiteLabel', token),
    setWhiteLabel: (token: string, patch: Record<string, string>) => invoke('reseller:setWhiteLabel', token, patch),
  },
  scripts: {
    list: (token: string) => invoke('scripts:list', token),
    create: (token: string, data: unknown) => invoke('scripts:create', token, data),
    update: (token: string, id: string, patch: unknown) => invoke('scripts:update', token, id, patch),
    toggle: (token: string, id: string, isActive: boolean) => invoke('scripts:toggle', token, id, isActive),
    delete: (token: string, id: string) => invoke('scripts:delete', token, id),
    test: (token: string, code: string, hook: string, ctx: unknown) => invoke('scripts:test', token, code, hook, ctx),
  },
  logs: {
    getBuffer: (token: string) => invoke('logs:getBuffer', token),
    clearBuffer: (token: string) => invoke('logs:clearBuffer', token),
    onEntry: (cb: (entry: unknown) => void) => {
      const listener = (_e: unknown, entry: unknown) => cb(entry)
      ipcRenderer.on('logs:entry', listener)
      return () => ipcRenderer.removeListener('logs:entry', listener)
    },
  },
  throughput: {
    getHistory: (token: string) => invoke('throughput:getHistory', token),
    onSnapshot: (cb: (snap: unknown) => void) => {
      const listener = (_e: unknown, snap: unknown) => cb(snap)
      ipcRenderer.on('throughput:snapshot', listener)
      return () => ipcRenderer.removeListener('throughput:snapshot', listener)
    },
  },
  health: {
    checkAll: (token: string) => invoke('health:checkAll', token),
    onAlert: (cb: (alert: unknown) => void) => {
      const listener = (_e: unknown, alert: unknown) => cb(alert)
      ipcRenderer.on('health:alert', listener)
      return () => ipcRenderer.removeListener('health:alert', listener)
    },
  },
})
