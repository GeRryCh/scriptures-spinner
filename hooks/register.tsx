import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Frequency, Rotate, Settings, SpinnerView, Translation } from '../types'

// The command, the pane id and the state key all use the plugin's name.
const NAME = 'scriptures-spinner'
// The model that picks the verses of a book and cuts them into phrases.
const MODEL = 'sonnet'
// Verses asked for per book.
const PER_BOOK = 40
// Longest phrase kept, before the reference is added.
const MAX_PHRASE = 44
const API = 'https://bible-api.com'
// bible-api.com allows 15 requests every 30 seconds per IP.
const GAP_MS = 2_100
const BACKOFF_MS = 30_000
// Another session refreshing the same book holds it this long at most.
const LOCK_MS = 10 * 60_000
// A book that failed is not tried again for this long (outside Refresh now).
const RETRY_MS = 10 * 60_000
const DAY_MS = 86_400_000
// How often the timer checks whether the phrase is due to change.
const TICK_MS = 2_000

type Book = { id: string; name: string; abbr: string }
type Group = { name: string; books: Book[] }

const book = (id: string, name: string, abbr: string): Book => ({ id, name, abbr })

// Book ids are the ones bible-api.com uses (https://bible-api.com/data/web).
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

const FREQUENCIES: Frequency[] = ['session', 'daily', 'weekly', 'manual']
const FREQUENCY_LABEL: Record<Frequency, string> = {
  session: 'every session',
  daily: 'once a day',
  weekly: 'once a week',
  manual: 'only on Refresh now',
}
const TRANSLATION_LABEL: Record<Translation, string> = {
  web: 'World English Bible ("Yahweh")',
  webbe: 'World English Bible, British Edition ("the LORD")',
}

const ROTATES: Rotate[] = [0, 'step', 10, 20, 30]
const ROTATE_LABEL = (r: Rotate) => (r === 0 ? 'every turn' : r === 'step' ? 'on each step' : `every ${r} s`)

const DEFAULTS: Settings = {
  enabled: true,
  books: ['PSA', 'PRO', 'MAT'],
  frequency: 'daily',
  translation: 'web',
  rotate: 20,
}

type Cached = { at: number; translation: Translation; phrases: string[] }
type Verse = { chapter: number; verse: number; text: string }

// Change the tag when SpinnerView's fields change: a reload keeps $.state.
const EMPTY: SpinnerView = { settings: DEFAULTS, counts: {}, job: null, error: null, startedAt: 0 }
const view = atom({ plugin: 'scriptures-spinner', key: 'view' } as const, EMPTY, { shape: 'view-2' })

// What the Spinner hook reads on every redraw: kept in memory, rebuilt from the store.
let enabled = DEFAULTS.enabled
let rotate: Rotate = DEFAULTS.rotate
let pool: string[] = []
let lastWord = ''
let lastSlot = ''
let shown = ''
// When the Spinner hook last ran: the timer redraws only while a spinner shows.
let spinnerAt = 0
let ticking = false
// The refresh loop: one at a time per session.
let running = false
const forced = new Set<string>()
const failed = new Map<string, number>()
let lastRequest = 0

// ---------- settings and cache in $.store ----------

async function loadSettings($: EngineInterface): Promise<Settings> {
  const raw = ((await $.store.get('settings')) ?? {}) as Partial<Settings>
  const books = Array.isArray(raw.books) ? raw.books.filter(id => BY_ID.has(id)) : DEFAULTS.books
  return {
    enabled: raw.enabled !== false,
    books,
    frequency: FREQUENCIES.includes(raw.frequency as Frequency) ? (raw.frequency as Frequency) : DEFAULTS.frequency,
    translation: raw.translation === 'webbe' ? 'webbe' : 'web',
    rotate: ROTATES.includes(raw.rotate as Rotate) ? (raw.rotate as Rotate) : DEFAULTS.rotate,
  }
}

async function saveSettings($: EngineInterface, settings: Settings) {
  await $.store.set('settings', settings)
  await loadPool($)
}

async function getCached($: EngineInterface, id: string): Promise<Cached | undefined> {
  const cached = (await $.store.get(`cache:${id}`)) as Cached | undefined
  return cached && Array.isArray(cached.phrases) ? cached : undefined
}

