import type { EngineInterface, Register } from 'claude-code'

import type { Entry } from '../types'
import { background, begin, change, charge, contextOf, finish, measuredWindow, kept, newId, quietly, settle } from './board'
import { stepCosts } from './cost'
import { TASK_TOOLS, keepNewest, stopOf, taskNotice, taskOf } from './feed'
import { classify, clean, shortModel } from './classify'
import { setupFrom } from './setup'
import { record } from './crew'
import { drawPane } from './pane'
const PANE = 'pulso'
/** How many subagents' names are kept for their rows. */
const CREW_NAMES = 32
/** How many refusals are remembered until their calls come by: a call that never comes would stay for the whole session. */
const REFUSALS_KEPT = 64

async function observe<T extends {block?: string; preventContinuation?: true; additionalContext?: readonly string[]}>(
  $: EngineInterface, name: string, run: () => Promise<T>, actor?: string,
): Promise<T> {
  const id = await begin($, {station:'hooks', kind:'hook', label:name, actor})
  try {
    const result = await run()
    const blocked = result.block !== undefined || result.preventContinuation
    const detail = blocked ? 'Continuación bloqueada' : result.additionalContext?.length ? 'Contexto añadido' : 'Sin bloqueo'
    await finish($, id, blocked ? 'block' : 'ok', undefined, { info: [detail] })
    return result
  } catch (error) {
    await finish($, id, 'err')
    throw error
  }
}

