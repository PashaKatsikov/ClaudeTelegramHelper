import { readFileSync, mkdirSync } from 'fs'
import { dirname, join, resolve } from 'path'

export const ROOT = process.env.CCTG_ROOT ?? dirname(import.meta.dir)
export const STATE_DIR = process.env.CCTG_STATE_DIR ?? join(ROOT, 'state')
export const INBOX_DIR = join(STATE_DIR, 'inbox')
export const OUT_DIR = join(STATE_DIR, 'out')

mkdirSync(STATE_DIR, { recursive: true, mode: 0o700 })

// .env in the repo root. Real environment variables win.
try {
  for (const line of readFileSync(join(ROOT, '.env'), 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Za-z_]\w*)\s*=\s*(.*?)\s*$/)
    if (!m || line.trim().startsWith('#')) continue
    const val = m[2].replace(/^(['"])(.*)\1$/, '$2')
    if (process.env[m[1]] === undefined) process.env[m[1]] = val
  }
} catch {}

const env = process.env
const abs = (p: string) => resolve(ROOT, p)

export const cfg = {
  token: env.TELEGRAM_BOT_TOKEN ?? '',
  userId: (env.TELEGRAM_USER_ID ?? '').trim(),
  apiRoot: env.TELEGRAM_API_ROOT ?? 'https://api.telegram.org',
  workdir: abs(env.WORKDIR || 'workspace'),
  tmuxSession: env.CCTG_TMUX_SESSION ?? 'claude-tg',
  claudeArgs: env.CLAUDE_ARGS ?? '',
  autoTrust: (env.AUTO_TRUST ?? '1') !== '0',
  whisperBin: env.WHISPER_BIN ?? 'whisper-cli',
  whisperModel: abs(env.WHISPER_MODEL || 'state/models/ggml-small-q5_1.bin'),
  whisperLang: env.WHISPER_LANG ?? 'auto',
  maxDownloadBytes: 20 * 1024 * 1024, // Telegram Bot API getFile limit
}

/** tmux target for the pane running Claude Code. */
export const tmuxTarget = `${cfg.tmuxSession}:claude`

export function shQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`
}
