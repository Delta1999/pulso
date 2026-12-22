import type { Board, Entry, Member } from '../types'
import { cut, shortModel } from './label'
import { APP_COLORS, IOS_GLOSS as GLOSS, iosGradient, iosIcon } from './draw'
import { STATIONS } from './setup'
import type { Setup } from './setup'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
/** Un turno que detienes tú no es una incidencia. */
export const problem = (e: Entry) => (e.status === 'err' || e.status === 'block') && e.mark !== 'stop'
export const status = { run: 'En curso', ok: 'Finalizado', err: 'Error', block: 'Bloqueado', unknown: 'Sin respuesta confirmada' }
export const statusOf = (e: Entry) => e.mark === 'stop' ? 'Interrumpido' : status[e.status]
/** Alto de la cápsula de la cabecera, en píxeles. */
export const ISLAND_H = 84
export function summary(b: Board, setup: Setup, now = 0, running: Member[] = [], W = 460) {
  const active = b.entries.filter(x => x.status === 'run').reverse()
  const last = [...b.entries].reverse().find(x => x.kind !== 'hook' || problem(x)) ?? b.entries[b.entries.length - 1]
  const agent = running[0]
  const delegated: Entry | undefined = agent ? {id:agent.id, station:'agents', label:agent.name, status:'run', from:'agents', startedAt:agent.start} : undefined
  const current = active.find(x => x.station === 'you' && x.label === setup.t.questionForYou) ?? active.find(x => !x.task && !x.agentId && x.kind !== 'hook') ?? active[0] ?? delegated ?? last
  const phases = {model:'Procesando', agents:'Delegando', shell:'Ejecutando', web:'Investigando', browser:'Navegando', files:'Archivos', memory:'Memoria', hooks:'Comprobando', skills:'Usando skill', you:'En curso'}
  const waiting = active.find(x => x.station === 'you' && x.label === setup.t.questionForYou)
  const title = delegated && !active.length ? 'Delegando' : waiting ? 'Necesita tu respuesta' : active.length && current ? phases[current.station] : last?.mark === 'stop' ? 'Turno interrumpido' : last && problem(last) ? last.station === 'you' ? last.label : status[last.status] : last?.mark === 'done' ? 'Respuesta lista' : b.inTurn ? 'Turno abierto' : 'En espera'
  const area = current ? setup.t.stations[current.station] : 'Sesión'
  const busy = active.length > 0 || !!delegated
  const action = current ? `${area} · ${current.label}` : 'La actividad aparecerá aquí'
  const subject = b.goal || (busy ? current?.label : last?.mark === 'done' ? 'Turno finalizado' : last ? 'Última operación' : 'Sin actividad todavía') || area
  const detail = b.goal || !busy ? action : `${area} · ${current?.task ? 'Segundo plano' : current?.agentId ? 'Subagente' : 'Sesión principal'}`
  const model = b.model ? shortModel(b.model) : 'Pulso'
  const context = b.context === undefined ? undefined : Math.max(0, Math.min(100, Math.round(b.context)))
  const faults = Object.values(b.faults ?? {}).reduce((n, v) => n + (v ?? 0), 0)
  const alert = !busy && current && problem(current)
  const ink = waiting || (!busy && last?.mark === 'stop') ? '#ffd28b' : alert ? '#ff938b' : busy || b.inTurn ? '#62e4be' : last?.mark === 'done' ? '#95c5ff' : '#b5c6e1'
  const icon = STATIONS.find(x => x.id === (current?.station ?? 'model'))?.icon ?? ''
  const text = (x: number, y: number, v: string, size: number, weight = 500, fill = '#f6f9ff') => `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}">${esc(v)}</text>`
  const muted = '#b5c6e1'
  const meta = b.goal && b.index !== undefined ? `Tarea ${b.index + 1} de ${b.tasks?.length}` : b.step ? `Paso ${b.step}` : 'Sesión'
  const numbers = [[String(active.length), 'En curso'], [String(faults), 'Fallos del turno'], [context === undefined ? '—' : `${context} %`, 'Contexto']]
  const seconds = current && current.status === 'run' ? Math.floor(Math.max(0,now-current.startedAt)/1000) : undefined
  const duration = seconds === undefined ? '' : `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`
  const subtitle = [cut(model,17), meta, running.length ? `${running.length} agente${running.length===1?'':'s'}` : active.length ? `${active.length} en curso` : '', faults ? `${faults} incid.` : ''].filter(Boolean).join(' · ')
  const glyph = b.islandOpen ? 'M-4 2l4-4 4 4' : 'M-4 -2l4 4 4-4'
  // La cápsula se dibuja a su tamaño real: en un panel estrecho pierde adornos, no tamaño de letra.
  const hasRing = W >= 290, hasChevron = W >= 350
  const mid = ISLAND_H / 2
  const ringX = W - (hasChevron ? 62 : 32)
  const room = (hasRing ? ringX - 28 : W - 22) - 68
  const big = W < 350 ? 15 : 17
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${ISLAND_H}" viewBox="0 0 ${W} ${ISLAND_H}" font-family="-apple-system,Inter,Adwaita Sans,sans-serif">
    <defs><linearGradient id="base" x2="1" y2=".5"><stop stop-color="#122535"/><stop offset=".55" stop-color="#090f1a"/><stop offset="1" stop-color="#101c2f"/></linearGradient><clipPath id="copy"><rect x="68" y="4" width="${room}" height="${ISLAND_H - 8}"/></clipPath>${iosGradient('island-icon', APP_COLORS[current?.station ?? 'model'])}${GLOSS}</defs>
    <rect x="1" y="1" width="${W - 2}" height="${ISLAND_H - 2}" rx="${mid - 1}" fill="url(#base)" stroke="#3b5068"/>
    ${iosIcon(38, mid, 42, 'url(#island-icon)', icon, (current?.station ?? 'model') === 'skills' ? '#1c1c1e' : '#ffffff', true)}
    <g clip-path="url(#copy)">${text(69,25,title+(duration?'   '+duration:''),13,650,ink)}${text(69,46,cut(busy ? current?.label || area : subject,Math.floor(room/(big*0.53))),big,650)}${text(69,65,cut(subtitle,Math.floor(room/6.1)),12,500,muted)}</g>
    ${hasRing ? `<circle cx="${ringX}" cy="${mid}" r="20" stroke="#2e405b" stroke-width="3" fill="none"/>
    ${context===undefined?'':`<circle cx="${ringX}" cy="${mid}" r="20" pathLength="100" stroke-dasharray="${context} 100" transform="rotate(-90 ${ringX} ${mid})" stroke="${context>=90?'#ffd28b':'#75baff'}" stroke-width="3" fill="none" stroke-linecap="round"/>`}
    <g text-anchor="middle">${text(ringX,mid+4,context===undefined?'—':`${context}%`,11,650)}</g>` : ''}
    ${hasChevron ? `<path d="${glyph}" transform="translate(${W - 25} ${mid})" fill="none" stroke="#cee2ff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` : ''}</svg>`
  return { svg, active, current, title, subject, detail, alt: `${title}${duration ? " "+duration : ""}. ${subject}. ${detail}. ${model}. ${meta}. ${numbers.map(([n, label]) => `${label}: ${n}`).join('. ')}` }
}

/** Tarjeta grande de una sección: icono de iOS arriba, cifra a la derecha y nombre debajo. */
export function control(key: string, label: string, value: number, selected: boolean, icon: string, color: string, alert = false) {
  const id = `tile-${key}`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="124" height="68" viewBox="0 0 124 68" font-family="-apple-system,Inter,Adwaita Sans,sans-serif">
    <defs>${iosGradient(id, alert ? '#ff453a' : color)}${GLOSS}</defs>
    <rect x=".5" y=".5" width="123" height="67" rx="16" fill="${selected ? '#1656ac' : '#15273f'}" stroke="${selected ? '#95caff' : '#324965'}"/>
    ${iosIcon(24, 23, 28, `url(#${id})`, icon, '#ffffff', true)}
    <text x="110" y="30" text-anchor="end" font-size="20" font-weight="650" fill="#fff">${value}</text>
    <text x="12" y="57" font-size="13.5" font-weight="600" fill="#edf5ff">${esc(label)}</text></svg>`
}

/** Píldora de navegación compacta: icono de iOS pequeño, nombre y cifra, a la anchura que le toca en su fila. */
export function chip(key: string, label: string, value: number, selected: boolean, icon: string, color: string, width: number, alert = false) {
  const id = `chip-${key}`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="34" viewBox="0 0 ${width} 34" font-family="-apple-system,Inter,Adwaita Sans,sans-serif">
    <defs>${iosGradient(id, alert ? '#ff453a' : color)}${GLOSS}</defs>
    <rect x=".5" y=".5" width="${width - 1}" height="33" rx="16.5" fill="${selected ? '#e9f2ff' : '#1b2d47'}" stroke="${selected ? '#ffffff' : '#365270'}"/>
    ${iosIcon(17, 17, 22, `url(#${id})`, icon, '#ffffff', true)}
    <text x="33" y="21.5" font-size="12.5" font-weight="600" fill="${selected ? '#0b1a2e' : '#eef5ff'}">${esc(label)}</text>
    <text x="${width - 11}" y="21.5" text-anchor="end" font-size="12.5" font-weight="700" fill="${selected ? '#1656ac' : alert ? '#ff938b' : '#9dcbff'}">${value > 999 ? '999+' : value}</text></svg>`
}
