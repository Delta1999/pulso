import type { AgentInfo, EngineInterface } from 'claude-code'
import type { Board, Member } from '../types'
import { change, quietly } from './board'
import { clean } from './label'

export const phase = {
  pending:'Pendiente', running:'En curso', waiting:'Esperando', idle:'En pausa',
  completed:'Finalizado', failed:'Fallido', killed:'Interrumpido',
}
const finished = (state: Member['state']) => state === 'completed' || state === 'failed' || state === 'killed'

export function record($: EngineInterface, id: string, patch: Partial<Member>) {
  return quietly(async () => {
    const now = await $.clock.now()
    await change($, b => {
      const members = b.members ?? []
      const old = members.find(x => x.id === id)
      const next: Member = { id, name:'Subagente', type:'Agente', start:now, state:'running', ...old, ...patch }
      if (patch.state === 'running') {
        // Un agente reanudado empieza otra ejecución.
        if (old?.end !== undefined) next.start = now
        next.end = undefined
      } else if (patch.state && finished(patch.state)) {
        next.end = old?.end ?? now
      }
      const list = [...members.filter(x => x.id !== id), next]
      if (list.length > 48) {
        const oldest = list.findIndex(x => x.end !== undefined && x.id !== b.agentFilter)
        list.splice(Math.max(0, oldest), 1)
      }
      return { ...b, members: list }
    })
  })
}

export function roster(b: Board, observed: readonly AgentInfo[]) {
  const agents = new Map<string, Member>()
  for (const member of b.members ?? []) agents.set(member.id, member)
  for (const item of observed) {
    const saved = agents.get(item.id)
    agents.set(item.id, {
      id:item.id, name:clean(item.description || saved?.name || item.name || item.type, 65),
      type:clean(item.type, 42), parent:item.parentId ?? saved?.parent, start:item.startTime,
      state:item.status, model:item.model ? clean(item.model, 80) : saved?.model,
      end:finished(item.status) ? saved?.end : undefined,
    })
  }
  return [...agents.values()].sort((a, z) => Number(z.state === 'running') - Number(a.state === 'running') || z.start - a.start)
}
