import { describe, expect, test } from 'claude-code/testing'

import { COPY_CHARS, DEFAULT_TRIGGER, GO_TOAST, LOOKED_AT, cleaned, copyText, firstSentence, goTo, hayOf, keyOf, matches, norm, oneLine, promptOf, promptsOf, targetsOf, trigger, triggerOf } from '../hooks/history'
import type { ApiLike } from '../hooks/history'

// The pure rules, as tables: what ~~ is, which user texts are prompts, what the answer
// to each is, where Go scrolls.

const user = (...texts: string[]): ApiLike => ({ role: 'user', content: texts.map(text => ({ type: 'text', text })) })
const claude = (...blocks: ({ text: string } | { thinking: string } | { tool: string })[]): ApiLike => ({
  role: 'assistant',
  content: blocks.map(b =>
    'text' in b ? { type: 'text', text: b.text } : 'thinking' in b ? { type: 'thinking', thinking: b.thinking } : { type: 'tool_use', name: b.tool },
  ),
})

describe('trigger', () => {
  const edit = (text: string, cursor: number, inputText = '~') => ({ text, start: cursor, end: cursor, inputText })

  test('the second ~ into a box holding only the first: the box is left empty', () => {
    expect(trigger(edit('~', 1))).toEqual({ text: '', cursor: 0 })
  })

  test('with anything else in the box the editor types it', () => {
    expect(trigger(edit('', 0))).toBe(undefined)
    expect(trigger(edit('see ~', 5))).toBe(undefined)
    expect(trigger(edit('a~', 2))).toBe(undefined)
    expect(trigger(edit('~ more', 1))).toBe(undefined)
    expect(trigger(edit('~~', 2))).toBe(undefined) // a third ~
    expect(trigger(edit('~', 1, 'a'))).toBe(undefined)
    expect(trigger({ text: '~x', start: 1, end: 2, inputText: '~' })).toBe(undefined) // a replacement
  })

  test('the whole trigger in one edit is text: a paste cannot be told from a burst of keys', () => {
    expect(trigger({ text: '', start: 0, end: 0, inputText: '~~' })).toBe(undefined)
  })

  test('another trigger from the option', () => {
    expect(trigger(edit(';', 1, ';'), ';;')).toEqual({ text: '', cursor: 0 })
    expect(trigger(edit('a;', 2, ';'), ';;')).toBe(undefined)
    expect(trigger(edit('!?', 2, '!'), '!?!')).toEqual({ text: '', cursor: 0 })
  })

  test('the option: two to four punctuation characters, not the siblings\' or a path\'s', () => {
    for (const ok of [';;', '~~', '!?', '%%%', '^^^^', '.,']) expect(triggerOf(ok)).toBe(ok)
    expect(triggerOf(' ;; ')).toBe(';;')
    for (const bad of ['x', '~', 'ab', '12', 'a;', '~~~~~', '; ;', '@@', '##', '//', '--', '@@!', '!##', 'é~', undefined, 7]) {
      expect(triggerOf(bad)).toBe(DEFAULT_TRIGGER)
    }
  })
})

describe('which user texts are prompts', () => {
  test('a typed prompt is one; what Claude Code adds in the person\'s name is not', () => {
    expect(promptOf({ type: 'text', text: 'fix the bug' })).toBe('fix the bug')
    for (const text of [
      '<system-reminder>x</system-reminder>',
      '[Image: source: /tmp/1.png]',
      '[Image: original 100x100, displayed at 50x50]',
      'Base directory for this skill: /x',
      'Stop hook feedback:\n[x]',
      'Another Claude session sent a message:\n<x>',
      '[SYSTEM NOTIFICATION - NOT USER INPUT]',
      'This session is being continued from a previous conversation that ran out of context. The summary below covers it.',
      '<marker>\nThis session is being continued from a previous conversation that ran out of context.',
      '   ',
    ]) {
      expect(promptOf({ type: 'text', text })).toBe(undefined)
    }
    expect(promptOf({ type: 'image' })).toBe(undefined)
  })

  test('a prompt typed while Claude worked is taken out of its frame', () => {
    const framed =
      'The user sent a new message while you were working:\nsearch all sessions\n\nThis is how Claude Code surfaces messages the user sends mid-turn.'
    expect(promptOf({ type: 'text', text: framed })).toBe('search all sessions')
  })
})

