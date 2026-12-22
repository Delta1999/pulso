import { test, expect } from 'claude-code/testing'
import { summary } from './display'
import { setupFrom } from './setup'
import { kept } from './board'
import { labelScale } from './draw'
import type { Entry } from '../types'

const pane = {plugin:'pulso',component:'Pane',requestId:'pulso',props:{title:'Pulso',isFocused:false,bodyColumns:48,placement:'dock',scroll:{offset:0,bodyRows:40},view:{}}} as const
for (const surface of ['desktop','mobile','terminal','vscode'] as const) {
  test(`${surface}: navegar, filtrar y abrir detalle`, async ($,on) => {
    on('clock.now',()=>({value:123456}))
    on('tool.call',(_,e)=>e.tool==='Bash'?{result:{},isError:true}:{result:{}})
    const ui=await $.ui.mount({...pane,surface})
    expect(await ui.find({type:'Text',text:/Esperando la primera/})).toBeDefined()
    await $.tool.call({tool:'Read',file_path:'/src/panel.ts'})
    await $.tool.call({tool:'Bash',command:'npm test',description:'Verificar el panel'})
    await ui.press({key:'areas'})
    await ui.press({key:'area-files'})
    expect(await ui.find({type:'Text',text:/Leer · src\/panel/})).toBeDefined()
    if(surface==='desktop') await ui.press({key:'map-toggle'})
    await ui.select({key:'state',value:'run'})
    expect(await ui.find({type:'Text',text:/No hay coincidencias/})).toBeDefined()
    await ui.press({key:'clear'})
    await ui.press({key:'issues'})
    expect(await ui.find({type:'Text',text:/Terminal  ·  Error/})).toBeDefined()
    const button=(await ui.findAll({type:'Button'})).find(x=>String(x.props.key).startsWith('event-'))
    await ui.press({key:String(button?.props.key)})
    await ui.press({key:'related'})
    expect((await ui.find({type:'Select',key:'scope'}))?.props.value).toBe('shell')
    await ui.unmount()
  })
}
test('la cabecera sigue en directo con filtros y tareas en paralelo',async ($,on)=>{
  on('clock.now',()=>({value:123456}))
  let n=0
  on('tool.call',(_,e)=>e.tool==='Bash'?{result:{backgroundTaskId:`b${++n}`}}:e.tool==='TaskStop'?{result:{task_id:'b2'}}:{deny:'denegado'})
  const ui=await $.ui.mount({...pane,surface:'desktop'})
  await ui.press({key:'issues'})
  await $.tool.call({tool:'Bash',command:'npm run build',description:'Compilar componentes'})
  await $.tool.call({tool:'Bash',command:'npm test',description:'Ejecutar pruebas'})
  expect(await ui.find({type:'Button',key:'parallel'})).toBeDefined()
  await ui.press({key:'parallel'})
  expect(await ui.find({type:'Text',text:/Compilar componentes/})).toBeDefined()
  await $.tool.call({tool:'TaskStop',task_id:'b2'} as never)
  expect(await ui.find({type:'Button',key:'parallel'})).toBeUndefined()
  expect(String((await ui.find({type:'Svg'}))?.props.alt)).toContain('Compilar componentes')
  await $.tool.call({tool:'Read',file_path:'x'})
  await ui.press({key:'issues'})
  expect(await ui.find({type:'Text',text:/Bloqueado/})).toBeDefined()
  await ui.unmount()
})
test('el paso del modelo no interfiere con la respuesta',async ($,on)=>{
  on('clock.now',()=>({value:123456}))
  on('turn.step',async function*(){yield {kind:'text',index:0,text:'respuesta privada'} as never;return {turnId:'t1',index:2,answer:'',toolUses:[]} as never})
  const ui=await $.ui.mount({...pane,surface:'desktop'})
  for await (const x of $.turn.step({turnId:'t1',index:2,model:'claude-opus-5-5',messageCount:1} as never)) {
    expect(x).toEqual({kind:'text',index:0,text:'respuesta privada'})
  }
    expect(await ui.find({type:'Text',text:/paso 3/})).toBeDefined()
    expect(String((await ui.find({type:'Svg'}))?.props.alt)).toContain('Paso 3')
  expect(await ui.find({type:'Text',text:/respuesta privada/})).toBeUndefined()
  await ui.unmount()
})
test('no inventa contexto y escapa los nombres',()=>{
  const s=summary({counts:{},entries:[],goal:'<script>&'},setupFrom({language:'es'}))
  expect(s.svg).toContain('&lt;script&gt;&amp;')
  expect(s.alt).toContain('Contexto: —')
})
test('muestra la tarea publicada y el contexto, no un porcentaje de avance',async ($)=>{
  const {alt}=summary({entries:[],counts:{},tasks:['Leer','Diseñar'],index:1,goal:'Diseñar',context:41},setupFrom({language:'es'}))
  expect(alt).toContain('Tarea 2 de 2')
  expect(alt).toContain('Contexto: 41 %')
})

