export type StationId =
  | 'you' | 'model' | 'memory' | 'files' | 'shell'
  | 'web' | 'browser' | 'agents' | 'skills' | 'hooks'

export type Status = 'run' | 'ok' | 'err' | 'block' | 'unknown'

/** One action on the map. Labels carry names and record numbers, never the text of a memory. */
export type Entry = {
  id: string
  station: StationId
  label: string
  /** Where the pulse starts: the core, the agents station, or the station itself (a signal coming in). */
  from: 'core' | 'agents' | 'inbound'
  startedAt: number
  endedAt?: number
  status: Status
  /** The subagent whose loop made the call; absent for the main loop. */
  agentId?: string
  /** The background task the call started; the row stays open until that task reports back. */
  task?: string
  /** A moment the map marks: the model changed, the answer is ready, or the person stopped the turn. */
  mark?: 'switch' | 'done' | 'stop'
  /** With `contextCost`: about how many tokens the context grew by with this call's answer. A number, never content. */
  tokens?: number
  /** The growth was one step's, shared evenly with the other calls of that step: shown with `~`. */
  shared?: boolean
  info?: string[]
  kind?: 'request' | 'spawn' | 'hook'
  actor?: string
}

export type Member = {
  id: string
  name: string
  type: string
  parent?: string
  model?: string
  start: number
  end?: number
  state: 'pending' | 'running' | 'waiting' | 'idle' | 'completed' | 'failed' | 'killed'
}

export type Board = {
  members?: Member[]
  entries: Entry[]
  counts: Partial<Record<StationId, number>>
  model?: string
  step?: number
  /** How many of the memory station's count a hook brought unasked. */
  pushed?: number
  /** Errors and refusals per station since the person's last message. */
  faults?: Partial<Record<StationId, number>>
  /** Subagents whose loops are still going. */
  agents?: string[]
  /** How full the context window is, 0 to 100. */
  context?: number
  /** With `contextCost`: about how many tokens each station's calls added to the context this session. */
  spent?: Partial<Record<StationId, number>>
  /** When the model last changed. */
  switchedAt?: number
  /** The row of the feed the person opened to read whole: its entry's id. */
  open?: string
  view?: 'feed' | 'areas' | 'issues'
  focus?: StationId
  runningOnly?: boolean
  agentFilter?: string
  requests?: number
  spawns?: number
  hooks?: number
  limit?: number
  inTurn?: boolean
  expanded?: boolean
  mapOpen?: boolean
  stationDetail?: StationId
  stationIssues?: boolean
  page?: number
  agentPage?: number
  islandOpen?: boolean
  mode?: 'compact' | 'control' | 'inspector'
  stillMap?: boolean
  goal?: string
  tasks?: string[]
  index?: number
}

declare module 'claude-code' {
  interface PluginState {
    'pulso': { board: Shaped<Board> }
  }
}
