import { expect, mock, test } from 'claude-code/testing'

import { bookEntries, capitalize, chaptersOf, compareVersions, label, releaseAdvice, wrap } from './register'

const NAME = 'scriptures-spinner'

const PANE = {
  plugin: NAME,
  component: 'Pane',
  requestId: NAME,
  props: {
    title: 'Scripture spinner',
    isFocused: true,
    bodyColumns: 100,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 60 },
    view: {},
  },
} as const

type Mode = 'requesting' | 'responding' | 'thinking' | 'tool-input' | 'tool-use'
const SPINNER = (word: string, mode: Mode = 'responding', surface = 'terminal') => ({
  plugin: NAME,
  component: 'Spinner',
  surface,
  viewport: { columns: 100, rows: 40 },
  props: { word, message: null, suffix: '…', mode },
}) as any

const ok = (value: unknown) => ({ value })

// Obadiah has one chapter of 21 verses; its references cover ten of them.
const OBADIAH = Array.from({ length: 21 }, (_, i) => ({ verse: i + 1, text: `Obadiah verse ${i + 1}\nwith a line break.` }))
// Text as the store keeps it: every verse Obadiah's references use.
const obadiahText = () => ({
  verses: Object.fromEntries(OBADIAH.map(v => [`1:${v.verse}`, `Obadiah verse ${v.verse} with a line break.`])),
  absent: [] as string[],
})

// In-memory engine: $.state, $.store, the clock, the pane and the API.
// The mod's files as the folder holds them and as GitHub serves them, by path in the mod.
type Files = Record<string, string>
const BUILD_FILES = (version: string, code: string): Files => ({
  '.claude-plugin/plugin.json': JSON.stringify({ name: NAME, version }),
  'hooks/register.tsx': code,
  'hooks/corpus.ts': 'corpus',
  'hooks/translations.ts': 'translations',
})

