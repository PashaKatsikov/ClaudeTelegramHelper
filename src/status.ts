// Snapshot of what Claude Code's status line receives (context window, 5-hour
// usage limit). Written by statusline.ts on every TUI refresh, read by /chat_status.
import { readFileSync, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import { STATE_DIR } from './config'

export type Snapshot = {
  ts: number
  session_id?: string
  context_left?: number // % of context window remaining
  five_hour_used?: number // % of the 5h limit used
  resets_at_ms?: number
}

const FILE = join(STATE_DIR, 'status.json')

export function saveSnapshot(s: Snapshot): void {
  const tmp = FILE + '.tmp'
  writeFileSync(tmp, JSON.stringify(s))
  renameSync(tmp, FILE)
}

export function readSnapshot(): Snapshot | null {
  try { return JSON.parse(readFileSync(FILE, 'utf8')) as Snapshot } catch { return null }
}

/** resets_at may be epoch seconds, epoch ms or an ISO string. */
export function toMs(v: unknown): number | undefined {
  if (typeof v === 'number' && isFinite(v)) return v > 1e12 ? v : v * 1000
  if (typeof v === 'string' && v) {
    if (/^\d+(\.\d+)?$/.test(v)) return toMs(Number(v))
    const t = Date.parse(v)
    return isNaN(t) ? undefined : t
  }
  return undefined
}

export const bar = (pct: number): string => {
  const p = Math.max(0, Math.min(100, Math.round(pct)))
  const f = Math.round(p / 10)
  return '█'.repeat(f) + '░'.repeat(10 - f)
}

export function duration(sec: number): string {
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  return h ? `${h} ч ${m} мин` : `${m} мин`
}
