import { expect, test } from 'claude-code/testing'

import type { Settings } from '../types'
import { entries, firstClause, isStale, locate, parseRefs } from './register'

const NAME = 'scriptures-spinner'

const PANE = {
  plugin: NAME,
  component: 'Pane',
  requestId: NAME,
  props: {
    title: 'Scripture spinner',
    isFocused: true,
    bodyColumns: 90,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

type Mode = 'requesting' | 'responding' | 'thinking' | 'tool-input' | 'tool-use'
const SPINNER = (word: string, mode: Mode = 'responding') => ({
  plugin: NAME,
  component: 'Spinner',
  surface: 'terminal',
  props: { word, message: null, suffix: '…', mode },
}) as const

const ok = (value: unknown) => ({ value })

// In-memory engine: $.state, $.store, the clock, the pane, the model and the API.
function engine(on: any, store: Map<string, unknown>, calls: { urls: string[]; prompts: string[] }) {
  let version = 0
  let state: unknown
  on('state.get', () => ok({ value: state, version }))
  on('state.set', (_: unknown, e: { value: unknown; ifVersion?: number }) => {
    if (e.ifVersion !== undefined && e.ifVersion !== version) return ok({ isSet: false, version })
    state = e.value
    version += 1
    return ok({ isSet: true, version })
  })
  on('store.get', (_: unknown, e: { key: string }) => ok(store.get(e.key)))
  on('store.set', (_: unknown, e: { key: string; value: unknown }) => {
    store.set(e.key, JSON.parse(JSON.stringify(e.value)))
    return ok(undefined)
  })
  on('store.delete', (_: unknown, e: { key: string }) => {
    store.delete(e.key)
    return ok(undefined)
  })
  on('clock.sleep', () => ok(undefined))
  on('clock.after', () => ok(undefined))
  on('ui.open', () => ok({ isPlaced: true }))
  on('ui.toast', () => ok(undefined))
  on('model.complete', (_: unknown, e: { prompt: string }) => {
    calls.prompts.push(e.prompt)
    const text = e.prompt.includes('numbered verse')
      ? JSON.stringify(['Yahweh is my shepherd', 'not in the verse at all'])
      : JSON.stringify(['23:1', '46:10'])
    return ok({ isAnswered: true, text, usage: {} })
  })
  on('http.fetch', (_: unknown, e: { url: string }) => {
    calls.urls.push(e.url)
    const verses = e.url.includes('23')
      ? [{ chapter: 23, verse: 1, text: 'Yahweh is my shepherd:\nI shall lack nothing.' }]
      : [{ chapter: 46, verse: 10, text: '“Be still, and know that I am God. I will be exalted among the nations.' }]
    return ok({ status: 200, ok: true, headers: {}, text: JSON.stringify({ verses }) })
  })
}

test('helpers: references, phrase lookup, fallback clause, staleness', () => {
  expect(parseRefs('["23:1", "23:1", "46:10", "x"]')).toEqual([
    { chapter: 23, verse: 1 },
    { chapter: 46, verse: 10 },
  ])
  expect(locate("I shall lack nothing.", 'Yahweh is my shepherd: I shall lack nothing.')).toBe('I shall lack nothing')
  expect(locate("doesn't", 'He who doesn’t love')).toBe('doesn’t')
  expect(locate('not there', 'Yahweh is my shepherd')).toBeUndefined()
  expect(firstClause('“Be still, and know that I am God. I will be exalted among the nations.')).toBe(
    'Be still, and know that I am God',
  )
  const psalms = { id: 'PSA', name: 'Psalms', abbr: 'Ps' }
  expect(entries(psalms, [{ chapter: 23, verse: 1, text: 'Yahweh is my shepherd: I shall lack nothing.' }], ['Yahweh is my shepherd'])).toEqual([
    'Yahweh is my shepherd (Ps 23:1)',
  ])

  const s: Settings = { enabled: true, books: ['PSA'], frequency: 'daily', translation: 'web', rotate: 20 }
  const now = new Date(2026, 10, 30, 12).getTime()
  const fresh = { at: now - 3_600_000, translation: 'web' as const, phrases: ['x'] }
  expect(isStale(undefined, s, 0, now)).toBe(true)
  expect(isStale(fresh, s, 0, now)).toBe(false)
  expect(isStale({ ...fresh, translation: 'webbe' }, s, 0, now)).toBe(true)
  expect(isStale({ ...fresh, at: now - 86_400_000 }, s, 0, now)).toBe(true)
  expect(isStale({ ...fresh, at: now - 86_400_000 }, { ...s, frequency: 'weekly' }, 0, now)).toBe(false)
  expect(isStale({ ...fresh, at: 0 }, { ...s, frequency: 'manual' }, 0, now)).toBe(false)
  expect(isStale(fresh, { ...s, frequency: 'session' }, now, now)).toBe(true)
})

test('Refresh now: Sonnet picks, bible-api text, checked phrases land in the store', async ($, on) => {
  const store = new Map<string, unknown>()
  const calls = { urls: [] as string[], prompts: [] as string[] }
  store.set('settings', { enabled: true, books: ['PSA'], frequency: 'manual', translation: 'web', rotate: 0 })
  engine(on, store, calls)

  await $.command.run({ command: NAME, args: '' } as any)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'refresh' })
  await ui.unmount()

  expect(calls.urls).toEqual([
    'https://bible-api.com/PSA%2023%3A1?translation=web',
    'https://bible-api.com/PSA%2046%3A10?translation=web',
  ])
  expect(calls.prompts[0]).toContain('Book: Psalms.')
  const cached = store.get('cache:PSA') as { translation: string; phrases: string[] }
  expect(cached.translation).toBe('web')
  // The second pick is not in its verse: the first clause stands in.
  expect(cached.phrases).toEqual(['Yahweh is my shepherd (Ps 23:1)', 'Be still, and know that I am God (Ps 46:10)'])
  expect(store.has('lock')).toBe(false)
})

