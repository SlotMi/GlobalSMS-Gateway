import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto'

const FALLBACK_KEY = createHash('sha256').update('sender-crm-local-secret-key').digest()

/**
 * Encrypts sensitive strings (such as SMS API keys) using Electron's safeStorage
 * (Windows DPAPI) when running inside Electron, with AES-256-GCM fallback in Node tests.
 */
export function encryptSecret(plainText: string): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { safeStorage } = require('electron')
    if (safeStorage?.isEncryptionAvailable?.()) {
      const buf: Buffer = safeStorage.encryptString(plainText)
      return `dpapi:${buf.toString('base64')}`
    }
  } catch {
    // Not in Electron main process (e.g., Vitest)
  }

  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', FALLBACK_KEY, iv)
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `aes:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`
}

export function decryptSecret(cipherText: string): string {
  if (cipherText.startsWith('dpapi:')) {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { safeStorage } = require('electron')
    const raw = Buffer.from(cipherText.slice('dpapi:'.length), 'base64')
    return safeStorage.decryptString(raw)
  }

  if (cipherText.startsWith('aes:')) {
    const [, ivB64, tagB64, dataB64] = cipherText.split(':')
    const decipher = createDecipheriv('aes-256-gcm', FALLBACK_KEY, Buffer.from(ivB64, 'base64'))
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'))
    return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8')
  }

  return cipherText
}
