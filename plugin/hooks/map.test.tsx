import { stationRows, APP_COLORS } from './draw'
import { STATIONS } from './setup'
import { test, expect } from 'claude-code/testing'
for (const bodyColumns of [36,56,95]) {
  test(`plan y mapa sincronizados a ${bodyColumns} columnas`,async ($,on)=>{
    on('clock.now',()=>({value:123456}))
    on('tool.call',()=>({result:{}}))
    const ui=await $.ui.mount({plugin:'pulso',component:'Pane',requestId:'pulso',surface:'desktop',props:{title:'Pulso',isFocused:false,bodyColumns,placement:'dock',scroll:{offset:0,bodyRows:54},view:{}}})
    for (const key of ['plan-card','map-card','history-card']) expect((await ui.find({type:'Box',key}))?.props.backgroundColor).toBe('#15273f')
    await ui.press({key:'overview'})
    expect(await ui.find({type:'Text',text:/Sin plan publicado/})).toBeDefined()
    expect(await ui.find({key:'interactive-map'})).toBeDefined()
    expect(await ui.find({key:'map-station'})).toBeUndefined()
    for (const {id,icon} of STATIONS) {
      const button = await ui.find({type:'Button',key:`node-${id}`})
      const glyph = button?.children?.[0] as {type:string;props:{source:string}}
      expect(glyph.type).toBe('Svg')
      expect(glyph.props.source).toContain(`d="${icon}"`)
      expect(glyph.props.source).toContain(`fill="url(#ios-${id})"`)
      expect(glyph.props.source).toContain(`id="ios-${id}"`)
      expect(APP_COLORS[id]).toMatch(/^#[0-9a-f]{6}$/)
    }
    for (const id of ['you','model','memory','shell','web','browser','agents','skills','hooks','files']) {
      await ui.press({key:`node-${id}`})
      expect(await ui.find({key:'station-card'})).toBeDefined()
      expect(String((await ui.find({key:`node-${id}`}))?.props.label)).toContain('Cerrar actividad')
    }
    expect(await ui.find({type:'Text',text:/aún no ha registrado/})).toBeDefined()
    await $.tool.call({tool:'Read',file_path:'src/A&B.ts'})
    const map=async()=> (await ui.findAll({type:'Svg'})).find(x=>String(x.props.alt).startsWith('Mapa de actividad'))
    const fileButton = await ui.find({type:'Button',key:'node-files'})
    const fileIcon = fileButton?.children?.[0] as {props:{source:string}}
    expect(fileIcon.props.source).toContain('A&amp;B.ts')
    expect(String((await map())?.props.source)).toContain('A&amp;B.ts')
    // El icono se pinta en el mapa y en el botón: el botón va opaco y sin sombra para que no se sumen.
    expect(fileIcon.props.source).not.toContain('filter="url(#ios-lift)"')
    expect(fileIcon.props.source).not.toContain('opacity=".78"')
    const layers=(await ui.find({key:'interactive-map'}))?.children as {type:string;props:{key?:string;position?:string}}[]
    expect(layers[0]?.type).toBe('Svg')
    expect(layers[1]?.props.key).toBe('hit-layer')
    expect(layers[1]?.props.position).toBe('absolute')
    expect(await ui.find({type:'Text',text:/Leer · src\/A&B.ts/})).toBeDefined()
    await ui.press({key:'motion'})
    expect((await ui.find({key:'motion'}))?.props.label).toBe('Animar')
    await ui.press({key:'map-toggle'})
    expect(await map()).toBeUndefined()
    expect((await ui.find({key:'scope'}))?.props.value).toBe('files')
    await ui.press({key:'map-toggle'})
    await ui.press({key:'node-files'})
    expect(await ui.find({key:'station-card'})).toBeDefined()
    await ui.press({key:'node-files'})
    expect((await ui.find({key:'scope'}))?.props.value).toBe('all')
    await ui.press({key:'hooks'})
    expect(await ui.find({key:'station-card'})).toBeDefined()
    expect(await ui.find({key:'interactive-map'})).toBeDefined()
    await ui.unmount()
  })
}

test('los diez objetivos quedan dentro del mapa y no se solapan',()=>{
  for(let width=184;width<=408;width++) {
    const bands=stationRows(width,'you-top')
    const nodes=bands.flatMap(band=>band.nodes)
    expect(nodes.length).toBe(10)
    for(const band of bands){
      let left=0
      for(const node of band.nodes){
        expect(node.x>=left && node.x+node.side<=width && node.y>=band.top && node.y+node.side<=band.bottom).toBe(true)
        left=node.x+node.side
      }
    }
  }
})

test('la estación separa errores, bloqueos y duraciones y se abre desde cualquier vista',async ($,on)=>{
  let tick=1000
  on('clock.now',()=>({value:tick+=100}))
  on('tool.call',(_,e)=>e.tool==='Read'?{result:{},isError:true}:e.tool==='Edit'?{deny:'privado'}:{result:{}})
  const ui=await $.ui.mount({plugin:'pulso',component:'Pane',requestId:'pulso',surface:'desktop',props:{title:'Pulso',isFocused:false,bodyColumns:80,placement:'dock',scroll:{offset:0,bodyRows:54},view:{}}})
  await $.tool.call({tool:'Read',file_path:'error.ts'})
  await $.tool.call({tool:'Edit',file_path:'bloqueo.ts',old_string:'a',new_string:'b'})
  await $.tool.call({tool:'Write',file_path:'correcto.ts',content:'contenido privado'})
  await $.tool.call({tool:'Bash',command:'pwd',description:'Otra estación'})
  await ui.press({key:'areas'})
  await ui.press({key:'node-files'})
  expect(await ui.find({type:'Text',text:/Historial: 3 eventos · 1 error · 1 bloqueo/})).toBeDefined()
  expect(await ui.find({type:'Text',text:/Tiempo acumulado: .*Media: .*Máx.:/})).toBeDefined()
  expect(await ui.find({type:'Text',text:/Otra estación/})).toBeUndefined()
  expect(await ui.find({type:'Text',text:/correcto.ts/})).toBeDefined()
  await ui.press({key:'station-errors'})
  expect(await ui.find({type:'Text',text:/correcto.ts/})).toBeUndefined()
  expect(await ui.find({type:'Text',text:/error.ts/})).toBeDefined()
  expect(await ui.find({type:'Text',text:/bloqueo.ts/})).toBeDefined()
  await ui.press({key:'station-close'})
  expect(await ui.find({key:'history-card'})).toBeDefined()
  await ui.unmount()
})
