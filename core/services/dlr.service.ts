import { DatabaseWrapper } from '../db/database'
import { MessagesRepo } from '../db/repositories/messages.repo'
import { CustomersRepo } from '../db/repositories/customers.repo'
import { CustomersService } from './customers.service'
import { OptOutService } from '../gateway/opt-out.service'
import { AutoResponderService } from './autoresponder.service'

export class DlrService {
  private messagesRepo: MessagesRepo
  private customersRepo: CustomersRepo
  private customersSvc: CustomersService
  private optOut: OptOutService
  private autoResponder?: AutoResponderService

  constructor(private db: DatabaseWrapper, autoResponder?: AutoResponderService) {
    this.messagesRepo = new MessagesRepo(db)
    this.customersRepo = new CustomersRepo(db)
    this.customersSvc = new CustomersService(db)
    this.optOut = new OptOutService(db)
    this.autoResponder = autoResponder
  }

  handleDlr(externalIdOrMsgId: string, status: 'delivered' | 'failed', errorMessage?: string): boolean {
    const msg =
      this.messagesRepo.findByExternalId(externalIdOrMsgId) ??
      this.messagesRepo.findById(externalIdOrMsgId)
    if (!msg) return false

    if (status === 'delivered') {
      this.messagesRepo.markDelivered(msg.id)
      if (msg.campaign_id) {
        this.db.run('UPDATE campaigns SET delivered_count = delivered_count + 1 WHERE id = ?', [msg.campaign_id])
      }
    } else {
      this.messagesRepo.markRetryOrFailed(msg.id, errorMessage ?? 'DLR_FAILED')
    }
    return true
  }

  handleInbound(accountId: string, fromPhone: string, body: string, gatewayId?: string): void {
    const customer = this.customersRepo.findByPhone(accountId, fromPhone)
    this.customersSvc.logCommunication({
      account_id: accountId,
      customer_id: customer?.id ?? null,
      phone: fromPhone,
      direction: 'inbound',
      body,
      gateway_id: gatewayId ?? null,
      status: 'received',
    })

    if (this.autoResponder) {
      void this.autoResponder.processInbound(accountId, fromPhone, body)
    } else {
      this.optOut.processInboundKeyword(accountId, fromPhone, body)
    }
  }

  async handleInboundAsync(accountId: string, fromPhone: string, body: string, gatewayId?: string): Promise<void> {
    const customer = this.customersRepo.findByPhone(accountId, fromPhone)
    this.customersSvc.logCommunication({
      account_id: accountId,
      customer_id: customer?.id ?? null,
      phone: fromPhone,
      direction: 'inbound',
      body,
      gateway_id: gatewayId ?? null,
      status: 'received',
    })

    if (this.autoResponder) {
      await this.autoResponder.processInbound(accountId, fromPhone, body)
    } else {
      this.optOut.processInboundKeyword(accountId, fromPhone, body)
    }
  }
}
