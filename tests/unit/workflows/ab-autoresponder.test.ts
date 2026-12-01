import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createDatabase, DatabaseWrapper } from '../../../core/db/database'
import { runMigrations } from '../../../core/db/migrations'
import { CustomersService } from '../../../core/services/customers.service'
import { TemplatesService } from '../../../core/services/templates.service'
import { GatewaysRepo } from '../../../core/db/repositories/gateways.repo'
import { GatewayManager, GatewayDriver } from '../../../core/gateway/gateway-manager'
import { CampaignsService } from '../../../core/services/campaigns.service'
import { AutoResponderService } from '../../../core/services/autoresponder.service'
import { DlrService } from '../../../core/services/dlr.service'

describe('Phase 4: Campaign A/B Testing & Auto-Responder', () => {
  let db: DatabaseWrapper
  const accountId = 'acc-1'

  beforeEach(async () => {
    db = await createDatabase(':memory:')
    runMigrations(db)
    db.run('INSERT INTO accounts (id, name) VALUES (?, ?)', [accountId, 'Default'])
  })

  afterEach(() => {
    db.close()
  })

  it('CampaignsService splits 50/50 between Variant A and B and computes Winning Variant', async () => {
    const custSvc = new CustomersService(db)
    for (let i = 1; i <= 4; i++) {
      custSvc.create({ account_id: accountId, phone: `+20100123456${i}`, first_name: `C${i}` })
    }

    const tmplSvc = new TemplatesService(db)
    const tmplA = tmplSvc.create({ account_id: accountId, name: 'Var A', body: 'Offer A for {{first_name}}' })
    const tmplB = tmplSvc.create({ account_id: accountId, name: 'Var B', body: 'Offer B for {{first_name}}' })

    const gwRepo = new GatewaysRepo(db)
    const gw = gwRepo.create({ account_id: accountId, type: 'sms_api', name: 'Mock', priority: 1 })
    const driver: GatewayDriver = {
      send: vi.fn(async () => ({ status: 'sent' as const, externalId: `ext-${Math.random()}` })),
      checkHealth: async () => true,
    }
    const gwMgr = new GatewayManager(db, { [gw.id]: driver })
    const campSvc = new CampaignsService(db, gwMgr)

    const camp = campSvc.create({
      account_id: accountId,
      name: 'AB Test 1',
      template_id: tmplA.id,
      variant_b_template_id: tmplB.id,
    })

    const count = campSvc.launch(camp.id)
    expect(count).toBe(4)

    const rows = db.all<{ variant: string; phone_to: string }>('SELECT variant, phone_to FROM sms_messages WHERE campaign_id = ?', [
      camp.id,
    ])
    const countA = rows.filter((r) => r.variant === 'A').length
    const countB = rows.filter((r) => r.variant === 'B').length
    expect(countA).toBe(2)
    expect(countB).toBe(2)

    // Simulate inbound reply from a Variant B recipient
    const bPhone = rows.find((r) => r.variant === 'B')!.phone_to
    custSvc.logCommunication({ account_id: accountId, phone: bPhone, direction: 'inbound', body: 'YES' })

    const ab = campSvc.getAbTestStats(camp.id)
    expect(ab.variantA.total).toBe(2)
    expect(ab.variantB.total).toBe(2)
    expect(ab.variantB.replies).toBe(1)
    expect(ab.winningVariant).toBe('B')
  })

  it('AutoResponderService replies to keyword triggers and sends confirmation on STOP/CANCEL', async () => {
    const custSvc = new CustomersService(db)
    custSvc.create({ account_id: accountId, phone: '+201009998877', first_name: 'Mona' })

    const tmplSvc = new TemplatesService(db)
    const infoTmpl = tmplSvc.create({ account_id: accountId, name: 'Info', body: 'Hi {{first_name}}, info link: example.com' })

    const gwRepo = new GatewaysRepo(db)
    const gw = gwRepo.create({ account_id: accountId, type: 'sms_api', name: 'Mock', priority: 1 })
    const sentPayloads: { to: string; body: string }[] = []
    const driver: GatewayDriver = {
      send: vi.fn(async (to, body) => {
        sentPayloads.push({ to, body })
        return { status: 'sent' as const, externalId: 'ext-ok' }
      }),
      checkHealth: async () => true,
    }
    const gwMgr = new GatewayManager(db, { [gw.id]: driver })
    const autoResp = new AutoResponderService(db, gwMgr)
    const dlr = new DlrService(db, autoResp)

    autoResp.createRule({
      account_id: accountId,
      name: 'Info Keyword',
      keyword: 'INFO',
      match_type: 'contains',
      template_id: infoTmpl.id,
    })

    // 1. Keyword match
    await dlr.handleInboundAsync(accountId, '+201009998877', 'Send me INFO please')
    expect(sentPayloads).toHaveLength(1)
    expect(sentPayloads[0].body).toContain('Mona')
    expect(sentPayloads[0].body).toContain('example.com')

    // 2. Opt-out keyword -> sends confirmation then adds to opt_out_list
    await dlr.handleInboundAsync(accountId, '+201009998877', 'CANCEL')
    expect(sentPayloads).toHaveLength(2)
    expect(sentPayloads[1].body.toLowerCase()).toContain('unsubscribed')

    const opted = db.get<{ phone: string }>('SELECT phone FROM opt_out_list WHERE account_id = ? AND phone = ?', [
      accountId,
      '+201009998877',
    ])
    expect(opted?.phone).toBe('+201009998877')
  })
})
