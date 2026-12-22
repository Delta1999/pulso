import { test, expect } from 'claude-code/testing'
import type { Entry } from '../types'
import { diagnose } from './diagnose'
import { setupFrom } from './setup'

const names = setupFrom({language:'es'}).t.stations
const fmt = (ms: number) => `${Math.round(ms/1000)} s`
let n = 0
const call = (station: Entry['station'], label: string, ms: number, status: Entry['status'] = 'ok', extra: Partial<Entry> = {}): Entry =>
  ({id:`e${++n}`, station, label, from:'core', startedAt:1000, endedAt:status==='run' ? undefined : 1000+ms, status, info:['Herramienta: X'], ...extra})

test('un historial normal no genera avisos',()=>{
  const entries = [call('files','Leer · a.ts',40), call('shell','npm test',8000), call('model','opus · paso 1',20000,'ok',{info:['Solicitud: x'],kind:'request'})]
  expect(diagnose({entries,counts:{},context:42},[],10_000,fmt,names)).toEqual([])
})

test('detecta repeticiones, lentitud, errores, contexto y agentes prolongados',()=>{
  const entries = [
    call('files','Leer · a.ts',30), call('files','Leer · a.ts',30), call('files','Leer · a.ts',30),
    call('shell','npm run build',400_000),
    call('shell','npm test',900,'err'), call('shell','npm test',900,'err'),
    call('hooks','PreToolUse · Bash',3000,'ok',{kind:'hook',info:['Sin bloqueo']}),
    call('web','Buscar',90_000,'ok',{task:'b1'}),
    call('you','Turno interrumpido',0,'err'), call('you','Turno interrumpido',0,'err'),
  ]
  const members = [{id:'a1',name:'Revisar diseño',type:'Explore',start:0,state:'running' as const},{id:'a2',name:'Corto',type:'Explore',start:590_000,state:'running' as const}]
  const found = diagnose({entries,counts:{},context:94},members,600_000,fmt,names)
  const ids = found.map(f=>f.id)
  expect(found.find(f=>f.title==='Llamada repetida')?.detail).toBe('Leer · a.ts · 3 veces sin cambios de por medio')
  expect(found.find(f=>f.title==='Operación lenta · Terminal')).toMatchObject({level:'crit',station:'shell'})
  expect(found.find(f=>f.title==='Errores recurrentes · Terminal')?.detail).toBe('2 de las últimas 3 fallaron · último: npm test')
  expect(found.find(f=>f.title==='Hook lento')?.level).toBe('warn')
  expect(found.find(f=>f.id==='context')?.level).toBe('crit')
  expect(found.find(f=>f.title==='Agente prolongado')).toMatchObject({agent:'a1',detail:'Revisar diseño · 600 s en ejecución'})
  expect(ids).not.toContain('agent-a2')
  expect(found.some(f=>f.station==='web')).toBe(false)
  expect(found.some(f=>f.station==='you')).toBe(false)
  expect(found.findIndex(f=>f.level==='warn')).toBeGreaterThan(found.findLastIndex(f=>f.level==='crit'))
})

test('un error superado deja de avisar y el contexto encabeza los críticos',()=>{
  const entries = [call('shell','npm test',900,'err'), call('shell','npm test',900,'err'), ...Array.from({length:5},()=>call('shell','npm test',900)),
    ...Array.from({length:6},()=>call('files','Leer · a.ts',20))]
  const found = diagnose({entries,counts:{},context:95},[],10_000,fmt,names)
  expect(found.some(f=>f.id==='errors-shell')).toBe(false)
  expect(found.map(f=>f.id)[0]).toBe('context')
  expect(found.find(f=>f.title==='Llamada repetida')?.level).toBe('crit')
})

test('editar, llevar el plan o releer tras un cambio no es repetirse',()=>{
  const tool = (name: string) => ({info:[`Herramienta: ${name}`]})
  const entries = [
    ...Array.from({length:7},()=>call('skills','update plan',5,'ok',tool('mcp__ccd_turn__update_plan'))),
    ...Array.from({length:7},()=>call('files','Editar · a.ts',5,'ok',tool('Edit'))),
    call('files','Leer · a.ts',5,'ok',tool('Read')), call('files','Leer · a.ts',5,'ok',tool('Read')),
    call('files','Editar · a.ts',5,'ok',tool('Edit')), call('files','Leer · a.ts',5,'ok',tool('Read')),
  ]
  expect(diagnose({entries,counts:{}},[],10_000,fmt,names)).toEqual([])
})
