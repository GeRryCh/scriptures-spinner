import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { BookState, Build, Release, Rotate, Settings, SpinnerView, Width } from '../types'
import { CORPUS, type Ref } from './corpus'
import { DEFAULT_TRANSLATION, TRANSLATIONS } from './translations'

// The command, the pane id and the state key all use the plugin's name.
const NAME = 'scriptures-spinner'
const API = 'https://bible-api.com'
// bible-api.com allows 15 requests every 30 seconds per IP.
const GAP_MS = 2_100
const BACKOFF_MS = 30_000
// Another session downloading holds the lock this long at most.
const LOCK_MS = 10 * 60_000
// A book that failed is not tried again for this long.
const RETRY_MS = 10 * 60_000
// How often the timer checks whether the verse is due to change.
const TICK_MS = 2_000
// The store's layout; older layouts are cleared on start.
const STORE_VERSION = 4
// The published mod, to compare this copy with.
const GITHUB_RAW = 'https://raw.githubusercontent.com/GeRryCh/scriptures-spinner/main'
// GitHub is checked again when the pop-up opens this long after the last check.
const GITHUB_TTL_MS = 5 * 60_000
// The files whose code makes a build, relative to the mod's folder.
const CODE_FILES = ['hooks/register.tsx', 'hooks/corpus.ts', 'hooks/translations.ts']

type Book = { id: string; name: string; abbr: string }
type Group = { name: string; books: Book[] }

const book = (id: string, name: string, abbr: string): Book => ({ id, name, abbr })

// Book ids are the USFM ids bible-api.com uses (https://bible-api.com/data/bsb).
export const GROUPS: Group[] = [
  {
    name: 'Torah',
    books: [
      book('GEN', 'Genesis', 'Gen'),
      book('EXO', 'Exodus', 'Exod'),
      book('LEV', 'Leviticus', 'Lev'),
      book('NUM', 'Numbers', 'Num'),
      book('DEU', 'Deuteronomy', 'Deut'),
    ],
  },
  {
    name: 'History',
    books: [
      book('JOS', 'Joshua', 'Josh'),
      book('JDG', 'Judges', 'Judg'),
      book('RUT', 'Ruth', 'Ruth'),
      book('1SA', '1 Samuel', '1 Sam'),
      book('2SA', '2 Samuel', '2 Sam'),
      book('1KI', '1 Kings', '1 Kgs'),
      book('2KI', '2 Kings', '2 Kgs'),
      book('1CH', '1 Chronicles', '1 Chr'),
      book('2CH', '2 Chronicles', '2 Chr'),
      book('EZR', 'Ezra', 'Ezra'),
      book('NEH', 'Nehemiah', 'Neh'),
      book('EST', 'Esther', 'Esth'),
    ],
  },
  {
    name: 'Wisdom and poetry',
    books: [
      book('JOB', 'Job', 'Job'),
      book('PSA', 'Psalms', 'Ps'),
      book('PRO', 'Proverbs', 'Prov'),
      book('ECC', 'Ecclesiastes', 'Eccl'),
      book('SNG', 'Song of Solomon', 'Song'),
    ],
  },
  {
    name: 'Prophets',
    books: [
      book('ISA', 'Isaiah', 'Isa'),
      book('JER', 'Jeremiah', 'Jer'),
      book('LAM', 'Lamentations', 'Lam'),
      book('EZK', 'Ezekiel', 'Ezek'),
      book('DAN', 'Daniel', 'Dan'),
      book('HOS', 'Hosea', 'Hos'),
      book('JOL', 'Joel', 'Joel'),
      book('AMO', 'Amos', 'Amos'),
      book('OBA', 'Obadiah', 'Obad'),
      book('JON', 'Jonah', 'Jonah'),
      book('MIC', 'Micah', 'Mic'),
      book('NAM', 'Nahum', 'Nah'),
      book('HAB', 'Habakkuk', 'Hab'),
      book('ZEP', 'Zephaniah', 'Zeph'),
      book('HAG', 'Haggai', 'Hag'),
      book('ZEC', 'Zechariah', 'Zech'),
      book('MAL', 'Malachi', 'Mal'),
    ],
  },
  {
    name: 'Gospels and Acts',
    books: [
      book('MAT', 'Matthew', 'Matt'),
      book('MRK', 'Mark', 'Mark'),
      book('LUK', 'Luke', 'Luke'),
      book('JHN', 'John', 'John'),
      book('ACT', 'Acts', 'Acts'),
    ],
  },
  {
    name: 'Letters and Revelation',
    books: [
      book('ROM', 'Romans', 'Rom'),
      book('1CO', '1 Corinthians', '1 Cor'),
      book('2CO', '2 Corinthians', '2 Cor'),
      book('GAL', 'Galatians', 'Gal'),
      book('EPH', 'Ephesians', 'Eph'),
      book('PHP', 'Philippians', 'Phil'),
      book('COL', 'Colossians', 'Col'),
      book('1TH', '1 Thessalonians', '1 Thess'),
      book('2TH', '2 Thessalonians', '2 Thess'),
      book('1TI', '1 Timothy', '1 Tim'),
      book('2TI', '2 Timothy', '2 Tim'),
      book('TIT', 'Titus', 'Titus'),
      book('PHM', 'Philemon', 'Phlm'),
      book('HEB', 'Hebrews', 'Heb'),
      book('JAS', 'James', 'Jas'),
      book('1PE', '1 Peter', '1 Pet'),
      book('2PE', '2 Peter', '2 Pet'),
      book('1JN', '1 John', '1 John'),
      book('2JN', '2 John', '2 John'),
      book('3JN', '3 John', '3 John'),
      book('JUD', 'Jude', 'Jude'),
      book('REV', 'Revelation', 'Rev'),
    ],
  },
]

