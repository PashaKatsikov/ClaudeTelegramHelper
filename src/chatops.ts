// Chat operations: new / switch / hide. Claude Code keeps every conversation on
// disk as a session; "switching" is just `/resume <id>` typed into the TUI, and
// "new" is `/clear`. The SessionStart hook (hook.ts) records the result in the DB.
import { currentChat, getChat, setHidden, setKv, type Chat } from './db'
import { paneState, typeCommand, waitFor } from './tmuxctl'

export type OpResult = { ok: boolean; text: string; chat?: Chat }

async function ready(): Promise<OpResult | null> {
  const st = paneState()
  if (st === 'missing') return { ok: false, text: '⚠️ Сессия Claude Code не запущена (tmux не найден). Запустите `cctg start` на сервере.' }
  if (st === 'busy') return { ok: false, text: '⏳ Claude сейчас отвечает. Дождитесь ответа или отправьте /stop.' }
  if (st === 'dialog') return { ok: false, text: '⚠️ В терминале открыт диалог (нужно подтверждение). Ответьте на него или выполните `cctg attach`.' }
  return null
}

export async function newChat(name: string): Promise<OpResult> {
  const blocked = await ready()
  if (blocked) return blocked
  const before = currentChat()?.id
  setKv('pending_new', JSON.stringify({ name, ts: Date.now() }))
  await typeCommand('/clear')
  const ok = await waitFor(() => {
    const c = currentChat()
    return !!c && c.id !== before
  }, 15_000)
  if (!ok) {
    setKv('pending_new', null)
    return { ok: false, text: '⚠️ Не удалось создать чат: Claude Code не отреагировал на /clear.' }
  }
  const chat = currentChat()!
  return { ok: true, chat, text: `🆕 Новый чат «${chat.name}» создан. Пишите!` }
}

export async function switchTo(id: number): Promise<OpResult> {
  const target = getChat(id)
  if (!target) return { ok: false, text: '⚠️ Такого чата нет.' }
  if (currentChat()?.id === target.id) return { ok: true, chat: target, text: `Вы уже в чате «${target.name}».` }
  const blocked = await ready()
  if (blocked) return blocked
  await typeCommand(`/resume ${target.session_id}`)
  const ok = await waitFor(() => currentChat()?.id === target.id, 15_000)
  if (!ok) return { ok: false, text: `⚠️ Не удалось переключиться на «${target.name}». Проверьте терминал: \`cctg attach\`.` }
  return { ok: true, chat: target, text: `✅ Переключено на «${target.name}».` }
}

export function hide(id: number): OpResult {
  const c = getChat(id)
  if (!c) return { ok: false, text: '⚠️ Такого чата нет.' }
  if (currentChat()?.id === c.id) return { ok: false, text: '⚠️ Нельзя скрыть активный чат — сначала переключитесь на другой или создайте новый.' }
  setHidden(c.id, true)
  return { ok: true, chat: c, text: `🗄 Чат «${c.name}» скрыт. Вернуть: \`cctg restore "${c.name}"\` в терминале.` }
}