test('the spinner shows a cached phrase; off or empty leaves the engine word', async ($, on) => {
  const store = new Map<string, unknown>()
  const calls = { urls: [] as string[], prompts: [] as string[] }
  store.set('settings', { enabled: true, books: ['PSA'], frequency: 'manual', translation: 'web', rotate: 0 })
  store.set('cache:PSA', { at: Date.now(), translation: 'web', phrases: ['Yahweh is my shepherd (Ps 23:1)'] })
  engine(on, store, calls)
  const words: string[] = []
  on('ui.render', { component: 'Spinner' }, ($: any, e: any) => {
    words.push(e.props.word)
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.word}</Text>
  })

  await $.command.run({ command: NAME, args: '' } as any)
  const spinner = await $.ui.mount(SPINNER('Baking'))
  await spinner.unmount()
  expect(words.at(-1)).toBe('Yahweh is my shepherd (Ps 23:1)')
  // Manual refresh with a fresh cache: no model call, no fetch.
  expect(calls.prompts).toEqual([])

  // Another session fetched new phrases: the next turn picks them up from the store.
  store.set('cache:PSA', { at: Date.now(), translation: 'web', phrases: ['Be still (Ps 46:10)'] })
  const second = await $.ui.mount(SPINNER('Brewing'))
  await second.unmount()
  const third = await $.ui.mount(SPINNER('Churning'))
  await third.unmount()
  expect(words.at(-1)).toBe('Be still (Ps 46:10)')

  // Another session turned it off: the next turns show the engine's word.
  store.set('settings', { enabled: false, books: ['PSA'], frequency: 'manual', translation: 'web', rotate: 0 })
  const fourth = await $.ui.mount(SPINNER('Dancing'))
  await fourth.unmount()
  const off = await $.ui.mount(SPINNER('Evolving'))
  await off.unmount()
  expect(words.at(-1)).toBe('Evolving')
})

test('on each step: the phrase changes when the step changes, not on a plain redraw', async ($, on) => {
  const store = new Map<string, unknown>()
  const calls = { urls: [] as string[], prompts: [] as string[] }
  const phrases = Array.from({ length: 50 }, (_, i) => `phrase ${i} (Ps 1:${i + 1})`)
  store.set('settings', { enabled: true, books: ['PSA'], frequency: 'manual', translation: 'web', rotate: 'step' })
  store.set('cache:PSA', { at: Date.now(), translation: 'web', phrases })
  engine(on, store, calls)
  const words: string[] = []
  on('ui.render', { component: 'Spinner' }, ($: any, e: any) => {
    words.push(e.props.word)
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.word}</Text>
  })

  await $.command.run({ command: NAME, args: '' } as any)
  const ui = await $.ui.mount(SPINNER('Baking', 'thinking'))
  await ui.redraw({ word: 'Baking', message: null, suffix: '…', mode: 'thinking' } as any)
  const thinking = words.slice(-2)
  expect(thinking[0]).toBe(thinking[1])
  // Typing a tool's input and running it are one step.
  await ui.redraw({ word: 'Baking', message: null, suffix: '…', mode: 'tool-input' } as any)
  const tool = words.at(-1)
  await ui.redraw({ word: 'Baking', message: null, suffix: '…', mode: 'tool-use' } as any)
  expect(words.at(-1)).toBe(tool)
  // Several step changes: the phrase does change (all equal by chance: 1 in 125,000).
  const perStep = [thinking[0], tool]
  for (const mode of ['responding', 'thinking', 'requesting'] as const) {
    await ui.redraw({ word: 'Baking', message: null, suffix: '…', mode } as any)
    perStep.push(words.at(-1))
  }
  expect(new Set(perStep).size).toBeGreaterThan(1)
  await ui.unmount()
  expect(words.every(w => phrases.includes(w))).toBe(true)
})

test('a second session waits while another holds the fetch lock', async ($, on) => {
  const store = new Map<string, unknown>()
  const calls = { urls: [] as string[], prompts: [] as string[] }
  store.set('settings', { enabled: true, books: ['PSA'], frequency: 'manual', translation: 'web', rotate: 0 })
  store.set('lock', Date.now())
  engine(on, store, calls)

  await $.command.run({ command: NAME, args: '' } as any)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'refresh' })
  await ui.unmount()
  expect(calls.prompts).toEqual([])
  expect(store.has('cache:PSA')).toBe(false)
  expect(store.get('lock')).toBeDefined()
})

test('the book picker ticks a book and keeps canonical order', async ($, on) => {
  const store = new Map<string, unknown>()
  const calls = { urls: [] as string[], prompts: [] as string[] }
  store.set('settings', { enabled: false, books: ['MAT'], frequency: 'manual', translation: 'web', rotate: 0 })
  engine(on, store, calls)

  await $.command.run({ command: NAME, args: '' } as any)
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Button', key: 'book-GEN' })).toBeDefined()
    await ui.unmount()
  }
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'book-GEN' })
  await ui.unmount()
  expect((store.get('settings') as { books: string[] }).books).toEqual(['GEN', 'MAT'])
})
