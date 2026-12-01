export interface UserSession {
  token: string
  user: {
    id: string
    account_id: string
    email: string
    name: string
    role: string
  }
}

declare global {
  interface Window {
    api: {
      auth: {
        login: (email: string, password: string) => Promise<UserSession | null>
        logout: (token: string) => Promise<boolean>
        checkSession: (token: string) => Promise<UserSession | null>
      }
      customers: {
        list: (token: string, query?: string) => Promise<any[]>
        listPaginated: (token: string, opts: { query?: string; page?: number; pageSize?: number }) => Promise<{ rows: any[]; total: number }>
        create: (token: string, data: Record<string, unknown>) => Promise<any>
        update: (token: string, id: string, patch: Record<string, unknown>) => Promise<any>
        delete: (token: string, id: string) => Promise<boolean>
        history: (token: string, id: string) => Promise<any[]>
      }
      contacts: {
        importFile: (token: string, opts?: { deepClean?: boolean }) => Promise<any>
        exportFile: (token: string, format: 'csv' | 'xlsx') => Promise<number | null>
      }
      segments: {
        list: (token: string) => Promise<any[]>
        create: (token: string, name: string, rules: unknown) => Promise<any>
        evaluate: (token: string, id: string) => Promise<any[]>
        delete: (token: string, id: string) => Promise<boolean>
      }
      templates: {
        list: (token: string) => Promise<any[]>
        create: (token: string, data: unknown) => Promise<any>
        update: (token: string, id: string, data: unknown) => Promise<any>
        delete: (token: string, id: string) => Promise<boolean>
      }
      campaigns: {
        list: (token: string) => Promise<any[]>
        create: (token: string, data: unknown) => Promise<any>
        launch: (token: string, id: string) => Promise<number>
        schedule: (token: string, id: string, scheduledAt: string) => Promise<boolean>
        pause: (token: string, id: string) => Promise<boolean>
        abStats: (token: string, id: string) => Promise<any>
      }
      sms: {
        threads: (token: string) => Promise<any[]>
        threadMessages: (token: string, phone: string) => Promise<any[]>
        sendDirect: (token: string, phone: string, body: string) => Promise<any>
        onInbound: (cb: (evt: any) => void) => () => void
        onDlr: (cb: (evt: any) => void) => () => void
      }
      gateways: {
        list: (token: string) => Promise<any[]>
        create: (token: string, data: unknown) => Promise<any>
        delete: (token: string, id: string) => Promise<boolean>
        scanComPorts: (token: string) => Promise<{ path: string; manufacturer?: string }[]>
        scanAndroidDevices: (token: string) => Promise<{ id: string; type: string }[]>
        optOutList: (token: string) => Promise<any[]>
        statuses: (token: string) => Promise<any[]>
        reconnect: (token: string, id: string) => Promise<boolean>
        autoScan: (token: string) => Promise<any[]>
        diagnostics: (token: string, id: string) => Promise<any>
        sendAt: (token: string, id: string, cmd: string) => Promise<string[]>
        onStatus: (cb: (evt: any) => void) => () => void
        onAtLog: (cb: (evt: any) => void) => () => void
      }
      routing: {
        list: (token: string) => Promise<any[]>
        create: (token: string, data: unknown) => Promise<any>
        toggle: (token: string, id: string, isActive: boolean) => Promise<boolean>
        delete: (token: string, id: string) => Promise<boolean>
      }
      subscriptions: {
        listPlans: (token: string) => Promise<any[]>
        createPlan: (token: string, data: unknown) => Promise<any>
        list: (token: string) => Promise<any[]>
        subscribe: (token: string, data: unknown) => Promise<any>
        renew: (token: string, id: string) => Promise<any>
        cancel: (token: string, id: string) => Promise<boolean>
      }
      billing: {
        list: (token: string) => Promise<any[]>
        markPaid: (token: string, id: string) => Promise<boolean>
      }
      automation: {
        listRules: (token: string) => Promise<any[]>
        createRule: (token: string, data: unknown) => Promise<any>
        deleteRule: (token: string, id: string) => Promise<boolean>
      }
      analytics: {
        overview: (token: string) => Promise<any>
        gateways: (token: string) => Promise<any[]>
        timeSeries: (token: string, days?: number) => Promise<any[]>
        gatewayPerformance: (token: string) => Promise<any[]>
        costSummary: (token: string) => Promise<any>
        costByCountry: (token: string) => Promise<any[]>
      }
      audit: {
        list: (token: string, limit?: number) => Promise<any[]>
      }
      autoresponder: {
        list: (token: string) => Promise<any[]>
        create: (token: string, data: unknown) => Promise<any>
        toggle: (token: string, id: string, isActive: boolean) => Promise<boolean>
        delete: (token: string, id: string) => Promise<boolean>
      }
      settings: {
        get: (token: string) => Promise<any>
        update: (token: string, patch: Record<string, unknown>) => Promise<any>
        backup: (token: string) => Promise<number | null>
        restore: (token: string) => Promise<boolean>
        exportConfig: (token: string, format: 'json' | 'xml') => Promise<string | null>
        importConfig: (token: string, format: 'json' | 'xml') => Promise<any>
      }
      connectors: {
        getConfig: (token: string, name: string) => Promise<Record<string, unknown> | null>
        setConfig: (token: string, name: string, cfg: Record<string, unknown>) => Promise<boolean>
        excelImport: (token: string) => Promise<{ totalRows: number; enqueued: number; skipped: number; errors: string[] } | null>
      }
      reseller: {
        listClients: (token: string) => Promise<any[]>
        setPrice: (token: string, userId: string, price: number) => Promise<boolean>
        generateInvoice: (token: string, clientId: string, periodStart: string, periodEnd: string) => Promise<any>
        getWhiteLabel: (token: string) => Promise<{ appName: string; logoDataUrl: string; primaryColor: string; supportEmail: string }>
        setWhiteLabel: (token: string, patch: Record<string, string>) => Promise<any>
      }
      scripts: {
        list: (token: string) => Promise<any[]>
        create: (token: string, data: unknown) => Promise<any>
        update: (token: string, id: string, patch: unknown) => Promise<any>
        toggle: (token: string, id: string, isActive: boolean) => Promise<boolean>
        delete: (token: string, id: string) => Promise<boolean>
        test: (token: string, code: string, hook: string, ctx: unknown) => Promise<any>
      }
      logs: {
        getBuffer: (token: string) => Promise<any[]>
        clearBuffer: (token: string) => Promise<boolean>
        onEntry: (cb: (entry: unknown) => void) => () => void
      }
      throughput: {
        getHistory: (token: string) => Promise<any[]>
        onSnapshot: (cb: (snap: unknown) => void) => () => void
      }
      health: {
        checkAll: (token: string) => Promise<any[]>
        onAlert: (cb: (alert: unknown) => void) => () => void
      }
    }
  }
}
