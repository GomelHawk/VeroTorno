// The pure rules of VeroTorno: what opens the pane, which user texts are the person's
// prompts, what the short answer to each is, which chat row a prompt's Go scrolls to.

export const DEFAULT_TRIGGER = '~~'

// The `trigger` option: two to four punctuation characters, never holding VeroInserto's
// `@@` or VeroToDo's `##`, nor `//` or `--`, which start a path, a link or a flag;
// anything else is the default.
const TRIGGER = /^[!-/:-@[-`{-~]{2,4}$/
export function triggerOf(option: unknown): string {
  if (typeof option !== 'string') return DEFAULT_TRIGGER
  const text = option.trim()
  return TRIGGER.test(text) && !['@@', '##', '//', '--'].some(s => text.includes(s)) ? text : DEFAULT_TRIGGER
}

// One edit in the prompt box that completes the trigger in a box holding nothing else:
// the box left empty. With anything else in the box the trigger is typed as usual.
export function trigger(
  e: { text: string; start: number; end: number; inputText: string },
  what = DEFAULT_TRIGGER,
): { text: string; cursor: number } | undefined {
  const head = what.slice(0, -1)
  if (e.inputText !== what.slice(-1) || e.start !== e.end || e.start !== head.length || e.text !== head) return undefined
  return { text: '', cursor: 0 }
}

// Text with every run of white space as one space: how two copies of a prompt compare.
export const norm = (text: string) => text.replace(/\s+/g, ' ').trim()

// What the plugin keeps of a prompt to know it again: its folded start. Only the start is
// folded, so a long paste costs no more than a short prompt.
export const keyOf = (text: string) => norm(text.trimStart().slice(0, 400)).slice(0, 100)

// Terminal colour and cursor codes, then every other control or format character but the
// zero-width joiner, which holds a joined emoji together.
const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[ -/]*[0-~])|\u009b[0-?]*[ -/]*[@-~]/g
const HIDDEN = /[\p{Cc}\p{Cs}\u2028\u2029]|(?!\u200d)\p{Cf}/gu

// A text as the pane draws it: escape codes out, control and format characters as
// spaces, runs of spaces one, at most `max` characters.
export function cleaned(text: string, max: number): string {
  const flat = text.replace(ESCAPES, '').replace(HIDDEN, ' ').replace(/\s+/g, ' ').trim()
  if (flat.length <= max) return flat
  const chars = Array.from(flat)
  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : flat
}

// How much of a text the pane looks at for one line of it, and the filter in a prompt.
export const LOOKED_AT = 4000

// The first line that is not empty, cleaned and cut to `max` characters.
export function oneLine(text: string, max: number): string {
  const line = text.split('\n', 1000).find(l => cleaned(l.slice(0, LOOKED_AT), Infinity) !== '') ?? ''
  return cleaned(line.slice(0, LOOKED_AT), max)
}

// A prompt's text for the clipboard: cleaned, on one line, its first COPY_CHARS characters
// with no mark where it was cut - enough to search for, never the whole of a long paste.
export const COPY_CHARS = 2000
export function copyText(text: string): string {
  return Array.from(cleaned(text.slice(0, LOOKED_AT), Infinity)).slice(0, COPY_CHARS).join('')
}

// The first sentence of a text, cleaned, on one line, cut to 140 characters.
export function firstSentence(text: string): string {
  const flat = cleaned(text.slice(0, LOOKED_AT), Infinity)
  const m = flat.match(/^.*?[.!?](\s|$)/)
  return cleaned(m ? m[0] : flat, 140)
}

// User-role texts Claude Code writes, not the person: reminders and tags, notifications,
// an image's path or size, a loaded skill, hook feedback, another session's message.
const ENGINE_TEXT =
  /^(<|\[SYSTEM NOTIFICATION|\[Image: |\[Your previous response|Base directory for this skill:|Stop hook feedback:|A session-scoped Stop hook|Another Claude session sent a message:)/

// The summary a compaction leaves where the conversation before it was, after at most
// one marker line.
const COMPACTED = /^(?:.*\n)?This session is being continued from a previous conversation/

// A prompt typed while Claude worked reaches the conversation inside this frame.
const MID_TURN_OPENER = 'The user sent a new message while you were working:\n'
const MID_TURN_CLOSER = '\n\nThis is how Claude Code surfaces'

// The prompt inside the mid-turn frame, or undefined: two plain searches, no backtracking.
function midTurnOf(text: string): string | undefined {
  const at = text.indexOf(MID_TURN_OPENER)
  if (at < 0) return undefined
  const from = at + MID_TURN_OPENER.length
  const end = text.indexOf(MID_TURN_CLOSER, from)
  return end < 0 ? undefined : text.slice(from, end)
}

export type Block = { type: string; [field: string]: unknown }
export type ApiLike = { role: string; content: readonly Block[] }

// One user block's text, a prompt typed mid-turn taken out of its frame, or undefined.
function textOf(b: Block): { text: string; isMidTurn: boolean } | undefined {
  if (b.type !== 'text' || typeof b.text !== 'string') return undefined
  const mid = midTurnOf(b.text)
  const text = (mid ?? b.text).trim()
  return text !== '' ? { text, isMidTurn: mid !== undefined } : undefined
}

const isEngineText = (t: string) => ENGINE_TEXT.test(t) || COMPACTED.test(t)

// One user block as a prompt's text, or undefined.
export function promptOf(b: Block): string | undefined {
  const t = textOf(b)
  return t !== undefined && (t.isMidTurn || !isEngineText(t.text)) ? t.text : undefined
}

const isNotice = (b: Block) => b.type === 'text' && typeof b.text === 'string' && /<task-notification>|\[SYSTEM NOTIFICATION/.test(b.text)

// What the person sees of an assistant block: its text, or a progress note's text.
function shownOf(b: Block): string {
  if (b.type === 'text' && typeof b.text === 'string') return b.text
  if (b.type === 'thinking' && typeof b.thinking === 'string') return b.thinking
  return ''
}

// A prompt typed mid-turn is marked: it has no stored row of its own.
export type Prompt = { text: string; answer: string; isMidTurn?: true }

// The person's prompts in order, each with the first sentence Claude showed after it.
// `typed` holds the prompts seen as they were sent (`keyOf`): one of those is a prompt
// however it opens, and from the first of them on only those count; before it (sent
// before the plugin loaded) the engine's own texts are told apart by how they open. A
// notification between a prompt and Claude's text ends that prompt's turn, so the reply
// to the notification is not taken for its answer.
export function promptsOf(messages: readonly ApiLike[], typed: ReadonlySet<string> = new Set()): Prompt[] {
  const out: Prompt[] = []
  let current: Prompt | undefined
  let isExact = false
  for (const m of messages) {
    for (const b of m.content) {
      if (m.role === 'user') {
        const t = textOf(b)
        const isTyped = t !== undefined && typed.has(keyOf(t.text))
        if (isTyped) isExact = true
        const isPrompt = t !== undefined && (isTyped || (!isExact && (t.isMidTurn || !isEngineText(t.text))))
        if (isPrompt) out.push((current = t.isMidTurn ? { text: t.text, answer: '', isMidTurn: true } : { text: t.text, answer: '' }))
        else if (isNotice(b)) current = undefined
      } else if (current && current.answer === '') {
        const shown = shownOf(b).trim()
        if (shown !== '') current.answer = firstSentence(shown)
      }
    }
  }
  return out
}

// The image marks the engine stores after a prompt's text, as `norm` folds them.
const ATTACHED = /(?: \[Image #\d+\])+$/

// Where each prompt's chat row is: an order-preserving match of the prompts to the stored
// user rows, made from the newest end, where both lists end (the oldest prompts may lie
// before the first stored row). Each prompt takes the nearest row that holds its text
// (whole, or followed by what was attached to it) below the row the newer prompt took, so
// rows follow the prompts' order and a prompt never takes a newer prompt's row; and above
// the nearest row holding the older prompt's own text (exactly, or followed by its image
// marks) when that text differs, so a prompt whose own row is missing never takes an older
// prompt's, but for one of the same text. An older prompt with no such row below, or with
// the same text, sets no bound: the next older one does. Else '' (Go then says the row is
// not drawn). A prompt typed mid-turn has no stored row: it searches none and bounds no
// other prompt's search.
export function targetsOf(prompts: readonly Prompt[], stored: readonly { role: string; text: string; uuid?: string }[]): string[] {
  const rows = stored.flatMap(m => (m.role === 'user' && m.uuid !== undefined ? [{ uuid: m.uuid, text: norm(m.text) }] : []))
  // where each text stands as a whole row, or with the image marks a prompt's row carries
  // after it, in order
  const whole = new Map<string, number[]>()
  const note = (text: string, i: number) => {
    const at = whole.get(text)
    if (at === undefined) whole.set(text, [i])
    else at.push(i)
  }
  rows.forEach((r, i) => {
    note(r.text, i)
    const bare = r.text.replace(ATTACHED, '')
    if (bare !== r.text && bare !== '') note(bare, i)
  })
  // the last row below `to` holding `text` as its own, or -1
  const wholeBelow = (text: string, to: number) => {
    const at = whole.get(text) ?? []
    let lo = 0
    let hi = at.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (at[mid]! < to) lo = mid + 1
      else hi = mid
    }
    return lo > 0 ? at[lo - 1]! : -1
  }
  const texts = prompts.map(p => (p.isMidTurn ? '' : norm(p.text)))
  const out = prompts.map(() => '')
  let to = rows.length
  for (let n = prompts.length - 1; n >= 0; n--) {
    const t = texts[n]!
    if (t === '') continue
    let floor = -1
    for (let k = n - 1; k >= 0; k--) {
      if (texts[k] === '' || texts[k] === t) continue
      floor = wholeBelow(texts[k]!, to)
      if (floor >= 0) break
    }
    for (let i = to - 1; i > floor; i--) {
      if (!rows[i]!.text.startsWith(t)) continue
      out[n] = rows[i]!.uuid
      to = i
      break
    }
  }
  return out
}
// What a filter looks in: the prompt as far as the pane looks at it, and its answer, in
// lower case.
export const hayOf = (p: Prompt) => `${p.text.slice(0, LOOKED_AT)}\n${p.answer}`.toLowerCase()

// The rows a filter keeps: its words found in the prompt or the answer, any case.
export function matches(hay: string, filter: string): boolean {
  const f = filter.trim().toLowerCase()
  return f === '' || hay.includes(f)
}

export const GO_TOAST = {
  notDrawn: 'VeroTorno cannot find that prompt in the chat. If you typed it while Claude was working, scroll near it once and press Go again.',
  // with the reason Claude Code gives, on one short line, so a surface that refuses names why
  cannotScroll: (why: string) => {
    const reason = [...why].filter(ch => ch >= ' ' && ch !== '\u007f').join('').trim().slice(0, 80)
    return reason === '' ? 'VeroTorno: the chat cannot scroll there.' : `VeroTorno: the chat cannot scroll there (${reason}).`
  },
}

// What Go does: scrolls the chat to the row, or says why it cannot.
export async function goTo(
  target: string,
  block: 'start' | 'end',
  scroll: (args: { to: { requestId: string }; block: 'start' | 'end' }) => Promise<{ deny?: string }>,
  toast: (text: string) => void,
): Promise<void> {
  if (target === '') return toast(GO_TOAST.notDrawn)
  const moved = await scroll({ to: { requestId: target }, block })
  if (moved.deny !== undefined) toast(GO_TOAST.cannotScroll(moved.deny))
}
