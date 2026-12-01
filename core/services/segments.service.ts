import { LRUCache } from 'lru-cache'
import { DatabaseWrapper } from '../db/database'
import { CustomerRecord, CustomersRepo } from '../db/repositories/customers.repo'
import { SegmentRecord, SegmentsRepo } from '../db/repositories/segments.repo'

export interface SegmentCondition {
  field: string
  op: 'eq' | 'neq' | 'contains' | 'gt' | 'lt'
  value: string | number
}

export interface SegmentRules {
  operator: 'AND' | 'OR'
  conditions: SegmentCondition[]
}

export class SegmentsService {
  private repo: SegmentsRepo
  private customersRepo: CustomersRepo
  private cache = new LRUCache<string, CustomerRecord[]>({
    max: 100,
    ttl: 15 * 60 * 1000, // 15 minutes
  })

  constructor(db: DatabaseWrapper) {
    this.repo = new SegmentsRepo(db)
    this.customersRepo = new CustomersRepo(db)
  }

  create(input: { account_id: string; name: string; rules: SegmentRules }): SegmentRecord {
    return this.repo.create({
      account_id: input.account_id,
      name: input.name,
      rules: input.rules as unknown as Record<string, unknown>,
    })
  }

  list(accountId: string): SegmentRecord[] {
    return this.repo.list(accountId)
  }

  delete(id: string): void {
    this.cache.delete(id)
    this.repo.delete(id)
  }

  invalidateCache(segmentId?: string): void {
    if (segmentId) this.cache.delete(segmentId)
    else this.cache.clear()
  }

  evaluateSegment(segmentId: string): CustomerRecord[] {
    const cached = this.cache.get(segmentId)
    if (cached) return cached

    const seg = this.repo.findById(segmentId)
    if (!seg) return []

    const rules: SegmentRules = JSON.parse(seg.rules)
    const allCustomers = this.customersRepo.list(seg.account_id, 100_000, 0)

    if (!rules.conditions || rules.conditions.length === 0) {
      this.cache.set(segmentId, allCustomers)
      return allCustomers
    }

    const matched = allCustomers.filter((c) => {
      const results = rules.conditions.map((cond) => this.matchCondition(c, cond))
      return rules.operator === 'OR' ? results.some(Boolean) : results.every(Boolean)
    })

    this.cache.set(segmentId, matched)
    return matched
  }

  private matchCondition(customer: CustomerRecord, cond: SegmentCondition): boolean {
    let actual: unknown
    if (cond.field.startsWith('custom.')) {
      const key = cond.field.slice('custom.'.length)
      try {
        const parsed = JSON.parse(customer.custom_fields || '{}')
        actual = parsed[key]
      } catch {
        actual = undefined
      }
    } else {
      actual = (customer as unknown as Record<string, unknown>)[cond.field]
    }

    const actualStr = actual === undefined || actual === null ? '' : String(actual)
    const expectedStr = String(cond.value)

    switch (cond.op) {
      case 'eq':
        return actualStr.toLowerCase() === expectedStr.toLowerCase()
      case 'neq':
        return actualStr.toLowerCase() !== expectedStr.toLowerCase()
      case 'contains':
        return actualStr.toLowerCase().includes(expectedStr.toLowerCase())
      case 'gt':
        return Number(actual) > Number(cond.value)
      case 'lt':
        return Number(actual) < Number(cond.value)
      default:
        return false
    }
  }
}
