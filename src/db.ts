import { Database } from 'bun:sqlite'
import { join } from 'path'
import { STATE_DIR } from './config'

export type Chat = {
  id: number
  name: string
  session_id: string
  transcript: string | null
  hidden: number
  created_at: number
  last_used: number
}

const db = new Database(join(STATE_DIR, 'chats.db'))
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 3000;
  CREATE TABLE IF NOT EXISTS chats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    session_id TEXT NOT NULL UNIQUE,
    transcript TEXT,
    hidden INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    last_used INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`)

const now = () => Date.now()

export function getKv(key: string): string | undefined {
  return (db.query('SELECT value FROM kv WHERE key = ?').get(key) as { value: string } | null)?.value
}
export function setKv(key: string, value: string | null): void {
  if (value === null) db.query('DELETE FROM kv WHERE key = ?').run(key)
  else db.query('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value)
}

export function listChats(opts: { hidden?: boolean } = {}): Chat[] {
  const where = opts.hidden === undefined ? '' : `WHERE hidden = ${opts.hidden ? 1 : 0}`
  return db.query(`SELECT * FROM chats ${where} ORDER BY last_used DESC`).all() as Chat[]
}
export function getChat(id: number): Chat | undefined {
  return (db.query('SELECT * FROM chats WHERE id = ?').get(id) as Chat | null) ?? undefined
}
export function getBySession(session: string): Chat | undefined {
  return (db.query('SELECT * FROM chats WHERE session_id = ?').get(session) as Chat | null) ?? undefined
}

/** Exact (case-insensitive) match first, then numeric id, then unique prefix. */
export function findChat(query: string, opts: { hidden?: boolean } = {}): Chat | undefined {
  const q = query.trim().toLowerCase()
  if (!q) return undefined
  const all = listChats(opts)
  const exact = all.find(c => c.name.toLowerCase() === q)
  if (exact) return exact
  if (/^\d+$/.test(q)) {
    const byId = all.find(c => c.id === Number(q))
    if (byId) return byId
  }
  const pref = all.filter(c => c.name.toLowerCase().startsWith(q))
  return pref.length === 1 ? pref[0] : undefined
}

export function createChat(name: string, session: string, transcript: string | null): Chat {
  const t = now()
  db.query('INSERT INTO chats (name, session_id, transcript, created_at, last_used) VALUES (?, ?, ?, ?, ?)')
    .run(name, session, transcript, t, t)
  return getBySession(session)!
}
export function touchChat(session: string, transcript?: string | null): void {
  db.query('UPDATE chats SET last_used = ?, transcript = COALESCE(?, transcript) WHERE session_id = ?')
    .run(now(), transcript ?? null, session)
}
export function setHidden(id: number, hidden: boolean): void {
  db.query('UPDATE chats SET hidden = ? WHERE id = ?').run(hidden ? 1 : 0, id)
}
export function renameChat(id: number, name: string): void {
  db.query('UPDATE chats SET name = ? WHERE id = ?').run(name, id)
}

export function autoName(): string {
  const n = (db.query('SELECT COUNT(*) AS n FROM chats').get() as { n: number }).n
  return `Чат ${n + 1}`
}

export function currentChat(): Chat | undefined {
  const s = getKv('current_session')
  return s ? getBySession(s) : undefined
}

export function setCurrentSession(session: string): void {
  setKv('current_session', session)
}