test('la tarea se actualiza al avanzar el plan y se despliega completa',async ($,on)=>{
  on('clock.now',()=>({value:123456}))
  on('tool.call',()=>({result:{}}))
  const ui=await $.ui.mount({...pane,surface:'desktop'})
  const tool='mcp__ccd_turn__update_plan'
  await $.tool.call({tool,items:[{content:'Preparar',status:'in_progress'},{content:'Revisar el comportamiento de las operaciones simultáneas',status:'pending'}]} as never)
  await $.tool.call({tool,advance:true} as never)
  await ui.press({key:'overview'})
  expect(await ui.find({type:'Text',text:/› 2. Revisar el comportamiento de las operaciones simultáneas/})).toBeDefined()
  await ui.unmount()
})

test('un turno interrumpido no da por terminadas sus llamadas ni cuenta como incidencia',async ($,on)=>{
  on('clock.now',()=>({value:123456}))
  on('turn.complete',()=>({text:''}) as never)
  let release=()=>{}
  on('tool.call',()=>new Promise(done=>{release=()=>done({result:{}} as never)}))
  const ui=await $.ui.mount({...pane,surface:'desktop'})
  const call=$.tool.call({tool:'Bash',command:'npm run build',description:'Compilar'})
  for(let i=0;i<50 && !(await ui.find({type:'Text',text:/Compilar/}));i++) await Promise.resolve()
  await $.turn.complete({turnId:'t',reason:'aborted',isAborted:true,answer:''} as never)
  expect(await ui.find({type:'Text',text:/Terminal  ·  Sin respuesta confirmada/})).toBeDefined()
  expect((await ui.find({key:'issues'}))?.props.label).toBe('Incidencias · 0')
  expect(String((await ui.find({type:'Svg'}))?.props.alt)).toContain('Turno interrumpido')
  release()
  await call
  await ui.unmount()
})

test('los hooks no llenan Actividad ni expulsan las operaciones del historial',async ($,on)=>{
  on('clock.now',()=>({value:123456}))
  on('tool.call',()=>({result:{}}))
  on('classic.PostToolUse',()=>({}))
  await $.tool.call({tool:'Read',file_path:'a.ts'})
  await $.classic.PostToolUse({tool_name:'Read',tool_use_id:'x'} as never)
  const ui=await $.ui.mount({...pane,surface:'desktop'})
  expect((await ui.find({key:'feed'}))?.props.label).toBe('Actividad · 1')
  expect(await ui.find({type:'Text',text:/PostToolUse/})).toBeUndefined()
  await ui.press({key:'hooks'})
  expect(await ui.find({type:'Text',text:/PostToolUse · Read/})).toBeDefined()
  await ui.unmount()
  const entry=(i:number,hook:boolean):Entry=>({id:`${i}`,station:hook?'hooks':'files',label:'x',from:'core',startedAt:i,endedAt:i,status:'ok',...(hook?{kind:'hook' as const}:{})})
  const list=kept(Array.from({length:240},(_,i)=>entry(i,i%3!==0)))
  expect(list.length).toBe(160)
  expect(list.filter(x=>x.kind!=='hook').length).toBe(80)
  expect(list[list.length-1]?.id).toBe('239')
})

test('la letra de la isla y del mapa no encoge con el panel',()=>{
  for(const width of [229,318,407,524]) {
    const {svg}=summary({counts:{},entries:[],context:50},setupFrom({language:'es'}),0,[],width)
    expect(svg).toContain(`viewBox="0 0 ${width} 84"`)
    expect(svg).toContain('font-size="12"')
  }
  expect(13*labelScale(368)*368/460>=10.9).toBe(true)
  expect(13*labelScale(282)*282/460>=10.9).toBe(true)
  expect(labelScale(500)).toBe(1)
})
