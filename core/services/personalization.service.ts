export interface PersonalizationContext {
  first_name?: string
  last_name?: string
  phone?: string
  email?: string
  plan_name?: string
  amount?: string | number
  renewal_date?: string
  custom?: Record<string, unknown>
  [key: string]: unknown
}

const VARIABLE_REGEX = /\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g
const SPINTAX_INNER_REGEX = /\{([^{}]+)\}/g

/**
 * Resolves nested Spintax expressions such as `{Hello|Hi {friend|mate}|Hey}`.
 * Runs after variable interpolation? No — we protect `{{var}}` first by resolving
 * variables BEFORE Spintax, or only matching single-brace `{a|b}` (not `{{var}}`).
 */
export function resolveSpintax(input: string): string {
  let result = input
  // Loop from innermost `{a|b}` outward to support nested spintax
  let iterations = 0
  while (SPINTAX_INNER_REGEX.test(result) && iterations < 10) {
    result = result.replace(SPINTAX_INNER_REGEX, (_match, choicesStr: string) => {
      if (!choicesStr.includes('|')) {
        return `{${choicesStr}}`
      }
      const choices = choicesStr.split('|')
      const idx = Math.floor(Math.random() * choices.length)
      return choices[idx] ?? ''
    })
    iterations++
  }
  return result
}

export function renderTemplate(templateBody: string, context: PersonalizationContext): string {
  // 1. Interpolate {{variables}} first
  const withVars = templateBody.replace(VARIABLE_REGEX, (_match, path: string) => {
    let val: unknown
    if (path.startsWith('custom.')) {
      const key = path.slice('custom.'.length)
      val = context.custom?.[key]
    } else {
      val = context[path]
    }
    if (val === undefined || val === null) return ''
    return String(val)
  })

  // 2. Resolve Spintax {a|b}
  return resolveSpintax(withVars)
}
