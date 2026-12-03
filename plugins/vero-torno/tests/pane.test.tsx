import { describe, expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { On, PromptEditInput, PromptEditResult } from 'claude-code'

// The plugin's own behaviour, driven through the engine on both surfaces: ~~ and the
// command open the pane, the pane lists the prompts with their answers, the filter, Go,
// a prompt sent is remembered, a stopped copy does none of it. Hooks beneath the plugin
// stand for the conversation, the chat's rows, the panes and the toasts.

type Message = { role: 'user' | 'assistant'; text: string; uuid?: string; content: { type: string; [k: string]: unknown }[] }

const say = (role: 'user' | 'assistant', text: string, uuid?: string): Message => ({ role, text, uuid, content: [{ type: 'text', text }] })

const CONVERSATION: Message[] = [
  say('user', 'fix the login bug', 'u1'),
  say('assistant', 'Fixed it in auth.ts. Tests pass.', 'a1'),
  { role: 'user', text: '', uuid: 'u2', content: [{ type: 'text', text: '[Image: source: /tmp/1.png]' }] },
  say('user', 'now the logo', 'u3'),
  say('assistant', 'The logo is done.', 'a3'),
]

// A prompt typed while Claude worked: in the API form inside its frame, with no stored
// row of its own.
const midTurn = (text: string): Message => ({
  role: 'user',
  text: '',
  content: [{ type: 'text', text: `<system-reminder>\nThe user sent a new message while you were working:\n${text}\n\nThis is how Claude Code surfaces it.\n</system-reminder>` }],
})

type World = { noClipboard?: boolean; env?: Record<string, string>; messages?: Message[]; isUnreadable?: boolean; isStateDenied?: boolean; rewrite?: (text: string) => string }

function fakeWorld(on: On, world: World = {}) {
  const seen = {
    toasts: [] as string[],
    opened: [] as Record<string, unknown>[],
    reads: [] as { as?: string; last?: number }[],
    writes: [] as string[],
    typed: [] as string[],
    commands: [] as string[],
    copied: [] as string[],
  }
  mock.store(on, {})
  const clock = mock.clock(on)
  on('env.get', ($, e) => ({ value: world.env?.[e.name] }))
  on('settings.read', () => ({ value: {} }))
  on('state.set', ($, e, next) => {
    if (world.isStateDenied) return { deny: 'no state' }
    seen.writes.push(e.key)
    if (e.key === 'pane') seen.typed.splice(0, Infinity, ...(e.value as { typed: string[] }).typed)
    return next(e)
  })
  on('prompt.edit', ($, e) => ({ text: e.text.slice(0, e.start) + e.inputText + e.text.slice(e.end), cursor: e.start + e.inputText.length }))
  on('ui.open', ($, e) => {
    seen.opened.push({ id: e.id, title: e.title, focus: e.focus, closeOnEscape: e.closeOnEscape })
    return { value: { isPlaced: true } }
  })
  // as the engine answers: the newest `last`, and a row's uuid only on a read naming `last`
  on('session.messages', ($, e) => {
    seen.reads.push({ as: e.as, last: e.last })
    if (world.isUnreadable) throw new Error('unreadable')
    const all = world.messages ?? CONVERSATION
    const list = e.last === undefined ? all : all.slice(-e.last)
    return {
      value:
        e.as === 'api'
          ? list.map(m => ({ role: m.role, content: m.content }))
          : list.map(({ role, text, uuid }) => ({ role, text, toolUses: [], ...(e.last !== undefined && uuid !== undefined && { uuid }) })),
    }
  })
  on('prompt.submit', ($, e) => ({ text: world.rewrite ? world.rewrite(e.text) : e.text }))
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('session.end', () => ({ sessionId: 'S1' }))
  on('turn.start', () => ({ turnId: 'T1' }))
  on('turn.complete', () => ({ text: '' }))
  on('command.register', ($, e) => {
    seen.commands.push(e.name)
    return { value: { command: e.name } }
  })
  // the chat's own drawing of a user row
  on('ui.render', { component: 'UserMessage' }, ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>{e.props.text}</Text>
  })
  on('ui.toast', ($, e) => {
    seen.toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.copy', ($, e) => {
    seen.copied.push(e.text)
    return { value: world.noClipboard ? { isCopied: false, reason: 'unanswered' } : { isCopied: true } } as never
  })
  return { ...seen, clock }
}

