import { describe, it, expect, afterEach } from 'vitest'
import { createDatabase, DatabaseWrapper } from '../../../core/db/database'

describe('SQLite Database', () => {
  let db: DatabaseWrapper | null = null

  afterEach(() => {
    if (db) {
      db.close()
      db = null
    }
  })

  it('connects to :memory: and executes SELECT 1', async () => {
    db = await createDatabase(':memory:')
    const row = db.get<{ val: number }>('SELECT 1 as val')
    expect(row).toEqual({ val: 1 })
  })

  it('supports parameterized run, get, all, and transactions', async () => {
    db = await createDatabase(':memory:')
    db.exec('CREATE TABLE items (id TEXT PRIMARY KEY, name TEXT NOT NULL)')
    db.transaction(() => {
      db!.run('INSERT INTO items (id, name) VALUES (?, ?)', ['1', 'Alpha'])
      db!.run('INSERT INTO items (id, name) VALUES (?, ?)', ['2', 'Beta'])
    })
    const all = db.all<{ id: string; name: string }>('SELECT * FROM items ORDER BY id')
    expect(all).toHaveLength(2)
    expect(all[0].name).toBe('Alpha')
  })
})