function engine(on: any, store: Map<string, unknown>, urls: string[] = [], folder: Files = {}, github: Files = {}) {
  // $.state, one value and version per key.
  const state = new Map<string, { value: unknown; version: number }>()
  const at = (e: { key: string }) => state.get(e.key) ?? { value: undefined, version: 0 }
  on('state.get', (_: unknown, e: { key: string }) => ok(at(e)))
  on('state.set', (_: unknown, e: { key: string; value: unknown; ifVersion?: number }) => {
    const { version } = at(e)
    if (e.ifVersion !== undefined && e.ifVersion !== version) return ok({ isSet: false, version })
    state.set(e.key, { value: e.value, version: version + 1 })
    return ok({ isSet: true, version: version + 1 })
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
  on('fs.read', (_: unknown, e: { path: string }) => {
    const path = Object.keys(folder).find(p => e.path.endsWith(`/${p}`))
    if (!path) throw new Error(`ENOENT: ${e.path}`)
    return ok(folder[path])
  })
  on('ui.open', () => ok({ isPlaced: true }))
  on('ui.toast', () => ok(undefined))
  on('ui.invalidate', () => ok(undefined))
  on('command.register', () => ok(undefined))
  on('session.start', (_: unknown, e: any) => e)
  on('http.fetch', (_: unknown, e: { url: string }) => {
    urls.push(e.url)
    const raw = Object.keys(github).find(p => e.url === `https://raw.githubusercontent.com/GeRryCh/scriptures-spinner/main/${p}`)
    if (raw) return ok({ status: 200, ok: true, headers: {}, text: github[raw] })
    if (!e.url.endsWith('/OBA/1')) return ok({ status: 404, ok: false, headers: {}, text: '{}' })
    return ok({ status: 200, ok: true, headers: {}, text: JSON.stringify({ verses: OBADIAH }) })
  })
  // Timers ($.clock.after, every, sleep) wait for the test to move this clock.
  return mock.clock(on, { now: Date.now() })
}

// The engine's spinner line, as a test stands in for it: its word in one Text.
function engineLine(on: any, words: string[] = []) {
  on('ui.render', { component: 'Spinner' }, ($: any, e: any) => {
    words.push(e.props.word)
    const { Text } = $.ui.resolve(e)
    return <Text>engine {e.props.word}</Text>
  })
  return words
}

test('helpers: full references, word wrap, whole entries only', () => {
  expect(label('PSA', [23, 1, 6, 'A'])).toBe('Psalm 23:1–6')
  expect(label('1CO', [13, 4, 4, 'A'])).toBe('1 Corinthians 13:4')
  expect(label('SNG', [2, 4, 4, ''])).toBe('Song of Solomon 2:4')
  expect(wrap('The LORD is my shepherd; I shall not want.', 20)).toEqual(['The LORD is my', 'shepherd; I shall', 'not want.'])
  expect(wrap('Jesus wept.', 100)).toEqual(['Jesus wept.'])
  expect(wrap('abcdefghij kl', 4)).toEqual(['abcd', 'efgh', 'ij', 'kl'])
  expect(chaptersOf('OBA')).toEqual([1])
  expect(capitalize('вот, вы умышляли против меня зло')).toBe('Вот, вы умышляли против меня зло')
  expect(capitalize('“and he said')).toBe('“And he said')
  expect(capitalize('The LORD')).toBe('The LORD')
  expect(compareVersions('0.4.10', '0.4.9')).toBe(1)
  expect(compareVersions('0.5.0', '0.5.0')).toBe(0)
  expect(compareVersions('0.4.0', '0.5.0')).toBe(-1)
  const a = { version: '0.5.0', code: 'aaaaaaa' }
  const b = { version: '0.5.1', code: 'bbbbbbb' }
  const base = { root: '/mods/scriptures-spinner', checkedAt: 1 }
  expect(releaseAdvice({ ...base, running: a, folder: a, github: a }).tone).toBe('success')
  expect(releaseAdvice({ ...base, running: a, folder: b, github: b }).text).toContain('/reload-plugins')
  expect(releaseAdvice({ ...base, running: a, folder: a, github: b }).text).toContain('git pull in /mods/scriptures-spinner')
  expect(releaseAdvice({ ...base, root: '/u/.claude/plugins/cache/x/scriptures-spinner/0.5.0', running: a, folder: a, github: b }).text).toContain(
    'update scriptures-spinner',
  )
  expect(releaseAdvice({ ...base, running: b, folder: b, github: a }).text).toContain('not pushed')
  // Obadiah 1:3–4 needs both verses: without verse 4 it is left out.
  const partial = obadiahText()
  delete (partial.verses as Record<string, string>)['1:4']
  const ids = bookEntries('OBA', partial).map(e => e.label)
  expect(ids).not.toContain('Obadiah 1:3–4')
  expect(ids).toContain('Obadiah 1:15')
  expect(bookEntries('OBA', obadiahText()).find(e => e.label === 'Obadiah 1:3–4')?.text).toBe(
    'Obadiah verse 3 with a line break. Obadiah verse 4 with a line break.',
  )
})

test('first start clears the v1 store and moves to the default translation', async ($, on) => {
  const store = new Map<string, unknown>()
  store.set('settings', { enabled: true, books: ['PSA'], frequency: 'daily', translation: 'web', rotate: 20, layout: 'block' })
  store.set('cache:PSA', { at: 1, translation: 'web', phrases: ['x'] })
  store.set('debug:native', '{}')
  engine(on, store)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as any)
  expect(store.has('cache:PSA')).toBe(false)
  expect(store.has('debug:native')).toBe(false)
  expect(store.get('settings')).toEqual({ enabled: true, books: ['PSA'], translation: 'bsb', rotate: 20 })
  expect(store.get('version')).toBe(4)
})

test('the spinner line shows the reference; the whole verse follows under it', async ($, on) => {
  const store = new Map<string, unknown>()
  store.set('version', 4)
  store.set('settings', { enabled: true, books: ['OBA'], translation: 'bsb', rotate: 0, width: 0 })
  store.set('text:bsb:OBA', obadiahText())
  engine(on, store)
  const words = engineLine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as any)

  const ui = await $.ui.mount(SPINNER('Baking'))
  expect(words.at(-1)).toMatch(/^Obadiah 1:\d+(–\d+)?$/)
  const row = await ui.find({ type: 'Text', text: /^Obadiah verse \d+ with a line break\./ })
  expect(row).toBeDefined()
  await ui.unmount()
  // The pick is marked seen in the shared store.
  expect((store.get('seen') as { ids: string[] }).ids).toHaveLength(1)

  // Off the terminal, Claude Code's own word stays and nothing is marked.
  const desk = await $.ui.mount(SPINNER('Brewing', 'responding', 'desktop'))
  expect(words.at(-1)).toBe('Brewing')
  await desk.unmount()
  expect((store.get('seen') as { ids: string[] }).ids).toHaveLength(1)
})

test('no verse repeats until all have shown, then a new cycle starts', async ($, on) => {
  const store = new Map<string, unknown>()
  store.set('version', 4)
  store.set('settings', { enabled: true, books: ['OBA'], translation: 'bsb', rotate: 0, width: 80 })
  store.set('text:bsb:OBA', obadiahText())
  engine(on, store)
  const words = engineLine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as any)

  // Ten references in Obadiah: ten turns show ten different ones.
  for (let i = 0; i < 10; i++) {
    const ui = await $.ui.mount(SPINNER(`Turn${i}`))
    await ui.unmount()
  }
  expect(new Set(words.slice(-10)).size).toBe(10)
  expect(store.get('seen')).toMatchObject({ cycle: 1 })
  // The eleventh starts cycle 2.
  const ui = await $.ui.mount(SPINNER('Turn10'))
  await ui.unmount()
  expect(store.get('seen')).toMatchObject({ cycle: 2 })
  expect((store.get('seen') as { ids: string[] }).ids).toHaveLength(1)
})

