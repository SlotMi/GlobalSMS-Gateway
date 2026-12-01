import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createDatabase, DatabaseWrapper } from '../../../core/db/database'
import { runMigrations } from '../../../core/db/migrations'
import { GatewaysRepo } from '../../../core/db/repositories/gateways.repo'
import { RoutingRepo } from '../../../core/db/repositories/routing.repo'
import { TemplatesRepo } from '../../../core/db/repositories/templates.repo'
import { SettingsService } from '../../../core/services/settings.service'

describe('Configuration Backup & Restore (JSON/XML)', () => {
  let db: DatabaseWrapper
  let settings: SettingsService
  let gwRepo: GatewaysRepo
  let routingRepo: RoutingRepo
  let tmplRepo: TemplatesRepo
  const accountId = 'acc-1'

  beforeEach(async () => {
    db = await createDatabase(':memory:')
    runMigrations(db)
    db.run('INSERT INTO accounts (id, name) VALUES (?, ?)', [accountId, 'Default'])
    settings = new SettingsService(db)
    gwRepo = new GatewaysRepo(db)
    routingRepo = new RoutingRepo(db)
    tmplRepo = new TemplatesRepo(db)
  })

  afterEach(() => {
    db.close()
  })

  function seedSampleConfig() {
    settings.update({
      defaultCountry: 'US',
      maxThroughputPerSec: 25,
      retentionDays: 60,
      baselineApiCost: 0.015,
    })
    settings.setConnectorConfig('sql', { enabled: true, connectionString: 'mysql://user:pass@localhost/db', intervalSec: 10 })
    const gw1 = gwRepo.create({
      account_id: accountId,
      type: 'gsm_modem',
      name: 'Modem EG-1',
      com_port_or_host: 'COM3',
      config: { baudRate: 115200, dailyLimit: 500, monthlyLimit: 10000 },
      priority: 1,
      rate_limit_per_min: 15,
    })
    const gw2 = gwRepo.create({
      account_id: accountId,
      type: 'sms_api',
      name: 'Twilio US',
      com_port_or_host: 'api.twilio.com',
      config: { provider: 'twilio', costPerSms: 0.0075 },
      priority: 2,
      rate_limit_per_min: 100,
    })
    routingRepo.create({
      account_id: accountId,
      country_calling_code: '+20',
      gateway_id: gw1.id,
      priority: 1,
      cost_per_sms: 0,
    })
    routingRepo.create({
      account_id: accountId,
      country_calling_code: '*',
      gateway_id: gw2.id,
      priority: 2,
      cost_per_sms: 0.0075,
    })
    tmplRepo.create({
      account_id: accountId,
      name: 'Welcome',
      body: 'Hello {{name}} & welcome <friend>!',
    })
  }

  it('exports and imports full configuration in JSON format and prevents duplicates', async () => {
    seedSampleConfig()
    const json = settings.exportConfig(accountId, 'json')
    const parsed = JSON.parse(json)
    expect(parsed.schemaVersion).toBe(1)
    expect(parsed.gateways).toHaveLength(2)
    expect(parsed.routingRules).toHaveLength(2)
    expect(parsed.templates).toHaveLength(1)
    expect(parsed.connectors.sql.connectionString).toBe('mysql://user:pass@localhost/db')

    // Restore into a fresh database
    const db2 = await createDatabase(':memory:')
    runMigrations(db2)
    db2.run('INSERT INTO accounts (id, name) VALUES (?, ?)', [accountId, 'Default'])
    const settings2 = new SettingsService(db2)

    const first = settings2.importConfig(accountId, json, 'json')
    expect(first.imported.gateways).toBe(2)
    expect(first.imported.routingRules).toBe(2)
    expect(first.imported.templates).toBe(1)
    expect(settings2.get().defaultCountry).toBe('US')
    expect(settings2.get().maxThroughputPerSec).toBe(25)
    expect(settings2.getConnectorConfig('sql')).toEqual({
      enabled: true,
      connectionString: 'mysql://user:pass@localhost/db',
      intervalSec: 10,
    })

    // Re-importing the exact same config must skip duplicates
    const second = settings2.importConfig(accountId, json, 'json')
    expect(second.imported.gateways).toBe(0)
    expect(second.skipped.gateways).toBe(2)
    expect(second.imported.routingRules).toBe(0)
    expect(second.skipped.routingRules).toBe(2)
    expect(second.imported.templates).toBe(0)
    expect(second.skipped.templates).toBe(1)
    db2.close()
  })

  it('exports and imports full configuration in XML format preserving special characters', async () => {
    seedSampleConfig()
    const xml = settings.exportConfig(accountId, 'xml')
    expect(xml.startsWith('<?xml')).toBe(true)
    expect(xml).toContain('<senderConfig')

    const db2 = await createDatabase(':memory:')
    runMigrations(db2)
    db2.run('INSERT INTO accounts (id, name) VALUES (?, ?)', [accountId, 'Default'])
    const settings2 = new SettingsService(db2)

    const res = settings2.importConfig(accountId, xml, 'xml')
    expect(res.imported.gateways).toBe(2)
    expect(res.imported.routingRules).toBe(2)
    expect(res.imported.templates).toBe(1)

    const tmpls = new TemplatesRepo(db2).list(accountId)
    expect(tmpls[0].body).toBe('Hello {{name}} & welcome <friend>!')

    const gws = new GatewaysRepo(db2).list(accountId)
    expect(gws.find((g) => g.name === 'Modem EG-1')?.com_port_or_host).toBe('COM3')
    db2.close()
  })

  it('rejects invalid JSON or XML schema on import', () => {
    expect(() => settings.importConfig(accountId, '{"invalid":true}', 'json')).toThrow(/schema/i)
    expect(() => settings.importConfig(accountId, '<badRoot/>', 'xml')).toThrow(/schema/i)
  })
})
