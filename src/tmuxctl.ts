import { spawnSync } from 'child_process'
import { tmuxTarget } from './config'

function tmux(args: string[]): { ok: boolean; out: string } {
  const r = spawnSync('tmux', args, { encoding: 'utf8' })
  return { ok: r.status === 0, out: r.stdout ?? '' }
}

export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export function sessionAlive(session: string): boolean {
  return tmux(['has-session', '-t', session]).ok
}

export function capture(target = tmuxTarget): string {
  return tmux(['capture-pane', '-p', '-t', target]).out
}

export function sendKeys(keys: string[], target = tmuxTarget): boolean {
  return tmux(['send-keys', '-t', target, ...keys]).ok
}

export type PaneState = 'missing' | 'busy' | 'dialog' | 'idle'

/** What is the Claude Code TUI doing right now? */
export function paneState(target = tmuxTarget): PaneState {
  const r = spawnSync('tmux', ['capture-pane', '-p', '-t', target], { encoding: 'utf8' })
  if (r.status !== 0) return 'missing'
  const screen = r.stdout
  if (/Enter to confirm|to select · Esc/.test(screen) || /^\s*❯ \d+\. /m.test(screen)) return 'dialog'
  if (/esc to interrupt/.test(screen)) return 'busy'
  return 'idle'
}

/** Type a slash command into the TUI (clears any half-typed input first). */
export async function typeCommand(cmd: string, target = tmuxTarget): Promise<void> {
  sendKeys(['C-u'], target)
  await sleep(100)
  sendKeys(['-l', cmd], target)
  await sleep(250)
  sendKeys(['Enter'], target)
}

export async function interrupt(target = tmuxTarget): Promise<void> {
  sendKeys(['Escape'], target)
}

export async function waitFor(cond: () => boolean, timeoutMs: number, stepMs = 250): Promise<boolean> {
  const end = Date.now() + timeoutMs
  while (Date.now() < end) {
    if (cond()) return true
    await sleep(stepMs)
  }
  return cond()
}
