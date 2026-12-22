// How the board is drawn: one SVG, the agent in the centre and a station for each kind of work.
// Nothing here touches the engine.
import type { Board, Entry, StationId } from '../types'
import { formatTokens, shortModel } from './classify'
import { DARK, LIGHT, lightRules } from './palette'
import type { Palette } from './palette'
import { STATIONS } from './setup'
import type { Setup } from './setup'
import type { Strings } from './text'

const W = 460
const H = 444
/** Height over width of the drawing, for a surface that sizes it itself. */
export const MAP_ASPECT = H / W
const CX = 230
const CY = 212
const RX = 176
const RY = 164
const NODE = 22
const CORE = 40
/** Where spokes and pulses meet the core: outside the context ring. */
const HUB = CORE + 8

/** Each station as an iOS app icon: a rounded square in a system colour of its own, its glyph in white. */
export const APP_COLORS: Record<StationId, string> = {
  you: '#8e8e93',
  model: '#5e5ce6',
  memory: '#30d158',
  // One step off the palette's accent, so that colours of one's own and the light rules leave the icon as it is.
  files: '#0a85ff',
  shell: '#48484a',
  web: '#30b0c7',
  browser: '#ff9f0a',
  agents: '#bf5af2',
  skills: '#ffcc00',
  hooks: '#ff375f',
}
/** A glyph that reads on its icon: dark on the yellow one, white on the rest. */
const glyphOn = (id: StationId): string => (id === 'skills' ? '#1c1c1e' : '#ffffff')
/** Half the side of an icon. */
const ICON = 18

/** Mezcla un color con otro: `t` de 0 (el primero) a 1 (el segundo). */
const mix = (a: string, b: string, t: number): string => {
  const ch = (h: string, i: number) => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16)
  return '#' + [0, 1, 2].map(i => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, '0')).join('')
}

/** El contorno de un icono de iOS: la esquina se funde con el lado, no es un cuarto de círculo. */
export function squircle(cx: number, cy: number, side: number): string {
  const h = side / 2, k = side * 0.38, q = side * 0.09
  const x0 = cx - h, x1 = cx + h, y0 = cy - h, y1 = cy + h
  const f = (v: number) => (Math.round(v * 100) / 100).toString()
  return `M${f(x0 + k)} ${f(y0)}H${f(x1 - k)}C${f(x1 - q)} ${f(y0)} ${f(x1)} ${f(y0 + q)} ${f(x1)} ${f(y0 + k)}` +
    `V${f(y1 - k)}C${f(x1)} ${f(y1 - q)} ${f(x1 - q)} ${f(y1)} ${f(x1 - k)} ${f(y1)}` +
    `H${f(x0 + k)}C${f(x0 + q)} ${f(y1)} ${f(x0)} ${f(y1 - q)} ${f(x0)} ${f(y1 - k)}` +
    `V${f(y0 + k)}C${f(x0)} ${f(y0 + q)} ${f(x0 + q)} ${f(y0)} ${f(x0 + k)} ${f(y0)}Z`
}

/** Degradado vertical de un color de sistema, más claro arriba, como los iconos de iOS. */
export const iosGradient = (id: string, color: string): string =>
  `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${mix(color, '#ffffff', 0.24)}"/><stop offset="1" stop-color="${mix(color, '#000000', 0.14)}"/></linearGradient>`

/** El brillo y la sombra que comparten todos los iconos. */
export const IOS_GLOSS =
  `<linearGradient id="ios-gloss" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff" stop-opacity=".3"/><stop offset=".5" stop-color="#ffffff" stop-opacity="0"/></linearGradient>` +
  `<filter id="ios-lift" x="-40%" y="-30%" width="180%" height="180%"><feDropShadow dx="0" dy="1.6" stdDeviation="1.8" flood-color="#000814" flood-opacity=".5"/></filter>`

/** Un icono de iOS completo, centrado en (cx, cy): fondo con degradado, brillo, borde fino y el glifo. */
export function iosIcon(cx: number, cy: number, side: number, fill: string, glyph: string, ink: string, rich: boolean, opacity = ''): string {
  const shape = squircle(cx, cy, side)
  const scale = side / 34
  return (rich ? `<path d="${shape}" fill="${fill}" filter="url(#ios-lift)"${opacity}/>` : `<path d="${shape}" fill="${fill}"${opacity}/>`) +
    (rich ? `<path d="${shape}" fill="url(#ios-gloss)"${opacity}/><path d="${shape}" fill="none" stroke="#ffffff" stroke-opacity=".2" stroke-width=".8"${opacity}/>` : '') +
    `<path transform="translate(${n1(cx)} ${n1(cy)}) scale(${n1(scale * 1.08)})" d="${glyph}" fill="none" stroke="${ink}" stroke-width="${n1(1.85 / (scale * 1.08))}" stroke-linecap="round" stroke-linejoin="round"${opacity}/>`
}

