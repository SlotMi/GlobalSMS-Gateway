import { describe, it, expect } from 'vitest'
import { parseAndFormatPhone } from '../../../core/gateway/phone.util'

describe('Phone Util (libphonenumber-js)', () => {
  it('formats valid international numbers to E.164', () => {
    expect(parseAndFormatPhone('+20 100 123 4567')).toEqual({
      valid: true,
      e164: '+201001234567',
      country: 'EG',
      callingCode: '+20',
    })
    expect(parseAndFormatPhone('+1 (415) 555-2671')).toEqual({
      valid: true,
      e164: '+14155552671',
      country: 'US',
      callingCode: '+1',
    })
  })

  it('parses national numbers when defaultCountry is provided', () => {
    const res = parseAndFormatPhone('01001234567', 'EG')
    expect(res.valid).toBe(true)
    expect(res.e164).toBe('+201001234567')
  })

  it('rejects invalid phone numbers', () => {
    const res = parseAndFormatPhone('not-a-phone')
    expect(res.valid).toBe(false)
    expect(res.error).toBeDefined()
  })
})