describe('prompts and answers', () => {
  test('the answer is the first thing Claude shows: a progress note counts', () => {
    const list = promptsOf([user('one'), claude({ thinking: '' }, { thinking: 'Nothing turned up. Next.' }, { tool: 'Bash' }), claude({ text: 'Done.' })])
    expect(list).toEqual([{ text: 'one', answer: 'Nothing turned up.' }])
  })

  test('a notification ends the turn: the reply to it is no answer', () => {
    const list = promptsOf([user('one'), user('<task-notification>x</task-notification>'), claude({ text: 'Loaded.' })])
    expect(list).toEqual([{ text: 'one', answer: '' }])
  })

  test('a mid-turn prompt takes the next thing Claude shows', () => {
    const framed = 'The user sent a new message while you were working:\ntwo\n\nThis is how Claude Code surfaces it.'
    const list = promptsOf([user('one'), claude({ text: 'First.' }), user(framed), claude({ text: 'Second.' })])
    expect(list).toEqual([
      { text: 'one', answer: 'First.' },
      { text: 'two', answer: 'Second.', isMidTurn: true },
    ])
  })

  test('the mid-turn frame is found quickly, even repeated through a long prompt', () => {
    const opener = 'The user sent a new message while you were working:\n'
    const text = opener.repeat(Math.floor(100_000 / opener.length))
    const t0 = performance.now()
    expect(promptsOf([user(text)]).length).toBe(1)
    expect(performance.now() - t0).toBeLessThan(50)
  })

  test('once a prompt sent since loading is seen, only those count', () => {
    const list = promptsOf([user('old'), claude({ text: 'A.' }), user('new'), claude({ text: 'B.' }), user('added text'), claude({ text: 'C.' })], new Set(['new']))
    expect(list.map(p => p.text)).toEqual(['old', 'new'])
  })

  test('a prompt sent is one however it opens', () => {
    const sent = ['<b>bold</b> is not shown', '[Image: 2] is cut off']
    const list = promptsOf([user(sent[0]!), claude({ text: 'A.' }), user(sent[1]!), claude({ text: 'B.' })], new Set(sent.map(keyOf)))
    expect(list.map(p => p.text)).toEqual(sent)
  })

  test('what is kept of a sent prompt: its folded start', () => {
    expect(keyOf('  a \n\n b ')).toBe('a b')
    expect(keyOf('x'.repeat(100_000)).length).toBe(100)
    expect(keyOf(`  \n ${'a  b '.repeat(50)}`)).toBe('a b '.repeat(25))
    const long = `${'y'.repeat(150)} end`
    expect(promptsOf([user(long)], new Set([keyOf(long)])).map(p => p.text)).toEqual([long])
  })

  test('the key of a megabyte paste costs no more than a short prompt\'s', () => {
    const paste = 'word \n\t '.repeat(100_000)
    const t0 = performance.now()
    for (let i = 0; i < 100; i++) keyOf(paste)
    expect(performance.now() - t0).toBeLessThan(50)
  })

  test('what the pane draws: escape codes out, control and format characters as spaces', () => {
    expect(cleaned('\x1b[1;31mred\x1b[0m \x1b]8;;https://x\x07link\x1b]8;;\x07 \x9b2Kok', 100)).toBe('red link ok')
    expect(cleaned(`a\x00b\x07c\x7fd\x85e${String.fromCodePoint(0x202e)}f${String.fromCodePoint(0x200b)}g\rh\ti`, 100)).toBe('a b c d e f g h i')
    expect(cleaned(`x${String.fromCodePoint(0x2028)}y${String.fromCharCode(0xd800)}z`, 100)).toBe('x y z')
    expect(cleaned('é'.repeat(10), 5)).toBe('éééé…')
    expect(oneLine('\x1b[0m\n\n  first\x07line\nsecond', 50)).toBe('first line')
    expect(firstSentence('\x1b[32mDone\x1b[0m here. More.')).toBe('Done here.')
  })

  test('format characters are spaces, but the zero-width joiner and variation selectors stay', () => {
    const cp = (n: number) => String.fromCodePoint(n)
    for (const [text, drawn] of [
      [`a${cp(0x202e)}b`, 'a b'], // a bidi override
      [`a${cp(0x2066)}b`, 'a b'], // a bidi isolate
      [`a${cp(0x200b)}b`, 'a b'], // a zero-width space
      [`a${cp(0xfeff)}b`, 'a b'], // a byte order mark
      [`a${cp(0xad)}b`, 'a b'], // a soft hyphen
      ['family 👨\u200d👩\u200d👧 here', 'family 👨\u200d👩\u200d👧 here'],
      [`heart ❤${cp(0xfe0f)}`, `heart ❤${cp(0xfe0f)}`],
      [`flag 🏳${cp(0xfe0f)}${cp(0x200d)}🌈`, `flag 🏳${cp(0xfe0f)}${cp(0x200d)}🌈`],
    ]) {
      expect(cleaned(text!, 100)).toBe(drawn)
    }
  })

  test('the first sentence, on one line, cut', () => {
    expect(firstSentence('Done here. More.')).toBe('Done here.')
    expect(firstSentence('no stop\nat all')).toBe('no stop at all')
    expect(firstSentence('x'.repeat(200)).length).toBe(140)
    expect(oneLine('\n\n  first\nsecond', 50)).toBe('first')
  })

  test('the filter looks in the prompt and the answer, any case', () => {
    expect(matches(hayOf({ text: 'Fix Bug', answer: '' }), 'bug')).toBe(true)
    expect(matches(hayOf({ text: 'x', answer: 'Logo done' }), 'LOGO')).toBe(true)
    expect(matches(hayOf({ text: 'x', answer: 'y' }), 'z')).toBe(false)
    expect(matches(hayOf({ text: 'x', answer: 'y' }), '  ')).toBe(true)
  })

  test('the filter looks as far into a prompt as the pane does, and no further', () => {
    const long = `Head ${'x'.repeat(100_000)} tail`
    const hay = hayOf({ text: long, answer: 'Done.' })
    expect(hay.length).toBe(LOOKED_AT + '\ndone.'.length)
    expect(matches(hay, 'head')).toBe(true)
    expect(matches(hay, 'done')).toBe(true)
    expect(matches(hay, 'tail')).toBe(false)
  })
})