const FONT = `font-family="-apple-system, BlinkMacSystemFont, 'SF Pro Text', Inter, system-ui, sans-serif"`

// The braille map keeps these times too, so that the two drawings of one board light and fade together.
export const PULSE_MS = 800
const RIPPLE_MS = 450
export const GLOW_MS = 3200
export const ALARM_MS = 6000
export const SWITCH_MS = 8000
export const DONE_MS = 1100
const TRAIL_STOPS = 7
/** A leg of the route stays for a while after it was drawn, then fades: the route shows where the work is going, and the spokes keep where it went. */
export const TRAIL_HOLD_MS = 40_000
export const TRAIL_FADE_MS = 20_000

type Point = { x: number; y: number }

/** The angle of place `i` on a ring turned `shift` places. */
const turn = (i: number, shift: number): number => ((i + shift) * 2 * Math.PI) / STATIONS.length
const at = (a: number, f = 1): Point => ({ x: CX + RX * f * Math.sin(a), y: CY - RY * f * Math.cos(a) })
const place = (i: number, shift: number): Point => at(turn(i, shift))
// Los botones y el dibujo comparten el mismo sistema de coordenadas.
export function stationRows(width: number, layout: Setup['layout']) {
  const scale = width / W
  const side = Math.round(54 * scale)
  const shift = layout === 'you-bottom' ? STATIONS.length / 2 : 0
  const nodes = STATIONS.map(({id}, i) => {
    const p = place(i,shift)
    return {id, x:Math.round(p.x*scale-side/2), y:Math.round(p.y*scale-side/2), side}
  })
  return [0,120,212,304].map((start,i) => {
    const end = [120,212,304,H][i]!
    const top = Math.round(start*scale)
    const bottom = Math.round(end*scale)
    return {top,bottom,nodes:nodes.filter(n=>n.y+n.side/2>=top && n.y+n.side/2<bottom).sort((a,b)=>a.x-b.x)}
  })
}
/** Los nombres miden 13 px en un mapa de tamaño natural: en uno pequeño crecen para no bajar de 11 px, hasta donde caben. */
export const labelScale = (width: number): number => Math.min(1.42, Math.max(1, (11 * W) / (13 * width)))
const indexOf = (id: StationId): number => STATIONS.findIndex(s => s.id === id)

const n1 = (v: number): string => (Math.round(v * 10) / 10).toString()
/** A moment on the drawing's own clock, which starts at zero each time it is drawn; a past moment is negative. */
const clock = (ms: number): string => `${(ms / 1000).toFixed(3)}s`

/** Where a straight line from `from` to `to` meets the circle of radius `r` around `from`. */
function edge(from: Point, to: Point, r: number): Point {
  const d = Math.hypot(to.x - from.x, to.y - from.y) || 1
  return { x: from.x + ((to.x - from.x) * r) / d, y: from.y + ((to.y - from.y) * r) / d }
}

/** The same line moved sideways, so that several pulses on one spoke fly side by side. */
function aside(a: Point, b: Point, off: number): [Point, Point] {
  const d = Math.hypot(b.x - a.x, b.y - a.y) || 1
  const dx = (-(b.y - a.y) * off) / d
  const dy = ((b.x - a.x) * off) / d
  return [{ x: a.x + dx, y: a.y + dy }, { x: b.x + dx, y: b.y + dy }]
}

/** A pulse with a short tail behind it. A hollow one is a signal nobody asked for. */
function pulse(a: Point, b: Point, color: string, age: number, radius: number, isHollow = false): string {
  // A negative begin carries on where the last drawing left off, so a redraw never restarts a flight.
  const path = `M${n1(a.x)} ${n1(a.y)}L${n1(b.x)} ${n1(b.y)}`
  let out = ''
  for (let k = isHollow ? 0 : 2; k >= 0; k--) {
    const timing = `begin="${clock(k * 45 - age)}" dur="${clock(PULSE_MS)}" fill="freeze"`
    const peak = n1(1 - 0.36 * k)
    const paint = isHollow ? `fill="none" stroke="${color}" stroke-width="1.4"` : `fill="${color}"`
    out +=
      `<circle r="${n1(radius * (1 - 0.27 * k))}" ${paint} opacity="0">` +
      `<animateMotion path="${path}" ${timing}/>` +
      `<animate attributeName="opacity" values="${peak};${peak};0" keyTimes="0;.82;1" ${timing}/>` +
      `</circle>`
  }
  return out
}

