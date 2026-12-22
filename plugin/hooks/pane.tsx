import type { EngineInterface, RenderInputOf, RenderSurface } from 'claude-code'
import type { Board, Entry, StationId } from '../types'
import { change, quietly, readBoard } from './board'
import { APP_COLORS, drawMap, MAP_ASPECT, stationRows } from './draw'
import { phase, roster } from './crew'
import { cut, formatMs, shortModel } from './label'
import { STATIONS } from './setup'
import type { Setup } from './setup'
import { chip, control, ISLAND_H, problem, statusOf, summary } from './display'
import { diagnose } from './diagnose'
import type { Finding } from './diagnose'

type Pane = { [P in RenderSurface]: RenderInputOf<'Pane', P> }[RenderSurface]
export async function drawPane($: EngineInterface, e: Pane, setup: Setup, refresh: () => void) {
  const b = await readBoard($)
  const { Box, Text, Button, Select } = $.ui.resolve(e)
  const update = (patch: Partial<Board>) => quietly(() => change($, prev => ({ ...prev, ...patch })))
  const desktop = e.surface === 'desktop'
  const columns = e.props.bodyColumns || 48
  const width = Math.min(524, Math.max(220, Math.floor((columns - 5) * 7.4)))
  const tileWidth = Math.floor((width - 16) / 3)
  const card = desktop ? { backgroundColor:'#15273f', borderColor:'#324965', borderStyle:'round', mono:false } : {borderStyle:'round',borderColor:'subtle'}
  const ink = desktop ? '#f3f7ff' : 'text'
  const muted = desktop ? '#b5c6e1' : 'subtle'
  const mapOpen = b.mapOpen ?? desktop
  const now = (await quietly(() => $.clock.now())) ?? 0
  const members = roster(b, (await quietly(() => $.agent.list())) ?? [])
  const runningAgents = members.filter(x => x.state === 'running')
  const selectedMember = members.find(x => x.id === b.agentFilter)
  const live = summary(b,setup,now,runningAgents,width)
  if (desktop && (live.active.length || runningAgents.length)) refresh()
  const wide = desktop && columns >= 84
  const heightRows = e.props.scroll?.bodyRows || 40
  const mapWidth = Math.min(width-36, wide ? Math.min(408,Math.floor(columns*3.65)) : 368, Math.max(212,Math.floor(heightRows*(wide?10:7.6))))
  const { stations } = setup.t
  const mode = b.mode ?? 'control'
  const findings = diagnose(b, members, now, ms => formatMs(ms, setup.t), stations)
  const detail = mapOpen && desktop && b.stationDetail === b.focus ? b.stationDetail : undefined
  const view = b.view ?? 'feed'
  const recent = [...b.entries].reverse()
  const issues = recent.filter(problem)
  const areas = STATIONS.map(({id}) => ({ id, count: b.counts[id] ?? 0, running: live.active.filter(x => x.station === id).length, last: recent.find(x => x.station === id) }))
    .sort((a, z) => z.running - a.running || z.count - a.count)
  const center = view === 'feed' && b.focus === 'agents' && !b.agentFilter
  const all = b.agentFilter ? recent.filter(x => x.actor === b.agentFilter) : recent
  const source = view === 'issues' ? all.filter(problem) : all.filter(x => (!b.runningOnly || x.status === 'run') && (b.focus !== undefined || x.kind !== 'hook'))
  const stationLog = detail ? recent.filter(x => x.station === detail) : []
  const stationErrors = stationLog.filter(problem)
  const errors = stationErrors.filter(x=>x.status==='err').length
  const blocks = stationErrors.length-errors
  const timed = stationLog.filter(x => x.endedAt !== undefined && x.endedAt > x.startedAt)
  const calls = stationLog.filter(x => x.kind==='request' || x.kind==='spawn' || x.info?.some(line=>line.startsWith('Herramienta:'))).length
  const elapsed = timed.reduce((n,x) => n + (x.endedAt! - x.startedAt),0)
  const areaEntries = detail ? b.stationIssues ? stationErrors : stationLog : source.filter(x => !b.focus || b.focus === x.station)
  const limit = b.limit ?? 8
  const compact = mapOpen && desktop
  const perPage = wide ? 4 : 3
  const pages = Math.max(1,Math.ceil(areaEntries.length/perPage))
  const page = Math.min(b.page ?? 0,pages-1)
  const visible = compact ? areaEntries.slice(page*perPage,(page+1)*perPage) : areaEntries.slice(0,limit)
  const total = Object.values(b.counts).reduce((n,v) => n + (v ?? 0), 0) - (b.counts.hooks ?? 0)
  const reset = { page:0, agentPage:0, stationDetail:undefined, stationIssues:false, focus:undefined, agentFilter:undefined, runningOnly:false, open:undefined, limit:8 }
  const selectStation = (id: StationId) => quietly(() => change($, prev => ({
    ...prev, ...reset, view:'feed',
    ...(prev.stationDetail === id && prev.focus === id ? {} : {focus:id,stationDetail:id}),
  })))
  const glyph = (id: StationId) => STATIONS.find(x => x.id === id)!.icon
  const controls = [
    ['feed','Actividad',total,'M-8 0h4l3-7 4 14 2-7h4'],
    ['areas','Áreas',areas.filter(x => x.count).length,'M-7-7h5v5h-5zM2-7h5v5H2zM-7 2h5v5h-5zM2 2h5v5H2z'],
    ['issues','Incidencias',issues.length,'M0-8L9 7H-9zM0-2v4M0 5v.1'],
    ['model','Consultas',b.requests ?? 0,glyph('model')],
    ['agents','Agentes',b.spawns ?? 0,glyph('agents')],
    ['hooks','Hooks',b.hooks ?? 0,glyph('hooks')],
  ] as const
  // Píldoras iguales en filas completas: tres si caben los nombres, dos en un panel normal y una en uno muy estrecho.
  const perRow = width >= 400 ? 3 : width >= 290 ? 2 : 1
  const pillWidth = Math.floor((width - 10*(perRow-1)) / perRow)
  const rows = Array.from({length:Math.ceil(controls.length/(compact ? perRow : 3))}, (_,i) => controls.slice(i*(compact ? perRow : 3), (i+1)*(compact ? perRow : 3)))
  const tint = { feed:APP_COLORS.files, areas:APP_COLORS.web, issues:'#ff453a', model:APP_COLORS.model, agents:APP_COLORS.agents, hooks:APP_COLORS.hooks }
  const tile = ([id,label,count,icon]: typeof controls[number]) => {
    const group = id === 'areas' || id === 'issues' || id === 'feed'
    const selected = group ? view === id && !b.focus && !b.agentFilter : view === 'feed' && b.focus === id
    const pick = () => update(group ? {...reset, view:id} : {...reset, view:'feed', focus:selected ? undefined : id, stationDetail:compact && !selected ? id : undefined})
    const name = `${label} · ${id==='agents' ? members.length : count}`
    const value = id==='agents' ? members.length : count
    const alert = id==='issues' && count>0
    if (e.surface !== 'desktop') return <Button key={id} label={name} variant={selected ? 'primary' : 'secondary'} onPress={pick}/>
    const { Svg } = $.ui.resolve(e)
    if (compact || columns < 43) {
      return <Button key={id} plain label={name} onPress={pick}><Svg width={pillWidth} height={34} source={chip(id,label,value,selected,icon,tint[id],pillWidth,alert)} alt={name}/></Button>
    }
    return <Button key={id} plain label={name} onPress={pick}><Svg width={tileWidth} height={Math.round(tileWidth*68/124)} source={control(id,label,value,selected,icon,tint[id],alert)} alt={name}/></Button>
  }
  const stamp = (x: Entry) => x.endedAt === undefined ? detail && now>x.startedAt ? formatMs(now-x.startedAt,setup.t) : 'En curso' : x.endedAt === x.startedAt ? statusOf(x) : formatMs(x.endedAt - x.startedAt, setup.t)
  const row = (x: Entry, always = false) => {
    const expanded = always || b.open === x.id
    const color = problem(x) ? (desktop ? '#ff938b' : 'error') : x.status === 'run' ? (desktop ? '#62e4be' : 'ide') : muted
    const mark = x.status === 'unknown' ? '–' : x.status === 'block' ? '⊘' : x.status === 'err' ? '×' : x.status === 'run' ? '●' : '✓'
    const owner = x.kind === 'hook' ? 'Evento de hook' : x.task ? 'Segundo plano' : x.from === 'agents' ? 'Subagente' : x.from === 'inbound' ? 'Entrada' : 'Sesión principal'
    return <Box key={x.id} flexDirection="column" paddingY="xs" paddingX="xs" backgroundColor={desktop && expanded ? '#0f2036' : undefined}>
      <Box flexDirection="row" alignItems="center" gap="sm">
        <Text color={color} weight="semibold">{mark}</Text>
        <Box flexGrow={1} flexShrink={1} minWidth={0} flexDirection="column">
          <Text size="body" color={ink} weight={x.status === 'run' ? 'semibold' : 'medium'} wrap={expanded ? 'wrap' : 'truncate-end'}>{x.label || stations[x.station]}</Text>
          <Text size="footnote" color={muted} wrap="truncate-end">{`${stations[x.station]}  ·  ${problem(x) || x.status === 'unknown' || (detail && x.status==='run') ? statusOf(x) : owner}`}</Text>
        </Box>
        <Text size="footnote" tabular color={color}>{stamp(x)}</Text>
        {always ? [] : [<Button key={`event-${x.id}`} variant="secondary" label={expanded ? 'Cerrar' : 'Ver'} onPress={() => update({ open: expanded ? undefined : x.id })}/>]}
      </Box>
      {expanded ? [<Box key="info" flexDirection="column" paddingX="md" paddingY="xs" rowGap="xs">
        <Text size="footnote" color={ink}>{`${owner} · ${statusOf(x)} · ${stations[x.station]}`}</Text>
        {always ? [<Text key="when" size="footnote" color={muted} tabular>{`Inicio: hace ${formatMs(Math.max(0,now-x.startedAt),setup.t)} · Duración: ${x.endedAt === undefined ? `${formatMs(Math.max(0,now-x.startedAt),setup.t)} en curso` : x.endedAt === x.startedAt ? 'instantánea' : formatMs(x.endedAt-x.startedAt,setup.t)}`}</Text>] : []}
        {x.info?.map((line,i) => <Text key={`meta-${i}`} size="footnote" color={ink} wrap="wrap">{line}</Text>) ?? []}
        {always ? [] : x.actor ? [<Button key="actor" variant="secondary" label="Seguir este agente" onPress={() => update({...reset, view:'feed', agentFilter:x.actor})}/>] : []}
        {always ? [] : [<Button key="related" variant="secondary" label={`Ver actividad de ${stations[x.station]}`} onPress={() => update({...reset, view:'feed', focus:x.station})}/>]}
      </Box>] : []}
    </Box>
  }
  const banner = () => {
    if (e.surface === 'terminal') return <Text weight="semibold">{live.alt}</Text>
    const { Svg } = $.ui.resolve(e)
    const capsule = <Svg width={width} height={ISLAND_H} source={live.svg} alt={live.alt}/>
    return desktop ? <Button key="island" plain label={`${live.alt} · ${b.islandOpen?'Plegar':'Ver detalles'}`} onPress={()=>update({islandOpen:!b.islandOpen})}>{capsule}</Button> : capsule
  }
  const area = areas.find(a => a.id === b.focus)
  const section = b.agentFilter ? 'Detalle del agente' : view === 'areas' ? 'Áreas de trabajo' : view === 'issues' ? 'Incidencias' : b.focus === 'model' ? 'Consultas al modelo' : b.focus ? stations[b.focus] : 'Actividad reciente'
  const map = () => {
    if (!mapOpen) return []
    const selected = b.agentFilter ? 'agents' : b.focus ?? (live.active.length ? live.current?.station : runningAgents.length ? 'agents' : undefined)
    const description = STATIONS.map(x => `${stations[x.id]}: ${b.counts[x.id] ?? 0}`).join(' · ')
    const diagram = () => {
      if (e.surface === 'terminal') return <Text wrap="wrap">{description}</Text>
      const { Svg } = $.ui.resolve(e)
      const size = mapWidth
      const {source,icons} = drawMap({...b,agents:runningAgents.map(x=>x.id),focus:selected}, now, {...setup, core:'PULSO',theme:'dark',motion:b.stillMap?'reduced':'full',colors:{ground:'#101e32',raised:'#192f4a',line:'#47617d',spoke:'#38526e',bone:'#f3f7ff',ash:'#c3d6ed',dim:'#9eb7d5',accent:'#529cff',hot:'#7bdeff',red:'#ff938b',mem:'#62e4be',memHot:'#a2ffe4',trail:'#b6c8ef'}}, true, desktop, size)
      const height = Math.round(size*MAP_ASPECT)
      const image = <Svg width={size} height={height} alt={`Mapa de actividad · ${description}`} source={source}/>
      if (!desktop) return image
      // Las cajas nativas miden en celdas; los SVG espaciadores mantienen las posiciones en píxeles.
      const blank = '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"><rect width="1" height="1" fill="none"/></svg>'
      const gap = (w:number,pixels:number) => <Svg width={w} height={pixels} alt=" " source={blank}/>
      // El mapa va en el flujo y los botones encima: una caja absoluta se pinta sobre las que la preceden.
      return <Box key="interactive-map" position="relative" flexDirection="column" gap={0} alignSelf="center">
        {image}
        <Box key="hit-layer" position="absolute" left={0} top={0} flexDirection="column" gap={0}>
        {stationRows(size,setup.layout).map(({top,bottom,nodes}) => {
          let left = 0
          return <Box key={`band-${top}`} position="relative" flexDirection="row" gap={0} alignItems="flex-start">
            {nodes.map(({id,x,y,side}) => {
              const space = x-left
              left = x+side
              const name = `${stations[id]} · ${b.counts[id] ?? 0} · ${detail===id?'Cerrar':'Abrir'} actividad`
              return <Box key={`slot-${id}`} flexDirection="row" gap={0} flexShrink={0}>
                {gap(space,bottom-top)}
                <Box flexDirection="column" gap={0} alignItems="flex-start">
                  {y>top ? [gap(1,y-top)] : []}
                  <Button key={`node-${id}`} plain label={name} onPress={()=>selectStation(id)}>
                    <Svg width={side} height={side} alt={name} source={icons.get(id)!}/>
                  </Button>
                </Box>
              </Box>
            })}
            {gap(size-left,1)}
          </Box>
        })}
        </Box>
      </Box>
    }
    return [<Box key="map-body" flexDirection="column" rowGap="sm">
      <Box flexDirection="column" alignItems="center">{diagram()}</Box>
      {desktop ? [] : [<Box key="fallback" flexDirection="row" flexWrap="wrap" alignItems="center" gap="xs">
        <Select key="map-station" label="Estación" value={b.focus ?? 'auto'} options={[{value:'auto',label:'Seguir actividad'},...STATIONS.map(({id})=>({value:id,label:`${stations[id]} · ${b.counts[id] ?? 0}`}))]} onSelect={v=>update({...reset,view:'feed',focus:STATIONS.find(a=>a.id===v)?.id})}/>
      </Box>]}
    </Box>]
  }
  const plan = <Box key="plan-card" {...card} flexDirection="column" rowGap="sm" paddingX="sm" paddingY="xs">
      <Box flexDirection="row" alignItems="center" gap="sm" flexWrap="wrap">
        <Box flexGrow={1} flexShrink={1} minWidth={0} flexDirection="column">
          <Text weight="semibold" size="body" color={ink}>Plan del turno</Text>
          <Text size="footnote" color={muted} wrap="truncate-end">{b.goal && b.index!==undefined ? `Tarea ${b.index+1} de ${b.tasks?.length} · ${b.goal}` : b.tasks?.length ? `${b.tasks.length} tareas registradas` : live.title}</Text>
        </Box>
        <Button key="overview" variant="secondary" label={b.expanded ? 'Plegar' : b.tasks?.length ? 'Ver plan' : 'Detalles'} onPress={() => update({expanded: !b.expanded})}/>
      </Box>
      {b.expanded ? [<Box key="full" flexDirection="column" rowGap="xs" paddingX="xs">
        {(b.tasks ?? []).map((task,i) => <Text key={`task-${i}`} weight={i===b.index && b.goal?'semibold':'regular'} color={i===b.index && b.goal ? ink : muted} wrap="wrap">{`${i===b.index && b.goal?'› ':''}${i+1}. ${task}`}</Text>)}
        {!b.tasks?.length ? [<Text key="no-plan" color={muted} size="footnote">Sin plan publicado para este turno.</Text>] : []}
        <Text color={ink} wrap="wrap">{live.current ? `${stations[live.current.station]} · ${live.current.label}` : live.detail}</Text>
        <Text size="footnote" color={muted}>{`${b.step ? 'Paso del modelo: '+b.step+' · ' : ''}El contexto mide la ventana utilizada, no el avance.`}</Text>
      </Box>] : []}
      {live.active.length > 1 ? [<Button key="parallel" variant="secondary" label={`Ver las ${live.active.length} operaciones en curso`} onPress={() => update({...reset, view:'feed',runningOnly:true,limit:40})}/>] : []}
    </Box>
  const chart = <Box key="map-card" {...card} flexShrink={0} flexDirection="column" rowGap="xs" paddingX="sm" paddingY="xs">
      <Box flexDirection="row" alignItems="center" gap="sm" flexWrap="wrap">
        <Box flexGrow={1} flexShrink={1} minWidth={0} flexDirection="column">
          <Text color={ink} weight="semibold" size="body">Mapa de actividad</Text>
          <Text color={muted} size="footnote" wrap="truncate-end">{detail ? `${stations[detail]} · Pulsa de nuevo para cerrar` : mapOpen && desktop ? 'Pulsa un icono para ver su actividad' : b.focus ? `Filtro · ${stations[b.focus]}` : live.current ? `${live.active.length ? 'En curso' : 'Última área'} · ${stations[live.current.station]}` : 'Esperando actividad'}</Text>
        </Box>
        {mapOpen && e.surface !== 'terminal' ? [<Button key="motion" variant="secondary" label={b.stillMap?'Animar':'Menos movimiento'} onPress={()=>update({stillMap:!b.stillMap})}/>] : []}
        <Button key="map-toggle" variant="secondary" label={mapOpen?'Plegar':'Ver mapa'} onPress={()=>update({mapOpen:!mapOpen,stationDetail:undefined,stationIssues:false})}/>
      </Box>
      {map()}
    </Box>
  const agentPages = Math.max(1,Math.ceil(members.length/3))
  const agentPage = Math.min(b.agentPage ?? 0,agentPages-1)
  const agentCard = (person: typeof members[number]) => {
    const entries = recent.filter(x => x.actor === person.id && x.kind !== 'spawn')
    const action = entries.find(x => x.status === 'run') ?? entries[0]
    const parent = members.find(x => x.id === person.parent)
    const end = person.end ?? (person.state === 'running' ? now : undefined)
    const duration = end === undefined || end <= person.start ? '' : ` · ${formatMs(end-person.start,setup.t)}`
    const tint = !desktop ? 'text' : person.state === 'running' ? '#62e4be' : person.state === 'failed' ? '#ff938b' : '#b5c6e1'
    const selected = b.agentFilter === person.id
    return <Box key={`member-${person.id}`} flexDirection="column" rowGap="xs" padding="xs" borderStyle="round" borderColor={desktop ? '#365270' : 'subtle'} backgroundColor={desktop ? '#0f2036' : undefined}>
      <Box flexDirection="row" flexWrap="wrap" alignItems="center" justifyContent="space-between" gap="xs">
        <Text size="footnote" color={tint} weight="semibold" tabular>{`${phase[person.state]}${duration}`}</Text>
        <Button key={`inspect-${person.id}`} variant="secondary" label={selected ? 'Volver a agentes' : 'Inspeccionar'} onPress={() => update({...reset, view:'feed', agentPage, ...(selected ? {focus:'agents', stationDetail:compact ? 'agents' : undefined} : {agentFilter:person.id})})}/>
      </Box>
      <Text color={ink} weight="semibold" wrap={selected ? 'wrap' : 'truncate-end'}>{person.name}</Text>
      <Text size="footnote" color={muted} wrap="wrap">{`${person.type} · ${person.model ? shortModel(person.model) : 'Modelo no informado'}`}</Text>
      {action ? [<Text key="action" color={ink} size="footnote" wrap="truncate-end">{`${action.status === 'run' ? 'Ahora' : 'Último'}: ${action.label}`}</Text>] : []}
      {selected ? [<Text key="parent" size="footnote" color={muted} wrap="wrap">{`Origen: ${parent?.name ?? (person.parent ? 'Otro agente' : 'Sesión principal')}`}</Text>,
        <Text key="totals" color={muted} size="footnote" wrap="wrap">{`Historial · ${entries.filter(x => x.kind === 'request' && x.status !== 'unknown').length} consultas · ${entries.filter(x => x.info?.[0]?.startsWith('Herramienta:')).length} herramientas · ${entries.filter(problem).length} incidencias`}</Text>] : []}
    </Box>
  }
  const agentCenter = () => <Box key="agent-center" flexDirection="column" rowGap="xs">
    <Box flexDirection="row" gap="xs" alignItems="center" justifyContent="space-between">
      <Text color={ink} size="heading" weight="semibold">Centro de agentes</Text>
      <Button key="station-close" variant="secondary" label="Cerrar" onPress={() => update({...reset, view:'feed'})}/>
    </Box>
    <Text size="footnote" color={muted}>{`${runningAgents.length} en curso · ${members.length} registrados · ${b.spawns ?? 0} lanzamientos`}</Text>
    {members.slice(agentPage*3, agentPage*3+3).map(agentCard)}
    {!members.length ? [<Text key="no-members" color={muted}>No hay agentes registrados todavía.</Text>] : []}
    {agentPages > 1 ? [<Box key="agent-pages" flexDirection="row" alignItems="center" gap="xs">
      {agentPage ? [<Button key="back-agents" label="Anterior" onPress={() => update({agentPage:agentPage-1})}/>] : []}
      <Text color={muted} tabular>{`${agentPage+1} / ${agentPages}`}</Text>
      {agentPage+1 < agentPages ? [<Button key="more-agents" label="Siguiente" onPress={() => update({agentPage:agentPage+1})}/>] : []}
    </Box>] : []}
  </Box>
  const history = <Box key={detail ? 'station-card' : 'history-card'} {...card} flexGrow={1} flexShrink={1} minWidth={0} flexDirection="column" rowGap="sm" paddingX="sm" paddingY="sm">
      {center ? agentCenter() : detail && area ? <Box key="station-summary" flexDirection="column" rowGap="xs">
        <Box flexDirection="row" alignItems="center" justifyContent="space-between" gap="xs">
          <Text color={ink} size="heading" weight="semibold">{stations[detail]}</Text>
          <Button key="station-close" variant="secondary" label="Cerrar" onPress={()=>update({...reset,view:'feed'})}/>
        </Box>
        <Text color={ink} size="body" tabular>{`${area.count} ${area.count===1?'evento':'eventos'} en la sesión · ${area.running} en curso`}</Text>
        <Text color={muted} size="footnote" wrap="wrap">{`Historial: ${stationLog.length} ${stationLog.length===1?'evento':'eventos'} · ${errors} ${errors===1?'error':'errores'} · ${blocks} ${blocks===1?'bloqueo':'bloqueos'}`}</Text>
        {calls ? [<Text key="calls" color={muted} size="footnote">{`${calls} ${calls===1?'llamada registrada':'llamadas registradas'}`}</Text>] : []}
        <Text color={muted} size="footnote" tabular wrap="wrap">{timed.length ? `Tiempo acumulado: ${formatMs(elapsed,setup.t)} · Media: ${formatMs(elapsed/timed.length,setup.t)} · Máx.: ${formatMs(Math.max(...timed.map(x=>x.endedAt!-x.startedAt)),setup.t)}` : 'Sin duraciones registradas'}</Text>
        {stationErrors.length || b.stationIssues ? [<Button key="station-errors" variant="secondary" label={b.stationIssues?'Ver toda la actividad':`Solo incidencias · ${stationErrors.length}`} onPress={()=>update({stationIssues:!b.stationIssues,page:0,limit:8,open:undefined})}/>] : []}
      </Box> : <Text color={ink} size="heading" weight="semibold">{section}</Text>}
    {selectedMember ? [agentCard(selectedMember)] : b.agentFilter ? [<Text key="follow" color={ink} weight="semibold">Actividad del agente</Text>] : []}
    {!detail && b.focus === 'hooks' ? [<Text key="hooks-note" size="footnote" color={muted}>Eventos de Claude Code. Una comprobación no implica que se ejecutara un script.</Text>] : []}
    {!detail && b.focus === 'model' ? [<Text key="model-note" size="footnote" color={muted}>El contador excluye pasos sin respuesta confirmada. Abre un paso para ver sus datos.</Text>] : []}
    {center && areaEntries.length ? [<Text key="agents-note" color={muted} size="footnote">Llamadas y lanzamientos recientes</Text>] : []}
    {view === 'areas' ? <Box flexDirection="column" rowGap="sm">
      <Text size="footnote" color={muted}>Operaciones por área en esta sesión</Text>
      {areas.filter(a => a.count || a.last).map(a => <Box key={a.id} flexDirection="row" gap="sm" alignItems="center">
        <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
          <Text color={ink} weight="semibold">{`${stations[a.id]}  ·  ${a.count}`}</Text>
          <Text size="footnote" color={muted} wrap="truncate-end">{a.running ? `${a.running} en curso` : a.last ? cut(a.last.label,60) : 'Sin actividad reciente'}</Text>
        </Box>
        <Button key={`area-${a.id}`} variant="secondary" label="Explorar" onPress={() => update({...reset,view:'feed',focus:a.id,stationDetail:compact?a.id:undefined})}/>
      </Box>)}
      {!recent.length ? [<Text key="waiting" color={muted}>Las áreas aparecerán al recibir la primera operación.</Text>] : []}
    </Box> : <Box flexDirection="column" rowGap="xs">
      {detail || center ? [] : [<Box key="filters" flexDirection="row" flexWrap="wrap" alignItems="center" gap="sm">
        <Select key="scope" label="Área" options={[{value:'all',label:'Todas'},...areas.filter(a => a.count || a.last || a.id === b.focus).map(a => ({value:a.id,label:stations[a.id]}))]} value={b.focus ?? 'all'} onSelect={v => update({focus:STATIONS.find(a => a.id === v)?.id,page:0,limit:8,open:undefined})}/>
        {view === 'feed' ? [<Select key="state" label="Estado" value={b.runningOnly ? 'run' : 'all'} options={[{value:'all',label:'Todos'},{value:'run',label:'En curso'}]} onSelect={v => update({runningOnly:v === 'run',page:0,limit:8,open:undefined})}/>] : []}
        {b.focus || b.runningOnly || b.agentFilter ? [<Button key="clear" variant="secondary" label="Limpiar filtros" onPress={() => update(reset)}/>] : []}
      </Box>]}
      <Text size="caption" color={muted}>{center ? 'Actividad de la estación' : detail ? b.stationIssues ? 'Errores y bloqueos' : 'Actividad · Más reciente primero' : view === 'issues' ? 'Errores y bloqueos recientes' : b.runningOnly ? 'Operaciones en curso' : `Últimas operaciones · ${areaEntries.length} en el historial${b.focus || !b.hooks ? '' : ' · hooks aparte'}`}</Text>
      {visible.map(x => row(x))}
      {!areaEntries.length && !center ? [<Text key="empty" color={muted}>{b.agentFilter && !detail ? 'Este agente no tiene eventos en el historial.' : detail ? b.stationIssues ? 'Sin incidencias recientes.' : area?.count ? 'No quedan eventos de esta estación en el historial.' : 'Esta estación aún no ha registrado actividad.' : b.focus ? 'No hay coincidencias en esta área.' : view === 'issues' ? 'Sin incidencias recientes.' : b.runningOnly ? 'No hay operaciones en curso.' : 'Esperando la primera operación.'}</Text>] : []}
      {compact && pages>1 ? [<Box key="pages" flexDirection="row" flexWrap="wrap" alignItems="center" gap="xs">
        {page>0 ? [<Button key="previous" label="Anterior" onPress={()=>update({page:page-1,open:undefined})}/>] : []}
        <Text color={muted} tabular>{`${page+1} / ${pages}`}</Text>
        {page+1<pages ? [<Button key="next" label="Siguiente" onPress={()=>update({page:page+1,open:undefined})}/>] : []}
      </Box>] : !compact && areaEntries.length > limit ? [<Button key="more" variant="secondary" label={`Mostrar ${Math.min(8,areaEntries.length-limit)} más`} onPress={() => update({limit:limit+8})}/>] : []}
    </Box>}
    </Box>
  const levelColor = (f: Finding) => desktop ? (f.level === 'crit' ? '#ff938b' : '#ffd28b') : f.level === 'crit' ? 'error' : 'warning'
  const levelMark = (f: Finding) => f.level === 'crit' ? '●' : '▲'
  const openFinding = (f: Finding) => mode === 'inspector'
    ? update({...reset, mode:'inspector', ...(f.agent ? {agentFilter:f.agent} : {focus:f.station})})
    : update({...reset, mode:'control', view:'feed', mapOpen:true, ...(f.agent ? {agentFilter:f.agent} : {focus:f.station, stationDetail:f.station})})
  const diagnosis = (max: number) => <Box key="diagnosis-card" {...card} flexDirection="column" rowGap="xs" paddingX="sm" paddingY="xs">
    <Box flexDirection="row" alignItems="center" gap="sm" flexWrap="wrap">
      <Box flexGrow={1} flexShrink={1} minWidth={0} flexDirection="column">
        <Text color={ink} weight="semibold" size="body">Diagnóstico de rendimiento</Text>
        <Text color={muted} size="footnote" wrap="wrap">{findings.length ? `${findings.filter(f=>f.level==='crit').length} críticos · ${findings.filter(f=>f.level==='warn').length} avisos · últimos ${b.entries.length} eventos` : `Sin problemas en los últimos ${b.entries.length} eventos`}</Text>
      </Box>
      {mode === 'control' && findings.length > max ? [<Button key="diagnosis-all" variant="secondary" label={`Ver los ${findings.length}`} onPress={() => update({...reset, mode:'inspector'})}/>] : []}
    </Box>
    {findings.slice(0, max).map(f => <Box key={`finding-${f.id}`} flexDirection="row" alignItems="center" gap="sm">
      <Text color={levelColor(f)} weight="semibold">{levelMark(f)}</Text>
      <Box flexGrow={1} flexShrink={1} minWidth={0} flexDirection="column">
        <Text color={ink} weight="semibold" wrap="truncate-end">{f.title}</Text>
        <Text color={muted} size="footnote" wrap="wrap">{f.detail}</Text>
      </Box>
      {f.station || f.agent ? [<Button key={`diag-${f.id}`} variant="secondary" label="Ver" onPress={() => openFinding(f)}/>] : []}
    </Box>)}
  </Box>
  const modes = [['compact','Compacto'],['control','Control'],['inspector','Inspector']] as const
  const modeBar = <Box key="modes" flexDirection="row" gap="xs" justifyContent="center" flexWrap="wrap">
    {modes.map(([id,label]) => <Button key={`mode-${id}`} label={label} variant={mode === id ? 'primary' : 'secondary'} onPress={() => update({...reset, view:'feed', mode:id})}/>)}
  </Box>
  const header = <Box key="header" flexDirection="column" alignItems="center" gap="xs">
        {banner()}
        {desktop && b.islandOpen ? [<Box key="island-detail" {...card} flexDirection="column" paddingX="sm" paddingY="xs" rowGap="xs" width="100%">
          <Text weight="semibold" color={ink} wrap="wrap">{live.subject}</Text>
          <Text color={muted} wrap="wrap">{live.detail}</Text>
          <Text color={muted} size="footnote" wrap="wrap">{`${b.model ?? 'Modelo no informado'} · ${live.active.length} en curso · Contexto: ${b.context === undefined ? '—' : Math.round(b.context)+' %'}`}</Text>
          {live.current ? [<Button key="island-focus" label={`Abrir ${stations[live.current.station]}`} onPress={()=>update({...reset, mapOpen:true, islandOpen:false, view:'feed', focus:live.current?.station, stationDetail:live.current?.station})}/>] : []}
        </Box>] : []}
        {modeBar}
      </Box>
  const frame = (...children: JSX.Element[]) => <Box flexDirection="column" alignItems="center">
    <Box key="pulso" flexDirection="column" width={desktop && columns>128 ? 124 : '100%'} rowGap="sm" paddingX="xs">{header}{children}</Box>
  </Box>
  if (mode === 'compact') {
    const top = findings[0]
    const agentsText = `${runningAgents.length} ${runningAgents.length === 1 ? 'agente' : 'agentes'}`
    return frame(<Box key="compact-card" {...card} flexDirection="column" rowGap="xs" paddingX="sm" paddingY="xs">
      <Text color={ink} weight="semibold" wrap="truncate-end">{b.goal && b.index !== undefined ? `Tarea ${b.index+1} de ${b.tasks?.length} · ${b.goal}` : live.detail}</Text>
      <Text color={muted} size="footnote" tabular wrap="wrap">{`${live.active.length} en curso · ${agentsText} · ${issues.length} incidencias · Contexto: ${b.context === undefined ? '—' : Math.round(b.context)+' %'}`}</Text>
      {live.active.slice(0,3).map(x => <Text key={`now-${x.id}`} color={ink} size="footnote" tabular wrap="truncate-end">{`● ${stations[x.station]} · ${x.label} · ${formatMs(Math.max(0,now-x.startedAt),setup.t)}`}</Text>)}
      {top ? <Box key="compact-diagnosis" flexDirection="row" alignItems="center" gap="sm">
        <Text color={levelColor(top)} weight="semibold">{levelMark(top)}</Text>
        <Box flexGrow={1} flexShrink={1} minWidth={0} flexDirection="column">
          <Text color={ink} weight="semibold" wrap="truncate-end">{top.title}</Text>
          <Text color={muted} size="footnote" wrap="truncate-end">{findings.length > 1 ? `${top.detail} · y ${findings.length-1} más` : top.detail}</Text>
        </Box>
        <Button key="compact-inspect" variant="secondary" label="Diagnóstico" onPress={() => update({...reset, mode:'inspector'})}/>
      </Box> : <Text key="compact-ok" color={muted} size="footnote">Rendimiento sin problemas detectados</Text>}
    </Box>)
  }
  if (mode === 'inspector') {
    const stats = STATIONS.map(({id}) => {
      const xs = b.entries.filter(x => x.station === id)
      const spans = xs.filter(x => x.endedAt !== undefined && x.endedAt > x.startedAt).map(x => x.endedAt! - x.startedAt)
      return {id, n:xs.length, err:xs.filter(x => x.status === 'err' && problem(x)).length, block:xs.filter(x => x.status === 'block').length, mean:spans.length ? spans.reduce((t,v) => t+v,0)/spans.length : undefined, max:spans.length ? Math.max(...spans) : undefined}
    }).filter(x => x.n).sort((a,z) => (z.max ?? 0) - (a.max ?? 0))
    const log = (b.stationIssues ? all.filter(problem) : all).filter(x => !b.focus || x.station === b.focus)
    return frame(diagnosis(findings.length), <Box key="station-table" {...card} flexDirection="column" rowGap="xs" paddingX="sm" paddingY="xs">
      <Text color={ink} weight="semibold" size="body">Tiempos por estación</Text>
      <Text color={muted} size="footnote" wrap="wrap">{`${b.model ? shortModel(b.model) : 'Modelo no informado'} · ${b.step ? `paso ${b.step} · ` : ''}${b.requests ?? 0} consultas · ${b.spawns ?? 0} lanzamientos · ${b.hooks ?? 0} hooks`}</Text>
      {stats.map(x => <Box key={`stat-${x.id}`} flexDirection="row" alignItems="center" gap="sm">
        <Box flexGrow={1} flexShrink={1} minWidth={0} flexDirection="column">
          <Text color={ink} weight="semibold">{`${stations[x.id]} · ${x.n}`}</Text>
          <Text color={muted} size="footnote" tabular wrap="wrap">{`${x.mean === undefined ? 'Sin duraciones' : `Media ${formatMs(x.mean,setup.t)} · Máx. ${formatMs(x.max!,setup.t)}`} · ${x.err} ${x.err === 1 ? 'error' : 'errores'} · ${x.block} ${x.block === 1 ? 'bloqueo' : 'bloqueos'}`}</Text>
        </Box>
        <Button key={`stat-filter-${x.id}`} variant={b.focus === x.id ? 'primary' : 'secondary'} label={b.focus === x.id ? 'Quitar filtro' : 'Filtrar'} onPress={() => update({focus:b.focus === x.id ? undefined : x.id, limit:8})}/>
      </Box>)}
      {!stats.length ? [<Text key="no-stats" color={muted}>Esperando la primera operación.</Text>] : []}
    </Box>, <Box key="inspector-log" {...card} flexDirection="column" rowGap="xs" paddingX="sm" paddingY="xs">
      <Box flexDirection="row" alignItems="center" gap="sm" flexWrap="wrap">
        <Text color={ink} weight="semibold" size="body">{selectedMember ? `Llamadas · ${selectedMember.name}` : b.focus ? `Llamadas · ${stations[b.focus]}` : 'Todas las llamadas'}</Text>
        <Button key="inspect-issues" variant={b.stationIssues ? 'primary' : 'secondary'} label={b.stationIssues ? 'Ver todo' : 'Solo incidencias'} onPress={() => update({stationIssues:!b.stationIssues, limit:8})}/>
        {b.focus || b.agentFilter || b.stationIssues ? [<Button key="clear" variant="secondary" label="Limpiar filtros" onPress={() => update(reset)}/>] : []}
      </Box>
      <Text color={muted} size="caption">{`${log.length} en el historial · Más reciente primero`}</Text>
      {log.slice(0,limit).map(x => row(x,true))}
      {!log.length ? [<Text key="empty" color={muted}>No hay llamadas con este filtro.</Text>] : []}
      {log.length > limit ? [<Button key="more" variant="secondary" label={`Mostrar ${Math.min(8,log.length-limit)} más`} onPress={() => update({limit:limit+8})}/>] : []}
    </Box>)
  }
  return frame(
    <Box key="nav-tiles" flexDirection="column" alignItems="center" gap="xs">
      {rows.map((group,i) => <Box key={`group-${i}`} flexDirection="row" flexWrap="wrap" gap="xs" justifyContent="center">{group.map(tile)}</Box>)}
    </Box>,
    <Box key="workspace" flexDirection={wide && mapOpen ? 'row' : 'column'} alignItems={wide && mapOpen ? 'flex-start' : 'stretch'} gap="sm">
      {chart}
      {history}
    </Box>,
    ...(findings.length ? [diagnosis(3)] : []),
    plan,
  )
}