type T = Parameters<TestBody>[0]
type Surface = 'terminal' | 'desktop'

const start = ($: T, surface: Surface) => $.session.start({ cwd: '/repo', surface, isInteractive: true })
const editor = ($: T) => $.prompt as unknown as { edit: (e: PromptEditInput) => Promise<PromptEditResult> }
const typeAt = ($: T, text: string, cursor: number, inputText = '~') =>
  editor($).edit({ origin: { kind: 'composer' }, text, cursor, start: cursor, end: cursor, inputText })

// Types the keys one by one at the end of the box, as the person does: what the box holds.
async function typeKeys($: T, keys: string, box = '') {
  let text = box
  for (const key of keys) {
    const out = (await typeAt($, text, text.length, key)) as { text?: string }
    text = out.text ?? text
  }
  return text
}

const PANE = { title: 'VeroTorno', isFocused: true, bodyColumns: 80, placement: 'dock' as const, scroll: { offset: 0, bodyRows: 30 }, view: {} }
const mountPane = ($: T, surface: Surface) =>
  $.ui.mount({ plugin: 'vero-torno', surface, component: 'Pane', props: PANE, requestId: 'vero-torno' })
const drawRow = ($: T, surface: Surface, text: string, requestId: string) =>
  $.ui.mount({ plugin: 'vero-torno', surface, component: 'UserMessage', props: { text, origin: { kind: 'composer' }, isExpanded: false }, requestId })
type Drawn = Pick<Awaited<ReturnType<typeof mountPane>>, 'findAll'>
const texts = async (drawn: Drawn) => (await drawn.findAll({ type: 'Text' })).map(one => one.text)
const prompts = async (drawn: Drawn) => (await texts(drawn)).filter(t => /^\d+\. /.test(t))
const send = ($: T, text: string) => $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
const finishTurn = ($: T) => $.turn.complete({ turnId: 'T1', reason: 'answer', answer: 'done', durationMs: 1, isAborted: false } as never)

const FOREIGN = '/h/.claude/plugins/cache/vero-old/vero-torno/0.1.0'
const NOT_DRAWN = 'VeroTorno cannot find that prompt in the chat. If you typed it while Claude was working, scroll near it once and press Go again.'

