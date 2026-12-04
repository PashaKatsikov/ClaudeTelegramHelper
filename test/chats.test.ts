import { beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, existsSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const dir = mkdtempSync(join(tmpdir(), 'cctg-test-'))
process.env.CCTG_STATE_DIR = dir
process.env.TELEGRAM_BOT_TOKEN = ''

const hook = (payload: object) =>
  Bun.spawnSync(['bun', join(import.meta.dir, '../src/hook.ts')], {
    stdin: new TextEncoder().encode(JSON.stringify(payload)),
    env: { ...process.env, CCTG_STATE_DIR: dir },
  })

let db: typeof import('../src/db')
beforeAll(async () => { db = await import('../src/db') })

describe('SessionStart hook → chats table', () => {
  test('first startup creates an auto-named current chat and prints nothing', () => {
    const r = hook({ session_id: 's1', source: 'startup', transcript_path: '/t/s1.jsonl' })
    expect(r.stdout.toString()).toBe('')
    expect(db.currentChat()?.session_id).toBe('s1')
    expect(db.currentChat()?.name).toBe('Чат 1')
  })

  test('/clear with a pending name creates a named chat and switches to it', () => {
    db.setKv('pending_new', JSON.stringify({ name: 'Рецепты', ts: Date.now() }))
    hook({ session_id: 's2', source: 'clear', transcript_path: '/t/s2.jsonl' })
    expect(db.currentChat()?.name).toBe('Рецепты')
    expect(db.getKv('pending_new')).toBeUndefined()
  })

  test('manual /clear without pending gets an auto name', () => {
    hook({ session_id: 's3', source: 'clear' })
    expect(db.currentChat()?.name).toBe('Чат 3')
  })

  test('stale pending name (>60s) is ignored', () => {
    db.setKv('pending_new', JSON.stringify({ name: 'Старый', ts: Date.now() - 120_000 }))
    hook({ session_id: 's4', source: 'clear' })
    expect(db.currentChat()?.name).toBe('Чат 4')
  })

  test('resume of an existing session only switches current', () => {
    hook({ session_id: 's1', source: 'resume' })
    expect(db.currentChat()?.session_id).toBe('s1')
    expect(db.listChats().length).toBe(4)
  })
})

describe('hide / restore', () => {
  test('hidden chats leave the visible list, resume from terminal un-hides', () => {
    const c = db.getBySession('s2')!
    db.setHidden(c.id, true)
    expect(db.listChats({ hidden: false }).map(x => x.session_id)).not.toContain('s2')
    expect(db.listChats({ hidden: true }).map(x => x.session_id)).toEqual(['s2'])
    hook({ session_id: 's2', source: 'resume' })
    expect(db.getBySession('s2')!.hidden).toBe(0)
  })

  test('findChat: exact, case-insensitive, id, unique prefix', () => {
    expect(db.findChat('рецепты')?.session_id).toBe('s2')
    expect(db.findChat(String(db.getBySession('s3')!.id))?.session_id).toBe('s3')
    expect(db.findChat('Рец')?.session_id).toBe('s2')
    expect(db.findChat('Чат')).toBeUndefined() // ambiguous prefix
  })
})

test('state dir stays outside the repo during tests', () => {
  expect(existsSync(join(dir, 'chats.db'))).toBe(true)
})
