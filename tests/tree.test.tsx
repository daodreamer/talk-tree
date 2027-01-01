import { expect, mock, test } from 'claude-code/testing'

import { draw, layout, wrap } from '../hooks/draw'
import { readOps, tidy } from '../hooks/follow'
import { applyFix, complete, fits, readFixes, settle } from '../hooks/revise'
import { dropOngoing, keyOf, markOf, readMark, setTried, toTry } from '../hooks/trial'
import { guess } from '../hooks/translate'
import { rulesFor } from '../hooks/rules'
import { applyOps, asideOf, emptyTree, outline, stopOf, takeIn } from '../hooks/tree'
import type { Op } from '../hooks/tree'

const PANE = {
  plugin: 'talk-tree',
  component: 'Pane',
  requestId: 'talk-tree',
  props: { title: 'Talk tree', isFocused: false, bodyColumns: 90, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

const OPS: Op[] = [
  { op: 'set', id: 'root', title: 'How do we store data' },
  { op: 'add', id: 'store', parent: 'root', kind: 'question', title: 'Which storage?' },
  { op: 'add', id: 'files', parent: 'store', kind: 'option', title: 'Local files', note: 'simplest' },
  { op: 'add', id: 'db', parent: 'store', kind: 'option', title: 'SQLite <3> & "x"' },
  { op: 'focus', id: 'files' },
]

test('operations build the tree, and bad ones change nothing', () => {
  const tree = applyOps(emptyTree(), OPS)
  expect(tree.nodes.length).toBe(4)
  expect(tree.focus).toBe('files')

  const same = applyOps(tree, [
    { op: 'move', id: 'store', parent: 'files' }, // under its own child
    { op: 'move', id: 'root', parent: 'store' },
    { op: 'focus', id: 'nowhere' },
    { op: 'set', id: 'nowhere', title: 'x' },
    { op: 'add', id: 'bad id!', title: 'x' },
  ])
  expect(outline(same)).toBe(outline(tree))

  // An id added twice is changed, not doubled.
  const twice = applyOps(tree, [{ op: 'add', id: 'db', parent: 'root', title: 'Database', status: 'rejected' }])
  expect(twice.nodes.length).toBe(4)
  expect(twice.nodes.find(node => node.id === 'db')?.status).toBe('rejected')
})

test('no two boxes overlap, and the drawing escapes its words', () => {
  const many = Array.from({ length: 30 }, (_, i): Op => ({
    op: 'add', id: `n${i}`, parent: i < 4 ? 'root' : `n${i % 7}`, kind: 'question', title: `Number ${i}, a rather long title that has to wrap, 用来检查换行和高度`, note: 'note '.repeat(i % 14),
  }))
  const { placed } = layout(applyOps(emptyTree(), [...OPS, ...many]))
  for (const a of placed) {
    for (const b of placed) {
      if (a !== b && a.x === b.x) expect(a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true)
    }
  }
  expect(draw(applyOps(emptyTree(), OPS)).source).toMatch(/SQLite &lt;3&gt; &amp; &quot;x&quot;/)
})

test('the trunk runs down, branches go right, what is parked stays off the trunk', () => {
  const tree = applyOps(emptyTree(), [
    ...OPS,
    { op: 'add', id: 'aside', parent: 'root', kind: 'question', title: 'Something else', status: 'parked' },
    { op: 'add', id: 'backup', parent: 'root', kind: 'question', title: 'How to back up?' },
  ])
  const { placed } = layout(tree)
  const at = (id: string) => {
    const one = placed.find(box => box.node.id === id)
    if (!one) throw new Error(id)

    return one
  }
  expect(placed.length).toBe(tree.nodes.length)
  expect([at('root').x, at('store').x]).toEqual([at('backup').x, at('backup').x])
  expect(at('root').y < at('store').y && at('store').y < at('backup').y).toBe(true)
  expect(at('files').x > at('store').x).toBe(true)
  expect(at('files').y).toBe(at('store').y) // the first branch runs straight
  expect(at('aside').x > at('store').x && at('aside').y > at('backup').y).toBe(true)
})

test('a check adds and never undoes, a fix needs proof and is asked once', () => {
  const tree = applyOps(emptyTree(), [
    ...OPS,
    { op: 'set', id: 'files', status: 'chosen' },
    { op: 'add', id: 'copy', parent: 'root', kind: 'option', title: 'Save as a file', note: 'a note' },
    { op: 'add', id: 'under', parent: 'copy', kind: 'question', title: 'Which folder?' },
  ])
  // Nothing in the words of a check moves, rewords or undecides what is there.
  const hard = complete(tree, [
    { op: 'set', id: 'files', status: 'open', title: 'x', note: 'x' },
    { op: 'set', id: 'store', title: 'x' },
    { op: 'move', id: 'db', parent: 'root' },
    { op: 'focus', id: 'db' },
    { op: 'add', id: 'lost', parent: 'nowhere', kind: 'option', title: 'No parent' },
    { op: 'add', id: 'store2', parent: 'root', kind: 'question', title: 'Which storage' }, // there already
  ])
  expect(outline(hard)).toBe(outline(tree))
  // What hangs on such a twin goes to the one that is there; an open node may be decided.
  const more = complete(tree, [
    { op: 'add', id: 'store2', parent: 'root', kind: 'question', title: 'Which storage' },
    { op: 'add', id: 'cloud', parent: 'store2', kind: 'option', title: 'Cloud' },
    { op: 'set', id: 'db', status: 'rejected' },
  ])
  expect(more.nodes.find(node => node.id === 'cloud')?.parent).toBe('store')
  expect(more.nodes.find(node => node.id === 'db')?.status).toBe('rejected')

  const lines = [
    { who: 'user', text: 'Let us use local files then' },
    { who: 'assistant', text: 'Saved as a file means **local files**' },
  ] as const
  const merge = { kind: 'merge', id: 'files', to: 'copy', why: 'The same thing', quote: 'Saved as a file means local files' }
  const read = (given: unknown[], dismissed: string[] = []) => readFixes(given, tree, lines, dismissed)
  expect(read([merge]).map(fix => fix.who)).toEqual(['assistant'])
  expect(read([{ ...merge, quote: 'Nobody ever said this' }, { ...merge, quote: undefined }, { ...merge, to: 'files' }, { ...merge, id: 'root' }])).toEqual([])
  // Only the person's own words change a decision.
  expect(read([{ kind: 'status', id: 'db', status: 'rejected', why: 'x', quote: 'Saved as a file means' }])).toEqual([])
  expect(read([{ kind: 'status', id: 'db', status: 'rejected', why: 'x', quote: 'Let us use local files' }]).length).toBe(1)

  // A merge loses neither the decision nor what hung there.
  const [fix] = read([merge])
  if (!fix) throw new Error('no fix')
  const merged = applyFix(tree, fix)
  expect(outline(merged)).toMatch(/copy \[option, chosen\] Save as a file \| a note <- focus/)
  const back = applyFix(tree, { ...fix, id: 'copy', to: 'files' })
  expect(back.nodes.find(node => node.id === 'under')?.parent).toBe('files')
  expect(fits(merged, fix)).toBe(false)
  expect(read([merge], settle({ fixes: [fix], dismissed: [] }, fix, false).dismissed)).toEqual([])
})

test('replies and host blocks are read with care', () => {
  expect(readOps('```json\n{"ops":[{"op":"focus","id":"a"},{"nope":1}]}\n```')?.length).toBe(1)
  expect(readOps('sorry')).toBe(undefined)
  expect(tidy('<system-reminder>\nx\n</system-reminder>Take B', 100)).toBe('Take B')
})

test('/tree starts it, a message changes the tree, a failed call is retried', async ($, on) => {
  const clock = mock.clock(on)
  const asked: string[] = []
  const beside: (readonly string[] | undefined)[] = []
  const replies = [
    { isAnswered: true, text: JSON.stringify({ ops: OPS }) },
    { isAnswered: false, reason: 'aborted' },
    { isAnswered: true, text: JSON.stringify({ ops: [{ op: 'set', id: 'files', status: 'chosen' }] }) },
  ]
  on('command.register', () => ({ value: { command: 'tree' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'main' }))
  on('session.messages', () => ({ value: [{ role: 'user', text: 'How do we store data？', toolUses: [] }] }))
  on('prompt.submit', (_, e) => {
    beside.push(e.context)

    return { text: e.text }
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('model.complete', (_, e) => {
    asked.push(String(e.prompt))
    const usage = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

    return { value: { usage, ...replies.shift() } } as never
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.prompt.submit({ text: 'Not open yet', wait: true, origin: { kind: 'human' } } as never)
  await clock.advance(5)
  expect(asked.length).toBe(0) // off until asked for

  await $.command.run({ command: 'tree', args: '' } as never)
  await clock.advance(5)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Svg' }))?.props.alt).toMatch(/Local files/)

  await $.prompt.submit({ text: 'Let us use local files', wait: true, origin: { kind: 'human' } } as never)
  await clock.advance(5)
  expect((await ui.find({ type: 'Text', text: /Update failed/ })) !== undefined).toBe(true)
  expect(beside[0]).toBe(undefined) // no rules before the tree is asked for
  expect(beside[1]?.join()).toMatch(/Conclusion first[\s\S]*How do we store data[\s\S]*Which storage/)
  expect(tidy(`Let us use local files\n${beside[1]?.join()}`, 4000)).toBe('Let us use local files')

  await $.turn.complete({ answer: 'Fine by me', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' })
  await clock.advance(5)
  expect(asked[2]).toMatch(/Let us use local files[\s\S]*Fine by me/)
  expect((await ui.find({ type: 'Svg' }))?.props.alt).toMatch(/files \[option, chosen\]/)

  // Tidying up a tree that is there checks it, and a failed check leaves it alone.
  const alt = async () => (await ui.find({ type: 'Svg' }))?.props.alt
  replies.push({ isAnswered: false, reason: 'aborted' })
  await ui.press({ key: 'rebuild' })
  await clock.advance(5)
  expect(asked[3]).toMatch(/files \[option, chosen\][\s\S]*Do not draw it anew/)
  expect(await alt()).toMatch(/files \[option, chosen\]/)

  // The next message goes first, then the check is made up for.
  replies.push({ isAnswered: true, text: JSON.stringify({ ops: [] }) })
  replies.push({ isAnswered: true, text: JSON.stringify({
    ops: [
      { op: 'set', id: 'files', status: 'rejected', title: 'Another name' },
      { op: 'set', id: 'store', title: 'Other words' },
      { op: 'add', id: 'backup', parent: 'root', kind: 'question', title: 'How to back up?' },
    ],
    fixes: [
      { kind: 'move', id: 'db', to: 'root', why: 'Made up', quote: 'This is not in the conversation' },
      { kind: 'move', id: 'db', to: 'backup', why: 'It is about backups', quote: 'How do we store data' },
      { kind: 'rename', id: 'store', title: 'Where to keep it?', why: 'It says the wrong thing', quote: 'How do we **store** data?' },
    ],
  }) })
  await $.turn.complete({ answer: 'I see', durationMs: 1, isAborted: false, turnId: 't2', reason: 'answer' })
  await clock.advance(5)
  expect(asked.length).toBe(6)
  expect(await alt()).toMatch(/files \[option, chosen\] Local files/)
  expect(await alt()).toMatch(/Which storage/)
  expect(await alt()).toMatch(/How to back up/)

  // Two fixes have proof, and are shown one by one. Nothing changes without a press.
  const shows = async (text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined
  expect(await shows(/1\/2.*SQLite.*How to back up/)).toBe(true)
  expect(await shows(/you said.*How do we store data/)).toBe(true)
  expect(await alt()).toMatch(/\n    db /)
  await ui.press({ key: 'take' })
  expect(String(await alt()).split('backup [')[1]).toMatch(/db \[/)
  expect(await shows(/1\/1.*Where to keep it/)).toBe(true)
  await ui.press({ key: 'leave' })
  expect(await ui.find({ key: 'take' })).toBe(undefined)
  expect(await alt()).toMatch(/Which storage/)

  // The rules leave with the pause.
  await ui.press({ key: 'pause' })
  await $.prompt.submit({ text: 'After the pause', wait: true, origin: { kind: 'human' } } as never)
  expect(beside[2]).toBe(undefined)
  await ui.press({ key: 'start' })
  await ui.unmount()

  for (const surface of ['terminal', 'vscode', 'mobile'] as const) {
    const other = await $.ui.mount({ ...PANE, surface })
    expect((await other.find({ key: 'pause' })) !== undefined).toBe(true)
    await other.unmount()
  }
})

test('a long word is broken over lines and loses nothing, a language is told by its look', () => {
  const word = 'Datenspeicherungsstrategieentscheidung'
  expect(wrap(word, 14, 186, 3).join('').replace(/-/g, '')).toBe(word)
  expect(['用 SQLite 吗', 'Which store do we use?', 'Wie speichern wir die Daten?'].map(guess)).toEqual(['zh', 'en', 'de'])
})

test('the tree is in the language of the person, another is made once and only when asked for', async ($, on) => {
  const clock = mock.clock(on)
  const asked: string[] = []
  const replies: unknown[] = [
    { lang: 'de', ops: [{ op: 'set', id: 'root', title: 'Daten speichern' }, { op: 'add', id: 'db', parent: 'root', kind: 'option', title: 'Datenbank', status: 'chosen' }] },
  ]
  on('command.register', () => ({ value: { command: 'tree' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'main' }))
  on('session.messages', () => ({ value: [{ role: 'user', text: 'Wir nehmen die Datenbank', toolUses: [] }] }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('model.complete', (_, e) => {
    asked.push(String(e.prompt))
    const usage = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

    return { value: { usage, isAnswered: true, text: JSON.stringify(replies.shift()) } } as never
  })
  const answer = (id: string) => $.turn.complete({ answer: 'ok', durationMs: 1, isAborted: false, turnId: id, reason: 'answer' })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'tree', args: '' } as never)
  await clock.advance(5)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const alt = async () => (await ui.find({ type: 'Svg' }))?.props.alt
  const label = async () => (await ui.find({ key: 'rebuild' }))?.props.label
  expect(asked.length).toBe(1) // one call, one language
  expect(await alt()).toMatch(/Datenbank/)
  expect(await label()).toBe('Aufräumen')
  expect((await ui.find({ key: 'lang-de' }))?.props.variant).toBe('primary')

  // Another language: the pane at once, the nodes with one call.
  replies.push({ texts: [{ id: 'root', title: '存数据', note: '' }, { id: 'db', title: '数据库', note: '' }, { id: 'nowhere', title: 'x', note: '' }] })
  await ui.press({ key: 'lang-zh' })
  expect(await label()).toBe('重新整理')
  expect(await alt()).toMatch(/Datenbank/)
  await clock.advance(5)
  expect(asked[1]).toMatch(/Simplified Chinese/)
  expect(await alt()).toMatch(/db \[option, chosen\] 数据库/)

  // There and back asks nobody again.
  await ui.press({ key: 'lang-de' })
  await clock.advance(5)
  expect(await alt()).toMatch(/Datenbank/)
  await ui.press({ key: 'lang-zh' })
  await clock.advance(5)
  expect(await alt()).toMatch(/数据库/)
  expect(asked.length).toBe(2)

  // What is new or reworded is translated alone, from a tree still in German.
  replies.push({ lang: 'zh', ops: [{ op: 'add', id: 'file', parent: 'root', kind: 'option', title: 'Datei' }] })
  replies.push({ texts: [{ id: 'file', title: '文件', note: '' }] })
  await answer('t1')
  await clock.advance(5)
  expect(asked[2]).toMatch(/Datenbank[\s\S]*The language of the tree: de/)
  expect(asked[3]).toMatch(/Datei/)
  expect(asked[3]).not.toMatch(/Datenbank/)
  expect(await alt()).toMatch(/数据库[\s\S]*文件/)

  // While the own language is on show, no translation is made.
  await ui.press({ key: 'lang-de' })
  replies.push({ lang: 'de', ops: [{ op: 'set', id: 'file', title: 'Lokale Datei' }] })
  await answer('t2')
  await clock.advance(5)
  expect(asked.length).toBe(5)

  // A translation that brings nothing is not asked for over and over.
  replies.push({ texts: [] })
  await ui.press({ key: 'lang-en' })
  await clock.advance(5)
  expect(asked.length).toBe(6)
  expect(await alt()).toMatch(/Lokale Datei/)
  expect((await ui.find({ type: 'Text', text: /Update failed/ })) !== undefined).toBe(true)
  await ui.unmount()
})

const USAGE = { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
const answered = (reply: unknown) => ({ value: { usage: USAGE, isAnswered: true, text: JSON.stringify(reply) } }) as never

test('the open options of the question at hand are offered, a side topic knows the way back', () => {
  const tree = applyOps(emptyTree(), [
    ...OPS,
    { op: 'add', id: 'host', parent: 'root', kind: 'question', title: 'Who runs it?' },
    { op: 'add', id: 'we', parent: 'host', kind: 'option', title: 'We do' },
    { op: 'add', id: 'logo', parent: 'root', kind: 'question', title: 'New logo', status: 'parked' },
    { op: 'add', id: 'blue', parent: 'logo', kind: 'option', title: 'Blue' },
  ])
  expect(toTry(tree).map(node => node.id)).toEqual(['files', 'db']) // the focus is under "store"
  expect(toTry(applyOps(tree, [{ op: 'set', id: 'db', status: 'rejected' }])).map(node => node.id)).toEqual(['files'])
  expect(toTry(applyOps(tree, [{ op: 'focus', id: 'root' }])).map(node => node.id)).toEqual(['we'])

  const trying = setTried(tree, 'files', {})
  expect(toTry(trying).map(node => node.id)).toEqual(['db'])
  expect(outline(dropOngoing(trying))).toBe(outline(tree))
  const tried = setTried(tree, 'files', { verdict: 'Too slow over the network' })
  expect(dropOngoing(tried)).toEqual(tried)
  expect(draw(tried).source).toMatch(/Too slow/)
  expect(rulesFor(tried)).toMatch(/"Local files": Too slow over the network/)
  // Once decided, the trial is no news to the assistant.
  expect(rulesFor(applyOps(tried, [{ op: 'set', id: 'files', status: 'rejected' }]))).not.toMatch(/Too slow/)
  expect(readMark(`go\n${markOf(keyOf('main', 'files'))}`)).toBe('trial:main/files')

  expect([asideOf(tree, 'blue'), asideOf(tree, 'files'), asideOf(tree, 'nowhere')]).toEqual(['logo', undefined, undefined])
  expect(stopOf(tree)?.id).toBe('store')
  expect(stopOf(applyOps(tree, [{ op: 'focus', id: 'blue' }]))?.id).toBe('host')
  expect(rulesFor({ ...tree, aside: 'logo' })).toMatch(/Side topic now: "New logo".*waits at "Which storage\?"/)
  const main = takeIn({ ...tree, aside: 'logo' }, 'logo')
  expect([main.aside, main.focus, main.nodes.find(node => node.id === 'logo')?.status]).toEqual([undefined, 'logo', 'open'])
})

test('a side topic is seen, and one press takes up the main line', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  const sent: string[] = []
  const replies: unknown[] = [
    { lang: 'en', ops: [...OPS, { op: 'add', id: 'logo', parent: 'root', kind: 'question', title: 'New logo', status: 'parked' }], aside: 'logo' },
    { lang: 'en', ops: [], aside: 'logo' },
  ]
  on('command.register', () => ({ value: { command: 'tree' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'main' }))
  on('session.messages', () => ({ value: [{ role: 'user', text: 'Which storage? And a new logo?', toolUses: [] }] }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  let isRefused = true
  on('prompt.submit', (_, e) => {
    if (isRefused) return { drop: 'not now' }
    sent.push(e.text)

    return { text: e.text }
  })
  on('model.complete', () => answered(replies.shift()))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'tree', args: '' } as never)
  await clock.advance(5)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /Off topic: “New logo”.*“Which storage\?”/ })) !== undefined).toBe(true)
  await ui.press({ key: 'back' })
  expect((await ui.find({ type: 'Text', text: /Update failed: not now/ })) !== undefined).toBe(true)
  isRefused = false
  await ui.press({ key: 'back' }) // still on offer
  expect(sent.length).toBe(1)
  expect(sent[0]).toMatch(/Back to the main line: “Which storage\?”.*Leave “New logo”/)
  expect(await ui.find({ key: 'back' })).toBe(undefined)

  // Taken for an aside by mistake: it joins the trunk.
  await $.turn.complete({ answer: 'About the logo', durationMs: 1, isAborted: false, turnId: 't', reason: 'answer' })
  await clock.advance(5)
  await ui.press({ key: 'is-main' })
  expect(await ui.find({ key: 'back' })).toBe(undefined)
  expect((await ui.find({ type: 'Svg' }))?.props.alt).toMatch(/logo \[question, open\]/)
  await ui.unmount()
})

for (const opens of [true, false]) {
  test(`an option is tried in a fork that ${opens ? 'the app opens' : 'is opened by hand'}, only the conclusion comes back`, async ($, on) => {
    const clock = mock.clock(on)
    mock.store(on)
    let session = 'main'
    let rows = [{ role: 'user', text: 'Which storage?', toolUses: [] }]
    const calls: Record<string, unknown>[] = []
    const asked: string[] = []
    const beside: string[] = []
    const replies: unknown[] = [{ lang: 'en', ops: OPS, aside: '' }]
    on('command.register', () => ({ value: { command: 'tree' } }))
    on('ui.open', () => ({ value: { isPlaced: true } }))
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.id', () => ({ value: session }))
    on('session.messages', () => ({ value: rows }) as never)
    on('prompt.submit', (_, e) => {
      beside.push(e.context?.join() ?? '')

      return { text: e.text }
    })
    on('tool.call', (_, e) => {
      calls.push(e as never)

      return (opens ? { result: 'started' } : { deny: 'no such tool' }) as never
    })
    on('model.complete', (_, e) => {
      asked.push(String(e.prompt))

      return answered(replies.shift() ?? { lang: 'en', ops: [], aside: '' })
    })
    const start = () => $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    const says = (text: string) => $.prompt.submit({ text, wait: true, origin: { kind: 'human' } } as never)

    await start()
    await $.command.run({ command: 'tree', args: '' } as never)
    await clock.advance(5)
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const alt = async () => String((await ui.find({ type: 'Svg' }))?.props.alt)
    const shows = async (text: RegExp) => (await ui.find({ type: 'Text', text })) !== undefined
    await ui.press({ key: 'try-files' })
    expect(calls.length).toBe(1)
    expect(calls[0]).toMatchObject({ tool: 'mcp__ccd_session__start_session', context: 'fork', title: 'Try: Local files' })
    expect(await alt()).toMatch(/Local files.*tried in another session: not finished/)
    expect(await shows(/claude --resume main --fork-session/)).toBe(!opens)

    // The fork is a copy of the session with an id of its own. The kit holds one session, so it takes both parts in turn.
    session = 'fork'
    if (opens) await says(String(calls[0]?.prompt))
    else await start()
    expect(await shows(/only tries “Local files”/)).toBe(true)
    expect(await ui.find({ key: 'try-db' })).toBe(undefined)
    await ui.press({ key: 'bring' })
    expect(await shows(/Nothing to bring back yet/)).toBe(true)

    rows = [...rows, { role: 'user', text: 'What breaks first?', toolUses: [] }, { role: 'assistant', text: 'Two writers at once.', toolUses: [] }]
    await clock.advance(5)
    asked.length = 0
    replies.push({ verdict: 'Works for one writer only' })
    await ui.press({ key: 'bring' })
    expect(asked[0]).toMatch(/<option>Local files<\/option>[\s\S]*Two writers at once[\s\S]*Write the verdict in English\./)
    expect(asked[0]).not.toMatch(/Which storage\?\n/) // what came before the fork is left out
    expect(await shows(/The main conversation has the conclusion/)).toBe(true)
    await ui.unmount()
  })
}

test('the main conversation picks up the conclusion, hands it on, and can stop waiting', async ($, on) => {
  const clock = mock.clock(on)
  const key = keyOf('main', 'files')
  // What the fork would write: the kit's store hears the mod alone, so the record is answered here, ahead of it.
  let record: Record<string, unknown> | undefined
  on('store.set', { key }, (_, e, next) => {
    record = e.value as never

    return next(e)
  })
  on('store.get', { key }, () => ({ value: record }) as never)
  mock.store(on)
  const beside: string[] = []
  const replies: unknown[] = [{ lang: 'en', ops: OPS, aside: '' }]
  on('command.register', () => ({ value: { command: 'tree' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'main' }))
  on('session.messages', () => ({ value: [{ role: 'user', text: 'Which storage?', toolUses: [] }] }))
  on('tool.call', () => ({ result: 'started' }) as never)
  on('prompt.submit', (_, e) => {
    beside.push(e.context?.join() ?? '')

    return { text: e.text }
  })
  on('model.complete', () => answered(replies.shift() ?? { lang: 'en', ops: [], aside: '' }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'tree', args: '' } as never)
  await clock.advance(5)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const alt = async () => String((await ui.find({ type: 'Svg' }))?.props.alt)
  await ui.press({ key: 'try-files' })

  // The look into the store goes on after the tick that begins it.
  const wait = async (ms: number) => {
    await clock.advance(ms)
    await clock.advance(5)
  }

  // A fork that never reports: the way to open one by hand is shown.
  await wait(70_000)
  expect((await ui.find({ type: 'Text', text: /--fork-session/ })) !== undefined).toBe(true)
  record = { ...record, isTaken: true }
  await wait(5000)
  expect(await ui.find({ type: 'Text', text: /--fork-session/ })).toBe(undefined)

  record = { ...record, verdict: 'Works for one writer only' }
  await wait(5000)
  expect(await alt()).toMatch(/files \[option, open\] Local files.*Works for one writer only/) // tried, not chosen
  await $.prompt.submit({ text: 'And now?', wait: true, origin: { kind: 'human' } } as never)
  expect(beside.at(-1)).toMatch(/Tried by the user in a separate session.*Works for one writer only/)

  await ui.press({ key: 'try-db' })
  await ui.press({ key: 'stop-db' })
  expect(await alt()).not.toMatch(/not finished/)
  await ui.unmount()
})

test('a conclusion that the fork updates shows by itself, and nothing is looked for without a trial', async ($, on) => {
  const clock = mock.clock(on)
  const key = keyOf('main', 'files')
  let record: Record<string, unknown> | undefined
  let looks = 0
  let writes = 0
  let calls = 0
  on('store.set', { key }, (_, e, next) => {
    record = e.value as never

    return next(e)
  })
  on('store.get', { key }, () => {
    looks += 1

    return { value: record } as never
  })
  mock.store(on)
  on('state.set', { plugin: 'talk-tree', key: 'tree' }, (_, e, next) => {
    writes += 1

    return next(e)
  })
  on('command.register', () => ({ value: { command: 'tree' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.id', () => ({ value: 'main' }))
  on('session.messages', () => ({ value: [{ role: 'user', text: 'Which storage?', toolUses: [] }] }))
  on('tool.call', () => ({ result: 'started' }) as never)
  on('model.complete', () => {
    calls += 1

    return answered({ lang: 'en', ops: calls === 1 ? OPS : [], aside: '' })
  })
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'tree', args: '' } as never)
  await clock.advance(5)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const alt = async () => String((await ui.find({ type: 'Svg' }))?.props.alt)
  const wait = async (ms: number) => {
    await clock.advance(ms)
    await clock.advance(5)
  }
  const looksIn = async (ms: number) => {
    const before = looks
    await wait(ms)

    return looks - before
  }

  // A trial that is given up is not looked for any more.
  await ui.press({ key: 'try-files' })
  expect(await looksIn(5000)).toBe(1)
  await ui.press({ key: 'stop-files' })
  expect(await looksIn(30_000)).toBe(0)

  await ui.press({ key: 'try-files' })
  record = { ...record, isTaken: true, verdict: 'Works for one writer only' }
  await wait(5000)
  expect(await alt()).toMatch(/Works for one writer only/)
  record = { ...record, verdict: 'Two writers work with a lock' }
  await wait(5000)
  expect(await alt()).toMatch(/Two writers work with a lock/)
  expect(await alt()).not.toMatch(/Works for one writer only/)

  // A look that finds nothing new neither writes nor asks the model, even when a translation is lacking.
  await ui.press({ key: 'lang-de' })
  await clock.advance(5)
  const [written, called] = [writes, calls]
  expect(await looksIn(20_000)).toBe(4)
  expect([writes, calls]).toEqual([written, called])

  // Without a record there is nothing to wait for. The conclusion stays.
  record = undefined
  await wait(5000)
  expect(await looksIn(30_000)).toBe(0)
  expect(await alt()).toMatch(/Two writers work with a lock/)
  await ui.unmount()
})

for (const isFork of [false, true]) {
  test(`${isFork ? 'a reopened fork looks for no conclusion' : 'a reopened session still sees an updated conclusion'}`, async ($, on) => {
    const clock = mock.clock(on)
    const key = keyOf('main', 'files')
    const trial = { key, main: 'main', option: 'Local files', question: 'Which storage?', at: 0, isTaken: true, verdict: 'Works for one writer only' }
    let record = trial
    let looks = 0
    // Under any key: a fork would look under its own id.
    on('store.get', () => {
      looks += 1

      return { value: record } as never
    })
    // What the session kept when it was closed.
    let kept = { value: { shape: 'tree-1', value: setTried(applyOps(emptyTree(), OPS), 'files', { verdict: trial.verdict }) }, version: 1 }
    on('state.get', { plugin: 'talk-tree', key: 'tree' }, () => ({ value: kept }) as never)
    on('state.set', { plugin: 'talk-tree', key: 'tree' }, (_, e) => {
      kept = { value: e.value as never, version: kept.version + 1 }

      return { value: { isSet: true, version: kept.version } } as never
    })
    on('state.get', { plugin: 'talk-tree', key: 'own' }, () => ({
      value: { value: { shape: 'own-1', value: { held: isFork ? { trial, from: 1 } : null } }, version: 1 },
    }) as never)
    on('command.register', () => ({ value: { command: 'tree' } }))
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.id', () => ({ value: isFork ? 'fork' : 'main' }))
    await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
    const shown = () => outline(kept.value.value)
    expect(shown()).toMatch(/Works for one writer only/)

    record = { ...trial, verdict: 'Two writers work with a lock' }
    await clock.advance(5000)
    await clock.advance(5)
    expect(shown()).toMatch(isFork ? /Works for one writer only/ : /Two writers work with a lock/)
    if (isFork) expect(looks).toBe(0)
  })
}