/** A ring that spreads from where a pulse lands, at the moment it lands. */
function ripple(p: Point, r: number, color: string, age: number): string {
  const timing = `begin="${clock(PULSE_MS - age)}" dur="${clock(RIPPLE_MS)}" fill="freeze"`
  return (
    `<circle cx="${n1(p.x)}" cy="${n1(p.y)}" r="${r}" fill="none" stroke="${color}" stroke-width="1.2" opacity="0">` +
    `<animate attributeName="r" values="${r};${r + 11}" ${timing}/>` +
    `<animate attributeName="opacity" values=".7;0" ${timing}/></circle>`
  )
}

function beam(a: Point, b: Point, color: string, age: number, isDashed: boolean): string {
  return (
    `<line x1="${n1(a.x)}" y1="${n1(a.y)}" x2="${n1(b.x)}" y2="${n1(b.y)}" stroke="${color}" stroke-width="1.4"${isDashed ? ' stroke-dasharray="3 4"' : ''} opacity="0">` +
    `<animate attributeName="opacity" values=".75;0" begin="${clock(-age)}" dur="${clock(GLOW_MS / 2)}" fill="freeze"/></line>`
  )
}

/** How far from the core a leg bends, by how many stations apart its ends are: far enough in to clear the labels under the nodes, far enough out to clear the core. */
const BEND = [0.5, 0.5, 0.4, 0.45, 0.55, 0.75]

/** The way from one station to another: a curve through the room between the core and the ring. */
function leg(i: number, j: number, shift: number): { path: string; end: Point } {
  const n = STATIONS.length
  let steps = (((j - i) % n) + n) % n
  if (steps > n / 2) steps -= n
  const bend = at(turn(i + steps / 2, shift), BEND[Math.abs(steps)] ?? 0.5)
  const a = edge(place(i, shift), bend, NODE + 4)
  const b = edge(place(j, shift), bend, NODE + 4)
  return { path: `M${n1(a.x)} ${n1(a.y)}Q${n1(bend.x)} ${n1(bend.y)} ${n1(b.x)} ${n1(b.y)}`, end: b }
}

/** The stations the main loop went through, oldest first, a station visited twice in a row counted once. */
export function routeOf(entries: readonly Entry[], max = TRAIL_STOPS): { station: StationId; at: number }[] {
  const stops: { station: StationId; at: number }[] = []
  for (const e of entries) {
    if (e.from === 'agents' || e.station === 'model') continue
    const last = stops[stops.length - 1]
    if (last !== undefined && last.station === e.station) last.at = e.startedAt
    else stops.push({ station: e.station, at: e.startedAt })
  }
  return stops.slice(-max)
}

function trail(entries: readonly Entry[], now: number, c: Palette, isStill: boolean, shift: number): string {
  const stops = routeOf(entries)
  let out = ''
  for (let k = 1; k < stops.length; k++) {
    const from = stops[k - 1]
    const to = stops[k]
    if (from === undefined || to === undefined) continue
    const { path, end } = leg(indexOf(from.station), indexOf(to.station), shift)
    const isHead = k === stops.length - 1
    const age = now - to.at
    if (age >= TRAIL_HOLD_MS + TRAIL_FADE_MS) continue
    const opacity = n1(0.12 + (0.5 * k) / (stops.length - 1))
    // The fading is written into the drawing, so a leg goes out on time even when nothing redraws the map.
    const fade = `<animate attributeName="opacity" values="${opacity};0" begin="${clock(TRAIL_HOLD_MS - age)}" dur="${clock(TRAIL_FADE_MS)}" fill="freeze"/>`
    // The newest leg draws itself; the rest are already there.
    const drawing = isHead && !isStill
      ? ` pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1"><animate attributeName="stroke-dashoffset" values="1;0" begin="${clock(to.at - now)}" dur=".5s" fill="freeze"/>`
      : '>'
    out += `<path d="${path}" fill="none" stroke="${c.trail}" stroke-width="${isHead ? 1.5 : 1.1}" stroke-linecap="round" opacity="${opacity}"${drawing}${fade}</path>`
    if (isHead) {
      out +=
        `<circle cx="${n1(end.x)}" cy="${n1(end.y)}" r="2.4" fill="${c.trail}" opacity="${isStill ? '.85' : '0'}">` +
        (isStill ? '' : `<animate attributeName="opacity" values="0;.85" begin="${clock(to.at - now + 400)}" dur=".15s" fill="freeze"/>`) +
        `<animate attributeName="opacity" values=".85;0" begin="${clock(TRAIL_HOLD_MS - age)}" dur="${clock(TRAIL_FADE_MS)}" fill="freeze"/></circle>`
    }
  }
  return out
}

