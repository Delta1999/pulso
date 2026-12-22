import { test, expect } from 'claude-code/testing'
const pane={plugin:'pulso',component:'Pane',requestId:'pulso',surface:'desktop',props:{title:'Pulso',isFocused:false,bodyColumns:72,placement:'dock',scroll:{offset:0,bodyRows:54},view:{}}} as const

test('los tres modos muestran lo suyo y el diagnóstico lleva a la estación',async ($,on)=>{
  let tick=1000
  on('clock.now',()=>({value:tick+=100}))
  on('tool.call',(_,e)=>e.tool==='Bash'?{result:{},isError:true}:{result:{}})
  await $.tool.call({tool:'Read',file_path:'src/a.ts'})
  await $.tool.call({tool:'Bash',command:'npm test',description:'Ejecutar pruebas'})
  await $.tool.call({tool:'Bash',command:'npm test',description:'Ejecutar pruebas'})
  const ui=await $.ui.mount(pane)

  expect((await ui.find({key:'mode-control'}))?.props.variant).toBe('primary')
  expect(await ui.find({key:'interactive-map'})).toBeDefined()
  expect(await ui.find({type:'Text',text:/Errores recurrentes · Terminal/})).toBeDefined()
  await ui.press({key:'diag-errors-shell'})
  expect(await ui.find({key:'station-card'})).toBeDefined()
  expect(await ui.find({type:'Text',text:/Historial: 2 eventos · 2 errores/})).toBeDefined()

  await ui.press({key:'mode-compact'})
  expect(await ui.find({key:'compact-card'})).toBeDefined()
  expect(await ui.find({key:'interactive-map'})).toBeUndefined()
  expect(await ui.find({key:'feed'})).toBeUndefined()
  expect(await ui.find({type:'Text',text:/0 en curso · 0 agentes · 2 incidencias/})).toBeDefined()
  await ui.press({key:'compact-inspect'})

  expect((await ui.find({key:'mode-inspector'}))?.props.variant).toBe('primary')
  expect(await ui.find({key:'interactive-map'})).toBeUndefined()
  expect(await ui.find({key:'diagnosis-card'})).toBeDefined()
  expect(await ui.find({type:'Text',text:/^Terminal · 2$/})).toBeDefined()
  expect(await ui.find({type:'Text',text:/Herramienta: Bash/})).toBeDefined()
  expect(await ui.find({type:'Text',text:/^Inicio: hace .* · Duración: /})).toBeDefined()
  await ui.press({key:'stat-filter-files'})
  expect(await ui.find({type:'Text',text:/Herramienta: Bash/})).toBeUndefined()
  expect(await ui.find({type:'Text',text:/Leer · src\/a.ts/})).toBeDefined()
  await ui.press({key:'clear'})
  await ui.press({key:'inspect-issues'})
  expect(await ui.find({type:'Text',text:/Leer · src\/a.ts/})).toBeUndefined()

  await ui.press({key:'mode-control'})
  expect(await ui.find({key:'interactive-map'})).toBeDefined()
  await ui.unmount()
})

test('sin problemas el modo Control no ocupa espacio con el diagnóstico',async ($,on)=>{
  on('clock.now',()=>({value:5000}))
  on('tool.call',()=>({result:{}}))
  await $.tool.call({tool:'Read',file_path:'src/a.ts'})
  await $.tool.call({tool:'Read',file_path:'src/b.ts'})
  const ui=await $.ui.mount(pane)
  expect(await ui.find({key:'diagnosis-card'})).toBeUndefined()
  expect(await ui.find({type:'Text',text:/Herramienta:/})).toBeUndefined()
  await ui.press({key:'mode-compact'})
  expect(await ui.find({type:'Text',text:/Rendimiento sin problemas detectados/})).toBeDefined()
  await ui.unmount()
})