const BOOKS = GROUPS.flatMap(g => g.books)
const BY_ID = new Map(BOOKS.map(b => [b.id, b]))
const ORDER = new Map(BOOKS.map((b, i) => [b.id, i]))
const TRANSLATION_IDS = new Set(TRANSLATIONS.map(t => t.id))

const ROTATES: Rotate[] = [0, 'step', 10, 20, 30]
const ROTATE_LABEL = (r: Rotate) => (r === 0 ? 'every turn' : r === 'step' ? 'on each step' : `every ${r} s`)
const WIDTHS: Width[] = [0, 100, 80, 60]
const WIDTH_LABEL = (w: Width) => (w === 0 ? 'terminal width' : `${w} characters`)

const DEFAULTS: Settings = {
  enabled: true,
  books: ['PSA', 'PRO', 'MAT'],
  translation: DEFAULT_TRANSLATION,
  rotate: 20,
  width: 0,
}

// One verse or passage of the corpus, with its text once downloaded.
export type Entry = { id: string; label: string; text: string }
// A book's downloaded text in one translation: "chapter:verse" to text, and the verses the
// references need that the translation does not have. A chapter is fetched again whenever the
// references need a verse that is in neither, so a new verse list downloads what it adds.
type Text = { verses: Record<string, string>; absent: string[] }
type Seen = { cycle: number; ids: string[] }

// Change the tag when SpinnerView's fields change: a reload keeps $.state.
const EMPTY: SpinnerView = { settings: DEFAULTS, books: {}, ready: 0, seen: 0, cycle: 1, job: null, error: null }
const view = atom({ plugin: 'scriptures-spinner', key: 'view' } as const, EMPTY, { shape: 'view-4' })
const NO_RELEASE: Release = { running: null, folder: null, github: null, root: '', checkedAt: 0 }
const release = atom({ plugin: 'scriptures-spinner', key: 'release' } as const, NO_RELEASE, { shape: 'release-1' })

// What the Spinner hook reads on every redraw: kept in memory, rebuilt from the store.
let enabled = DEFAULTS.enabled
let rotate: Rotate = DEFAULTS.rotate
let width: Width = DEFAULTS.width
let pool: Entry[] = []
let current: Entry | null = null
let lastWord = ''
let lastSlot = ''
// When the Spinner hook last ran: the timer redraws only while a spinner shows.
let spinnerAt = 0
let ticking = false
// Steps counted within the current turn, for "on each step".
let steps = 0
let lastMode = ''
// The download loop: one at a time per session.
let running = false
// Whether this load has read its own build yet.
let loaded = false
const failed = new Map<string, number>()
let lastRequest = 0