/** How many of the last calls a drawing looks at. */
export const SHOWN = 40

/**
 * The calls a drawing looks at: the last ones, and with them every call still running, however long ago it began.
 * A background task outlives many calls, and its station is at work until it ends, as its row says.
 */
export const shownOf = (entries: readonly Entry[]): readonly Entry[] => {
  const from = entries.length - SHOWN
  return from <= 0 ? entries : entries.filter((e, i) => i >= from || e.status === 'run')
}

type Scene = {
  entries: readonly Entry[]
  board: Board
  now: number
  c: Palette
  names: Strings['stations']
  isStill: boolean
  shift: number
  /** The context each station's calls added, with `contextCost` on: the count line says it too. */
  spent: Board['spent'] | undefined
  /** Drawn for a surface that shows the SVG as an image: gradients and blur. The terminal's own painter gets none. */
  rich: boolean
  /** Cuánto crecen los nombres cuando el mapa se dibuja pequeño. */
  labels: number
}

function station(s: (typeof STATIONS)[number], i: number, { entries, board, now, c, names, isStill, shift, spent, rich, labels }: Scene): { under: string; over: string; icon: string; gradient: string; p: Point } {
  const p = place(i, shift)
  const x = n1(p.x)
  const y = n1(p.y)
  const count = board.counts[s.id] ?? 0
  const own = entries.filter(e => e.station === s.id)
  const running = own.filter(e => e.status === 'run')
  const latest = own.length > 0 ? own[own.length - 1] : undefined
  const since = latest === undefined ? Infinity : now - (latest.endedAt ?? latest.startedAt)
  const alarm = own.filter(e => e.status === 'block' || e.status === 'err').pop()
  const alarmAge = alarm === undefined ? Infinity : now - (alarm.endedAt ?? alarm.startedAt)
  const isAlarm = alarmAge < ALARM_MS
  const isLit = running.length > 0 || since < GLOW_MS
  const [main, hot] = s.id === 'memory' ? [c.mem, c.memHot] : [c.accent, c.hot]
  const color = isAlarm ? c.red : main
  const fade = isAlarm ? alarmAge : since
  const span = isAlarm ? ALARM_MS : GLOW_MS

  let under = ''
  if (isLit || isAlarm) {
    under +=
      running.length > 0 && !isAlarm
        ? `<circle cx="${x}" cy="${y}" r="${NODE + 10}" fill="${color}" opacity=".16"/>`
        : `<circle cx="${x}" cy="${y}" r="${NODE + 10}" fill="${color}" opacity="0">` +
          `<animate attributeName="opacity" values=".3;0" begin="${clock(-fade)}" dur="${clock(span)}" fill="freeze"/></circle>`
  }
  if (running.length > 0) {
    const elapsed = now - Math.min(...running.map(e => e.startedAt))
    const beat = `begin="${clock(-(elapsed % 1400))}" dur="1.4s" repeatCount="indefinite"`
    // The beat is a ring that spreads: with reduced motion the steady halo and the clock hands say the same.
    if (!isStill) {
      under +=
        `<circle cx="${x}" cy="${y}" r="${NODE}" fill="none" stroke="${color}" stroke-width="1.3">` +
        `<animate attributeName="r" values="${NODE};${NODE + 15}" ${beat}/>` +
        `<animate attributeName="opacity" values=".9;0" ${beat}/></circle>`
    }
    // Two hands of a clock around the node: the inner one goes round in a minute, the outer one in ten.
    const hand = (r: number, width: number, lapMs: number, isOnce: boolean): string =>
      `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="${hot}" stroke-width="${width}" pathLength="1" stroke-dasharray="1 1" stroke-dashoffset="1" transform="rotate(-90 ${x} ${y})">` +
      `<animate attributeName="stroke-dashoffset" values="1;0" begin="${clock(-(isOnce ? Math.min(elapsed, lapMs) : elapsed % lapMs))}" dur="${clock(lapMs)}" ${isOnce ? 'fill="freeze"' : 'repeatCount="indefinite"'}/></circle>`
    under += hand(NODE + 4, 2.2, 60_000, false) + hand(NODE + 8, 1.2, 600_000, true)
  }

  // A lit node wears a ring of its color while something runs; afterwards the ring fades back to the resting line.
  const lit = `<circle cx="${x}" cy="${y}" r="${NODE}" fill="none" stroke="${color}" stroke-width="1.2"`
  const cooling =
    running.length > 0
      ? `${lit}/>`
      : isLit || isAlarm
        ? `${lit} opacity="0"><animate attributeName="opacity" values="1;0" begin="${clock(-fade)}" dur="${clock(span)}" fill="freeze"/></circle>`
        : ''
  // The words stand on a rim of the ground's own color, so a line that passes behind them never strikes them through.
  // Over the blurred colours a full rim would read as a dark outline: there it is thinner and half seen.
  const rim = `paint-order="stroke" stroke="${c.ground}" stroke-width="${rich ? 2.5 : 3.5}" stroke-linejoin="round"${rich ? ' stroke-opacity=".5"' : ''}`
  // An icon not used yet this session stands faded, as an app still to open; used or lit, in its whole colour.
  // Each part carries the opacity: the terminal's painter knows none on a group.
  const isUsed = isLit || isAlarm || count > 0 || board.focus === s.id
  const iconOpacity = isUsed || rich ? '' : ' opacity=".78"'
  // Con botones nativos el icono se pinta dos veces: se atenúa mezclando el color, porque dos capas translúcidas se suman.
  const gradient = iosGradient(`ios-${s.id}`, isUsed ? APP_COLORS[s.id] : mix(APP_COLORS[s.id], c.ground, 0.38))
  const glyphInk = isUsed || !rich ? glyphOn(s.id) : mix(glyphOn(s.id), APP_COLORS[s.id], 0.3)
  // On the desktop: a card on hover with what the station did, and a white ring round the one the person pressed.
  const faultsNow = board.faults?.[s.id] ?? 0
  const tip = rich
    ? `<g><title>${escapeXml(
        [
          names[s.id],
          `${count} · ● ${running.length} · ✕ ${faultsNow}`,
          ...(latest !== undefined && latest.label !== '' ? [latest.label] : []),
        ].join('\n'),
      )}</title>`
    : ''
  const focusRing =
    rich && board.focus === s.id
      ? `<path d="${squircle(p.x, p.y, ICON * 2 + 9)}" fill="none" stroke="${c.bone}" stroke-width="2"/>`
      : ''
  let icon =
    focusRing +
    tip +
    iosIcon(p.x, p.y, ICON * 2, rich ? `url(#ios-${s.id})` : APP_COLORS[s.id], s.icon, glyphInk, rich, iconOpacity) +
    (rich ? `</g>` : '')
  let over = cooling +
    `<text x="${x}" y="${n1(p.y + NODE + 4 + 11 * labels)}" text-anchor="middle" ${FONT} font-size="${n1(13 * labels)}" font-weight="600" ${rim} fill="${isLit || isAlarm ? c.bone : c.ash}">${names[s.id]}</text>`

  if (count > 0) {
    // Memory keeps two counts: what was asked for, and what a hook brought down unasked.
    const pushed = s.id === 'memory' ? Math.min(count, board.pushed ?? 0) : 0
    const asked = count - pushed
    const figures =
      pushed === 0 ? String(count) : `${asked > 0 ? `${asked} ` : ''}<tspan fill="${main}">↓${pushed}</tspan>`
    // With `contextCost`, after the counts, about how much the station's calls added to the context: in the counts' own colour.
    const tokens = spent?.[s.id] ?? 0
    const cost = tokens > 0 ? ` · ${formatTokens(tokens)}` : ''
    over += `<text x="${x}" y="${n1(p.y + NODE + 4 + 24.5 * labels)}" text-anchor="middle" ${FONT} font-size="${n1(11 * labels)}" font-weight="500" ${rim} fill="${c.dim}">${figures}${cost}</text>`
  }

  // Top right: how many run at once. Top left: what went wrong since the last message, until the next one.
  const corner = NODE * 0.74
  if (running.length > 1) {
    icon +=
      `<circle cx="${n1(p.x + corner)}" cy="${n1(p.y - corner)}" r="8" fill="${c.raised}" stroke="${color}" stroke-width="1"/>` +
      `<text x="${n1(p.x + corner)}" y="${n1(p.y - corner + 3)}" text-anchor="middle" ${FONT} font-size="8.5" fill="${hot}">×${running.length}</text>`
  }
  const faults = board.faults?.[s.id] ?? 0
  if (faults > 0) {
    icon +=
      `<circle cx="${n1(p.x - corner)}" cy="${n1(p.y - corner)}" r="7.5" fill="${c.red}"/>` +
      `<text x="${n1(p.x - corner)}" y="${n1(p.y - corner + 3.1)}" text-anchor="middle" ${FONT} font-size="9" font-weight="700" fill="${c.ground}">${faults > 99 ? '99+' : faults}</text>`
  }
  return { under, over, icon, gradient, p }
}


