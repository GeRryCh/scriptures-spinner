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

// One build of the mod: its manifest version and a short SHA-256 of its hooks code, so two
// copies with the same version but different code tell apart.
export type Build = { version: string; code: string }

// Where each build of the mod is, for the version rows of the pop-up.
export type Release = {
  // The build this session runs, read from the mod's folder when the module loaded.
  running: Build | null
  // The build in the mod's folder now.
  folder: Build | null
  // The build on GitHub (main); null until checked or when GitHub did not answer.
  github: Build | null
  // The mod's folder, absolute.
  root: string
  // When GitHub was last checked (ms since the epoch); 0 never.
  checkedAt: number
}

declare module 'claude-code' {
  interface PluginState {
    'scriptures-spinner': { view: Shaped<SpinnerView>; release: Shaped<Release> }
  }
}