test('a ticked book downloads in the background; a held lock waits', async ($, on) => {
  const store = new Map<string, unknown>()
  const urls: string[] = []
  store.set('version', 4)
  store.set('settings', { enabled: true, books: ['OBA'], translation: 'bsb', rotate: 0, width: 0 })
  store.set('lock', Date.now())
  const clock = engine(on, store, urls)
  engineLine(on)
  // The start kicks off a download in a timer; another session holds the lock: nothing fetched.
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as any)
  await clock.advance(10_000)
  expect(urls).toEqual([])

  // The lock is free: the next turn kicks the download again.
  store.delete('lock')
  const ui = await $.ui.mount(SPINNER('Baking'))
  await ui.unmount()
  await clock.advance(10_000)
  expect(urls).toEqual(['https://bible-api.com/data/bsb/OBA/1'])
  const text = store.get('text:bsb:OBA') as { verses: Record<string, string>; absent: string[] }
  expect(text.absent).toEqual([])
  // Only the verses the references use are kept, with whitespace folded.
  expect(Object.keys(text.verses)).toContain('1:15')
  expect(Object.keys(text.verses)).not.toContain('1:2')
  expect(text.verses['1:15']).toBe('Obadiah verse 15 with a line break.')
  expect(store.get('downloads')).toEqual(['text:bsb:OBA'])
  expect(store.has('lock')).toBe(false)
})

test('the pane ticks books in canonical order and picks a translation and row width', async ($, on) => {
  const store = new Map<string, unknown>()
  store.set('version', 4)
  store.set('settings', { enabled: false, books: ['MAT'], translation: 'bsb', rotate: 0, width: 0 })
  engine(on, store)
  await $.command.run({ command: NAME, args: '' } as any)
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Button', key: 'book-GEN' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'tr-kjv' })).toBeDefined()
    await ui.unmount()
  }
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'book-GEN' })
  await ui.press({ key: 'tr-kjv' })
  await ui.press({ key: 'width' })
  await ui.unmount()
  expect(store.get('settings')).toEqual({ enabled: false, books: ['GEN', 'MAT'], translation: 'kjv', rotate: 0, width: 100 })
})

test('a verse the list needs but the store lacks is fetched; one the translation lacks is not asked again', async ($, on) => {
  const store = new Map<string, unknown>()
  const urls: string[] = []
  store.set('version', 4)
  // Obadiah's text without verse 15 (as after the verse list grows); Philemon not there at all,
  // and the mock API has no Philemon (404), as a partial translation would.
  const partial = obadiahText()
  delete (partial.verses as Record<string, string>)['1:15']
  store.set('text:bsb:OBA', partial)
  store.set('settings', { enabled: true, books: ['OBA', 'PHM'], translation: 'bsb', rotate: 0, width: 0 })
  const clock = engine(on, store, urls)
  engineLine(on)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as any)
  await clock.advance(10_000)
  expect(urls).toEqual(['https://bible-api.com/data/bsb/OBA/1', 'https://bible-api.com/data/bsb/PHM/1'])
  expect((store.get('text:bsb:OBA') as { verses: Record<string, string> }).verses['1:15']).toBe('Obadiah verse 15 with a line break.')
  expect((store.get('text:bsb:PHM') as { absent: string[] }).absent).toContain('1:16')

  // The next turn finds nothing to fetch.
  const ui = await $.ui.mount(SPINNER('Baking'))
  await ui.unmount()
  await clock.advance(10_000)
  expect(urls).toHaveLength(2)
})

test('the pane shows the version this session runs, the folder holds and GitHub has', async ($, on) => {
  const store = new Map<string, unknown>()
  store.set('version', 4)
  store.set('settings', { enabled: true, books: ['OBA'], translation: 'bsb', rotate: 0, width: 0 })
  store.set('text:bsb:OBA', obadiahText())
  const folder = BUILD_FILES('0.5.0', 'code one')
  const github = BUILD_FILES('0.5.0', 'code one')
  const clock = engine(on, store, [], folder, github)
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true } as any)
  await $.command.run({ command: NAME, args: '' } as any)
  // GitHub is checked in the background; let it answer.
  await clock.advance(1)

  let ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /Up to date with GitHub/ })).toBeDefined()
  await ui.unmount()

  // The folder's code changes after the session loaded it: the pane asks for a reload.
  Object.assign(folder, BUILD_FILES('0.5.1', 'code two'))
  ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'check' })
  await clock.advance(1)
  await ui.unmount()
  ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /\/reload-plugins/ })).toBeDefined()
  await ui.unmount()
})
