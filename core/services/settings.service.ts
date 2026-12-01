import { CountryCode } from 'libphonenumber-js'
import { readFileSync, writeFileSync } from 'fs'
import { DatabaseWrapper } from '../db/database'
import { GatewaysRepo, GatewayType } from '../db/repositories/gateways.repo'
import { RoutingRepo } from '../db/repositories/routing.repo'
import { TemplatesRepo } from '../db/repositories/templates.repo'

export interface GlobalSettings {
  defaultCountry: CountryCode
  maxThroughputPerSec: number
  retentionDays: number
  baselineApiCost: number
}

export type ConfigFormat = 'json' | 'xml'

export interface ExportedGateway {
  name: string
  type: GatewayType
  com_port_or_host: string
  config: Record<string, unknown>
  priority: number
  rate_limit_per_min: number
  is_active: number
}

export interface ExportedRoutingRule {
  country_calling_code: string
  gateway_name: string
  priority: number
  cost_per_sms: number
  is_active: number
}

export interface ExportedTemplate {
  name: string
  body: string
}

export interface ExportedConfig {
  schemaVersion: number
  exportedAt: string
  settings: GlobalSettings
  connectors: Record<string, Record<string, unknown>>
  gateways: ExportedGateway[]
  routingRules: ExportedRoutingRule[]
  templates: ExportedTemplate[]
}

export interface ConfigImportResult {
  imported: { gateways: number; routingRules: number; templates: number; connectors: number }
  skipped: { gateways: number; routingRules: number; templates: number }
}

const DEFAULTS: GlobalSettings = {
  defaultCountry: 'EG',
  maxThroughputPerSec: 10,
  retentionDays: 90,
  baselineApiCost: 0.01,
}

export class SettingsService {
  constructor(private db: DatabaseWrapper) {}

  get(): GlobalSettings {
    const rows = this.db.all<{ key: string; value: string }>('SELECT key, value FROM app_config')
    const map = new Map(rows.map((r) => [r.key, r.value]))
    return {
      defaultCountry: (map.get('defaultCountry') as CountryCode) ?? DEFAULTS.defaultCountry,
      maxThroughputPerSec: Number(map.get('maxThroughputPerSec') ?? DEFAULTS.maxThroughputPerSec),
      retentionDays: Number(map.get('retentionDays') ?? DEFAULTS.retentionDays),
      baselineApiCost: Number(map.get('baselineApiCost') ?? DEFAULTS.baselineApiCost),
    }
  }

  update(patch: Partial<GlobalSettings>): GlobalSettings {
    const entries = Object.entries(patch).filter(([, v]) => v !== undefined)
    this.db.transaction(() => {
      for (const [k, v] of entries) {
        this.db.run(
          'INSERT INTO app_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
          [k, String(v)]
        )
      }
    })
    return this.get()
  }

  setConnectorConfig(name: string, config: Record<string, unknown>): void {
    this.db.run(
      'INSERT INTO app_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [`connector:${name}`, JSON.stringify(config)]
    )
  }

  getConnectorConfig<T extends Record<string, unknown> = Record<string, unknown>>(name: string): T | null {
    const row = this.db.get<{ value: string }>('SELECT value FROM app_config WHERE key = ?', [`connector:${name}`])
    if (!row) return null
    try {
      return JSON.parse(row.value) as T
    } catch {
      return null
    }
  }

  listConnectorConfigs(): Record<string, Record<string, unknown>> {
    const rows = this.db.all<{ key: string; value: string }>(
      "SELECT key, value FROM app_config WHERE key LIKE 'connector:%'"
    )
    const out: Record<string, Record<string, unknown>> = {}
    for (const r of rows) {
      const name = r.key.slice('connector:'.length)
      try {
        out[name] = JSON.parse(r.value)
      } catch {
        // ignore malformed entry
      }
    }
    return out
  }

  exportConfig(accountId: string, format: ConfigFormat = 'json'): string {
    const gwRepo = new GatewaysRepo(this.db)
    const routingRepo = new RoutingRepo(this.db)
    const tmplRepo = new TemplatesRepo(this.db)

    const gateways = gwRepo.list(accountId)
    const gwNameById = new Map(gateways.map((g) => [g.id, g.name]))

    const payload: ExportedConfig = {
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      settings: this.get(),
      connectors: this.listConnectorConfigs(),
      gateways: gateways.map((g) => {
        let parsedCfg: Record<string, unknown> = {}
        try {
          parsedCfg = JSON.parse(g.config_json || '{}')
        } catch {
          parsedCfg = {}
        }
        return {
          name: g.name,
          type: g.type,
          com_port_or_host: g.com_port_or_host,
          config: parsedCfg,
          priority: g.priority,
          rate_limit_per_min: g.rate_limit_per_min,
          is_active: g.is_active,
        }
      }),
      routingRules: routingRepo
        .list(accountId)
        .filter((r) => gwNameById.has(r.gateway_id))
        .map((r) => ({
          country_calling_code: r.country_calling_code,
          gateway_name: gwNameById.get(r.gateway_id)!,
          priority: r.priority,
          cost_per_sms: r.cost_per_sms,
          is_active: r.is_active,
        })),
      templates: tmplRepo.list(accountId).map((t) => ({
        name: t.name,
        body: t.body,
      })),
    }

    if (format === 'xml') {
      return serializeConfigToXml(payload)
    }
    return JSON.stringify(payload, null, 2)
  }