// ---------- references and text ----------

// "Psalm 23:1–6", "1 Corinthians 13:4": the full book name; one psalm is a Psalm.
export function label(bookId: string, [chapter, start, end]: Ref) {
  const name = bookId === 'PSA' ? 'Psalm' : (BY_ID.get(bookId)?.name ?? bookId)
  return `${name} ${chapter}:${start}${end > start ? `–${end}` : ''}`
}

export const refId = (bookId: string, [chapter, start, end]: Ref) => `${bookId} ${chapter}:${start}-${end}`

// The chapters a book's references need, in order.
export const chaptersOf = (bookId: string) => [...new Set((CORPUS[bookId] ?? []).map(r => r[0]))].sort((a, b) => a - b)

// The verses a book's references need, as "chapter:verse".
export const neededOf = (bookId: string) =>
  new Set((CORPUS[bookId] ?? []).flatMap(([c, s, e]) => Array.from({ length: e - s + 1 }, (_, i) => `${c}:${s + i}`)))

// The chapters still to fetch: those with a needed verse that is neither stored nor known absent.
export function pending(bookId: string, text: Text | undefined): number[] {
  const absent = new Set(text?.absent ?? [])
  const out = new Set<number>()
  for (const key of neededOf(bookId)) if (!text?.verses[key] && !absent.has(key)) out.add(Number(key.split(':')[0]))
  return [...out].sort((a, b) => a - b)
}

export const clean = (text: string) => text.replace(/\s+/g, ' ').trim()

// The first letter in capitals, past any opening quote or bracket, in every translation: a verse
// that continues its translation's sentence (common in the Synodal) still opens as a sentence.
export const capitalize = (text: string) => text.replace(/\p{L}/u, ch => ch.toLocaleUpperCase())

// The entries of a book whose every verse has text.
export function bookEntries(bookId: string, text: Text | undefined): Entry[] {
  if (!text) return []
  const out: Entry[] = []
  for (const ref of CORPUS[bookId] ?? []) {
    const parts: string[] = []
    for (let v = ref[1]; v <= ref[2]; v++) {
      const t = text.verses[`${ref[0]}:${v}`]
      if (t === undefined) break
      parts.push(t)
    }
    if (parts.length === ref[2] - ref[1] + 1) out.push({ id: refId(bookId, ref), label: label(bookId, ref), text: capitalize(parts.join(' ')) })
  }
  return out
}

// Word-wrap a verse into rows of at most `width` characters; a word longer than a row is cut.
export function wrap(text: string, width: number): string[] {
  const rows: string[] = []
  let row = ''
  for (let word of text.split(' ')) {
    while (word.length > width) {
      if (row) rows.push(row)
      rows.push(word.slice(0, width))
      word = word.slice(width)
      row = ''
    }
    if (!word) continue
    if (row && row.length + 1 + word.length > width) {
      rows.push(row)
      row = word
    } else row = row ? `${row} ${word}` : word
  }
  if (row) rows.push(row)
  return rows
}

// ---------- the store ----------

const textKey = (translation: string, bookId: string) => `text:${translation}:${bookId}`

async function loadSettings($: EngineInterface): Promise<Settings> {
  const raw = ((await $.store.get('settings')) ?? {}) as Partial<Settings>
  return {
    enabled: raw.enabled !== false,
    books: Array.isArray(raw.books) ? raw.books.filter(id => BY_ID.has(id)) : DEFAULTS.books,
    translation: typeof raw.translation === 'string' && TRANSLATION_IDS.has(raw.translation) ? raw.translation : DEFAULTS.translation,
    rotate: ROTATES.includes(raw.rotate as Rotate) ? (raw.rotate as Rotate) : DEFAULTS.rotate,
    width: WIDTHS.includes(raw.width as Width) ? (raw.width as Width) : DEFAULTS.width,
  }
}

async function saveSettings($: EngineInterface, settings: Settings) {
  await $.store.set('settings', settings)
  await loadPool($)
}

async function getText($: EngineInterface, translation: string, bookId: string): Promise<Text | undefined> {
  const t = (await $.store.get(textKey(translation, bookId))) as Text | undefined
  return t && typeof t.verses === 'object' ? { verses: t.verses, absent: Array.isArray(t.absent) ? t.absent : [] } : undefined
}

