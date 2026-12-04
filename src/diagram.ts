import { spawn, spawnSync } from 'child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { OUT_DIR } from './config'

export type Engine = 'graphviz' | 'mermaid'
export type Format = 'png' | 'pdf'

const has = (bin: string) => spawnSync('which', [bin]).status === 0

export function availableEngines(): Engine[] {
  return [has('dot') ? 'graphviz' : null, has('mmdc') ? 'mermaid' : null].filter(Boolean) as Engine[]
}

function run(cmd: string, args: string[], input?: string): Promise<{ code: number; err: string }> {
  return new Promise(resolve => {
    const p = spawn(cmd, args, { stdio: ['pipe', 'ignore', 'pipe'] })
    let err = ''
    p.stderr.on('data', d => (err += d))
    const timer = setTimeout(() => p.kill('SIGKILL'), 60_000)
    p.on('error', e => { clearTimeout(timer); resolve({ code: -1, err: String(e) }) })
    p.on('close', code => { clearTimeout(timer); resolve({ code: code ?? -1, err }) })
    p.stdin.end(input ?? '')
  })
}

/** Render diagram source to a PNG or PDF file in state/out. Returns the file path. */
export async function renderDiagram(engine: Engine, source: string, format: Format): Promise<string> {
  mkdirSync(OUT_DIR, { recursive: true, mode: 0o700 })
  const stem = join(OUT_DIR, `diagram-${Date.now()}`)
  const out = `${stem}.${format}`
  if (engine === 'graphviz') {
    if (!has('dot')) throw new Error('graphviz (dot) не установлен: brew install graphviz / apt install graphviz')
    const args = ['-T' + format, '-o', out]
    if (format === 'png') args.unshift('-Gdpi=170')
    const r = await run('dot', args, source)
    if (r.code !== 0) throw new Error(`graphviz: ${r.err.trim() || 'ошибка рендера'}`)
  } else {
    if (!has('mmdc')) throw new Error('mermaid-cli (mmdc) не установлен: npm i -g @mermaid-js/mermaid-cli')
    const src = `${stem}.mmd`
    writeFileSync(src, source)
    try {
      const r = await run('mmdc', ['-i', src, '-o', out, '-b', 'white', '-s', '2', ...(format === 'pdf' ? ['--pdfFit'] : [])])
      if (r.code !== 0) throw new Error(`mermaid: ${r.err.trim().split('\n').slice(-3).join(' ') || 'ошибка рендера'}`)
    } finally {
      rmSync(src, { force: true })
    }
  }
  readFileSync(out) // throws if nothing was produced
  return out
}
