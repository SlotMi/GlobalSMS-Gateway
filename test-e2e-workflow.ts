/**
 * Temporary Real End-to-End Backend Workflow Test
 * Flow: Add Gateway (Red Magic APK) -> Add Customer -> Create Template -> Launch Campaign -> Verify DB status === 'sent'
 */
import { execSync } from 'child_process'
import { createDatabase } from './core/db/database'
import { runMigrations } from './core/db/migrations'
import { GatewaysRepo } from './core/db/repositories/gateways.repo'
import { CustomersService } from './core/services/customers.service'
import { TemplatesService } from './core/services/templates.service'
import { GatewayManager } from './core/gateway/gateway-manager'
import { CampaignsService } from './core/services/campaigns.service'

async function main(): Promise<void> {
  console.log('=== Sender CRM — Real End-to-End Workflow Test ===')

  // Ensure ADB port forward is active for the Android APK Endpoint
  execSync('adb -s FY2433610157 forward tcp:8080 tcp:8080', { encoding: 'utf8', timeout: 5000 })

  const db = await createDatabase(':memory:')
  runMigrations(db)
  const accountId = 'acc-e2e'
  db.run('INSERT INTO accounts (id, name) VALUES (?, ?)', [accountId, 'E2E Account'])

  const gatewaysRepo = new GatewaysRepo(db)
  const customersSvc = new CustomersService(db)
  const templatesSvc = new TemplatesService(db)
  const gatewayManager = new GatewayManager(db)
  const campaignsSvc = new CampaignsService(db, gatewayManager)

  // 1. Add Gateway: Android Phone (ADB / APK), Name: Red Magic, URL: http://127.0.0.1:8080
  const gateway = gatewaysRepo.create({
    account_id: accountId,
    type: 'android_adb',
    name: 'Red Magic',
    com_port_or_host: 'http://127.0.0.1:8080',
    config: { apkEndpointUrl: 'http://127.0.0.1:8080' },
    priority: 1,
    rate_limit_per_min: 30,
  })
  console.log('1. Gateway created:', { id: gateway.id, name: gateway.name, type: gateway.type, url: gateway.com_port_or_host })

  // 2. Add Customer: Phone +201012345678, Name Test User
  const customer = customersSvc.create({
    account_id: accountId,
    first_name: 'Test',
    last_name: 'User',
    phone: '+201012345678',
  })
  console.log('2. Customer created:', { id: customer.id, phone: customer.phone, name: `${customer.first_name} ${customer.last_name}` })

  // 3. Add Template: Name Test Template, Body Hello {{first_name}}, this is a real test!
  const template = templatesSvc.create({
    account_id: accountId,
    name: 'Test Template',
    body: 'Hello {{first_name}}, this is a real test!',
  })
  console.log('3. Template created:', { id: template.id, name: template.name, body: template.body })

  // 4. Create Campaign and Trigger Send
  const campaign = campaignsSvc.create({
    account_id: accountId,
    name: 'E2E Real Hardware Campaign',
    template_id: template.id,
    sms_method: 'android_adb',
  })
  const enqueued = campaignsSvc.launch(campaign.id)
  console.log(`4. Campaign launched (${campaign.id}), enqueued: ${enqueued}`)

  const processed = await campaignsSvc.processQueueBatch(25)
  console.log(`5. Queue batch processed: ${processed} message(s)`)

  // 5. Verify in Database (sms_messages table)
  const rows = db.all<{
    id: string
    phone_to: string
    status: string
    method: string
    provider_or_sim: string
    external_id: string
    sent_at: string
    error_message: string | null
  }>('SELECT id, phone_to, status, method, provider_or_sim, external_id, sent_at, error_message FROM sms_messages WHERE campaign_id = ?', [
    campaign.id,
  ])

  console.log('\n=== Database Verification (sms_messages) ===')
  console.log(JSON.stringify(rows, null, 2))

  if (rows.length === 0 || rows[0].status !== 'sent') {
    console.error('E2E Verification FAILED: message status is not sent!')
    db.close()
    process.exit(1)
  }

  console.log('\nSUCCESS: Message status confirmed as "sent" via Red Magic APK Endpoint!')
  db.close()
}

main().catch((err) => {
  console.error('E2E Workflow Error:', err)
  process.exit(1)
})