async function getSeen($: EngineInterface): Promise<Seen> {
  const s = (await $.store.get('seen')) as Seen | undefined
  return s && Array.isArray(s.ids) && typeof s.cycle === 'number' ? s : { cycle: 1, ids: [] }
}

// The v1 store held fetched phrases per book (cache:<ID>) and a translation of 'web' by
// default: clear them, and start v2 on the default translation.
async function migrate($: EngineInterface) {
  if ((await $.store.get('version')) === STORE_VERSION) return
  for (const b of BOOKS) await $.store.delete(`cache:${b.id}`)
  await $.store.delete('debug:native')
  const raw = ((await $.store.get('settings')) ?? null) as Record<string, unknown> | null
  if (raw) {
    const { frequency: _f, layout: _l, ...rest } = raw
    await $.store.set('settings', { ...rest, translation: DEFAULTS.translation })
  }
  await $.store.set('version', STORE_VERSION)
}

// Rebuild the in-memory pool from the ticked books' text in the chosen translation.
async function loadPool($: EngineInterface) {
  const settings = await loadSettings($)
  const books: Record<string, BookState> = {}
  const next: Entry[] = []
  for (const id of settings.books) {
    const text = await getText($, settings.translation, id)
    const entries = bookEntries(id, text)
    const chapters = chaptersOf(id)
    books[id] = { done: chapters.length - pending(id, text).length, total: chapters.length, entries: entries.length }
    next.push(...entries)
  }
  enabled = settings.enabled
  rotate = settings.rotate
  width = settings.width
  const wasEmpty = pool.length === 0
  pool = next
  // Text just arrived: redraw so a running spinner shows a verse now.
  if (wasEmpty && pool.length) $.ui.invalidate('ui.render')
  const seen = await getSeen($)
  const ids = new Set(pool.map(e => e.id))
  await update($, view, v => ({ ...v, settings, books, ready: pool.length, seen: seen.ids.filter(id => ids.has(id)).length, cycle: seen.cycle }))
  return settings
}

// The next verse: random among the ticked books' verses not seen this cycle. Every session
// shares the seen list; when nothing is left, a new cycle starts.
export async function take($: EngineInterface): Promise<Entry | null> {
  if (pool.length === 0) return null
  const seen = await getSeen($)
  const done = new Set(seen.ids)
  let left = pool.filter(e => !done.has(e.id))
  let next = seen
  if (left.length === 0) {
    next = { cycle: seen.cycle + 1, ids: [] }
    left = pool
  }
  // Not the verse just shown, when there is a choice.
  const choices = left.length > 1 && current ? left.filter(e => e.id !== current!.id) : left
  const pick = choices[Math.floor(Math.random() * choices.length)]!
  await $.store.set('seen', { cycle: next.cycle, ids: [...next.ids, pick.id] })
  return pick
}

// ---------- downloading ----------

// Several sessions share one store: the first to claim the lock downloads; the others pick
// its text up from the store on their next turn.
const LOCK_KEY = 'lock'
async function claim($: EngineInterface) {
  const held = await $.store.get(LOCK_KEY)
  if (typeof held === 'number' && Date.now() - held < LOCK_MS) return false
  await $.store.set(LOCK_KEY, Date.now())
  return true
}

function setJob($: EngineInterface, job: string | null, error?: string | null) {
  return update($, view, v => ({ ...v, job, error: error === undefined ? v.error : error }))
}

async function throttle($: EngineInterface) {
  const wait = lastRequest + GAP_MS - Date.now()
  if (wait > 0) await $.clock.sleep(wait)
  lastRequest = Date.now()
}

// One chapter's verses, or null when the translation has no such chapter (a partial Bible).
async function fetchChapter($: EngineInterface, translation: string, bookId: string, chapter: number) {
  for (let attempt = 0; attempt < 3; attempt++) {
    await throttle($)
    const response = await $.http.fetch(`${API}/data/${translation}/${bookId}/${chapter}`)
    if (response.status === 429) {
      await $.clock.sleep(BACKOFF_MS)
      continue
    }
    if (response.status === 404) return null
    if (!response.ok) continue
    const body = JSON.parse(response.text) as { verses?: { verse: number; text: string }[] }
    return (body.verses ?? []).map(v => ({ verse: Number(v.verse), text: clean(String(v.text)) }))
  }
  throw new Error(`bible-api.com did not answer for ${bookId} ${chapter}`)
}