/** The board as one SVG. With `contextCost` on, each station's count line also says how much of the context its calls added. */
export function drawMap(board: Board, now: number, setup: Setup, rich = false, separate = false, width = W) {
  const c: Palette = { ...(setup.theme === 'light' ? LIGHT : DARK), ...setup.colors }
  // How many places the ring is turned. The stations keep their order, so the far side of the person is always the network.
  const shift = setup.layout === 'you-bottom' ? STATIONS.length / 2 : 0
  const core: Point = { x: CX, y: CY }
  const recent = shownOf(board.entries)
  // With reduced motion nothing flies, spreads or spins. A call still shows: its spoke flashes and fades, its station
  // lights and cools, the route gets its leg; those only change their opacity. The clock hands stay, as slow as a clock's.
  const isStill = setup.motion === 'reduced'
  const flights = isStill ? [] : recent.filter(e => now - e.startedAt < PULSE_MS + RIPPLE_MS).slice(-14)
  const returns = isStill ? [] : recent.filter(e => e.endedAt !== undefined && e.from !== 'inbound' && now - e.endedAt < PULSE_MS + RIPPLE_MS).slice(-14)
  const beams = recent.filter(e => now - e.startedAt < GLOW_MS / 2).slice(-10)
  const anyRunning = recent.some(e => e.status === 'run')
  const agentsAt = place(indexOf('agents'), shift)
  const isBad = (e: Entry): boolean => e.status === 'block' || e.status === 'err'
  const tone = (e: Entry): [string, string] => (e.station === 'memory' ? [c.mem, c.memHot] : [c.accent, c.hot])

  // Without its ground the map keeps the rim around its words, in the ground's color: a faint halo on a surface of another shade.
  let body = setup.background === 'transparent' ? '' : `<rect width="${W}" height="${H}" rx="26" fill="${c.ground}"/>`
  if (rich) {
    // iOS glass: the icons' colours, blurred far behind the ground, inside its rounded edge; and a sheen on each icon.
    body +=
      `<defs><filter id="frost" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="46"/></filter>` +
      `<clipPath id="card"><rect width="${W}" height="${H}" rx="26"/></clipPath>` +
      `${IOS_GLOSS}</defs>`
    if (setup.background !== 'transparent') {
      body +=
        `<g clip-path="url(#card)"><g filter="url(#frost)" opacity=".42">` +
        `<circle cx="${W * 0.18}" cy="${H * 0.2}" r="120" fill="${APP_COLORS.files}"/>` +
        `<circle cx="${W * 0.85}" cy="${H * 0.3}" r="110" fill="${APP_COLORS.agents}"/>` +
        `<circle cx="${W * 0.7}" cy="${H * 0.9}" r="120" fill="${APP_COLORS.hooks}"/>` +
        `<circle cx="${W * 0.15}" cy="${H * 0.85}" r="100" fill="${APP_COLORS.memory}"/>` +
        `</g><rect width="${W}" height="${H}" fill="${c.ground}" opacity=".35"/></g>`
    }
  }

  // Contours around the core.
  for (const [rx, ry] of [[66, 62], [104, 97], [142, 132]]) {
    body += `<ellipse cx="${CX}" cy="${CY}" rx="${rx}" ry="${ry}" fill="none" stroke="${c.line}" stroke-width=".6" opacity=".35"/>`
  }

  // Spokes first, then whatever flies along them, then the nodes on top.
  // A spoke wears in with use: by the end of a session the map shows where the work went.
  STATIONS.forEach((s, i) => {
    const p = place(i, shift)
    const a = edge(core, p, HUB)
    const b = edge(p, core, NODE)
    const worn = Math.min(1, Math.log2(1 + (board.counts[s.id] ?? 0)) / 7)
    const line = `<line x1="${n1(a.x)}" y1="${n1(a.y)}" x2="${n1(b.x)}" y2="${n1(b.y)}" stroke-width="${n1(1 + 2.6 * worn)}" stroke-linecap="round"`
    body += `${line} stroke="${c.spoke}"/>`
    if (worn > 0) body += `${line} stroke="${s.id === 'memory' ? c.mem : c.accent}" opacity="${n1(worn * 0.55)}"/>`
  })

  const scene: Scene = { entries: recent, board, now, c, names: setup.t.stations, isStill, shift, spent: setup.contextCost ? board.spent : undefined, rich, labels: labelScale(width) }
  const drawn = STATIONS.map((s, i) => station(s, i, scene))
  body += drawn.map(d => d.under).join('')
  // The route is where the work went last: a call left running long ago adds no leg to it.
  body += trail(board.entries.slice(-SHOWN), now, c, isStill, shift)

  /** The two ends of an entry's spoke: where it starts (the core or the agents station) and its own station. */
  const ends = (e: Entry): [Point, Point] => {
    const p = place(indexOf(e.station), shift)
    const start = e.from === 'agents' ? agentsAt : core
    return [edge(start, p, e.from === 'agents' ? NODE : HUB), edge(p, start, NODE)]
  }
  /** Pulses that share a spoke and a moment fly in lanes, five apart. */
  const lane = (list: Entry[], e: Entry): number => {
    const peers = list.filter(x => x.station === e.station && x.from === e.from)
    return (peers.indexOf(e) - (peers.length - 1) / 2) * 5
  }

  for (const e of beams) {
    const [a, b] = ends(e)
    body += beam(a, b, isBad(e) ? c.red : tone(e)[0], now - e.startedAt, e.from === 'inbound')
  }
  for (const e of flights) {
    const [a, b] = aside(...ends(e), lane(flights, e))
    const age = now - e.startedAt
    const color = e.status === 'block' ? c.red : tone(e)[1]
    if (e.from === 'inbound') {
      body += pulse(b, a, color, age, 3.8, true) + ripple(core, HUB - 2, color, age)
    } else {
      body += pulse(a, b, color, age, 3.8) + ripple(place(indexOf(e.station), shift), NODE, color, age)
    }
  }
  for (const e of returns) {
    const [a, b] = aside(...ends(e), lane(returns, e))
    body += pulse(b, a, e.status === 'ok' ? c.ash : c.red, now - (e.endedAt as number), 2.6)
  }

  const icons = new Map<StationId,string>()
  for (const [i, d] of drawn.entries()) {
    // El icono también va en el mapa: se ve aunque la capa de botones no llegue a pintarse.
    body += d.over + (rich ? `<defs>${d.gradient}</defs>` : '') + d.icon
    if (!separate) continue
    const id = STATIONS[i]!.id
    const box = `${n1(d.p.x-27)} ${n1(d.p.y-27)} 54 54`
    icons.set(id, `<svg xmlns="http://www.w3.org/2000/svg" width="54" height="54" viewBox="${box}"><defs>${d.gradient}${IOS_GLOSS}</defs>${d.icon.replace(' filter="url(#ios-lift)"', '')}</svg>`)
  }

  // Each subagent still at work circles the agents station.
  const crew = (board.agents ?? []).slice(0, 6)
  crew.forEach((_, k) => {
    const lap = 7000
    const spin = `${n1(agentsAt.x)} ${n1(agentsAt.y)}`
    // Standing still, each keeps its own place on the circle.
    if (isStill) {
      body += `<g transform="rotate(${n1((360 * k) / crew.length)} ${spin})"><circle cx="${n1(agentsAt.x)}" cy="${n1(agentsAt.y - NODE - 6)}" r="3" fill="${c.hot}"/></g>`
      return
    }
    body +=
      `<g><animateTransform attributeName="transform" type="rotate" from="0 ${spin}" to="360 ${spin}" begin="${clock(-((now + (k * lap) / crew.length) % lap))}" dur="${clock(lap)}" repeatCount="indefinite"/>` +
      `<circle cx="${n1(agentsAt.x)}" cy="${n1(agentsAt.y - NODE - 6)}" r="3" fill="${c.hot}"/></g>`
  })

  // A name longer than three letters shrinks to stay inside the circle.
  const center = board.focus ? setup.t.stations[board.focus] : setup.core
  const caption = board.focus ? `${board.counts[board.focus] ?? 0} ${(board.counts[board.focus] ?? 0) === 1 ? 'evento' : 'eventos'}` : board.model ? shortModel(board.model).slice(0,12) : ''
  const coreSize = Math.min(17, 64 / (0.68 * center.length))

  // The core breathes at rest and quickens while something runs.
  const period = anyRunning ? 1600 : 4800
  const breath = `begin="${clock(-(now % period))}" dur="${clock(period)}" repeatCount="indefinite"`
  body +=
    (isStill
      ? `<circle cx="${CX}" cy="${CY}" r="${CORE + 8}" fill="${c.accent}" opacity="${anyRunning ? '.16' : '.08'}"/>`
      : `<circle cx="${CX}" cy="${CY}" r="${CORE + 6}" fill="${c.accent}" opacity=".08">` +
        `<animate attributeName="r" values="${CORE + 3};${CORE + 13};${CORE + 3}" ${breath}/>` +
        `<animate attributeName="opacity" values=".05;${anyRunning ? '.24' : '.12'};.05" ${breath}/></circle>`) +
    `<circle cx="${CX}" cy="${CY}" r="${CORE}" fill="${c.raised}" stroke="${anyRunning ? c.accent : c.line}" stroke-width="1.3"/>`

  // The context window as a ring around the core: it fills as the session goes and empties at a compaction.
  if (board.context !== undefined) {
    const full = Math.max(0, Math.min(100, Math.round(board.context)))
    const ring = `cx="${CX}" cy="${CY}" r="${CORE + 5}" fill="none" stroke-width="3" stroke-linecap="round"`
    body +=
      `<circle ${ring} stroke="${c.line}" opacity=".7"/>` +
      `<circle ${ring} stroke="${full >= 90 ? c.red : full >= 70 ? c.accent : c.ash}" pathLength="100" stroke-dasharray="${full} 100" transform="rotate(-90 ${CX} ${CY})"/>` +
      `<text x="${CX}" y="${CY - 19}" text-anchor="middle" ${FONT} font-size="8" fill="${c.dim}">${full}%</text>`
  }

  const switchAge = board.switchedAt === undefined ? Infinity : now - board.switchedAt
  const isSwitching = switchAge >= 0 && switchAge < SWITCH_MS
  body += `<text x="${CX}" y="${CY + (caption ? 2 : 6)}" text-anchor="middle" ${FONT} font-size="${n1(coreSize)}" font-weight="600" letter-spacing="${n1(coreSize * 0.02)}" fill="${c.bone}">${escapeXml(center)}</text>`
  if (caption) {
    body += `<text x="${CX}" y="${CY + 17}" text-anchor="middle" ${FONT} font-size="9" fill="${isSwitching ? c.hot : c.ash}">${escapeXml(caption)}</text>`
  }

  // A changed model rings at the core and at its station for a few seconds.
  if (isSwitching && !isStill) {
    const model = place(indexOf('model'), shift)
    const laps = Math.ceil((SWITCH_MS - switchAge) / 1600)
    for (const [p, r] of [[core, CORE], [model, NODE]] as const) {
      const ringing = `begin="${clock(-(switchAge % 1600))}" dur="1.6s" repeatCount="${laps}" fill="freeze"`
      body +=
        `<circle cx="${n1(p.x)}" cy="${n1(p.y)}" r="${r}" fill="none" stroke="${c.bone}" stroke-width="1.4" opacity="0">` +
        `<animate attributeName="r" values="${r};${r + 26}" ${ringing}/>` +
        `<animate attributeName="opacity" values=".7;0" ${ringing}/></circle>`
    }
  }

  // The answer leaves the core as one wide ring.
  const done = recent.filter(e => e.mark === 'done').pop()
  if (done !== undefined && now - done.startedAt < DONE_MS && !isStill) {
    const leaving = `begin="${clock(done.startedAt - now)}" dur="${clock(DONE_MS)}" fill="freeze"`
    body +=
      `<circle cx="${CX}" cy="${CY}" r="${CORE}" fill="none" stroke="${c.bone}" stroke-width="1.6" opacity="0">` +
      `<animate attributeName="r" values="${CORE};${CORE + 38}" ${leaving}/>` +
      `<animate attributeName="opacity" values=".6;0" ${leaving}/></circle>`
  }

  // Twice the viewBox, so the picture fills whatever room the pane gives it.
  const source = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W * 2}" height="${H * 2}">${setup.theme === 'auto' ? lightRules(setup.colors) : ''}${body}</svg>`
  return {source,icons}
}

function escapeXml(text: string): string {
  return text.replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c] as string)
}
