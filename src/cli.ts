#!/usr/bin/env bun
// cctg — control script for the Claude Code ⇄ Telegram bridge.
import { spawnSync } from 'child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { cfg, INBOX_DIR, ROOT, shQuote, STATE_DIR } from './config'
import { currentChat, findChat, getChat, listChats, renameChat, setHidden } from './db'
import { availableEngines } from './diagram'
import { transcriberStatus } from './media'
import { capture, paneState, sendKeys, sessionAlive, sleep } from './tmuxctl'

// cron / systemd start with a minimal PATH — add the usual install locations.
const home = process.env.HOME ?? ''
process.env.PATH = [process.env.PATH, `${home}/.bun/bin`, `${home}/.local/bin`, '/opt/homebrew/bin', '/usr/local/bin'].filter(Boolean).join(':')

const [cmd, ...args] = process.argv.slice(2)
const SELF = join(ROOT, 'src', 'cli.ts')
const has = (bin: string) => spawnSync('which', [bin]).status === 0
const die = (msg: string): never => { console.error(msg); process.exit(1) }

function ago(ts: number): string {
  const s = (Date.now() - ts) / 1000
  return s < 90 ? 'just now' : s < 3600 ? `${Math.round(s / 60)}m ago` : s < 86400 ? `${Math.round(s / 3600)}h ago` : `${Math.round(s / 86400)}d ago`
}

/** Files Claude Code is launched with: MCP channel server + SessionStart hook. */
function writeRuntimeConfig(): { mcp: string; settings: string } {
  mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 })
  const mcp = join(STATE_DIR, 'mcp.json')
  const settings = join(STATE_DIR, 'settings.json')
  writeFileSync(mcp, JSON.stringify({
    mcpServers: {
      telegram: {
        command: process.execPath,
        args: [join(ROOT, 'src', 'server.ts')],
        env: { CCTG_ROOT: ROOT, CCTG_STATE_DIR: STATE_DIR, CCTG_TMUX_SESSION: cfg.tmuxSession },
      },
    },
  }, null, 2))
  writeFileSync(settings, JSON.stringify({
    // Attachments live in state/inbox, outside WORKDIR — let Claude read them without a prompt each time.
    // Tools of our own channel must not prompt (otherwise every answer would need a 🔐 tap).
    permissions: {
      additionalDirectories: [INBOX_DIR],
      allow: ['mcp__telegram__reply', 'mcp__telegram__send_diagram', 'mcp__telegram__edit_message'],
    },
    // Feeds /chat_status (context + 5h limit) and shows the same info in the terminal.
    statusLine: { type: 'command', command: `${shQuote(process.execPath)} ${shQuote(join(ROOT, 'src', 'statusline.ts'))}` },
    hooks: {
      SessionStart: [{ hooks: [{ type: 'command', command: `${shQuote(process.execPath)} ${shQuote(join(ROOT, 'src', 'hook.ts'))}` }] }],
    },
  }, null, 2))
  return { mcp, settings }
}