// Download the chapters a book still needs, keeping only the verses its references use.
// Saved after every chapter, so a stopped download goes on where it was.
async function downloadBook($: EngineInterface, translation: string, b: Book) {
  const needed = neededOf(b.id)
  const text: Text = (await getText($, translation, b.id)) ?? { verses: {}, absent: [] }
  const todo = pending(b.id, text)
  for (const [i, chapter] of todo.entries()) {
    const settings = await loadSettings($)
    if (!settings.enabled || settings.translation !== translation || !settings.books.includes(b.id)) return
    await setJob($, `${b.name}: chapter ${i + 1} of ${todo.length}…`)
    for (const v of (await fetchChapter($, translation, b.id, chapter)) ?? []) {
      const key = `${chapter}:${v.verse}`
      if (needed.has(key) && v.text) text.verses[key] = v.text
    }
    // What the references need from this chapter and the translation lacks.
    for (const key of needed) if (key.startsWith(`${chapter}:`) && !text.verses[key] && !text.absent.includes(key)) text.absent.push(key)
    await $.store.set(textKey(translation, b.id), text)
    await $.store.set(LOCK_KEY, Date.now())
    await loadPool($)
  }
  const index = ((await $.store.get('downloads')) ?? []) as string[]
  const key = textKey(translation, b.id)
  if (!index.includes(key)) await $.store.set('downloads', [...index, key])
}

// Download every ticked book that is not complete in the chosen translation, one at a time.
// Cheap when all are there: a few store reads.
async function download($: EngineInterface) {
  if (running) return
  running = true
  const tried = new Set<string>()
  let claimed = false
  try {
    for (;;) {
      const settings = await loadSettings($)
      if (!settings.enabled) break
      let target: Book | undefined
      for (const id of settings.books) {
        if (tried.has(id)) continue
        const lastFail = failed.get(id)
        if (lastFail !== undefined && Date.now() - lastFail < RETRY_MS) continue
        const text = await getText($, settings.translation, id)
        if (pending(id, text).length) {
          target = BY_ID.get(id)
          break
        }
      }
      if (!target) break
      // One session at a time downloads, for every book: the API's rate limit is per IP.
      if (!claimed && !(await claim($))) break
      claimed = true
      tried.add(target.id)
      try {
        await downloadBook($, settings.translation, target)
        failed.delete(target.id)
        await setJob($, null, null)
      } catch (error) {
        failed.set(target.id, Date.now())
        await setJob($, null, `${target.name}: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  } finally {
    if (claimed) await $.store.delete(LOCK_KEY)
    running = false
    await setJob($, null)
    await loadPool($)
  }
}

// Background work runs from a timer callback, outside any hook: a hook's own time,
// $.clock.sleep included, is capped at 10 seconds, and a download takes minutes.
function kick($: EngineInterface) {
  $.clock.after(0, () => {
    if (!running) void sync($).catch(error => setJob($, null, String(error)))
  })
}

async function sync($: EngineInterface) {
  await loadPool($)
  if (enabled) await download($)
}

// ---------- the pop-up's actions ----------

async function toggleBook($: EngineInterface, id: string) {
  const settings = await loadSettings($)
  const books = settings.books.includes(id) ? settings.books.filter(b => b !== id) : [...settings.books, id]
  books.sort((a, b) => (ORDER.get(a) ?? 0) - (ORDER.get(b) ?? 0))
  await saveSettings($, { ...settings, books })
  kick($)
}

async function change($: EngineInterface, patch: Partial<Settings>) {
  await saveSettings($, { ...(await loadSettings($)), ...patch })
  kick($)
}

// Remove the text of every translation but the chosen one.
async function clearDownloads($: EngineInterface) {
  const { translation } = await loadSettings($)
  const index = ((await $.store.get('downloads')) ?? []) as string[]
  const keep = index.filter(k => k.startsWith(`text:${translation}:`))
  for (const k of index) if (!keep.includes(k)) await $.store.delete(k)
  await $.store.set('downloads', keep)
  $.ui.toast(`Removed ${index.length - keep.length} downloaded books of other translations.`)
}

function statusText(v: SpinnerView, r: Release) {
  const s = v.settings
  const t = TRANSLATIONS.find(x => x.id === s.translation)
  return [
    `Scripture spinner: ${s.enabled ? 'on' : 'off'}`,
    `Version: this session ${buildLabel(r.running)} · folder ${buildLabel(r.folder)} · GitHub ${buildLabel(r.github)}`,
    releaseAdvice(r).text,
    `Translation: ${t ? `${t.name} (${t.id})` : s.translation}`,
    `Books: ${s.books.map(id => BY_ID.get(id)?.name ?? id).join(', ') || 'none'}`,
    `Verse changes: ${ROTATE_LABEL(s.rotate)} · Row width: ${WIDTH_LABEL(s.width)}`,
    `Verses ready: ${v.ready} · shown this cycle: ${v.seen}`,
  ].join('\n')
}

// ---------- versions ----------

// The first 7 hex digits of the SHA-256 of the code files, joined in CODE_FILES order.
export async function fingerprint(texts: string[]) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texts.join('\0')))
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 7)
}

// A build from its manifest and code files, each read by `get`; null when any is missing.
async function readBuild(get: (path: string) => Promise<string>): Promise<Build | null> {
  try {
    const manifest = JSON.parse(await get('.claude-plugin/plugin.json')) as { version?: string }
    const texts = await Promise.all(CODE_FILES.map(get))
    return { version: String(manifest.version ?? '?'), code: await fingerprint(texts) }
  } catch {
    return null
  }
}

const folderBuild = ($: EngineInterface) => readBuild(async path => (await $.fs.read(`${$.plugin.root}/${path}`)) as string)

async function githubBuild($: EngineInterface) {
  return readBuild(async path => {
    const response = await $.http.fetch(`${GITHUB_RAW}/${path}`)
    if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${path}`)
    return response.text
  })
}

// -1, 0 or 1 as version a is older, the same or newer than b ("0.4.10" after "0.4.9").
export function compareVersions(a: string, b: string) {
  const pa = a.split(/[.-]/).map(Number)
  const pb = b.split(/[.-]/).map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] || 0
    const y = pb[i] || 0
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}

