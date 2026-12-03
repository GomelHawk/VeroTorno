import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Pane, View } from '../types'
import { copyText, goTo, hayOf, keyOf, matches, oneLine, promptsOf, targetsOf, trigger, triggerOf } from './history'
import type { ApiLike, Prompt } from './history'
import {
  MOVE_LABELS,
  REMOVE_LABELS,
  REPLACE_NO,
  REPLACE_QUESTION,
  REPLACE_YES,
  RESTART_NOTE,
  cacheDirOf,
  fillRefusedToast,
  legacyBand,
  legacyCopies,
  legacyMarkdown,
  legacyToast,
  moveSteps,
  removeSteps,
  sourceOf,
  stoppedBand,
  stoppedMarkdown,
  stoppedToast,
} from './source-check'
import type { LegacyCopy, ScopeSettings, Source } from './source-check'

// VeroTorno - Find. Click. Go.
// Lists your prompts in this session with the start of each answer, so one click takes you back to any of them.
//
// This module is the part every Vero plugin shares: the source check and its stopped
// mode, the command, the band above the prompt. Add your hooks below "the plugin's own
// hooks"; every one of them starts with `if (isStopped(v)) return next(e)`.

const PLUGIN = 'vero-torno'
const DISPLAY = 'VeroTorno'
// What the move leaves in place, for the stopped message: a phrase such as
// "VeroTorno's cache lives in ~/.cache/vero-torno". `undefined` when the plugin keeps nothing.
const KEEPS: string | undefined = undefined

const TOAST = {
  error: 'VeroTorno could not do that.',
  unreadable: 'VeroTorno could not read the list of prompts.',
  paused: 'VeroTorno is paused: see the band above the prompt.',
  copied: 'VeroTorno: the prompt is copied.',
  notCopied: 'VeroTorno could not copy: this surface has no clipboard it can reach.',
}

// Claude Code Desktop does not let a plugin scroll the chat (`transcript not scrollable
// here`): there the list has no Go and no Latest, says so, and offers Copy instead.
const APP_NOTE =
  "The desktop app does not let a plugin scroll the chat. Find the prompt here, then use the app's own search (ctrl+f) to reach it: Copy puts the prompt's text on the clipboard."

const INITIAL: View = { source: { kind: 'dev' } }
const view = atom({ plugin: 'vero-torno', key: 'view' } as const, INITIAL)

// The pane: its filter, the prompts seen as they were sent, a counter a finished turn
// bumps so the list is drawn again.
const PANE = 'vero-torno'
// Every key the pane draws starts with the plugin's key, so no two plugins' keys clash.
const KEY = 'vero-torno-'
const TITLE = 'VeroTorno'
const EMPTY_PANE: Pane = { filter: '', typed: [], turns: 0 }
const pane = atom({ plugin: 'vero-torno', key: 'pane' } as const, EMPTY_PANE)
// The id each user row of the chat is drawn under, by its text (`keyOf`). A drawing may
// not write state, so this lives in the module and fills again as rows are drawn after a
// reload; Go looks a row up here when it is pressed.
const drawnRows = new Map<string, string>()
// How many messages the pane reads back; how many sent prompts and drawn rows it keeps.
const MAX_MESSAGES = 4096
const MAX_KEPT = 1000

// The list as last worked out, and what it was worked out from: a filter keystroke
// draws the pane again and only filters it. A row keeps what it draws, the prompt's
// `keyOf` for Go (a prompt typed mid-turn whose key no other listed prompt shares; else
// ''), what Copy takes (`copyText`) and what the filter looks in; never the whole prompt.
type Row = Pick<Prompt, 'answer'> & { n: number; line: string; copy: string; target: string; key: string; hay: string }
let listed: { from: string; rows: Row[]; latest?: string } | undefined

// A new session or turn starts from nothing, except where this copy came from: that is
// re-read, never forgotten.
const reset = ($: EngineInterface) => update($, view, cur => ({ ...INITIAL, source: cur.source, legacy: cur.legacy }))