function splitArgs(s: string): string[] {
  return (s.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map(x => x.replace(/^(['"])(.*)\1$/, '$2'))
}

function claudeArgs(): string[] {
  const { mcp, settings } = writeRuntimeConfig()
  mkdirSync(INBOX_DIR, { recursive: true, mode: 0o700 })
  const a = ['--settings', settings, '--mcp-config', mcp, '--dangerously-load-development-channels', 'server:telegram']
  const cur = currentChat()
  // Resume the last active conversation after a restart (only if its transcript still exists).
  if (cur?.transcript && existsSync(cur.transcript)) a.push('--resume', cur.session_id)
  return [...a, ...splitArgs(cfg.claudeArgs)]
}

// ── commands ──

async function start(): Promise<void> {
  if (!has('tmux')) die('tmux not found. Install it: brew install tmux  /  apt install tmux')
  if (!has('claude')) die('claude not found. Install Claude Code and run `claude` once to log in.')
  if (!cfg.token) die(`TELEGRAM_BOT_TOKEN is empty. Copy .env.example to .env and put the token from @BotFather there.`)
  if (!/^\d+$/.test(cfg.userId)) die(`TELEGRAM_USER_ID is empty. Put your numeric Telegram id in .env (get it from @userinfobot).`)
  if (sessionAlive(cfg.tmuxSession)) die(`Already running. Use: cctg attach | cctg restart | cctg stop`)
  mkdirSync(cfg.workdir, { recursive: true })
  writeRuntimeConfig()
  // Explicit PATH: the tmux server may have been started elsewhere with a different one.
  const run = `env PATH=${shQuote(process.env.PATH!)} ${shQuote(process.execPath)} ${shQuote(SELF)}`
  const r1 = spawnSync('tmux', ['new-session', '-d', '-s', cfg.tmuxSession, '-n', 'claude', '-x', '200', '-y', '50', '-c', cfg.workdir, `${run} run`])
  if (r1.status !== 0) die(`tmux failed: ${r1.stderr}`)
  spawnSync('tmux', ['new-window', '-d', '-t', cfg.tmuxSession, '-n', 'watcher', '-c', ROOT, `${run} watch`])
  console.log(`✓ Started in tmux session "${cfg.tmuxSession}" (workdir: ${cfg.workdir})`)
  console.log(`  Attach: cctg attach   ·   Stop: cctg stop`)
  console.log(`  Only Telegram user ${cfg.userId} can use the bot.`)
}

/** Runs inside tmux: keep Claude Code alive, resuming the current chat. */
async function runLoop(): Promise<void> {
  let fast = 0
  for (;;) {
    const t0 = Date.now()
    const p = Bun.spawn(['claude', ...claudeArgs()], { cwd: cfg.workdir, stdio: ['inherit', 'inherit', 'inherit'] })
    await p.exited
    fast = Date.now() - t0 < 8000 ? fast + 1 : 0
    console.log(`\n[cctg] claude exited; restarting in ${fast >= 3 ? 30 : 3}s (cctg stop to quit)`)
    await sleep(fast >= 3 ? 30_000 : 3000)
  }
}

/** Runs inside tmux: answer Claude Code's startup confirmation dialogs. */
async function watchLoop(): Promise<void> {
  while (sessionAlive(cfg.tmuxSession)) {
    const screen = capture()
    if (/Loading development channels/.test(screen) && /Enter to confirm/.test(screen)) {
      sendKeys(['Enter']) // "1. I am using this for local development" is pre-selected
      await sleep(3000)
    } else if (cfg.autoTrust && /Is this a project you created or one you trust/.test(screen) && /Enter to confirm/.test(screen)) {
      sendKeys(['Down']); await sleep(200); sendKeys(['Enter']) // "Yes, I trust this folder"
      await sleep(3000)
    }
    await sleep(1500)
  }
}

function stop(): void {
  if (!sessionAlive(cfg.tmuxSession)) return void console.log('Not running.')
  spawnSync('tmux', ['kill-session', '-t', cfg.tmuxSession])
  console.log('✓ Stopped.')
}

function showChats(all: boolean): void {
  const cur = currentChat()
  const rows = listChats()
  if (!rows.length) return void console.log('No chats yet — they appear once Claude Code has started a session.')
  for (const c of rows) {
    if (!all && c.hidden) continue
    console.log(`${cur?.id === c.id ? '●' : ' '} ${String(c.id).padStart(3)}  ${c.name.padEnd(28)} ${ago(c.last_used).padEnd(9)} ${c.hidden ? '[hidden]' : ''}`)
  }
}

function pick(q: string | undefined, hidden?: boolean) {
  if (!q) die('Give a chat name or id.')
  const c = findChat(q, hidden === undefined ? {} : { hidden }) ?? die(`No such chat: ${q}`)
  return c
}

function doctor(): void {
  const row = (ok: boolean, label: string, hint = '') => console.log(`${ok ? '✓' : '✗'} ${label}${ok || !hint ? '' : `  → ${hint}`}`)
  row(has('bun'), 'bun', 'https://bun.sh')
  row(has('tmux'), 'tmux', 'brew install tmux / apt install tmux')
  row(has('claude'), 'claude (Claude Code)', 'install, then run `claude` once to log in')
  row(!!cfg.token, 'TELEGRAM_BOT_TOKEN in .env', 'create a bot with @BotFather')
  row(/^\d+$/.test(cfg.userId), `TELEGRAM_USER_ID in .env${cfg.userId ? ' (' + cfg.userId + ')' : ''}`, 'your numeric id from @userinfobot')
  const t = transcriberStatus()
  row(t.ok, 'voice transcription (ffmpeg + whisper.cpp)', t.problem ?? '')
  row(availableEngines().includes('graphviz'), 'diagrams: graphviz (dot)', 'brew install graphviz / apt install graphviz')
  console.log(`  diagrams: mermaid ${availableEngines().includes('mermaid') ? '✓' : '– (optional: npm i -g @mermaid-js/mermaid-cli)'}`)
  row(sessionAlive(cfg.tmuxSession), `running (tmux "${cfg.tmuxSession}")`, 'cctg start')
  if (sessionAlive(cfg.tmuxSession)) console.log(`  claude pane: ${paneState()}, current chat: ${currentChat()?.name ?? '—'}`)
}

switch (cmd) {
  case 'start': await start(); break
  case 'stop': stop(); break
  case 'restart': stop(); await sleep(800); await start(); break
  case 'attach': {
    if (!sessionAlive(cfg.tmuxSession)) die('Not running. Start with: cctg start')
    const r = spawnSync('tmux', ['attach', '-t', cfg.tmuxSession], { stdio: 'inherit' })
    process.exit(r.status ?? 0)
  }
  // eslint-disable-next-line no-fallthrough
  case 'run': await runLoop(); break
  case 'watch': await watchLoop(); break
  case 'status': case 'doctor': doctor(); break
  case 'chats': showChats(args.includes('--all') || args.includes('-a')); break
  case 'restore': { const c = pick(args.join(' '), true); setHidden(c.id, false); console.log(`✓ Restored “${c.name}” — it is back in the Telegram /chats list.`); break }
  case 'hide': { const c = pick(args.join(' '), false); if (currentChat()?.id === c.id) die('That chat is active; switch away first.'); setHidden(c.id, true); console.log(`✓ Hidden “${c.name}”.`); break }
  case 'rename': {
    const [q, ...rest] = args
    const c = pick(q); const name = rest.join(' ').trim() || die('Usage: cctg rename <chat> <new name>')
    renameChat(c.id, name); console.log(`✓ Renamed to “${name}”.`); break
  }
  default:
    console.log(`cctg — Claude Code ⇄ Telegram

  start | stop | restart | attach | status
  chats [--all]            list chats (--all includes hidden)
  restore <chat>           bring a hidden chat back to the Telegram list
  hide <chat>              hide a chat from the Telegram list
  rename <chat> <name>
  doctor                   check dependencies and config`)
}
