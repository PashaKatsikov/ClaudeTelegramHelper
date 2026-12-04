#!/usr/bin/env bun
// Claude Code SessionStart hook. Keeps the chats table in sync with whatever
// session the TUI is currently in (startup / resume / clear / compact).
// Must print NOTHING to stdout — SessionStart stdout is injected into context.
import { appendFileSync } from 'fs'
import { join } from 'path'
import { STATE_DIR } from './config'
import { autoName, createChat, getBySession, getKv, setCurrentSession, setHidden, setKv, touchChat } from './db'

try {
  const input = JSON.parse(await Bun.stdin.text()) as {
    session_id?: string
    source?: string
    transcript_path?: string
  }
  const sid = input.session_id
  if (sid) {
    const existing = getBySession(sid)
    if (existing) {
      touchChat(sid, input.transcript_path)
      if (existing.hidden) setHidden(existing.id, false) // resumed from terminal → visible again
    } else {
      let name = autoName()
      const pending = getKv('pending_new')
      if (pending && input.source === 'clear') {
        try {
          const p = JSON.parse(pending) as { name: string; ts: number }
          if (Date.now() - p.ts < 60_000) name = p.name
        } catch {}
      }
      createChat(name, sid, input.transcript_path ?? null)
    }
    if (input.source === 'clear') setKv('pending_new', null)
    setCurrentSession(sid)
  }
} catch (err) {
  try { appendFileSync(join(STATE_DIR, 'hook-error.log'), `${new Date().toISOString()} ${err}\n`) } catch {}
}
process.exit(0)
