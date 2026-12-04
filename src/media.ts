import { spawn, spawnSync } from 'child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { basename, extname, join } from 'path'
import { cfg, INBOX_DIR } from './config'

const sanitize = (s: string) => s.replace(/[^\w.\-]+/g, '_').slice(0, 80) || 'file'

/** Download a Telegram file into the inbox. Returns the local path. */
export async function downloadTelegramFile(
  getFile: (id: string) => Promise<{ file_path?: string; file_unique_id?: string; file_size?: number }>,
  fileId: string,
  nameHint?: string,
): Promise<string> {
  const f = await getFile(fileId)
  if (!f.file_path) throw new Error('Telegram не вернул путь к файлу (возможно, файл слишком большой — лимит 20 МБ)')
  const url = `${cfg.apiRoot}/file/bot${cfg.token}/${f.file_path}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`скачивание не удалось: HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  mkdirSync(INBOX_DIR, { recursive: true, mode: 0o700 })
  const ext = extname(f.file_path) || extname(nameHint ?? '') || ''
  const base = nameHint ? sanitize(basename(nameHint, extname(nameHint))) : 'tg'
  const path = join(INBOX_DIR, `${Date.now()}-${base}${ext}`)
  writeFileSync(path, buf)
  return path
}

function run(cmd: string, args: string[], timeoutMs: number): Promise<{ code: number; out: string; err: string }> {
  return new Promise(resolve => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = '', err = ''
    p.stdout.on('data', d => (out += d))
    p.stderr.on('data', d => (err += d))
    const timer = setTimeout(() => p.kill('SIGKILL'), timeoutMs)
    p.on('error', e => { clearTimeout(timer); resolve({ code: -1, out, err: String(e) }) })
    p.on('close', code => { clearTimeout(timer); resolve({ code: code ?? -1, out, err }) })
  })
}

const has = (bin: string) => spawnSync('which', [bin]).status === 0

export function transcriberStatus(): { ok: boolean; problem?: string } {
  if (!has('ffmpeg')) return { ok: false, problem: 'ffmpeg не установлен' }
  if (!has(cfg.whisperBin)) return { ok: false, problem: `${cfg.whisperBin} (whisper.cpp) не установлен` }
  if (!existsSync(cfg.whisperModel)) return { ok: false, problem: `нет модели ${cfg.whisperModel} (см. scripts/setup.sh)` }
  return { ok: true }
}

/** Speech → text using ffmpeg + whisper.cpp. Throws with a human-readable reason. */
export async function transcribe(audioPath: string): Promise<string> {
  const st = transcriberStatus()
  if (!st.ok) throw new Error(st.problem)
  const wav = `${audioPath}.16k.wav`
  try {
    const ff = await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', audioPath, '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', wav], 120_000)
    if (ff.code !== 0) throw new Error(`ffmpeg: ${ff.err.trim().split('\n').pop() || 'ошибка конвертации'}`)
    const w = await run(cfg.whisperBin, ['-m', cfg.whisperModel, '-f', wav, '-l', cfg.whisperLang, '-nt', '-np'], 300_000)
    if (w.code !== 0) throw new Error(`whisper: ${w.err.trim().split('\n').pop() || 'ошибка распознавания'}`)
    const text = w.out.replace(/\[BLANK_AUDIO\]/g, '').replace(/\s+/g, ' ').trim()
    if (!text) throw new Error('речь не распознана (тишина или шум)')
    return text
  } finally {
    rmSync(wav, { force: true })
  }
}