  importConfig(accountId: string, content: string, format: ConfigFormat = 'json'): ConfigImportResult {
    const raw = format === 'xml' ? parseConfigFromXml(content) : JSON.parse(content)
    const cfg = validateExportedConfig(raw)

    const gwRepo = new GatewaysRepo(this.db)
    const routingRepo = new RoutingRepo(this.db)
    const tmplRepo = new TemplatesRepo(this.db)

    const result: ConfigImportResult = {
      imported: { gateways: 0, routingRules: 0, templates: 0, connectors: 0 },
      skipped: { gateways: 0, routingRules: 0, templates: 0 },
    }

    this.db.transaction(() => {
      if (cfg.settings) {
        this.update(cfg.settings)
      }

      if (cfg.connectors) {
        for (const [name, cCfg] of Object.entries(cfg.connectors)) {
          this.setConnectorConfig(name, cCfg)
          result.imported.connectors++
        }
      }

      const existingGws = gwRepo.list(accountId)
      const gwByName = new Map(existingGws.map((g) => [g.name, g]))

      for (const gw of cfg.gateways) {
        if (gwByName.has(gw.name)) {
          result.skipped.gateways++
          continue
        }
        const created = gwRepo.create({
          account_id: accountId,
          type: gw.type,
          name: gw.name,
          com_port_or_host: gw.com_port_or_host,
          config: gw.config,
          priority: gw.priority,
          rate_limit_per_min: gw.rate_limit_per_min,
        })
        if (gw.is_active === 0) {
          gwRepo.setActive(created.id, false)
        }
        gwByName.set(created.name, created)
        result.imported.gateways++
      }

      const existingRules = routingRepo.list(accountId)
      const ruleKeys = new Set(existingRules.map((r) => `${r.country_calling_code}::${r.gateway_id}`))

      for (const rule of cfg.routingRules) {
        const gw = gwByName.get(rule.gateway_name)
        if (!gw) {
          result.skipped.routingRules++
          continue
        }
        const key = `${rule.country_calling_code}::${gw.id}`
        if (ruleKeys.has(key)) {
          result.skipped.routingRules++
          continue
        }
        const created = routingRepo.create({
          account_id: accountId,
          country_calling_code: rule.country_calling_code,
          gateway_id: gw.id,
          priority: rule.priority,
          cost_per_sms: rule.cost_per_sms,
        })
        if (rule.is_active === 0) {
          routingRepo.toggle(created.id, false)
        }
        ruleKeys.add(key)
        result.imported.routingRules++
      }

      const existingTmpls = new Set(tmplRepo.list(accountId).map((t) => t.name))
      for (const tmpl of cfg.templates) {
        if (existingTmpls.has(tmpl.name)) {
          result.skipped.templates++
          continue
        }
        tmplRepo.create({ account_id: accountId, name: tmpl.name, body: tmpl.body })
        existingTmpls.add(tmpl.name)
        result.imported.templates++
      }
    })

    return result
  }

  backupDatabase(targetPath: string): number {
    const bytes = this.db.exportBytes()
    writeFileSync(targetPath, Buffer.from(bytes))
    return bytes.length
  }

  async restoreDatabase(sourcePath: string): Promise<void> {
    const buf = readFileSync(sourcePath)
    await this.db.restoreFromBytes(new Uint8Array(buf))
  }
}

function validateExportedConfig(raw: unknown): ExportedConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Invalid configuration schema: root must be an object')
  }
  const obj = raw as Record<string, unknown>
  if (typeof obj.schemaVersion !== 'number' || obj.schemaVersion < 1) {
    throw new Error('Invalid configuration schema: missing or invalid schemaVersion')
  }
  if (!Array.isArray(obj.gateways) || !Array.isArray(obj.routingRules) || !Array.isArray(obj.templates)) {
    throw new Error('Invalid configuration schema: gateways, routingRules, and templates must be arrays')
  }
  return {
    schemaVersion: obj.schemaVersion,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    settings: (obj.settings as GlobalSettings) ?? DEFAULTS,
    connectors: (obj.connectors as Record<string, Record<string, unknown>>) ?? {},
    gateways: obj.gateways as ExportedGateway[],
    routingRules: obj.routingRules as ExportedRoutingRule[],
    templates: obj.templates as ExportedTemplate[],
  }
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function unescapeXml(str: string): string {
  return str
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&')
}

