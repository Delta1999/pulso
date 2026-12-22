import { test, expect } from 'claude-code/testing'
const pane={plugin:'pulso',component:'Pane',requestId:'pulso',surface:'desktop',props:{title:'Pulso',isFocused:false,bodyColumns:72,placement:'dock',scroll:{offset:0,bodyRows:54},view:{}}} as const

test('una consulta se vincula al agente sin guardar el prompt ni los argumentos', async ($,on)=>{
  on('clock.now',()=>({value:123456}))
  on('agent.spawn',()=>({agentId:'a1',model:'claude-haiku-5-5'}))
  on('turn.step',async function*(){
    yield {kind:'text',index:0,text:'SECRETO'} as never
    return {turnId:'t1',index:1,answer:'SECRETO',stopReason:'tool_use',toolUses:[{name:'Read',input:{file_path:'SECRETO'}}],usage:{model:'claude-haiku-5-5',input_tokens:17,output_tokens:23,cache_read_input_tokens:42,cache_creation_input_tokens:0}} as never
  })
  on('tool.call',()=>({result:{}}))
  await $.agent.spawn({description:'Revisar el visor',subagentType:'Explore',prompt:'SECRETO'} as never)
  for await (const _ of $.turn.step({turnId:'t1',index:1,model:'claude-haiku-5-5',agentId:'a1',effort:'high',messageCount:6} as never)) void _
  await $.tool.call({tool:'Read',file_path:'principal.ts'})
  const ui=await $.ui.mount(pane)
  expect(await ui.find({key:'interactive-map'})).toBeDefined()
  await ui.press({key:'island'})
  expect(await ui.find({key:'island-detail'})).toBeDefined()
  await ui.press({key:'island'})
  expect(await ui.find({key:'island-detail'})).toBeUndefined()
  expect((await ui.find({key:'agents'}))?.props.label).toBe('Agentes · 1')
  await ui.press({key:'agents'})
  const first=async()=>{const btn=(await ui.findAll({type:'Button'})).find(x=>String(x.props.key).startsWith('event-'));await ui.press({key:String(btn?.props.key)})}
  await first()
  expect(await ui.find({type:'Text',text:/Modelo asignado: claude-haiku/})).toBeDefined()
  await ui.press({key:'actor'})
  expect(await ui.find({type:'Text',text:/principal.ts/})).toBeUndefined()
  expect(await ui.find({type:'Text',text:/paso 2 · Revisar el visor/})).toBeDefined()
  await ui.press({key:'model'})
  await first()
  for(const text of [/17 · Salida: 23/,/42 leídos/,/Solicitadas: Read/,/6 mensajes/,/Esfuerzo: high/]) expect(await ui.find({type:'Text',text})).toBeDefined()
  expect(await ui.find({type:'Text',text:/SECRETO/})).toBeUndefined()
  await ui.unmount()
})

test('cada evento de hook conserva su resultado sin mostrar contenido',async ($,on)=>{
  on('clock.now',()=>({value:123456}))
  on('classic.PreToolUse',()=>({deny:'SECRETO'}))
  on('classic.PostToolUse',()=>({additionalContext:['SECRETO']}))
  on('tool.call',()=>({result:{}}))
  await $.tool.call({tool:'Read',file_path:'prueba.ts'} as never)
  await $.classic.PostToolUse({tool_name:'Bash',tool_input:'SECRETO',tool_response:'SECRETO',tool_use_id:'b'} as never)
  const ui=await $.ui.mount(pane)
  await ui.press({key:'hooks'})
  expect(await ui.find({type:'Text',text:/PreToolUse · Read/})).toBeDefined()
  expect(await ui.find({type:'Text',text:/PostToolUse · Bash/})).toBeDefined()
  expect(await ui.find({type:'Text',text:/SECRETO/})).toBeUndefined()
  await ui.press({key:'issues'})
  expect(await ui.find({type:'Text',text:/Hooks  ·  Bloqueado/})).toBeDefined()
  await ui.unmount()
})

test('un paso sin respuesta no figura como éxito',async ($,on)=>{
  on('clock.now',()=>({value:123456}))
  on('turn.step',async function*(){return {turnId:'t',index:0,answer:'',toolUses:[],stopReason:null,usage:null} as never})
  for await(const _ of $.turn.step({turnId:'t',index:0,model:'modelo',messageCount:1} as never)) void _
  const ui=await $.ui.mount(pane)
  expect(await ui.find({type:'Text',text:/Modelo  ·  Sin respuesta confirmada/})).toBeDefined()
  expect((await ui.find({key:'model'}))?.props.label).toBe('Consultas · 0')
  await ui.press({key:'issues'})
  expect(await ui.find({type:'Text',text:/Sin incidencias recientes/})).toBeDefined()
  await ui.unmount()
})
