export interface PreSendContext {
  account_id: string
  phone_to: string
  content: string
  campaign_id?: string | null
  customer_id?: string | null
}

export interface PreSendHookResult {
  allow: boolean
  content?: string
  reason?: string
}

export type PreSendHook = (ctx: PreSendContext) => PreSendHookResult

/**
 * Scripting & Automation Pre-Send Hook Engine.
 * Allows custom TypeScript rules to inspect, modify, or reject SMS messages before they are queued/sent.
 */
export class CustomRulesEngine {
  private hooks: PreSendHook[] = []
  private blockedWords: string[] = []

  registerHook(hook: PreSendHook): () => void {
    this.hooks.push(hook)
    return () => {
      this.hooks = this.hooks.filter((h) => h !== hook)
    }
  }

  clearHooks(): void {
    this.hooks = []
  }

  setBlockedWords(words: string[]): void {
    this.blockedWords = words.map((w) => w.trim().toLowerCase()).filter(Boolean)
  }

  getBlockedWords(): string[] {
    return [...this.blockedWords]
  }

  evaluate(ctx: PreSendContext): { allow: boolean; content: string; reason?: string } {
    let currentContent = ctx.content

    if (this.blockedWords.length > 0) {
      const lower = currentContent.toLowerCase()
      const hit = this.blockedWords.find((word) => lower.includes(word))
      if (hit) {
        return { allow: false, content: currentContent, reason: `Blocked word detected: ${hit}` }
      }
    }

    for (const hook of this.hooks) {
      const res = hook({ ...ctx, content: currentContent })
      if (!res.allow) {
        return {
          allow: false,
          content: res.content ?? currentContent,
          reason: res.reason ?? 'Rejected by custom pre-send hook',
        }
      }
      if (typeof res.content === 'string') {
        currentContent = res.content
      }
    }

    return { allow: true, content: currentContent }
  }
}

export const defaultCustomRules = new CustomRulesEngine()