const same = (a: Build | null, b: Build | null) => !!a && !!b && a.version === b.version && a.code === b.code
export const buildLabel = (b: Build | null) => (b ? `${b.version} · ${b.code}` : 'unknown')

// What to do, if anything, for this session to run the newest build: one line and its tone.
export function releaseAdvice(r: Release): { text: string; tone: 'success' | 'warning' | 'dim' } {
  const installed = r.root.includes('/plugins/cache/')
  if (r.running && r.folder && !same(r.running, r.folder)) {
    return { text: `The folder holds ${buildLabel(r.folder)}, newer than this session runs: run /reload-plugins.`, tone: 'warning' }
  }
  if (!r.github) {
    return { text: r.checkedAt ? 'GitHub did not answer; up to date with the folder.' : 'Checking GitHub…', tone: 'dim' }
  }
  if (same(r.folder, r.github)) return { text: 'Up to date with GitHub.', tone: 'success' }
  const order = r.folder ? compareVersions(r.github.version, r.folder.version) : 1
  if (order > 0 || (order === 0 && installed)) {
    const how = installed ? 'run /plugin, update scriptures-spinner, then /reload-plugins' : `run git pull in ${r.root}, then /reload-plugins`
    return { text: `GitHub has ${buildLabel(r.github)}: ${how}.`, tone: 'warning' }
  }
  return { text: 'The folder differs from GitHub: changes not pushed yet.', tone: 'dim' }
}

// Read the folder's build, and GitHub's when the last check is old or `force`.
async function checkRelease($: EngineInterface, force = false) {
  const folder = await folderBuild($)
  await update($, release, r => ({ ...r, folder, root: $.plugin.root }))
  const { checkedAt } = await read($, release)
  if (!force && Date.now() - checkedAt < GITHUB_TTL_MS) return
  const github = await githubBuild($)
  await update($, release, r => ({ ...r, github, checkedAt: Date.now() }))
}

