export type Frequency = 'session' | 'daily' | 'weekly' | 'manual'
export type Translation = 'web' | 'webbe'
// When the phrase changes while a turn runs: 0 once per turn, 'step' at each
// step (thinking, a tool call, answering), else every that many seconds.
export type Rotate = 0 | 'step' | 10 | 20 | 30

// What the person chose in the pop-up; kept in $.store between sessions.
export type Settings = {
  enabled: boolean
  books: string[]
  frequency: Frequency
  translation: Translation
  rotate: Rotate
}

// What the pop-up draws; this session's state.
export type SpinnerView = {
  settings: Settings
  // Phrases held per ticked book id, and when they were fetched (epoch ms).
  counts: Record<string, { n: number; at: number }>
  job: string | null
  error: string | null
  // When this session started (epoch ms): the "every session" refresh compares to it.
  startedAt: number
}

declare module 'claude-code' {
  interface PluginState {
    'scriptures-spinner': { view: Shaped<SpinnerView> }
  }
}