// Rebuild the in-memory pool from the ticked books cached in the chosen translation.
async function loadPool($: EngineInterface) {
  const settings = await loadSettings($)
  const counts: SpinnerView['counts'] = {}
  const next: string[] = []
  for (const id of settings.books) {
    const cached = await getCached($, id)
    if (!cached || cached.translation !== settings.translation) continue
    counts[id] = { n: cached.phrases.length, at: cached.at }
    next.push(...cached.phrases)
  }
  enabled = settings.enabled
  rotate = settings.rotate
  const wasEmpty = pool.length === 0
  pool = next
  // Phrases just arrived: redraw so a running spinner shows one now.
  if (wasEmpty && pool.length) $.ui.invalidate('ui.render')
  await update($, view, v => ({ ...v, settings, counts }))
  return settings
}

export function isStale(cached: Cached | undefined, settings: Settings, startedAt: number, now: number) {
  if (!cached || cached.translation !== settings.translation || cached.phrases.length === 0) return true
  switch (settings.frequency) {
    case 'session':
      return cached.at < startedAt
    case 'daily':
      return new Date(cached.at).toDateString() !== new Date(now).toDateString()
    case 'weekly':
      return now - cached.at >= 7 * DAY_MS
    case 'manual':
      return false
  }
}

// Several sessions share one store: the first to claim the lock fetches; the
// others pick its phrases up from the store on their next turn.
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

// ---------- fetching ----------

async function throttle($: EngineInterface) {
  const wait = lastRequest + GAP_MS - Date.now()
  if (wait > 0) await $.clock.sleep(wait)
  lastRequest = Date.now()
}

export function parseRefs(reply: string) {
  const seen = new Set<string>()
  const refs: { chapter: number; verse: number }[] = []
  for (const m of reply.matchAll(/(\d{1,3})\s*:\s*(\d{1,3})/g)) {
    const key = `${Number(m[1])}:${Number(m[2])}`
    if (seen.has(key)) continue
    seen.add(key)
    refs.push({ chapter: Number(m[1]), verse: Number(m[2]) })
  }
  return refs.slice(0, PER_BOOK)
}

async function pickRefs($: EngineInterface, book: Book) {
  const reply = await $.model.complete({
    model: MODEL,
    system: 'You know the Bible well and pick verses for short devotional quotes.',
    prompt: `Book: ${book.name}.

List up to ${PER_BOOK} of the most quotable verses of this book: verses people memorize and quote, that read as encouraging, wise, reverent or beautiful on their own. Prefer verses that hold a short, self-contained clause. Leave out genealogies, lists of names, ritual instructions, curses and violent lines. A short book may have fewer good verses: list only those.

Answer with a JSON array of "chapter:verse" strings, the most quotable first, and nothing else. Example: ["3:16", "1:1"]`,
    maxTokens: 800,
    effort: 'low',
    timeoutMs: 120_000,
  })
  if (!reply.isAnswered) throw new Error(`${MODEL} gave no answer (${reply.reason})`)
  return parseRefs(reply.text)
}

const clean = (text: string) => text.replace(/\s+/g, ' ').trim()

async function fetchChapter(
  $: EngineInterface,
  book: Book,
  chapter: number,
  verses: number[],
  translation: Translation,
): Promise<Verse[]> {
  const url = `${API}/${encodeURIComponent(`${book.id} ${chapter}:${verses.join(',')}`)}?translation=${translation}`
  for (let attempt = 0; attempt < 3; attempt++) {
    await throttle($)
    const response = await $.http.fetch(url)
    if (response.status === 429) {
      await $.clock.sleep(BACKOFF_MS)
      continue
    }
    if (!response.ok) return []
    const body = JSON.parse(response.text) as { verses?: { chapter: number; verse: number; text: string }[] }
    return (body.verses ?? []).map(v => ({ chapter: v.chapter, verse: v.verse, text: clean(v.text) }))
  }
  return []
}

