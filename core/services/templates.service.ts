import { DatabaseWrapper } from '../db/database'
import { TemplateRecord, TemplatesRepo } from '../db/repositories/templates.repo'

export class TemplatesService {
  private repo: TemplatesRepo

  constructor(db: DatabaseWrapper) {
    this.repo = new TemplatesRepo(db)
  }

  create(input: { account_id: string; name: string; body: string; category?: string }): TemplateRecord {
    return this.repo.create(input)
  }

  findById(id: string): TemplateRecord | undefined {
    return this.repo.findById(id)
  }

  list(accountId: string): TemplateRecord[] {
    return this.repo.list(accountId)
  }

  update(id: string, patch: { name?: string; body?: string; category?: string }): TemplateRecord | undefined {
    return this.repo.update(id, patch)
  }

  delete(id: string): void {
    this.repo.delete(id)
  }
}
