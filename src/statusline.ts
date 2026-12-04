#!/usr/bin/env bun
// Claude Code status line command for the bridge's tmux session. Saves the JSON
// Claude Code provides (context window + 5h limit) for /chat_status and prints
// a compact line for the terminal.
import { bar, duration, saveSnapshot, toMs } from './status'

let line = 'Context: n/a'
try {
  const d = JSON.parse(await Bun.stdin.text())
  const ctx = d?.context_window?.remaining_percentage
  const used = d?.rate_limits?.five_hour?.used_percentage
  const resets = toMs(d?.rate_limits?.five_hour?.resets_at)
  saveSnapshot({
    ts: Date.now(),
    session_id: d?.session_id,
    context_left: typeof ctx === 'number' ? ctx : undefined,
    five_hour_used: typeof used === 'number' ? used : undefined,
    resets_at_ms: resets,
  })
  const parts: string[] = []
  if (typeof ctx === 'number') parts.push(`Context left: ${bar(ctx)} ${Math.round(ctx)}%`)
  if (typeof used === 'number') parts.push(`5h usage left: ${bar(100 - used)} ${Math.round(100 - used)}%`)
  if (resets) parts.push(`Resets in: ${duration(Math.max(0, (resets - Date.now()) / 1000)).replace(' ч ', 'h ').replace(' мин', 'm')}`)
  if (parts.length) line = parts.join('  |  ')
} catch {}
console.log(line)