// Curly quotes compared as straight ones; one character for one, so indexes match.
const fold = (text: string) => text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
const trim = (text: string) => text.replace(/^[\s"'“”‘’(—-]+/, '').replace(/[\s"'“”‘’,;:.!?)—-]+$/, '')

// The phrase as it stands in the verse, or undefined when it is not there.
export function locate(phrase: string, verse: string) {
  const want = fold(trim(clean(phrase)))
  if (!want) return undefined
  const at = fold(verse).indexOf(want)
  return at < 0 ? undefined : verse.slice(at, at + want.length)
}

// Fallback when the model's phrase is not in the verse: the whole verse if short,
// else its first clause of a good length.
export function firstClause(verse: string) {
  const whole = trim(verse)
  if (whole.length <= MAX_PHRASE) return whole
  // Sentences and clauses first; split at commas only when none fits.
  for (const split of [/[;:.!?—]/, /[;:.!?—]|, /]) {
    for (const part of verse.split(split)) {
      const t = trim(part)
      if (t.length >= 12 && t.length <= MAX_PHRASE) return t
    }
  }
  return undefined
}

async function pickPhrases($: EngineInterface, verses: Verse[]) {
  const reply = await $.model.complete({
    model: MODEL,
    system: 'You cut Bible verses into short phrases that read well on their own.',
    prompt: `For each numbered verse, give one phrase that:
- is copied exactly from that verse: the same words, spelling and capitals, contiguous;
- is at most ${MAX_PHRASE} characters long;
- reads well on its own, as an encouraging, wise or reverent line;
- has no punctuation at its end.

Answer with a JSON array of strings, one per verse, in the same order, and nothing else.

${verses.map((v, i) => `${i + 1}. ${v.text}`).join('\n')}`,
    maxTokens: 3000,
    effort: 'low',
    timeoutMs: 180_000,
  })
  if (!reply.isAnswered) return []
  const array = reply.text.match(/\[[\s\S]*\]/)
  if (!array) return []
  try {
    const parsed: unknown = JSON.parse(array[0])
    return Array.isArray(parsed) ? parsed.map(p => (typeof p === 'string' ? p : '')) : []
  } catch {
    return []
  }
}

export function entries(book: Book, verses: Verse[], picks: string[]) {
  const out: string[] = []
  verses.forEach((v, i) => {
    const found = picks[i] ? locate(picks[i], v.text) : undefined
    const phrase = found && found.length <= MAX_PHRASE ? found : firstClause(v.text)
    if (phrase) out.push(`${phrase} (${book.abbr} ${v.chapter}:${v.verse})`)
  })
  return out
}

async function fetchBook($: EngineInterface, book: Book, translation: Translation) {
  await setJob($, `${book.name}: ${MODEL} is picking verses…`)
  const refs = await pickRefs($, book)
  if (refs.length === 0) throw new Error(`no verse references in ${MODEL}'s answer`)

  const chapters = new Map<number, number[]>()
  for (const r of refs) chapters.set(r.chapter, [...(chapters.get(r.chapter) ?? []), r.verse])
  const byRef = new Map<string, Verse>()
  let done = 0
  for (const [chapter, verses] of chapters) {
    await setJob($, `${book.name}: fetching verses ${done}/${refs.length}…`)
    for (const v of await fetchChapter($, book, chapter, verses, translation)) byRef.set(`${v.chapter}:${v.verse}`, v)
    done += verses.length
  }
  const verses = refs.map(r => byRef.get(`${r.chapter}:${r.verse}`)).filter((v): v is Verse => !!v)
  if (verses.length === 0) throw new Error('bible-api.com returned none of the verses')

  await setJob($, `${book.name}: ${MODEL} is choosing phrases…`)
  return entries(book, verses, await pickPhrases($, verses))
}

// Refresh every ticked book that is stale (or forced), one at a time. Cheap when
// nothing is stale: a few store reads.
async function refresh($: EngineInterface) {
  if (running) return
  running = true
  const tried = new Set<string>()
  let claimed = false
  try {
    for (;;) {
      const settings = await loadSettings($)
      if (!settings.enabled && forced.size === 0) break
      const { startedAt } = await read($, view)
      let target: Book | undefined
      const candidates = [...settings.books, ...[...forced].filter(id => !settings.books.includes(id))]
      for (const id of candidates) {
        if (tried.has(id)) continue
        const isForced = forced.has(id)
        const lastFail = failed.get(id)
        if (!isForced && lastFail !== undefined && Date.now() - lastFail < RETRY_MS) continue
        if (isForced || isStale(await getCached($, id), settings, startedAt, Date.now())) {
          target = BY_ID.get(id)
          break
        }
      }
      if (!target) break
      // One session at a time fetches, for every book: the API's rate limit is per IP.
      if (!claimed && !(await claim($))) break
      claimed = true
      await $.store.set(LOCK_KEY, Date.now())
      tried.add(target.id)
      forced.delete(target.id)
      try {
        const phrases = await fetchBook($, target, settings.translation)
        if (phrases.length === 0) throw new Error('no phrases survived the checks')
        await $.store.set(`cache:${target.id}`, { at: Date.now(), translation: settings.translation, phrases })
        failed.delete(target.id)
        await setJob($, null, null)
      } catch (error) {
        failed.set(target.id, Date.now())
        await setJob($, null, `${target.name}: ${error instanceof Error ? error.message : String(error)}`)
      } finally {
        await loadPool($)
      }
    }
  } finally {
    if (claimed) await $.store.delete(LOCK_KEY)
    running = false
    await setJob($, null)
  }
}

// Background work runs from a timer callback, outside any hook: a hook's own
// time, $.clock.sleep included, is capped at 10 seconds, and a fetch takes a minute.
function kick($: EngineInterface) {
  $.clock.after(0, () => {
    if (!running) void sync($).catch(error => setJob($, null, String(error)))
  })
}

async function sync($: EngineInterface) {
  await loadPool($)
  if (enabled || forced.size) await refresh($)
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

async function refreshNow($: EngineInterface, ids?: string[]) {
  const settings = await loadSettings($)
  for (const id of ids ?? settings.books) forced.add(id)
  if (running) $.ui.toast('Refresh queued: a refresh is already running.')
  kick($)
}

function statusText(v: SpinnerView) {
  const s = v.settings
  const total = Object.values(v.counts).reduce((n, c) => n + c.n, 0)
  return [
    `Scripture spinner: ${s.enabled ? 'on' : 'off'}`,
    `Books: ${s.books.map(id => BY_ID.get(id)?.name ?? id).join(', ') || 'none'}`,
    `New phrases: ${FREQUENCY_LABEL[s.frequency]} · ${TRANSLATION_LABEL[s.translation]}`,
    `Phrase changes: ${ROTATE_LABEL(s.rotate)}`,
    `Phrases ready: ${total}`,
  ].join('\n')
}

const age = (at: number) => {
  const hours = Math.floor((Date.now() - at) / 3_600_000)
  return hours < 1 ? 'just now' : hours < 48 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`
}

// ---------- hooks ----------

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: NAME,
      description: 'Scripture spinner: pick Bible books, refresh rate and translation',
      immediate: true,
    })
    const { startedAt } = await read($, view)
    if (!startedAt) await update($, view, v => ({ ...v, startedAt: Date.now() }))
    await loadPool($)
    if (!ticking) ticking = true
    else return next(e)
    $.clock.every(TICK_MS, () => {
      // Redraw the spinner when its phrase is due to change, only while a
      // spinner has drawn lately, so an idle session does nothing.
      if (enabled && typeof rotate === 'number' && rotate > 0 && Date.now() - spinnerAt < 3 * TICK_MS) {
        $.ui.invalidate('ui.render')
      }
    })
    return next(e)
  })

  // The line that animates while a turn runs: one phrase per turn, from memory only.
  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    spinnerAt = Date.now()
    const isNewTurn = e.props.word !== lastWord
    lastWord = e.props.word
    // A new phrase each turn, and within one at each step or each `rotate` seconds.
    // Typing a tool's input and running it count as one step.
    const step = e.props.mode === 'tool-input' ? 'tool-use' : e.props.mode
    const slot =
      rotate === 'step'
        ? `${e.props.word}|${step}`
        : rotate
          ? `${e.props.word}|${Math.floor(Date.now() / (rotate * 1000))}`
          : e.props.word
    // A new slot, or phrases arrived mid-turn after an empty start: pick one.
    if (slot !== lastSlot || (!shown && pool.length)) {
      lastSlot = slot
      shown = pool[Math.floor(Math.random() * pool.length)] ?? ''
    }
    // Once per turn: pick up what other sessions fetched or changed, then refresh
    // stale books in the background.
    if (isNewTurn) kick($)
    if (!enabled || !shown || e.props.message) return next(e)
    return next({ ...e, props: { ...e.props, word: shown } })
  })

  on('command.run', { command: NAME }, async $ => {
    await loadPool($)
    // focus + closeOnEscape + holdToasts: the pane behaves as a dialog.
    const { isPlaced } = await $.ui.open({
      id: NAME,
      title: 'Scripture spinner',
      focus: true,
      closeOnEscape: true,
      holdToasts: true,
      rows: 36,
    })
    if (isPlaced) return { text: 'Scripture spinner settings opened.', isTextDisplayOnly: true }
    // No surface to draw on (claude -p): answer with the status as text.
    await $.ui.close({ id: NAME })
    return { text: statusText(await read($, view)) }
  })

  on('ui.render', { component: 'Pane', requestId: NAME }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const v = await read($, view)
    const s = v.settings
    const room = e.props.bodyColumns ?? 80
    const cardWidth = Math.max(40, Math.min(96, room - 2))
    const total = Object.values(v.counts).reduce((n, c) => n + c.n, 0)
    const sample = pool.slice(0, 3)

    return (
      <Box flexDirection="column" alignItems="center" width="100%">
        <Box flexDirection="column" width={cardWidth} borderStyle="round" borderColor="suggestion" paddingX={2} paddingY={1}>
          <Text bold>Scripture spinner</Text>
          <Text dimColor>Bible phrases in place of the spinner verbs · text from bible-api.com · picks by {MODEL}</Text>

          <Box flexDirection="column" marginTop={1}>
            <Button key="toggle" hotkey="t" plain autoFocus label={`Spinner: ${s.enabled ? 'on' : 'off'}`} onPress={() => void change($, { enabled: !s.enabled })} />
            <Button
              key="frequency"
              hotkey="f"
              plain
              label={`New phrases: ${FREQUENCY_LABEL[s.frequency]}`}
              onPress={() => void change($, { frequency: FREQUENCIES[(FREQUENCIES.indexOf(s.frequency) + 1) % FREQUENCIES.length] })}
            />
            <Button
              key="translation"
              hotkey="w"
              plain
              label={`Translation: ${TRANSLATION_LABEL[s.translation]}`}
              onPress={() => void change($, { translation: s.translation === 'web' ? 'webbe' : 'web' })}
            />
            <Button
              key="rotate"
              hotkey="c"
              plain
              label={`Phrase changes: ${ROTATE_LABEL(s.rotate)}`}
              onPress={() => void change($, { rotate: ROTATES[(ROTATES.indexOf(s.rotate) + 1) % ROTATES.length] })}
            />
            <Button key="refresh" hotkey="r" plain label="Refresh now" onPress={() => void refreshNow($)} />
          </Box>

          <Box flexDirection="column" marginTop={1}>
            <Text>
              Phrases ready: <Text bold>{total}</Text> from {Object.keys(v.counts).length} of {s.books.length} ticked books
            </Text>
            {v.job && <Text color="suggestion">{v.job}</Text>}
            {v.error && <Text color="error">{v.error}</Text>}
            {sample.map((phrase, i) => (
              <Text key={`sample-${i}`} dimColor>
                {'  '}
                {phrase}
              </Text>
            ))}
          </Box>

          <Box flexDirection="column" marginTop={1}>
            <Text bold>Books</Text>
            {GROUPS.map(group => (
              <Box key={`group-${group.name}`} flexDirection="column">
                <Text dimColor>{group.name}</Text>
                <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
                  {group.books.map(b => {
                    const ticked = s.books.includes(b.id)
                    const c = v.counts[b.id]
                    const note = ticked ? (c ? ` ${c.n} · ${age(c.at)}` : ' pending') : ''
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

          <Box marginTop={1}>
            <Text dimColor>t on/off · f new phrases · w translation · c phrase changes · r refresh now · Tab and Enter tick books · Esc close</Text>
          </Box>
        </Box>
      </Box>
    )
  })
}
