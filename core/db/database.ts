import initSqlJs, { Database as SqlJsDatabase, SqlValue } from 'sql.js'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname } from 'path'

export type SqlParams = SqlValue[]

export class DatabaseWrapper {
  private db: SqlJsDatabase
  private filePath: string | null
  private inTransaction = false

  constructor(db: SqlJsDatabase, filePath: string | null) {
    this.db = db
    this.filePath = filePath
    this.db.run('PRAGMA foreign_keys = ON;')
  }

  run(sql: string, params: SqlParams = []): { changes: number } {
    this.db.run(sql, params)
    const changes = this.db.getRowsModified()
    if (!this.inTransaction) {
      this.persist()
    }
    return { changes }
  }

  get<T = Record<string, unknown>>(sql: string, params: SqlParams = []): T | undefined {
    const stmt = this.db.prepare(sql)
    try {
      stmt.bind(params)
      if (stmt.step()) {
        return stmt.getAsObject() as T
      }
      return undefined
    } finally {
      stmt.free()
    }
  }

  all<T = Record<string, unknown>>(sql: string, params: SqlParams = []): T[] {
    const stmt = this.db.prepare(sql)
    const results: T[] = []
    try {
      stmt.bind(params)
      while (stmt.step()) {
        results.push(stmt.getAsObject() as T)
      }
      return results
    } finally {
      stmt.free()
    }
  }

  exec(sql: string): void {
    this.db.exec(sql)
    if (!this.inTransaction) {
      this.persist()
    }
  }

  transaction<T>(fn: () => T): T {
    const wasInTx = this.inTransaction
    if (!wasInTx) {
      this.db.run('BEGIN TRANSACTION;')
      this.inTransaction = true
    }
    try {
      const result = fn()
      if (!wasInTx) {
        this.db.run('COMMIT;')
        this.inTransaction = false
        this.persist()
      }
      return result
    } catch (err) {
      if (!wasInTx) {
        this.db.run('ROLLBACK;')
        this.inTransaction = false
      }
      throw err
    }
  }

  persist(): void {
    if (!this.filePath || this.filePath === ':memory:') return
    const dir = dirname(this.filePath)
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }
    const data = this.db.export()
    writeFileSync(this.filePath, Buffer.from(data))
  }

  exportBytes(): Uint8Array {
    return this.db.export()
  }

  async restoreFromBytes(buffer: Uint8Array): Promise<void> {
    const header = Buffer.from(buffer.slice(0, 16)).toString('utf8')
    if (!header.startsWith('SQLite format 3')) {
      throw new Error('Invalid backup file: not a valid SQLite database')
    }
    const SQL = await initSqlJs({
      locateFile: (file: string) => {
        try {
          return require.resolve(`sql.js/dist/${file}`)
        } catch {
          return file
        }
      },
    })
    const candidate = new SQL.Database(buffer)
    try {
      const res = candidate.exec("SELECT id FROM migrations WHERE id = '001_initial'")
      if (!res.length || !res[0].values.length) {
        throw new Error('Incompatible backup schema: missing 001_initial migration')
      }
      candidate.run('PRAGMA foreign_keys = ON;')
      this.db.close()
      this.db = candidate
      this.persist()
    } catch (err) {
      if (this.db !== candidate) candidate.close()
      throw err
    }
  }

  close(): void {
    this.persist()
    this.db.close()
  }
}

let singletonDb: DatabaseWrapper | null = null

export async function createDatabase(filePath = ':memory:'): Promise<DatabaseWrapper> {
  const SQL = await initSqlJs({
    locateFile: (file: string) => {
      try {
        return require.resolve(`sql.js/dist/${file}`)
      } catch {
        return file
      }
    },
  })

  if (filePath !== ':memory:' && existsSync(filePath)) {
    const buffer = readFileSync(filePath)
    const db = new SQL.Database(buffer)
    return new DatabaseWrapper(db, filePath)
  }

  const db = new SQL.Database()
  const wrapper = new DatabaseWrapper(db, filePath)
  if (filePath !== ':memory:') {
    wrapper.persist()
  }
  return wrapper
}

export async function getDatabase(filePath?: string): Promise<DatabaseWrapper> {
  if (!singletonDb) {
    singletonDb = await createDatabase(filePath ?? ':memory:')
  }
  return singletonDb
}

export function closeSingletonDatabase(): void {
  if (singletonDb) {
    singletonDb.close()
    singletonDb = null
  }
}