// --- the source check -------------------------------------------------------------------
// VeroTorno works only when installed from VeroPlugins (the `vero-plugins` marketplace) or
// loaded as a development copy. A copy from any other marketplace is stopped: every hook
// passes through, and the band above the prompt holds the commands that move it. A home
// copy beside an older copy of itself (enabled in the settings under another marketplace)
// stops too, so two copies never act together.

async function checkSource($: EngineInterface): Promise<{ source: Source; legacy?: LegacyCopy }> {
  try {
    let root = $.plugin.root
    let source = sourceOf(root)
    if (source.kind === 'dev') {
      // the test seam: only a development copy consults it, so no installed copy can opt out
      const testRoot = await $.env.get('VERO_TEST_ROOT')
      if (testRoot) source = sourceOf((root = testRoot))
    }
    if (source.kind !== 'home') return { source }
    const sources: ScopeSettings[] = []
    for (const scope of ['user', 'project', 'local'] as const) {
      sources.push({ scope, settings: await $.settings.read({ source: scope }).catch(() => undefined) })
    }
    // an old copy counts only when its install folder exists: a settings line alone never pauses
    for (const legacy of legacyCopies(PLUGIN, sources)) {
      const dir = cacheDirOf(root, legacy.marketplace, PLUGIN)
      if (dir !== undefined && (await $.fs.exists(dir).catch(() => false))) return { source, legacy }
    }
    return { source }
  } catch {
    return { source: { kind: 'dev' } }
  }
}

const isStopped = (v: View) => v.source.kind === 'foreign' || v.legacy !== undefined

// While a copy works, its source is re-read at most this often: another copy appearing
// beside it mid-session is rare, and the band tells the person to restart anyway. A
// stopped copy re-reads on every turn, so the old copy's removal is seen at the next Enter.
const RECHECK_MS = 10_000
let checkedAt = -Infinity

async function refreshSource($: EngineInterface, isForced: boolean): Promise<{ source: Source; legacy?: LegacyCopy }> {
  const v = await read($, view)
  const now = await $.clock.now()
  if (!isForced && !isStopped(v) && now - checkedAt < RECHECK_MS) return { source: v.source, legacy: v.legacy }
  checkedAt = now
  return checkSource($)
}

// The stopped message: the command's answer.
function stoppedMessage(v: View): string {
  if (v.legacy !== undefined) return legacyMarkdown(DISPLAY, PLUGIN, v.legacy)
  return stoppedMarkdown(DISPLAY, PLUGIN, v.source.kind === 'foreign' ? v.source.marketplace : '', KEEPS)
}

// Puts one move command into the prompt box, for the person to press Enter on. A draft
// already there is never overwritten without asking.
async function fillCommand($: EngineInterface, command: string, isConfirmed = false) {
  if (!isConfirmed) {
    const { text } = await $.prompt.read()
    if (text.trim() !== '' && text !== command) {
      await update($, view, cur => ({ ...cur, confirmingFill: command }))
      return
    }
  }
  await update($, view, cur => ({ ...cur, confirmingFill: undefined }))
  const filled = await $.prompt.fill({ text: command, mode: 'replace' })
  if (!filled.isFilled) $.ui.toast(fillRefusedToast(DISPLAY))
}

// Every press runs through here, so a failure is a toast rather than an unhandled
// rejection.
const pressed = ($: EngineInterface, work: () => Promise<unknown>) => () => {
  void work().catch(() => $.ui.toast(TOAST.error))
}

// What `/vero-torno` answers while the plugin works: the name, the slogan, what it does.
// Extend it with the plugin's state and its options' values.
function statusText(what: string): string {
  return [
    '**VeroTorno** - *Find. Click. Go.*',
    '',
    'Lists your prompts in this session with the start of each answer, so one click takes you back to any of them.',
    '',
    `Type \`${what}\` in an empty prompt box, or run \`/vero-torno\`: a pane lists your prompts, newest first, each ` +
      "with the first sentence of Claude's answer. **Go** scrolls the chat to that prompt, **Latest** to the " +
      'end of the conversation, and the box at the top filters the list. Esc closes the pane.',
    '',
    'Options (change them in `/config`):',
    `- \`trigger\`: **${what}** - what opens the pane; two to four punctuation characters, not \`@@\`, \`##\`, \`//\` or \`--\``,
  ].join('\n')
}

