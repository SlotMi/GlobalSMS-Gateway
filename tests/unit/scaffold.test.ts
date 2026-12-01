import { describe, it, expect } from 'vitest'
import pkg from '../../package.json'

describe('project scaffold', () => {
  it('has expected package name and scripts', () => {
    expect(pkg.name).toBe('sender-crm')
    expect(pkg.scripts.dev).toBeDefined()
    expect(pkg.scripts.build).toBeDefined()
  })
})
