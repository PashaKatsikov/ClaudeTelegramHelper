#!/usr/bin/env bun
// Tiny fake Telegram Bot API for local end-to-end tests (no real bot needed).
//   bun scripts/mock-telegram.ts [port]
// Point the bridge at it with TELEGRAM_API_ROOT=http://127.0.0.1:<port>.
// Control endpoints:  POST /__inject  (an Update)   GET /__sent   POST /__file {file_id,path}
import { readFileSync } from 'fs'
import { basename } from 'path'

const port = Number(process.argv[2] ?? 8799)
let updateId = 1
let msgId = 1000
const queue: any[] = []
const sent: any[] = []
const files = new Map<string, string>()
const json = (v: unknown) => new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json' } })
const ok = (result: unknown) => json({ ok: true, result })
const msg = (chat_id: unknown, extra: object = {}) => ({ message_id: msgId++, date: Math.floor(Date.now() / 1000), chat: { id: Number(chat_id), type: 'private' }, ...extra })

Bun.serve({
  port,
  hostname: '127.0.0.1',
  idleTimeout: 30,
  async fetch(req) {
    const url = new URL(req.url)
    if (url.pathname === '/__inject') {
      const u = await req.json()
      queue.push({ update_id: updateId++, ...u })
      return ok(true)
    }
    if (url.pathname === '/__sent') return json(sent)
    if (url.pathname === '/__file') {
      const b = await req.json() as { file_id: string; path: string }
      files.set(b.file_id, b.path)
      return ok(true)
    }
    if (url.pathname.startsWith('/file/bot')) {
      const id = basename(url.pathname)
      const p = files.get(id)
      return p ? new Response(Bun.file(p)) : new Response('nope', { status: 404 })
    }
    const m = /^\/bot[^/]+\/(\w+)$/.exec(url.pathname)
    if (!m) return new Response('not found', { status: 404 })
    const method = m[1]
    const ct = req.headers.get('content-type') ?? ''
    let body: Record<string, any> = {}
    const uploaded: { name: string; size: number }[] = []
    if (ct.includes('multipart')) {
      const fd = await req.formData()
      for (const [k, v] of fd.entries()) {
        if (typeof v === 'string') body[k] = v
        else uploaded.push({ name: v.name, size: v.size })
      }
    } else if (ct.includes('json')) body = await req.json()

    switch (method) {
      case 'getMe': return ok({ id: 1, is_bot: true, first_name: 'Mock', username: 'mock_bot', can_join_groups: false })
      case 'getUpdates': {
        const end = Date.now() + Math.min(Number(body.timeout ?? 1), 2) * 1000
        while (!queue.length && Date.now() < end) await Bun.sleep(100)
        return ok(queue.splice(0))
      }
      case 'getFile': {
        const p = files.get(body.file_id)
        if (!p) return json({ ok: false, error_code: 400, description: 'no such file' })
        return ok({ file_id: body.file_id, file_unique_id: 'u' + body.file_id, file_size: readFileSync(p).length, file_path: `files/${body.file_id}` })
      }
      case 'sendMessage':
      case 'sendPhoto':
      case 'sendDocument': {
        const rec = { method, ...body, uploaded }
        sent.push(rec)
        return ok(msg(body.chat_id, { text: body.text }))
      }
      case 'editMessageText':
        sent.push({ method, ...body })
        return ok(msg(body.chat_id, { text: body.text }))
      default:
        sent.push({ method, ...body })
        return ok(true)
    }
  },
})
console.error(`mock telegram on http://127.0.0.1:${port}`)
