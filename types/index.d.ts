// When the verse changes while a turn runs: 0 once per turn, 'step' at each step
// (thinking, a tool call, answering), else every that many seconds.
export type Rotate = 0 | 'step' | 10 | 20 | 30
// The longest row of verse text, in characters; 0 means the terminal's width.
export type Width = 0 | 100 | 80 | 60

// What the person chose in the pop-up; kept in $.store between sessions.
export type Settings = {
  enabled: boolean
  books: string[]
  // A bible-api.com translation id, e.g. 'bsb'.
  translation: string
  rotate: Rotate
  width: Width
}

// A ticked book's download, in the chosen translation.
export type BookState = {
  // Chapters downloaded and needed; ready when equal.
  done: number
  total: number
  // Verses and passages of the book whose text is all there.
  entries: number
}

// What the pop-up draws; this session's state.
export type SpinnerView = {
  settings: Settings
  books: Record<string, BookState>
  // Verses ready to show, and how many of them this cycle has shown.
  ready: number
  seen: number
  cycle: number
  job: string | null
  error: string | null
}

declare module 'claude-code' {
  interface PluginState {
    'scriptures-spinner': { view: Shaped<SpinnerView> }
  }
}
