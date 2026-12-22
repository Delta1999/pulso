import type { Board, Entry, Member, StationId } from '../types'

export type Finding = {
  id: string
  level: 'warn' | 'crit'
  title: string
  detail: string
  station?: StationId
  agent?: string
}

/** Lo que puede tardar una operación de cada estación antes de contar como lenta. */
export const SLOW_MS: Partial<Record<StationId, number>> = {
  files: 10_000, memory: 10_000, shell: 120_000, web: 60_000, browser: 60_000, skills: 60_000, model: 90_000, hooks: 2_000,
}
export const AGENT_MS = 5 * 60_000
/** Cuántas operaciones terminadas de una estación se miran para hablar de errores recurrentes. */
const RECENT = 6
/** Entre hallazgos del mismo nivel, primero lo que antes frena la sesión. */
const WEIGHT = (f: Finding) => f.id === 'context' ? 0 : f.agent ? 1 : f.id.startsWith('slow-') ? 2 : f.id.startsWith('errors-') ? 3 : f.id.startsWith('blocks-') ? 4 : 5
const toolOf = (x: Entry) => x.info?.[0]?.match(/^Herramienta: (.+)$/)?.[1]
/** Cambian ficheros: repetir una lectura o unas pruebas después de una de estas es lo normal. */
const EDITS = /^(Edit|Write|NotebookEdit)$/
/** Llevan la cuenta del trabajo; se llaman muchas veces por diseño. */
const HOUSEKEEPING = /^(TodoWrite|Task[A-Z]\w*|mcp__ccd_\w+)$/

/** Lee solo el historial que Pulso registró: no estima nada que el motor no haya contado. */
export function diagnose(b: Board, members: readonly Member[], now: number, fmt: (ms: number) => string, names: Record<StationId, string>): Finding[] {
  const found: Finding[] = []

  const seen = new Map<string, { n: number; x: Entry }>()
  for (const x of b.entries) {
    const tool = toolOf(x)
    if (tool === undefined || x.station === 'hooks' || HOUSEKEEPING.test(tool)) continue
    if (EDITS.test(tool)) {
      if (x.status === 'ok') seen.clear()
      continue
    }
    const key = `${x.station}\u0000${x.label}`
    seen.set(key, { n: (seen.get(key)?.n ?? 0) + 1, x })
  }
  for (const { n, x } of [...seen.values()].filter(s => s.n >= 3).sort((a, z) => z.n - a.n).slice(0, 2)) {
    found.push({ id: `repeat-${x.id}`, level: n >= 6 ? 'crit' : 'warn', title: 'Llamada repetida', detail: `${x.label} · ${n} veces sin cambios de por medio`, station: x.station })
  }

  // Una tarea en segundo plano dura lo que tiene que durar: no cuenta como lenta.
  const slowest = new Map<StationId, { x: Entry; d: number }>()
  for (const x of b.entries) {
    const limit = SLOW_MS[x.station]
    if (limit === undefined || x.task !== undefined) continue
    const d = (x.endedAt ?? (x.status === 'run' ? now : x.startedAt)) - x.startedAt
    if (d > limit && d > (slowest.get(x.station)?.d ?? 0)) slowest.set(x.station, { x, d })
  }
  for (const [station, { x, d }] of slowest) {
    const title = station === 'hooks' ? 'Hook lento' : station === 'model' ? 'Consulta lenta al modelo' : `Operación lenta · ${names[station]}`
    found.push({ id: `slow-${x.id}`, level: d > 3 * SLOW_MS[station]! ? 'crit' : 'warn', title, detail: `${x.label} · ${fmt(d)}${x.status === 'run' ? ' en curso' : ''}`, station })
  }

  // Solo cuentan las últimas operaciones terminadas de cada estación: un fallo ya superado deja de avisar.
  // Una interrupción tuya no es un fallo de rendimiento.
  for (const station of new Set(b.entries.map(x => x.station))) {
    if (station === 'you') continue
    const lately = b.entries.filter(x => x.station === station && (x.status === 'ok' || x.status === 'err' || x.status === 'block')).slice(-RECENT)
    const failed = lately.filter(x => x.status === 'err')
    if (failed.length >= 2) {
      found.push({ id: `errors-${station}`, level: failed.length >= 4 ? 'crit' : 'warn', title: `Errores recurrentes · ${names[station]}`, detail: `${failed.length} de las últimas ${lately.length} fallaron · último: ${failed[failed.length - 1]!.label}`, station })
    }
    const blocked = lately.filter(x => x.status === 'block').length
    if (blocked >= 3) found.push({ id: `blocks-${station}`, level: 'warn', title: `Bloqueos repetidos · ${names[station]}`, detail: `${blocked} de las últimas ${lately.length} denegadas o bloqueadas`, station })
  }

  if (b.context !== undefined && b.context >= 80) {
    found.push({ id: 'context', level: b.context >= 92 ? 'crit' : 'warn', title: 'Contexto alto', detail: `${Math.round(b.context)} % de la ventana en uso · puede producirse una compactación`, station: 'model' })
  }

  for (const m of members) {
    const d = now - m.start
    if (m.state === 'running' && d > AGENT_MS) {
      found.push({ id: `agent-${m.id}`, level: d > 3 * AGENT_MS ? 'crit' : 'warn', title: 'Agente prolongado', detail: `${m.name} · ${fmt(d)} en ejecución`, station: 'agents', agent: m.id })
    }
  }

  return found.sort((a, z) => Number(z.level === 'crit') - Number(a.level === 'crit') || WEIGHT(a) - WEIGHT(z))
}