function valueToXml(tag: string, value: unknown, indent = '  '): string {
  if (value === null || value === undefined) {
    return `${indent}<${tag} type="null" />`
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return `${indent}<${tag} type="array" />`
    const children = value.map((item) => valueToXml('item', item, indent + '  ')).join('\n')
    return `${indent}<${tag} type="array">\n${children}\n${indent}</${tag}>`
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
    if (entries.length === 0) return `${indent}<${tag} type="object" />`
    const children = entries
      .map(([k, v]) => {
        const safeKey = /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(k) ? k : `entry`
        const keyAttr = safeKey !== k ? ` key="${escapeXml(k)}"` : ''
        return valueToXmlWithAttr(safeKey, keyAttr, v, indent + '  ')
      })
      .join('\n')
    return `${indent}<${tag} type="object">\n${children}\n${indent}</${tag}>`
  }
  const type = typeof value
  return `${indent}<${tag} type="${type}">${escapeXml(String(value))}</${tag}>`
}

function valueToXmlWithAttr(tag: string, extraAttr: string, value: unknown, indent: string): string {
  const rendered = valueToXml(tag, value, indent)
  if (!extraAttr) return rendered
  return rendered.replace(`<${tag} `, `<${tag}${extraAttr} `)
}

function serializeConfigToXml(cfg: ExportedConfig): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n${valueToXml('senderConfig', cfg, '')}`
}

function parseConfigFromXml(xml: string): unknown {
  const trimmed = xml.replace(/<\?xml[\s\S]*?\?>/i, '').trim()
  if (!trimmed.startsWith('<senderConfig')) {
    throw new Error('Invalid configuration schema: XML root must be <senderConfig>')
  }

  let pos = 0

  function skipWs() {
    while (pos < trimmed.length && /\s/.test(trimmed[pos])) pos++
  }

  function parseNode(): { tag: string; attrs: Record<string, string>; value: unknown } {
    skipWs()
    if (trimmed[pos] !== '<') throw new Error('Invalid XML syntax')
    pos++ // '<'
    const tagEnd = trimmed.slice(pos).search(/[\s/>]/)
    const tag = trimmed.slice(pos, pos + tagEnd)
    pos += tagEnd

    const attrs: Record<string, string> = {}
    while (pos < trimmed.length) {
      skipWs()
      if (trimmed.startsWith('/>', pos)) {
        pos += 2
        return { tag, attrs, value: emptyValueForType(attrs.type) }
      }
      if (trimmed[pos] === '>') {
        pos++
        break
      }
      const eqIdx = trimmed.indexOf('=', pos)
      const attrName = trimmed.slice(pos, eqIdx).trim()
      pos = eqIdx + 1
      skipWs()
      const quote = trimmed[pos]
      pos++
      const closeQ = trimmed.indexOf(quote, pos)
      attrs[attrName] = unescapeXml(trimmed.slice(pos, closeQ))
      pos = closeQ + 1
    }

    const type = attrs.type ?? 'string'
    if (type === 'array') {
      const arr: unknown[] = []
      while (true) {
        skipWs()
        if (trimmed.startsWith(`</${tag}>`, pos)) {
          pos += `</${tag}>`.length
          return { tag, attrs, value: arr }
        }
        arr.push(parseNode().value)
      }
    }
    if (type === 'object') {
      const obj: Record<string, unknown> = {}
      while (true) {
        skipWs()
        if (trimmed.startsWith(`</${tag}>`, pos)) {
          pos += `</${tag}>`.length
          return { tag, attrs, value: obj }
        }
        const child = parseNode()
        const key = child.attrs.key ?? child.tag
        obj[key] = child.value
      }
    }

    const closeTag = `</${tag}>`
    const closeIdx = trimmed.indexOf(closeTag, pos)
    if (closeIdx === -1) throw new Error(`Unclosed XML tag: ${tag}`)
    const text = unescapeXml(trimmed.slice(pos, closeIdx))
    pos = closeIdx + closeTag.length

    if (type === 'number') return { tag, attrs, value: Number(text) }
    if (type === 'boolean') return { tag, attrs, value: text === 'true' }
    if (type === 'null') return { tag, attrs, value: null }
    return { tag, attrs, value: text }
  }

  function emptyValueForType(type?: string): unknown {
    if (type === 'array') return []
    if (type === 'object') return {}
    if (type === 'null') return null
    return ''
  }

  return parseNode().value
}