async function openPane($: EngineInterface) {
  await update($, pane, cur => ({ ...cur, filter: '' }))
  return $.ui.open({ id: PANE, title: TITLE, focus: true, closeOnEscape: true })
}

export const register: Register = (on, config) => {
  const what = triggerOf(config.trigger)

  // Each step fails quiet: the session starts whatever happens here.
  on('session.start', async ($, e, next) => {
    const { source, legacy } = await refreshSource($, true).catch(() => ({ source: INITIAL.source, legacy: undefined }))
    await update($, view, () => ({ ...INITIAL, source, legacy })).catch(() => undefined)
    await $.command
      .register({
        name: 'vero-torno',
        description: 'VeroTorno: opens the list of your prompts in this session; describes the plugin',
      })
      .catch(() => undefined)
    // stopped: the command answers, the band says how to move; nothing else happens
    if (legacy !== undefined) $.ui.toast(legacyToast(DISPLAY, legacy), { timeoutMs: 8000 })
    else if (source.kind === 'foreign') $.ui.toast(stoppedToast(DISPLAY, source.marketplace), { timeoutMs: 8000 })
    return next(e)
  })

  // A /clear ends the conversation with no session.start after it, and the plugin goes
  // on: reset only what belongs to the conversation, keep what a later hook needs (the
  // source, an open pane's content), and never leave a pane open without its content.
  on('session.end', async ($, e, next) => {
    const done = await next(e)
    await reset($).catch(() => undefined)
    // a /clear starts a new conversation: its prompts start over
    await update($, pane, () => EMPTY_PANE).catch(() => undefined)
    drawnRows.clear()
    listed = undefined
    return done
  })

  // The source is read again each turn: an install or uninstall mid-session is picked up
  // here (every turn while stopped, at most every 10 s while working).
  on('turn.start', async ($, e, next) => {
    try {
      const { source, legacy } = await refreshSource($, false)
      // written only when it changed: every row of the chat draws from it
      const fresh: View = { ...INITIAL, source, legacy }
      if (JSON.stringify(await read($, view)) !== JSON.stringify(fresh)) await update($, view, () => fresh)
    } catch {
      // the turn starts whatever happens here
    }
    return next(e)
  })

  on('command.run', { command: 'vero-torno' }, async ($) => {
    const v = await read($, view)
    if (isStopped(v)) return { text: stoppedMessage(v) }
    await openPane($).catch(() => $.ui.toast(TOAST.error))
    return { text: statusText(what) }
  }).catch(() => ({ text: TOAST.error }))

  // The band above the prompt: nothing, unless this copy is stopped. Then the reason and
  // the buttons that put the move commands into the prompt box, with what the plugins
  // beneath drew kept under it. No ×: the row stays until the copy is moved.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const v = await read($, view)
    if (e.props.hasSurvey || !isStopped(v)) return next(e)
    const { Box, Text, Button } = $.ui.resolve(e)
    const below = await next(e)
    const legacy = v.legacy
    const marketplace = v.source.kind === 'foreign' ? v.source.marketplace : ''
    const fill = (command: string, isConfirmed = false) => pressed($, () => fillCommand($, command, isConfirmed))

    const buttons =
      v.confirmingFill !== undefined ? (
        <Box flexDirection="row" gap={1}>
          <Text>{REPLACE_QUESTION}</Text>
          <Button key="vero-torno-move:replace" variant="primary" onPress={fill(v.confirmingFill, true)}>
            {REPLACE_YES}
          </Button>
          <Button key="vero-torno-move:cancel" onPress={pressed($, () => update($, view, cur => ({ ...cur, confirmingFill: undefined })))}>
            {REPLACE_NO}
          </Button>
        </Box>
      ) : legacy !== undefined ? (
        <Box flexDirection="row" gap={2}>
          {removeSteps(PLUGIN, legacy).map((command, i) => (
            <Button key={`vero-torno-move:remove-${i + 1}`} onPress={fill(command)}>
              {REMOVE_LABELS[i]}
            </Button>
          ))}
          <Text dimColor>{RESTART_NOTE}</Text>
        </Box>
      ) : (
        <Box flexDirection="row" gap={2}>
          {moveSteps(PLUGIN, marketplace).map((command, i) => (
            <Button key={`vero-torno-move:${i + 1}`} onPress={fill(command)}>
              {MOVE_LABELS[i]}
            </Button>
          ))}
          <Text dimColor>{RESTART_NOTE}</Text>
        </Box>
      )

    return (
      <Box flexDirection="column">
        <Text>{legacy !== undefined ? legacyBand(DISPLAY, legacy) : stoppedBand(DISPLAY, marketplace)}</Text>
        {buttons}
        {below}
      </Box>
    )
  }).catch(($, e, next) => next(e))

  // --- the plugin's own hooks ----------------------------------------------------------

  // The trigger, typed into a box holding nothing else: the box is left empty and the
  // pane opens a moment later, once the editor has drawn that, so the pane gets the keys.
  // Anywhere else the trigger is typed as usual.
  on('prompt.edit', async ($, e, next) => {
    const v = await read($, view)
    if (isStopped(v)) return next(e)
    const box = trigger(e, what)
    if (box === undefined) return next(e)
    void $.clock
      .sleep(50)
      .then(() => openPane($))
      .catch(() => $.ui.toast(TOAST.error))
    return box
  }).catch(($, e, next) => next(e))

  // Each prompt the person sends is remembered as sent (its folded start): what tells
  // their prompts from the texts Claude Code adds in their name. Nothing about the prompt
  // changes, and a failure here never holds it back.
  on('prompt.submit', async ($, e, next) => {
    const v = await read($, view)
    if (isStopped(v) || e.isMeta || e.command !== undefined) return next(e)
    const done = await next(e)
    // what entered is what the chat's row holds, whatever a hook beneath made of it
    if ((e.origin.kind === 'composer' || e.origin.kind === 'bridge') && done.drop === undefined && done.text.trim() !== '') {
      const key = keyOf(done.text)
      await update($, pane, cur => ({ ...cur, typed: [...cur.typed.slice(1 - MAX_KEPT), key] })).catch(() => undefined)
    }
    return done
  }).catch(($, e, next) => next(e))

  // Each user row of the chat: the id it is drawn under, so Go can reach a prompt typed
  // while Claude worked (it has no stored message of its own). The row is drawn as is.
  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const v = await read($, view)
    if (isStopped(v)) return next(e)
    const key = keyOf(e.props.text)
    if (key !== '' && e.requestId && drawnRows.get(key) !== e.requestId) {
      drawnRows.delete(key)
      drawnRows.set(key, e.requestId)
      if (drawnRows.size > MAX_KEPT) drawnRows.delete(drawnRows.keys().next().value!)
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  // A finished turn has a new answer: the pane is drawn again.
  on('turn.complete', async ($, e, next) => {
    const v = await read($, view)
    if (isStopped(v)) return next(e)
    const done = await next(e)
    if (e.agentId === undefined) await update($, pane, cur => ({ ...cur, turns: cur.turns + 1 })).catch(() => undefined)
    return done
  }).catch(($, e, next) => next(e))

  // The pane: the filter, Latest, then the prompts, newest first, each with Go and the
  // first sentence of its answer. The list is worked out again only when what it comes
  // from changed: a finished turn, a prompt sent, a new newest row. A list that cannot be
  // read is one dim line.
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const table = $.ui.resolve(e)
    const { Box, Text, Button } = table
    const v = await read($, view)
    if (isStopped(v)) return <Text dimColor>{TOAST.paused}</Text>
    const p = await read($, pane)
    const newest = await $.session.messages({ last: 1 })
    const latest = Array.isArray(newest) ? newest.at(-1)?.uuid : undefined
    const from = [p.turns, p.typed.length, p.typed.at(-1), latest].join('|')
    if (listed?.from !== from) {
      const api = await $.session.messages({ as: 'api', last: MAX_MESSAGES })
      const stored = await $.session.messages({ last: MAX_MESSAGES })
      const prompts = promptsOf(Array.isArray(api) ? (api as ApiLike[]) : [], new Set(p.typed))
      const targets = targetsOf(prompts, Array.isArray(stored) ? stored : [])
      const keys = prompts.map(one => keyOf(one.text))
      const alike = new Map<string, number>()
      for (const key of keys) alike.set(key, (alike.get(key) ?? 0) + 1)
      // only a prompt typed mid-turn, alone with its key in the list, is looked up by its drawn row
      const keyFor = (one: Prompt, i: number) => (one.isMidTurn && alike.get(keys[i]!) === 1 ? keys[i]! : '')
      const rows = prompts
        .map((one, i) => ({ n: i + 1, line: oneLine(one.text, 200), copy: copyText(one.text), answer: one.answer, target: targets[i]!, key: keyFor(one, i), hay: hayOf(one) }))
        .reverse()
      listed = { from, rows, latest }
    }
    const all = listed.rows
    const rows = all.filter(one => matches(one.hay, p.filter))
    // a prompt typed mid-turn goes to the row drawn under its text, looked up at the press
    // The press waits for the scroll (the promise is the handler's answer): Claude Code
    // moves a transcript row only while the call answers the person's own input.
    const go =
      (target: string, block: 'start' | 'end' = 'start', key = '') =>
      () =>
        goTo(target || (drawnRows.get(key) ?? ''), block, args => $.ui.scroll(args), text => $.ui.toast(text)).catch(() => $.ui.toast(TOAST.error))
    const isApp = e.surface === 'desktop'
    const copy = (text: string) => () =>
      $.ui
        .copy({ text, surface: e.surface })
        .then(done => $.ui.toast(done.isCopied ? TOAST.copied : TOAST.notCopied))
        .catch(() => $.ui.toast(TOAST.error))
    return (
      <Box flexDirection="column">
        {'Input' in table && (
          <table.Input
            key={`${KEY}filter`}
            placeholder="type to filter prompts and answers"
            value={p.filter}
            {...(isApp ? {} : { submitLabel: 'go' })}
            autoFocus
            onInput={value => void update($, pane, cur => ({ ...cur, filter: value })).catch(() => $.ui.toast(TOAST.error))}
            onSubmit={value => {
              const hit = isApp ? undefined : all.find(one => matches(one.hay, value))
              return hit !== undefined ? go(hit.target, 'start', hit.key)() : undefined
            }}
          />
        )}
        {isApp && <Text dimColor>{APP_NOTE}</Text>}
        {!isApp && listed.latest !== undefined && (
          <Button key={`${KEY}latest`} hotkey="l" onPress={go(listed.latest, 'end')}>
            ⤓ Latest
          </Button>
        )}
        {rows.length === 0 && <Text dimColor>{all.length === 0 ? 'No prompts yet.' : 'Nothing matches.'}</Text>}
        {rows.map(one => (
          <Box key={`${KEY}row-${one.n}`} flexDirection="column" marginTop={1}>
            <Box flexDirection="row" gap={1}>
              {isApp ? (
                <Button key={`${KEY}copy-${one.n}`} onPress={copy(one.copy)}>
                  Copy
                </Button>
              ) : (
                <Button key={`${KEY}go-${one.n}`} onPress={go(one.target, 'start', one.key)}>
                  Go
                </Button>
              )}
              <Text bold>
                {one.n}. {one.line}
              </Text>
            </Box>
            {one.answer !== '' && <Text dimColor>   ↳ {one.answer}</Text>}
          </Box>
        ))}
      </Box>
    )
  }).catch(($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text dimColor>{TOAST.unreadable}</Text>
  })
}