export const register: Register = (on) => {
  const setup = setupFrom({language:'es', memoryServers:['memory']})
  const { t } = setup

  // Calls a settings hook refused, so that the tool's own row reads as blocked and not as an error.
  // Loses nothing across a reload that matters: a reload never lands in the middle of a call.
  // The newest REFUSALS_KEPT of them: a refusal whose call never reaches `tool.call` is dropped in its turn.
  const refused = new Set<string>()

  let lastModel: string | undefined
  let compactionWindow: number | undefined
  let measuredFor: string | undefined
  const costs = stepCosts(false)
  const pane = { id: PANE, title: 'Pulso' }
  on('session.start', async ($, e, next) => {
    await quietly(() => $.command.register({ name: 'pulso', description: 'Abrir el centro de actividad' }))
    if ((await quietly(() => $.session.surfaces()))?.length) await quietly(() => $.ui.open(pane))
    return next(e)
  })
  on('session.attach', async ($, e, next) => {
    await quietly(() => $.ui.open(pane))
    return next(e)
  })
  on('command.run', { command: 'pulso' }, async $ => {
    const opened = await $.ui.open(pane)
    return { text: opened.isPlaced ? 'Pulso abierto.' : t.cannotOpen(String(opened.reason)) }
  })

  // What the last prompt that was not a task's notification would be read as, if it has the look of one: a task's id
  // and how it ended, and none of its text. A person's, a peer's, a trigger's. `turn.start` is not told where its
  // text comes from, and `prompt.submit` is.
  let pasted: ReturnType<typeof taskNotice>
  on('turn.start', async ($, e, next) => {
    // A message that only looks like a notification, pasted from a log, is a message.
    const read = e.agentId === undefined ? taskNotice(e.text) : undefined
    const notice = read !== undefined && read.id === pasted?.id && read.status === pasted.status ? undefined : read
    if (e.agentId === undefined) pasted = undefined
    if (notice !== undefined) {
      // A background task reporting back is no message of the person's.
      if (notice.status !== undefined) await settle($, notice.id, notice.status)
    } else if (e.agentId === undefined && e.text !== '') {
      // A new message clears what went wrong on the way to the last answer.
      await quietly(() => change($, b => ({ ...b, inTurn: true, goal: undefined, tasks: [], index: -1, step: undefined, faults: {} })))
      await begin($, { station: 'you', label: t.newMessage, from: 'inbound', status: 'ok' })
    }
    return next(e)
  })

  // Which subagent is which, by the few words it was started with: the same words its row on Agents already shows.
  // Kept for the labels of its model steps and nowhere else; the newest CREW_NAMES of them.
  const crew = new Map<string, string>()
  on('agent.spawn', async ($, e, next) => {
    const name = clean(e.description || e.subagentType, 65)
    const id = await begin($, { station:'agents', kind:'spawn', label:`Lanzamiento · ${name}`, info:[clean(e.subagentType)] })
    try {
      const started = await next(e)
      if (started.agentId) {
        await record($, started.agentId, {name, type:clean(e.subagentType,42), parent:e.parentAgentId, model:started.model ? clean(started.model,80) : undefined})
        crew.set(started.agentId, name)
        keepNewest(crew, CREW_NAMES)
      }
      const info = [clean(e.subagentType), started.model ? `Modelo asignado: ${clean(started.model,80)}` : 'Sin modelo confirmado']
      await finish($, id, started.deny !== undefined ? 'block' : 'ok', undefined, {info, actor:started.agentId})
      return started
    } catch (error) {
      await finish($, id, 'err')
      throw error
    }
  })

  on('agent.report', async ($, e, next) => {
    await record($, e.agentId, {type:clean(e.subagentType,42), parent:e.parentAgentId, state:e.status==='stopped' ? 'killed' : e.status})
    return next(e)
  })

  on('turn.step', async function* ($, e, next) {
    const isMain = e.agentId === undefined
    if (e.agentId) await record($, e.agentId, {state:'running', model:clean(e.model,80)})
    if (isMain && lastModel !== e.model) {
      const before = lastModel
      lastModel = e.model
      // Kept cleaned, as the board keeps it: it is read back and drawn as text.

      if (before !== undefined) {
        const now = await quietly(() => $.clock.now())
        await begin($, {
          station: 'model',
          label: `${shortModel(before)} → ${shortModel(e.model)}`,
          status: 'ok',
          mark: 'switch',
          uncounted: true,
          ...(now !== undefined ? { patch: { switchedAt: now } } : {}),
        })
      }
    }
    // The calls whose answers this step is sent with: those made since the last step. A call this step starts is the next one's.
    const answered = isMain ? costs.stepStarted() : []
    const info = [`Solicitud: ${clean(e.model,80)}`, `Paso ${e.index+1} · ${e.messageCount} mensajes`, ...(e.effort !== undefined ? [`Esfuerzo: ${e.effort}`] : [])]
    const id = await begin($, {
      station: 'model', kind:'request', info:[...info], actor:e.agentId,
      label: `${shortModel(e.model)} · ${t.step(e.index + 1)}${isMain ? '' : ` · ${crew.get(e.agentId ?? '') ?? t.subagent}`}`,
      from: isMain ? 'core' : 'agents',
      // The model's name is drawn as text too: cleaned like a label before it is kept.
      ...(isMain ? { patch: { model: clean(e.model, 60), step: e.index + 1 } } : { agentId: e.agentId }),
    })
    let outcome: 'err' | 'ok' | 'unknown' = 'unknown'
    try {
      const response = yield* next(e)
      outcome = response.stopReason === null && !response.usage ? 'unknown' : 'ok'
      const usage = response.usage
      if (usage) info.push(`Respuesta: ${clean(usage.model,80)}`, `Tokens sin caché: ${usage.input_tokens} · Salida: ${usage.output_tokens}`, `Caché: ${usage.cache_read_input_tokens} leídos · ${usage.cache_creation_input_tokens} escritos`)
      if (response.stopReason) info.push(`Fin: ${response.stopReason}`)
      if (response.toolUses?.length) info.push(`Solicitadas: ${clean(response.toolUses.map(x => x.name).join(', '),140)}`)
      if (response.serverToolUses?.length) info.push(`Servidor: ${clean(response.serverToolUses.map(x => x.name).join(', '),140)}`)
      return response
    } catch (error) {
      outcome = 'err'
      throw error
    } finally {
      if (outcome === 'unknown') info.push('Paso local, interrumpido o sin respuesta confirmada')
      if (isMain) {
        if (setup.contextWindow === 'compaction' && measuredFor !== e.model) {
          // A reading that failed is asked again at the next step; until it answers, the model's own window counts.
          const measured = await measuredWindow($)
          if (measured !== undefined) measuredFor = e.model
          compactionWindow = measured?.window
        }
        const context = await contextOf($, compactionWindow)
        await finish($, id, outcome, context.patch, {info})
        await charge($, costs.stepEnded(answered, context.tokens))
      } else {
        await finish($, id, outcome, undefined, {info})
      }
    }
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId !== undefined) {
      // A subagent's loop is over: it leaves the agents station, and a call of its that never reported back is settled.
      const agentId = e.agentId
      const state = e.isAborted ? 'killed' : e.reason==='error' || e.reason==='refusal' ? 'failed' : 'completed'
      await record($, agentId, {state, ...(e.usage?.model ? {model:clean(e.usage.model,80)} : {})})
      await quietly(async () => {
        const now = await $.clock.now()
        await change($, b => ({
          ...b,
          agents: (b.agents ?? []).filter(id => id !== agentId),
          entries: b.entries.map(x => (x.status === 'run' && (x.agentId === agentId || x.task === agentId) ? { ...x, status: state==='failed' ? 'err' as const : state==='killed' ? 'unknown' as const : 'ok' as const, endedAt: now } : x)),
        }))
      })
    } else {
      // What the last step's calls added would show only in the next turn's first reading, beside the next message: none.
      costs.turnEnded()
      await quietly(() => change($, b => ({ ...b, inTurn: false, goal: undefined })))
      await begin($, {
        station: 'you',
        label: e.isAborted ? t.turnAborted : e.reason==='error' ? 'Error del modelo' : e.reason==='refusal' ? 'Respuesta rechazada' : t.answerReady,
        status: e.isAborted || e.reason==='error' ? 'err' : e.reason==='refusal' ? 'block' : 'ok',
        ...(e.isAborted ? { mark: 'stop' as const } : e.reason==='error' || e.reason==='refusal' ? {} : { mark: 'done' as const }),
      })
      // An interrupted call never reports back; left alone its row would pulse for the rest of the session.
      // Nor is it known to have worked: only a turn that ended well closes what was left open as done.
      const left = e.isAborted || e.reason==='error' || e.reason==='refusal' ? 'unknown' as const : 'ok' as const
      await quietly(async () => {
        const now = await $.clock.now()
        await change($, b => ({
          ...b,
          entries: b.entries.map(x => (x.status === 'run' && x.from === 'core' && x.task === undefined ? { ...x, status: left, endedAt: now } : x)),
        }))
      })
    }
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    const id = await quietly(async () => {
      const seen = classify(e.tool, e as unknown as Record<string, unknown>, setup)
      const verb = new Map([['Read', 'Leer'], ['Edit', 'Editar'], ['Write', 'Escribir'], ['NotebookEdit', 'Editar'], ['Grep', 'Buscar texto'], ['Glob', 'Buscar archivos']]).get(e.tool)
      if (verb) seen.label = `${verb} · ${seen.label}`
      const info = [`Herramienta: ${clean(e.tool,100)}`]
      if (e.agentId) info.push(`Agente: ${crew.get(e.agentId) ?? t.subagent}`)
      return begin($, { ...seen, info, actor:e.agentId, ...(e.agentId === undefined ? { from: 'core' as const } : { from: 'agents' as const, agentId: e.agentId }) })
    })
    // A subagent's calls fill its own context, which the engine does not report: only the main loop's are counted.
    if (id !== undefined && e.agentId === undefined) costs.called(id)
    let ran: Awaited<ReturnType<typeof next>>
    try {
      ran = await next(e)
    } catch (failure) {
      await finish($, id, 'err')
      throw failure
    }
    // The answer is read apart from the call: whatever shape it came back in, a fault in reading it is the map's own
    // and never becomes the tool's.
    await quietly(async () => {
      const wasRefused = ran.deny !== undefined || (e.tool_use_id !== undefined && refused.delete(e.tool_use_id))
      const task = wasRefused || ran.isError === true || !TASK_TOOLS.has(e.tool) ? undefined : taskOf(ran.result)
      if (task !== undefined) {
        await background($, id, task)
        return
      }
      // A task stopped by hand sends no notification: the stop's own answer closes its row.
      const stopped = wasRefused || ran.isError === true || e.tool !== 'TaskStop' ? undefined : stopOf(ran.result)
      if (stopped !== undefined) await settle($, stopped, 'ok')
      await finish($, id, wasRefused ? 'block' : ran.isError === true ? 'err' : 'ok')
    })
    if (!ran.deny && !ran.isError && e.tool.endsWith('__ccd_turn__update_plan')) {
      await quietly(async () => {
        const input = e as unknown as { items?: { content: string; status: string }[]; advance?: boolean; start?: number }
        await change($, b => {
          const tasks = input.items?.map(x => clean(x.content, 90)).slice(0, 12) ?? b.tasks ?? []
          const index = input.items ? input.items.findIndex(x => x.status === 'in_progress') : input.start ? input.start - 1 : (b.index ?? -1) + (input.advance ? 1 : 0)
          return { ...b, tasks, index, goal: tasks[index] }
        })
      })
    }
    return ran
  })

  // On a Team or Enterprise login a guard of the organisation's runs ahead of every mod and sends these five
  // events on past it, with a notice in the transcript each time. With `guardedHooks` off the mod adds no hook
  // on them, so there is nothing to skip and nothing to say.
  if (setup.guardedHooks) {
    on('classic.PreToolUse', async ($, e, next) => {
      const id = await begin($, {station:'hooks', kind:'hook', label:`PreToolUse · ${e.tool}`})
      try {
        const result = await next(e)
        if (result.deny !== undefined && e.tool_use_id) {
          refused.add(e.tool_use_id)
          keepNewest(refused, REFUSALS_KEPT)
        }
        const outcome = result.deny !== undefined ? 'Denegado' : result.ask !== undefined ? 'Solicitó permiso' : result.allow !== undefined ? 'Permitido' : 'Sin bloqueo'
        await finish($, id, result.deny !== undefined ? 'block' : 'ok', undefined, {info:[outcome]})
        return result
      } catch (error) {
        await finish($, id, 'err')
        throw error
      }
    })
    on('classic.PostToolUse', ($, e, next) => observe($, `PostToolUse · ${e.tool_name}`, () => next(e), e.agent_id))
    on('classic.PostToolUseFailure', ($, e, next) => observe($, `PostToolUseFailure · ${e.tool_name}`, () => next(e), e.agent_id))
    on('classic.SubagentStart', ($, e, next) => observe($, `SubagentStart · ${e.agent_type}`, () => next(e), e.agent_id))
    on('classic.SubagentStop', ($, e, next) => observe($, `SubagentStop · ${e.agent_type}`, () => next(e), e.agent_id))
    on('classic.Stop', ($, e, next) => observe($, 'Stop', () => next(e)))
  }

  // A notification delivered into a running turn starts no turn of its own; this is where it is seen.
  on('prompt.submit', async ($, e, next) => {
    // A prompt that says nothing of where it comes from is not known to be a task's, and counts as a message.
    if (e.origin?.kind !== 'task-notification') pasted = taskNotice(e.text)
    await quietly(async () => {
      if (e.origin?.kind !== 'task-notification') return
      const notice = taskNotice(e.text)
      if (notice?.status !== undefined) await settle($, notice.id, notice.status)
    })
    return next(e)
  })

  if (setup.guardedHooks) {
    on('classic.UserPromptSubmit', ($, e, next) => observe($, 'UserPromptSubmit', () => next(e)))
    on('classic.SessionStart', ($, e, next) => observe($, 'SessionStart', () => next(e)))

    on('skill.prompt', async ($, e, next) => {
      const result = await next(e)
      // A skill the model called is already on the map as its tool call; this one catches a typed slash command.
      await quietly(async () => {
        const now = await $.clock.now()
        await change($, b => {
          const label = clean(e.skill)
          if (b.entries.some(x => x.station === 'skills' && x.status === 'run' && x.label === label)) return b
          const entry: Entry = { id: newId(now), station: 'skills', label, from: 'core', startedAt: now, endedAt: now, status: 'ok' }
          return { ...b, entries: kept([...b.entries, entry]), counts: { ...b.counts, skills: (b.counts.skills ?? 0) + 1 } }
        })
      })
      return result
    })

    on('session.compact', async ($, e, next) => {
      const id = await begin($, { station: 'model', label: t.compacting })
      // After a compaction the context starts again: no call before it gets a figure, and the next step only sets the mark.
      costs.compacted()
      try {
        return await next(e)
      } finally {
        // A compaction of the main conversation is measured again at the next step; a precompute installs nothing,
        // and a subagent's is not the main window.
        if (e.agentId === undefined && e.trigger !== 'precompute') measuredFor = undefined
        await finish($, id, 'ok', (await contextOf($, compactionWindow)).patch)
      }
    })
  }

  // Mientras algo corre, el reloj de la cabecera y de los agentes avanza una vez por segundo.
  let tick: ReturnType<EngineInterface['clock']['after']> | undefined
  on('ui.render', { component: 'Pane', requestId: PANE }, ($, e) => drawPane($, e, setup, () => {
    if (!tick) tick = $.clock.after(1000, () => {
      tick = undefined
      $.ui.invalidate('ui.render')
    })
  }))
}