// ---------- hooks ----------

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: NAME,
      description: 'Scripture spinner: Bible books, translation, row width',
      immediate: true,
    })
    // The build this load runs: a reload starts the module over, so this is read once per load.
    if (!loaded) {
      loaded = true
      const running = await folderBuild($)
      await update($, release, r => ({ ...r, running, folder: running, root: $.plugin.root }))
    }
    await migrate($)
    await loadPool($)
    kick($)
    if (!ticking) ticking = true
    else return next(e)
    $.clock.every(TICK_MS, () => {
      // Redraw the spinner when its verse is due to change, only while a spinner has drawn
      // lately, so an idle session does nothing.
      if (enabled && typeof rotate === 'number' && rotate > 0 && Date.now() - spinnerAt < 3 * TICK_MS) {
        $.ui.invalidate('ui.render')
      }
    })
    return next(e)
  })

  // The line that animates while a turn runs: the reference as its word, the verse under it.
  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    spinnerAt = Date.now()
    const isNewTurn = e.props.word !== lastWord
    lastWord = e.props.word
    // A new verse each turn, and within one at each step or each `rotate` seconds. A step
    // starts whenever the mode changes, except typing a tool's input then running that tool
    // (tool-input then tool-use), which is one step.
    if (isNewTurn) steps = 0
    else if (e.props.mode !== lastMode && !(lastMode === 'tool-input' && e.props.mode === 'tool-use')) steps += 1
    lastMode = e.props.mode
    const slot =
      rotate === 'step'
        ? `${e.props.word}|${steps}`
        : rotate
          ? `${e.props.word}|${Math.floor(Date.now() / (rotate * 1000))}`
          : e.props.word
    // Once per turn: pick up what other sessions downloaded or changed, then download what
    // is missing in the background.
    if (isNewTurn) kick($)
    // The desktop app and VS Code draw their own row: they keep Claude Code's words.
    if (!enabled || e.surface !== 'terminal' || e.props.message) return next(e)
    if ((slot !== lastSlot || !current) && pool.length) {
      lastSlot = slot
      current = await take($)
    }
    if (!current) return next(e)
    const columns = e.viewport?.columns ?? 80
    const room = Math.max(20, width ? Math.min(width, columns - 4) : columns - 4)
    // The engine's own line (glyph, shimmer, ellipsis, time, tokens) with the reference as
    // its word, then the whole verse right under it, in the spinner's color. The engine's
    // line is an opaque node that keeps a blank row above itself, so it goes first.
    const { Box, Text } = $.ui.resolve(e)
    const native = await next({ ...e, props: { ...e.props, word: current.label } })
    return (
      <Box flexDirection="column">
        {native}
        {wrap(current.text, room).map((row, i) => (
          <Box key={`verse-${i}`} paddingLeft={2}>
            <Text color="claude">{row}</Text>
          </Box>
        ))}
      </Box>
    )
  })

  on('command.run', { command: NAME }, async $ => {
    await loadPool($)
    // Versions: the folder now, and GitHub in the background (the pane redraws when it answers).
    const checking = checkRelease($)
    // focus + closeOnEscape + holdToasts: the pane behaves as a dialog.
    const { isPlaced } = await $.ui.open({
      id: NAME,
      title: 'Scripture spinner',
      focus: true,
      closeOnEscape: true,
      holdToasts: true,
      rows: 40,
    })
    if (isPlaced) return { text: 'Scripture spinner settings opened.', isTextDisplayOnly: true }
    // No surface to draw on (claude -p): answer with the status as text.
    await $.ui.close({ id: NAME })
    await checking
    return { text: statusText(await read($, view), await read($, release)) }
  })

  on('ui.render', { component: 'Pane', requestId: NAME }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const v = await read($, view)
    const r = await read($, release)
    const advice = releaseAdvice(r)
    const s = v.settings
    const room = e.props.bodyColumns ?? 80
    const cardWidth = Math.max(40, Math.min(110, room - 2))
    const english = TRANSLATIONS.filter(t => t.language.startsWith('English'))
    const others = TRANSLATIONS.filter(t => !t.language.startsWith('English'))
    const tick = (picked: boolean) => (picked ? '(•)' : '( )')

    return (
      <Box flexDirection="column" alignItems="center" width="100%">
        <Box flexDirection="column" width={cardWidth} borderStyle="round" borderColor="suggestion" paddingX={2} paddingY={1}>
          <Text bold>
            Scripture spinner <Text dimColor>v{r.running?.version ?? '?'}</Text>
          </Text>
          <Text dimColor>A Bible verse under the spinner line while Claude works · text from bible-api.com</Text>

          <Box flexDirection="column" marginTop={1}>
            <Button key="toggle" hotkey="t" plain autoFocus label={`Spinner: ${s.enabled ? 'on' : 'off'}`} onPress={() => void change($, { enabled: !s.enabled })} />
            <Button
              key="rotate"
              hotkey="c"
              plain
              label={`Verse changes: ${ROTATE_LABEL(s.rotate)}`}
              onPress={() => void change($, { rotate: ROTATES[(ROTATES.indexOf(s.rotate) + 1) % ROTATES.length] })}
            />
            <Button
              key="width"
              hotkey="d"
              plain
              label={`Row width: ${WIDTH_LABEL(s.width)}`}
              onPress={() => void change($, { width: WIDTHS[(WIDTHS.indexOf(s.width) + 1) % WIDTHS.length] })}
            />
            <Button key="clear" hotkey="x" plain label="Clear downloads of other translations" onPress={() => void clearDownloads($)} />
          </Box>

          <Box flexDirection="column" marginTop={1}>
            <Text>
              Verses ready: <Text bold>{v.ready}</Text> · shown this cycle: {v.seen} · cycle {v.cycle}
            </Text>
            {v.job && <Text color="suggestion">{v.job}</Text>}
            {v.error && <Text color="error">{v.error}</Text>}
          </Box>

          <Box flexDirection="column" marginTop={1}>
            <Text bold>Translation</Text>
            <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
              {english.map(t => (
                <Button key={`tr-${t.id}`} plain dimColor={t.id !== s.translation} label={`${tick(t.id === s.translation)} ${t.name}`} onPress={() => void change($, { translation: t.id })} />
              ))}
            </Box>
            <Text dimColor>Other languages</Text>
            <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
              {others.map(t => (
                <Button key={`tr-${t.id}`} plain dimColor={t.id !== s.translation} label={`${tick(t.id === s.translation)} ${t.language}: ${t.name}`} onPress={() => void change($, { translation: t.id })} />
              ))}
            </Box>
          </Box>

          <Box flexDirection="column" marginTop={1}>
            <Text bold>Books</Text>
            {GROUPS.map(group => (
              <Box key={`group-${group.name}`} flexDirection="column">
                <Text dimColor>{group.name}</Text>
                <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
                  {group.books.map(b => {
                    const ticked = s.books.includes(b.id)
                    const st = v.books[b.id]
                    const note = !ticked || !st ? '' : st.done >= st.total ? ` ${st.entries}` : st.done ? ` ${st.done}/${st.total} ch.` : ' waiting'
                    return (
                      <Button
                        key={`book-${b.id}`}
                        plain
                        dimColor={!ticked}
                        label={`${ticked ? '[x]' : '[ ]'} ${b.name}${note}`}
                        onPress={() => void toggleBook($, b.id)}
                      />
                    )
                  })}
                </Box>
              </Box>
            ))}
          </Box>

          <Box flexDirection="column" marginTop={1}>
            <Text bold>Version</Text>
            <Text>
              This session: <Text bold>{buildLabel(r.running)}</Text>
            </Text>
            <Text>
              Folder: {buildLabel(r.folder)} <Text dimColor>{r.root}</Text>
            </Text>
            <Text>GitHub main: {r.github ? buildLabel(r.github) : r.checkedAt ? 'no answer' : 'checking…'}</Text>
            {advice.tone === 'dim' ? <Text dimColor>{advice.text}</Text> : <Text color={advice.tone}>{advice.text}</Text>}
            <Button key="check" hotkey="v" plain label="Check versions again" onPress={() => void checkRelease($, true)} />
          </Box>

          <Box marginTop={1}>
            <Text dimColor>t on/off · c verse changes · d row width · x clear downloads · v check versions · Tab and Enter pick a translation and tick books · Esc close</Text>
          </Box>
        </Box>
      </Box>
    )
  })
}