describe('where Go scrolls', () => {
  test('the stored message with the text, each once; else nothing (Go then looks for the drawn row)', () => {
    const prompts = [
      { text: 'same', answer: '' },
      { text: 'same', answer: '' },
      { text: 'mid turn', answer: '' },
      { text: 'unknown', answer: '' },
    ]
    const stored = [
      { role: 'user', text: 'same', uuid: 'u1' },
      { role: 'assistant', text: 'same', uuid: 'a1' },
      { role: 'user', text: 'same\n[Image #1]', uuid: 'u2' },
    ]
    expect(targetsOf(prompts, stored)).toEqual(['u1', 'u2', '', ''])
  })

  test('a short prompt goes to its own row, never to an earlier text that holds it', () => {
    const prompts = [
      { text: 'fix the login flow', answer: '' },
      { text: 'yes', answer: '' },
    ]
    const stored = [
      { role: 'user', text: 'fix the login flow', uuid: 'P1' },
      { role: 'assistant', text: 'Shall I also update tests?', uuid: 'A1' },
      { role: 'user', text: 'Base directory for this skill: /x\nAnswer yes or no before editing.', uuid: 'SKILL' },
      { role: 'user', text: 'yes', uuid: 'P2' },
    ]
    expect(targetsOf(prompts, stored)).toEqual(['P1', 'P2'])
  })

  test('each prompt maps forward from the one before: the same text twice, in order', () => {
    const prompts = [
      { text: 'ok', answer: '' },
      { text: 'go on', answer: '' },
      { text: 'ok', answer: '' },
    ]
    const stored = [
      { role: 'user', text: 'ok', uuid: 'R1' },
      { role: 'user', text: 'go on', uuid: 'R2' },
      { role: 'user', text: 'ok', uuid: 'R3' },
    ]
    expect(targetsOf(prompts, stored)).toEqual(['R1', 'R2', 'R3'])
  })

  const mid = (text: string) => ({ text, answer: '', isMidTurn: true as const })
  const said = (text: string) => ({ text, answer: '' })
  const row = (text: string, uuid: string) => ({ role: 'user', text, uuid })

  test('a prompt typed mid-turn searches no stored row: a later prompt keeps its own', () => {
    expect(
      targetsOf([said('fix the bug'), mid('continue'), said('other'), said('continue')], [row('fix the bug', 'u1'), row('other', 'u3'), row('continue', 'u7')]),
    ).toEqual(['u1', '', 'u3', 'u7'])
    expect(
      targetsOf([said('fix the bug'), mid('yes'), said('yes please also run the tests')], [row('fix the bug', 'u1'), row('yes please also run the tests', 'u5')]),
    ).toEqual(['u1', '', 'u5'])
  })

  test('the same prompt twice in a row, once typed mid-turn between: each its own row', () => {
    expect(targetsOf([said('ok'), said('ok')], [row('ok', 'R1'), row('ok', 'R2')])).toEqual(['R1', 'R2'])
    expect(targetsOf([said('ok'), mid('ok'), said('ok')], [row('ok', 'R1'), row('ok', 'R3')])).toEqual(['R1', '', 'R3'])
  })

  test('a mid-turn prompt whose text is nowhere else: no row, and the next prompt still finds its own', () => {
    expect(targetsOf([said('one'), mid('and the tests'), said('two')], [row('one', 'R1'), row('two', 'R2')])).toEqual(['R1', '', 'R2'])
  })

  test("a prompt with no row of its own never takes the next prompt's row that starts with it", () => {
    expect(
      targetsOf([said('fix the bug'), said('yes'), said('yes please also run the tests')], [row('fix the bug', 'u1'), row('yes please also run the tests', 'u5')]),
    ).toEqual(['u1', '', 'u5'])
    // its own row, with the image line after the text, still found by its start
    expect(targetsOf([said('yes'), said('yes please')], [row('yes\n[Image #1]', 'u1'), row('yes please', 'u2')])).toEqual(['u1', 'u2'])
  })

  test('a prompt with no row of its own never takes a newer prompt\'s row, and the prompts between keep theirs', () => {
    expect(targetsOf([said('yes'), said('fix'), said('yes')], [row('fix', 'R2'), row('yes', 'R3')])).toEqual(['', 'R2', 'R3'])
    expect(targetsOf([said('run the tests'), said('fix it'), said('run the tests')], [row('fix it', 'B'), row('run the tests', 'C')])).toEqual(['', 'B', 'C'])
    expect(targetsOf([said('fix'), said('ok'), said('fix the parser too')], [row('ok', 'K'), row('fix the parser too', 'F')])).toEqual(['', 'K', 'F'])
  })

  test('the stored rows start later than the prompts: the oldest prompts get no row, the rest their own', () => {
    const prompts = [said('ok'), said('fix'), said('ok'), said('fix'), said('ok')]
    expect(targetsOf(prompts, [row('ok', 'R3'), row('fix', 'R4'), row('ok', 'R5')])).toEqual(['', '', 'R3', 'R4', 'R5'])
    expect(targetsOf(prompts, [row('fix', 'R4'), row('ok', 'R5')])).toEqual(['', '', '', 'R4', 'R5'])
    expect(targetsOf(prompts, [row('ok', 'R5')])).toEqual(['', '', '', '', 'R5'])
  })

  test('a prompt stored with something attached, then the same prompt without: each its own row', () => {
    expect(targetsOf([said('yes'), said('fix'), said('yes')], [row('yes\n[Image #1]', 'R1'), row('fix', 'R2'), row('yes', 'R3')])).toEqual(['R1', 'R2', 'R3'])
    expect(targetsOf([said('yes'), said('yes')], [row('yes\n[Image #1]', 'R1'), row('yes', 'R2')])).toEqual(['R1', 'R2'])
  })

  test('the newest prompt with no row of its own never takes an older prompt\'s', () => {
    expect(targetsOf([said('yes'), said('fix'), said('yes')], [row('yes', 'R1'), row('fix', 'R2')])).toEqual(['R1', 'R2', ''])
    expect(targetsOf([said('yes please'), said('yes')], [row('yes please', 'R1')])).toEqual(['R1', ''])
  })

  test("an older prompt's row with an image after its text still bounds a newer prompt's search", () => {
    expect(targetsOf([said('a b'), said('a')], [row('a b\n[Image #1]', 'u0')])).toEqual(['u0', ''])
    expect(targetsOf([said('a b'), said('a')], [row('a b\n[Image #1]\n[Image #2]', 'u0')])).toEqual(['u0', ''])
  })

  test('an older prompt with no row of its own hands the bound to the one before it', () => {
    expect(targetsOf([said('a b'), said('c'), said('a')], [row('a b', 'u0')])).toEqual(['u0', '', ''])
    expect(targetsOf([mid('c'), said('a b c'), said('c'), said('a'), said('a')], [row('a b c', 'u1'), row('c\n[Image #1]', 'u2')])).toEqual(['', 'u1', 'u2', '', ''])
  })

  // Random sessions, seeded: rows all present, missing from the oldest end, or missing
  // anywhere. A target is a later row than the older prompt's and starts with the prompt;
  // with every row present each prompt gets its own. A target that is not the prompt's own
  // row is allowed only when the same rows could come from a session where it is: every
  // row the person sent is a target, each holding its prompt's own text (the newest of
  // several prompts of one text takes the one row left of them).
  test('random sessions: rows in order, each its own prompt\'s', { timeoutMs: 30_000 }, () => {
    let seed = 20261201
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed / 0x7fffffff)
    const TEXTS = ['a', 'a b', 'b', 'a  b', 'c', 'a b c']
    const own = (text: string, prompt: string) => text === prompt || text.replace(/(?: \[Image #\d+\])+$/, '') === prompt
    const fails: string[] = []
    for (let c = 0; c < 6000; c++) {
      const mode = (['all', 'oldest', 'any'] as const)[c % 3]!
      const prompts: { text: string; answer: string; isMidTurn?: true }[] = []
      let rows: { text: string; uuid: string }[] = []
      for (let i = 0, n = 1 + Math.floor(rnd() * 7); i < n; i++) {
        const text = TEXTS[Math.floor(rnd() * TEXTS.length)]!
        if (rnd() < 0.2) prompts.push(mid(text))
        else {
          prompts.push(said(text))
          rows.push({ text: rnd() < 0.2 ? `${text}\n[Image #1]` : text, uuid: `u${i}` })
        }
      }
      if (mode !== 'all') rows = rows.slice(Math.floor(rnd() * (rows.length + 1) * 0.5))
      if (mode === 'any') rows = rows.filter(() => rnd() < 0.75)
      const stored: { role: string; text: string; uuid: string }[] = []
      for (const r of rows) {
        if (rnd() < 0.15) stored.push({ role: 'user', text: '<system-reminder>x', uuid: `n${stored.length}` })
        if (rnd() < 0.1) stored.push({ role: 'assistant', text: r.text, uuid: `a${stored.length}` })
        stored.push({ role: 'user', ...r })
      }
      const out = targetsOf(prompts, stored)
      const at = (uuid: string) => stored.findIndex(m => m.uuid === uuid)
      let last = -1
      let isOwn = true
      out.forEach((uuid, i) => {
        if (uuid === '') return
        const text = norm(stored[at(uuid)]!.text)
        if (at(uuid) <= last) fails.push(`(i) ${c}`)
        if (!text.startsWith(norm(prompts[i]!.text))) fails.push(`(ii) ${c}`)
        last = at(uuid)
        isOwn &&= uuid === `u${i}`
      })
      if (mode === 'all' && out.some((uuid, i) => uuid !== (prompts[i]!.isMidTurn ? '' : `u${i}`))) fails.push(`(iii) ${c}`)
      const couldBe = rows.every(r => out.includes(r.uuid)) && out.every((uuid, i) => uuid === '' || own(norm(stored[at(uuid)]!.text), norm(prompts[i]!.text)))
      if (!isOwn && (mode !== 'any' || !couldBe)) fails.push(`(iv) ${c}`)
    }
    expect(fails).toEqual([])
  })

  test('a thousand prompts with no stored row are matched quickly', () => {
    const prompts = Array.from({ length: 1000 }, (_, i) => ({ text: `missing ${i}`, answer: '' }))
    const stored = Array.from({ length: 1000 }, (_, i) => ({ role: 'user', text: `row ${i} ${'lorem ipsum dolor '.repeat(100)}`, uuid: `u${i}` }))
    const t0 = Date.now()
    expect(targetsOf(prompts, stored).every(t => t === '')).toBe(true)
    expect(Date.now() - t0).toBeLessThan(1000)
  })
})

describe('Go', () => {
  const run = async (target: string, answer: { deny?: string } = {}) => {
    const calls: unknown[] = []
    const toasts: string[] = []
    await goTo(target, 'start', async args => (calls.push(args), answer), text => void toasts.push(text))
    return { calls, toasts }
  }

  test("scrolls to the row's id", async () => {
    expect(await run('r-mid')).toEqual({ calls: [{ to: { requestId: 'r-mid' }, block: 'start' }], toasts: [] })
  })

  test('a prompt whose row is not known: the toast, no scroll', async () => {
    expect(await run('')).toEqual({ calls: [], toasts: [GO_TOAST.notDrawn] })
  })

  test('a scroll the chat refuses: the toast', async () => {
    expect((await run('u1', { deny: 'not person-initiated' })).toasts).toEqual(['VeroTorno: the chat cannot scroll there (not person-initiated).'])
  })

  test('the reason is one short line, and an empty one adds nothing', async () => {
    expect(GO_TOAST.cannotScroll('')).toBe('VeroTorno: the chat cannot scroll there.')
    expect(GO_TOAST.cannotScroll(`no\u001b[2J surface\n${'x'.repeat(200)}`)).toBe(`VeroTorno: the chat cannot scroll there (${`no[2J surface${'x'.repeat(200)}`.slice(0, 80)}).`)
  })
})

describe('what Copy takes', () => {
  test('the prompt on one line, with no control characters', () => {
    expect(copyText('fix the\x1b[31m login\x07 bug\n\nand the tests\ttoo')).toBe('fix the login bug and the tests too')
  })

  test('at most 2000 characters, with no mark at the cut', () => {
    const got = copyText('x'.repeat(5000))
    expect(got).toBe('x'.repeat(COPY_CHARS))
    expect(COPY_CHARS).toBe(2000)
  })
})