for (const surface of ['terminal', 'desktop'] as const) {
  describe(`VeroTorno on ${surface}`, () => {
    test('~~ typed key by key into an empty box opens the pane and leaves the box empty', async ($, on) => {
      const seen = fakeWorld(on)
      await start($, surface)
      expect(await typeKeys($, '~~')).toBe('')
      await seen.clock.advance(50)
      expect(seen.opened).toEqual([{ id: 'vero-torno', title: 'VeroTorno', focus: true, closeOnEscape: true }])
    })

    test('with anything else in the box ~~ is typed as usual: a~~, ~~strike~~, a fence in a draft', async ($, on) => {
      const seen = fakeWorld(on)
      await start($, surface)
      expect(await typeKeys($, 'a~~')).toBe('a~~')
      expect(await typeKeys($, 'see ~~strike~~')).toBe('see ~~strike~~')
      expect(await typeKeys($, '~~~', 'code:\n')).toBe('code:\n~~~')
      expect(await typeAt($, ' draft', 0)).toEqual({ text: '~ draft', cursor: 1 })
      expect(await typeAt($, '~ draft', 1)).toEqual({ text: '~~ draft', cursor: 2 })
      await seen.clock.advance(50)
      expect(seen.opened).toEqual([])
    })

    test('the command opens the pane and describes the plugin', async ($, on) => {
      const seen = fakeWorld(on)
      await start($, surface)
      const out = await $.command.run({ command: 'vero-torno', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 120 } })
      expect((out as { text?: string }).text).toContain('`trigger`: **~~**')
      expect(seen.opened.length).toBe(1)
    })

    test('the pane: prompts newest first, each with its answer; image lines are no prompts', async ($, on) => {
      fakeWorld(on)
      await start($, surface)
      const pane = await mountPane($, surface)
      expect((await texts(pane)).filter(t => /^\d+\. /.test(t) || t.includes('↳'))).toEqual([
        '2. now the logo',
        '   ↳ The logo is done.',
        '1. fix the login bug',
        '   ↳ Fixed it in auth.ts.',
      ])
      expect((await pane.findAll({ type: 'Button' })).map(b => b.text)).toEqual(surface === 'desktop' ? ['Copy', 'Copy'] : ['⤓ Latest', 'Go', 'Go'])
    })

    test('in the desktop app: no Go and no Latest, a note says why, and Copy takes the whole prompt', async ($, on) => {
      if (surface !== 'desktop') return
      const long = `fix the login bug ${'and the rest of it '.repeat(20)}`.trim()
      const seen = fakeWorld(on, { messages: [say('user', long, 'u0'), say('assistant', 'Fixed it.', 'a0')] })
      await start($, surface)
      const pane = await mountPane($, surface)
      expect(await pane.find({ key: 'vero-torno-go-1' })).toBeUndefined()
      expect(await pane.find({ key: 'vero-torno-latest' })).toBeUndefined()
      expect((await texts(pane)).some(t => t.startsWith('The desktop app does not let a plugin scroll the chat.'))).toBe(true)
      await pane.press({ key: 'vero-torno-copy-1' })
      // the row shows the first 200 characters; the clipboard gets more of it, cleaned
      expect(seen.copied).toEqual([long])
      expect(seen.toasts).toEqual(['VeroTorno: the prompt is copied.'])
    })

    test('in the desktop app a clipboard that cannot be reached: a toast says so', async ($, on) => {
      if (surface !== 'desktop') return
      const seen = fakeWorld(on, { noClipboard: true })
      await start($, surface)
      const pane = await mountPane($, surface)
      await pane.press({ key: 'vero-torno-copy-1' })
      expect(seen.toasts).toEqual(['VeroTorno could not copy: this surface has no clipboard it can reach.'])
    })

    test('control characters in a prompt or an answer: the pane still draws, every one gone', async ($, on) => {
      const bad = `see \x1b[31mred\x1b[0m\x07 a\x00b\x7fc\x85d \x9b1me${String.fromCodePoint(0x202e)}f\rg\th`
      fakeWorld(on, { messages: [say('user', 'fine one', 'u0'), say('assistant', 'Ok.', 'a0'), say('user', bad, 'u1'), say('assistant', `${bad}. More.`, 'a1')] })
      await start($, surface)
      const pane = await mountPane($, surface)
      expect((await texts(pane)).filter(t => /^\d+\. /.test(t) || t.includes('↳'))).toEqual([
        '2. see red a b c d e f g h',
        '   ↳ see red a b c d e f g h.',
        '1. fine one',
        '   ↳ Ok.',
      ])
    })

    test('a pane that cannot be drawn: one dim line, never a blank pane', async ($, on) => {
      fakeWorld(on, { isUnreadable: true })
      await start($, surface)
      const pane = await mountPane($, surface)
      expect(await texts(pane)).toEqual(['VeroTorno could not read the list of prompts.'])
    })

    test('the filter keeps the rows that match', async ($, on) => {
      fakeWorld(on)
      await start($, surface)
      const pane = await mountPane($, surface)
      await $.ui.input({ plugin: 'vero-torno', key: 'vero-torno-filter', text: 'AUTH', kind: 'change' })
      expect(await prompts(pane)).toEqual(['1. fix the login bug'])
      await $.ui.input({ plugin: 'vero-torno', key: 'vero-torno-filter', text: 'nothing like it', kind: 'change' })
      expect(await texts(pane)).toContain('Nothing matches.')
    })

    test('a filter keystroke only filters: the conversation is read in full again only when it changed', async ($, on) => {
      const seen = fakeWorld(on)
      await start($, surface)
      const pane = await mountPane($, surface)
      const full = () => seen.reads.filter(r => r.last === 4096).length
      expect(full()).toBe(2)
      await $.ui.input({ plugin: 'vero-torno', key: 'vero-torno-filter', text: 'lo', kind: 'change' })
      await $.ui.input({ plugin: 'vero-torno', key: 'vero-torno-filter', text: 'log', kind: 'change' })
      expect(await prompts(pane)).toEqual(['2. now the logo', '1. fix the login bug'])
      expect(full()).toBe(2)
      await finishTurn($)
      await texts(pane)
      expect(full()).toBe(4)
    })

    test('two prompts alike, their rows drawn again and again: a filter keystroke still only filters', async ($, on) => {
      const seen = fakeWorld(on, { messages: [say('user', 'yes', 'u1'), say('assistant', 'Ok.', 'a1'), say('user', 'yes', 'u3'), say('assistant', 'Done.', 'a3')] })
      await start($, surface)
      const pane = await mountPane($, surface)
      const full = () => seen.reads.filter(r => r.last === 4096).length
      expect(full()).toBe(2)
      for (const filter of ['y', 'ye', 'yes']) {
        for (const id of ['u1', 'u3']) await (await drawRow($, surface, 'yes', id)).unmount()
        await $.ui.input({ plugin: 'vero-torno', key: 'vero-torno-filter', text: filter, kind: 'change' })
        expect(await prompts(pane)).toEqual(['2. yes', '1. yes'])
      }
      expect(full()).toBe(2)
    })

    test('a turn that changes nothing writes nothing: the chat rows are not drawn again', async ($, on) => {
      const seen = fakeWorld(on)
      await start($, surface)
      const before = seen.writes.filter(key => key === 'view').length
      await $.turn.start({ text: 'one', turnId: 'T2' })
      await seen.clock.advance(20_000)
      await $.turn.start({ text: 'two', turnId: 'T3' })
      expect(seen.writes.filter(key => key === 'view').length).toBe(before)
    })

    test('Enter acts on the text it submits, not on the rows drawn last', async ($, on) => {
      // Go is the terminal's: the desktop app does not let a plugin scroll the chat
      if (surface === 'desktop') return
      const seen = fakeWorld(on, { messages: [say('user', 'old one', 'u1'), say('assistant', 'A.', 'a1'), midTurn('the late one'), say('assistant', 'B.', 'a2')] })
      await start($, surface)
      await mountPane($, surface)
      // nothing typed before Enter: the drawn rows start with the late one, which has no row
      // in the chat yet; Enter on "old" goes to the old one, which has
      await $.ui.input({ plugin: 'vero-torno', key: 'vero-torno-filter', text: 'old' })
      expect(seen.toasts).not.toContain(NOT_DRAWN)
      await $.ui.input({ plugin: 'vero-torno', key: 'vero-torno-filter', text: 'late' })
      expect(seen.toasts).toContain(NOT_DRAWN)
    })

    test('no prompts yet', async ($, on) => {
      fakeWorld(on, { messages: [] })
      await start($, surface)
      const pane = await mountPane($, surface)
      expect(await texts(pane)).toContain('No prompts yet.')
      expect(await pane.find({ key: 'vero-torno-latest' })).toBe(undefined)
    })

    test('after a prompt is sent, only prompts sent count: a later engine text is left out', async ($, on) => {
      fakeWorld(on, {
        messages: [say('user', 'sent one', 'u1'), say('assistant', 'Ok.', 'a1'), say('user', 'an engine text', 'u2'), say('assistant', 'Seen.', 'a2')],
      })
      await start($, surface)
      await send($, 'sent one')
      const pane = await mountPane($, surface)
      expect(await prompts(pane)).toEqual(['1. sent one'])
    })

    test('what is kept of the prompts sent: the last 1000, each its first 100 characters', { timeoutMs: 30_000 }, async ($, on) => {
      const seen = fakeWorld(on)
      await start($, surface)
      for (let i = 0; i < 1005; i++) await send($, `${i} ${'x'.repeat(200)}`)
      expect(seen.typed.length).toBe(1000)
      expect(seen.typed[0]!.startsWith('5 x')).toBe(true)
      expect(Math.max(...seen.typed.map(t => t.length))).toBe(100)
    })

    test('a prompt a hook beneath rewrote is known by what entered', async ($, on) => {
      fakeWorld(on, {
        messages: [say('user', '<ctx/> fix it', 'u1'), say('assistant', 'A.', 'a1'), say('user', 'an engine text', 'u2'), say('assistant', 'B.', 'a2')],
        rewrite: text => `<ctx/> ${text}`,
      })
      await start($, surface)
      await send($, 'fix it')
      const pane = await mountPane($, surface)
      expect(await prompts(pane)).toEqual(['1. <ctx/> fix it'])
    })

    test('a sent prompt that opens like an engine text is still a prompt', async ($, on) => {
      fakeWorld(on, {
        messages: [say('user', '<div> why is this blank?', 'u1'), say('assistant', 'A.', 'a1'), say('user', '[Image: 3] is cut off', 'u2'), say('assistant', 'B.', 'a2')],
      })
      await start($, surface)
      await send($, '<div> why is this blank?')
      await send($, '[Image: 3] is cut off')
      const pane = await mountPane($, surface)
      expect(await prompts(pane)).toEqual(['2. [Image: 3] is cut off', '1. <div> why is this blank?'])
    })

    test('after a compaction the summary is no prompt', async ($, on) => {
      fakeWorld(on, {
        messages: [
          say(
            'user',
            'This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion of the conversation.\n\nSummary: x',
            'u0',
          ),
          say('assistant', 'Continuing.', 'a0'),
          say('user', 'next one', 'u1'),
          say('assistant', 'Done.', 'a1'),
        ],
      })
      await start($, surface)
      const pane = await mountPane($, surface)
      expect(await prompts(pane)).toEqual(['1. next one'])
    })

    test('Go on a prompt typed mid-turn: the toast until its row is drawn, then its row id', async ($, on) => {
      // Go is the terminal's: the desktop app does not let a plugin scroll the chat
      if (surface === 'desktop') return
      const seen = fakeWorld(on, { messages: [say('user', 'first', 'u1'), say('assistant', 'A.', 'a1'), midTurn('and the tests'), say('assistant', 'B.', 'a2')] })
      await start($, surface)
      await mountPane($, surface)
      await $.ui.press({ plugin: 'vero-torno', key: 'vero-torno-go-2' })
      expect(seen.toasts).toEqual([NOT_DRAWN])
      await drawRow($, surface, 'and the tests', 'r-mid')
      await $.ui.press({ plugin: 'vero-torno', key: 'vero-torno-go-2' })
      // the row is known now, so Go scrolls (the kit has no chat to scroll: no NOT_DRAWN)
      expect(seen.toasts.slice(1)).not.toContain(NOT_DRAWN)
    })

    test('/clear with the pane open: no prompts, and the rows drawn before are forgotten', async ($, on) => {
      // Go is the terminal's: the desktop app does not let a plugin scroll the chat
      if (surface === 'desktop') return
      const world: World = { messages: [say('user', 'first', 'u1'), say('assistant', 'A.', 'a1'), midTurn('again'), say('assistant', 'B.', 'a2')] }
      const seen = fakeWorld(on, world)
      await start($, surface)
      await send($, 'first')
      await send($, 'again')
      // the chat drew the row once; /clear takes the chat's rows away
      await (await drawRow($, surface, 'again', 'r-old')).unmount()
      const pane = await mountPane($, surface)
      expect(await prompts(pane)).toEqual(['2. again', '1. first'])
      world.messages = []
      await $.session.end({ reason: 'clear', sessionId: 'S1', resume: { id: 'S1' } })
      expect(await texts(pane)).toContain('No prompts yet.')
      world.messages = [midTurn('again'), say('assistant', 'C.', 'a3')]
      await send($, 'again')
      await finishTurn($)
      expect(await prompts(pane)).toEqual(['1. again'])
      await $.ui.press({ plugin: 'vero-torno', key: 'vero-torno-go-1' })
      expect(seen.toasts).toEqual([NOT_DRAWN])
    })

    test('Go never goes to a row drawn under the same text as another prompt', async ($, on) => {
      // Go is the terminal's: the desktop app does not let a plugin scroll the chat
      if (surface === 'desktop') return
      const long = 'x'.repeat(100)
      const seen = fakeWorld(on, {
        messages: [
          say('user', 'sent before', undefined),
          say('assistant', 'A.', 'a0'),
          midTurn('yes'),
          say('assistant', 'B.', 'a1'),
          midTurn('yes'),
          say('assistant', 'C.', 'a2'),
          say('user', `${long} one`, undefined),
          say('assistant', 'D.', 'a3'),
          midTurn(`${long} two`),
          say('assistant', 'E.', 'a4'),
        ],
      })
      await start($, surface)
      for (const [text, id] of [['sent before', 'r0'], ['yes', 'r1'], ['yes', 'r2'], [`${long} one`, 'r3'], [`${long} two`, 'r4']] as const) {
        await (await drawRow($, surface, text, id)).unmount()
      }
      await mountPane($, surface)
      // a prompt sent the usual way with no stored row; two mid-turn prompts alike; a mid-turn
      // prompt whose first 100 characters another prompt shares: each the toast, no scroll
      for (const n of [1, 2, 3, 5]) {
        await $.ui.press({ plugin: 'vero-torno', key: `vero-torno-go-${n}` })
        expect(seen.toasts.at(-1)).toBe(NOT_DRAWN)
        seen.toasts.length = 0
      }
    })

    test('a prompt sent through Remote Control counts as sent', async ($, on) => {
      const seen = fakeWorld(on, {
        messages: [say('user', 'sent one', 'u1'), say('assistant', 'Ok.', 'a1'), say('user', 'from the phone', 'u2'), say('assistant', 'Done.', 'a2')],
      })
      await start($, surface)
      await send($, 'sent one')
      await $.prompt.submit({ text: 'from the phone', wait: false, origin: { kind: 'bridge' } })
      expect(seen.typed).toEqual(['sent one', 'from the phone'])
      const pane = await mountPane($, surface)
      expect(await prompts(pane)).toEqual(['2. from the phone', '1. sent one'])
    })

    test('a refused state write never holds back a session, its command, a turn or a finished turn', async ($, on) => {
      const seen = fakeWorld(on, { isStateDenied: true })
      expect(await start($, surface)).toEqual({ cwd: '/repo' })
      expect(seen.commands).toEqual(['vero-torno'])
      await seen.clock.advance(20_000)
      expect(await $.turn.start({ text: 'one', turnId: 'T2' })).toEqual({ turnId: 'T1' })
      expect(await finishTurn($)).toEqual({ text: '' })
    })

    test('the rows drawn are kept for the last 1000 texts', { timeoutMs: 30_000 }, async ($, on) => {
      // Go is the terminal's: the desktop app does not let a plugin scroll the chat
      if (surface === 'desktop') return
      const seen = fakeWorld(on, { messages: [midTurn('row 0'), say('assistant', 'A.', 'a0'), midTurn('row 1000'), say('assistant', 'B.', 'a1')] })
      await start($, surface)
      for (let i = 0; i <= 1000; i++) await (await drawRow($, surface, `row ${i}`, `r${i}`)).unmount()
      await mountPane($, surface)
      await $.ui.press({ plugin: 'vero-torno', key: 'vero-torno-go-2' })
      expect(seen.toasts).not.toContain(NOT_DRAWN)
      await $.ui.press({ plugin: 'vero-torno', key: 'vero-torno-go-1' })
      expect(seen.toasts.at(-1)).toBe(NOT_DRAWN)
    })

    test('a stopped copy: ~~ is typed as usual and the pane opens nowhere', async ($, on) => {
      const seen = fakeWorld(on, { env: { VERO_TEST_ROOT: FOREIGN } })
      await start($, surface)
      expect(await typeKeys($, '~~')).toBe('~~')
      await seen.clock.advance(50)
      expect(seen.opened).toEqual([])
    })

    test("a stopped copy's hooks pass everything through and keep nothing", async ($, on) => {
      // Go is the terminal's: the desktop app does not let a plugin scroll the chat
      if (surface === 'desktop') return
      const world: World = {
        env: { VERO_TEST_ROOT: FOREIGN },
        messages: [say('user', 'first', 'u1'), say('assistant', 'A.', 'a1'), midTurn('late'), say('assistant', 'B.', 'a2')],
      }
      const seen = fakeWorld(on, world)
      await start($, surface)
      expect(await send($, 'first')).toEqual({ text: 'first' })
      const row = await drawRow($, surface, 'late', 'r-late')
      expect(await texts(row)).toEqual(['late'])
      await row.unmount()
      await finishTurn($)
      expect(seen.writes.filter(key => key !== 'view')).toEqual([])
      // moved home: the row drawn while stopped was not kept
      world.env = {}
      await $.turn.start({ text: 'next', turnId: 'T2' })
      await mountPane($, surface)
      await $.ui.press({ plugin: 'vero-torno', key: 'vero-torno-go-2' })
      expect(seen.toasts.at(-1)).toBe(NOT_DRAWN)
    })

    test('a pane left open in a stopped copy: one dim line saying it is paused', async ($, on) => {
      const world: World = {}
      const seen = fakeWorld(on, world)
      await start($, surface)
      const pane = await mountPane($, surface)
      expect(await prompts(pane)).toEqual(['2. now the logo', '1. fix the login bug'])
      world.env = { VERO_TEST_ROOT: FOREIGN }
      await seen.clock.advance(10_000)
      await $.turn.start({ text: 'next', turnId: 'T2' })
      const lines = await pane.findAll({ type: 'Text' })
      expect(lines.map(one => one.text)).toEqual(['VeroTorno is paused: see the band above the prompt.'])
      expect(lines[0]?.props.dimColor).toBe(true)
    })
  })
}
