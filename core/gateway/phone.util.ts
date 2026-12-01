import { parsePhoneNumberFromString, CountryCode } from 'libphonenumber-js'

export interface ParsedPhoneResult {
  valid: boolean
  e164?: string
  country?: string
  callingCode?: string
  error?: string
}

export function parseAndFormatPhone(
  rawPhone: string,
  defaultCountry?: CountryCode
): ParsedPhoneResult {
  const cleaned = rawPhone.trim()
  if (!cleaned) {
    return { valid: false, error: 'Empty phone number' }
  }

  try {
    const parsed = parsePhoneNumberFromString(cleaned, defaultCountry)
    if (!parsed || !parsed.isValid()) {
      return { valid: false, error: `Invalid phone number: ${cleaned}` }
    }
    return {
      valid: true,
      e164: parsed.number,
      country: parsed.country,
      callingCode: `+${parsed.countryCallingCode}`,
    }
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : 'Phone parse error',
    }
  }
}
