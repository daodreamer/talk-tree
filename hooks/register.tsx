import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Fix, Follow, Lang, OwnTrial, Review, Texts, Told, Tree, TreeNode, Trial, Tried } from '../types'
import { draw } from './draw'
import { ANEW, SCHEMA, SYSTEM, asText, promptFor, readLang, readOps, readReply, tidy } from './follow'
import type { Line } from './follow'
import { TEXTS_SCHEMA, TRANSLATOR, addTexts, askFor, guess, inView, missing, ownLang } from './translate'
import { REVISE, REVISE_SCHEMA, applyFix, complete, pending, readFixes, settle } from './revise'
import { rulesFor } from './rules'
import { MAX_VERDICT, applyOps, asideOf, clean, emptyTree, outline, stopOf, takeIn } from './tree'
import { CONCLUDER, VERDICT_SCHEMA, askVerdict, dropOngoing, isOf, isOngoing, isTrial, keyOf, markOf, newTrial, readMark, setTried, toTry } from './trial'
import { LANGS, LANG_NAMES, PANE_WORDS } from './words'

const PANE = 'talk-tree'
// The desktop app's tool for a session beside this one. Elsewhere the person forks by hand.
const START_SESSION = 'mcp__ccd_session__start_session'
const LOOK_EVERY_MS = 5000
// How long a fork may take to report before the way to open one by hand is shown.
const LATE_MS = 60_000
// A copy made this soon after a trial began is taken for its fork.
const FRESH_MS = 600_000
const IDLE: Follow = { isOn: false, phase: 'idle' }

const tree = atom({ plugin: 'talk-tree', key: 'tree' } as const, emptyTree(), { shape: 'tree-1' })
const follow = atom({ plugin: 'talk-tree', key: 'follow' } as const, IDLE, { shape: 'follow-1' })
const zoom = atom({ plugin: 'talk-tree', key: 'zoom' } as const, 1)
const review = atom({ plugin: 'talk-tree', key: 'review' } as const, { fixes: [], dismissed: [] } as Review, { shape: 'review-1' })
const view = atom({ plugin: 'talk-tree', key: 'view' } as const, 'own')
const texts = atom({ plugin: 'talk-tree', key: 'texts' } as const, {} as Texts, { shape: 'texts-1' })
// The last messages already read, so that "the second one" still means something.
const tail = atom({ plugin: 'talk-tree', key: 'tail' } as const, '')

// The session this tree belongs to. In a copy of the session it still names the first one.
const home = atom({ plugin: 'talk-tree', key: 'home' } as const, '')
const own = atom({ plugin: 'talk-tree', key: 'own' } as const, { held: null } as { held: OwnTrial | null }, { shape: 'own-1' })

let waiting: Line[] = []
let isRunning = false
// Goes up when the tree is started anew: an answer about the old one is dropped.
let round = 0
// Set while `waiting` holds the whole conversation, to be drawn from an empty tree.
let isAnew = false
// Set while the tree waits to be checked against the whole conversation.
let isToRevise = false
// Runs while a fork may still bring a conclusion, or a newer one.
let watcher: ReturnType<EngineInterface['clock']['every']> | undefined

async function tell($: EngineInterface, phase: Follow['phase'], key: Told['key'], detail = '') {
  await update($, follow, held => ({ isOn: held.isOn, phase, told: { key, detail } }))
}

// Brings the tree up to date with `waiting`. False when the call brought nothing.
async function follows($: EngineInterface): Promise<boolean> {
  const lines = waiting
  const mine = round
  const fresh = isAnew
  waiting = []
  isAnew = false
  await tell($, 'working', fresh ? 'redrawing' : 'updating')
  const startedAt = await $.clock.now()
  const reply = await $.model.complete({
    model: 'haiku',
    system: SYSTEM,
    prompt: fresh
      ? promptFor(emptyTree(), '', lines, ANEW)
      : promptFor(await read($, tree), await read($, tail), lines),
    schema: SCHEMA,
    effort: 'low',
    maxTokens: lines.length > 4 ? 8000 : 2000,
    timeoutMs: 60_000,
  })
  if (mine !== round) return true
  const ops = reply.isAnswered ? readOps(reply.text) : undefined
  if (!reply.isAnswered || ops === undefined) {
    // Kept for the next message, so a failed call loses nothing.
    waiting = [...lines, ...waiting].slice(-60)
    isAnew = fresh
    if (reply.isAnswered) await tell($, 'failed', 'unreadable')
    else await tell($, 'failed', 'unanswered', reply.reason)

    return false
  }
  const named = readLang(reply.text)
  const aside = readReply(reply.text)?.aside
  const grow = (from: Tree): Tree => {
    const grown = applyOps(from, ops)

    return { ...grown, lang: from.lang ?? named, aside: typeof aside === 'string' ? asideOf(grown, aside) : from.aside }
  }
  await update($, tree, held => grow(fresh ? emptyTree() : held), { lasts: 'transcript' })
  await update($, tail, () => tidy(asText(lines.slice(-2)), 3000), { lasts: 'transcript' })
  await tell($, 'idle', 'updated', (((await $.clock.now()) - startedAt) / 1000).toFixed(1))

  return true
}

// The whole conversation, as far back as one call holds.
async function conversation($: EngineInterface, from = 0): Promise<Line[]> {
  const rows = await $.session.messages()
  if ('deny' in rows) return []

  return rows
    .slice(from)
    .map((row): Line => ({ who: row.role, text: tidy(row.text, row.role === 'user' ? 1500 : 2500) }))
    .filter(line => line.text !== '' && !line.text.startsWith('Base directory for this skill'))
    .slice(-60)
}

// Checks the tree against the conversation. False when the call brought nothing.
async function revises($: EngineInterface): Promise<boolean> {
  await tell($, 'working', 'checking')
  const startedAt = await $.clock.now()
  const lines = await conversation($)
  const reply = await $.model.complete({
    model: 'haiku',
    system: SYSTEM,
    prompt: promptFor(await read($, tree), '', lines, REVISE),
    schema: REVISE_SCHEMA,
    effort: 'low',
    maxTokens: 8000,
    timeoutMs: 60_000,
  })
  const ops = reply.isAnswered ? readOps(reply.text) : undefined
  if (!reply.isAnswered || ops === undefined) {
    if (reply.isAnswered) await tell($, 'failed', 'unreadable')
    else await tell($, 'failed', 'unanswered', reply.reason)

    return false
  }
  isToRevise = false
  const before = await read($, tree)
  await update($, tree, held => complete(held, ops), { lasts: 'transcript' })
  const now = await read($, tree)
  const found = readReply(reply.text)?.fixes
  await update($, review, held => ({ ...held, fixes: readFixes(found, now, lines, held.dismissed) }), { lasts: 'transcript' })
  if (outline(now) === outline(before)) await tell($, 'idle', 'checked')
  else await tell($, 'idle', 'updated', (((await $.clock.now()) - startedAt) / 1000).toFixed(1))

  return true
}

// Adds what the language on show still lacks. False when the call brought nothing.
async function translates($: EngineInterface, nodes: readonly TreeNode[], to: Lang): Promise<boolean> {
  await tell($, 'working', 'translating')
  const startedAt = await $.clock.now()
  const reply = await $.model.complete({
    model: 'haiku',
    system: TRANSLATOR,
    prompt: askFor(nodes, to),
    schema: TEXTS_SCHEMA,
    effort: 'low',
    maxTokens: nodes.length > 10 ? 16_000 : 2000,
    timeoutMs: 60_000,
  })
  const given = reply.isAnswered ? readReply(reply.text)?.texts : undefined
  if (addTexts({}, to, nodes, given) === undefined) {
    if (reply.isAnswered) await tell($, 'failed', 'unreadable')
    else await tell($, 'failed', 'unanswered', reply.reason)

    return false
  }
  await update($, texts, held => addTexts(held, to, nodes, given) ?? held, { lasts: 'transcript' })
  await tell($, 'idle', 'updated', (((await $.clock.now()) - startedAt) / 1000).toFixed(1))

  return true
}

// One call at a time. What arrives meanwhile goes together in the next one.
async function drain($: EngineInterface) {
  if (isRunning) return
  isRunning = true
  try {
    for (;;) {
      if (waiting.length > 0) {
        if (!(await follows($))) return
        continue
      }
      if (isToRevise) {
        if (!(await revises($))) return
        continue
      }
      const to = await read($, view)
      const lacking = missing(await read($, tree), await read($, texts), to)
      if (to === 'own' || lacking.length === 0) return
      if (!(await translates($, lacking, to))) return
    }
  } catch (error) {
    await tell($, 'failed', 'broken', String(error).slice(0, 120))
  } finally {
    isRunning = false
  }
}

async function hear($: EngineInterface, line: Line) {
  if (line.text === '' || !(await read($, follow)).isOn) return
  waiting.push(line)
  $.clock.after(0, () => void drain($))
}

// Draws the tree from the conversation the first time. One that is there is only checked.
async function rebuild($: EngineInterface) {
  if ((await read($, tree)).nodes.length > 1) {
    isToRevise = true
  } else {
    const lines = await conversation($)
    if (lines.length === 0) return
    round += 1
    waiting = lines
    isAnew = true
    if ((await read($, tree)).nodes.every(node => node.title === '')) {
      const spoken = lines.filter(line => line.who === 'user').map(line => line.text).join('\n')
      await update($, tree, held => ({ ...held, lang: guess(spoken) }), { lasts: 'transcript' })
    }
  }
  $.clock.after(0, () => void drain($))
}

// The person's answer to a proposed fix.
async function decide($: EngineInterface, fix: Fix, isTaken: boolean) {
  if (isTaken) await update($, tree, held => applyFix(held, fix), { lasts: 'transcript' })
  await update($, review, held => settle(held, fix, isTaken), { lasts: 'transcript' })
  // A new title may lack the language on show.
  $.clock.after(0, () => void drain($))
}

// The words for what the assistant or another session reads: always the person's language.
async function ownWords($: EngineInterface) {
  const lang = ownLang(await read($, tree))

  return PANE_WORDS[lang === 'other' ? 'en' : lang]
}

async function putTried($: EngineInterface, id: string, tried: Tried | undefined) {
  await update($, tree, held => setTried(held, id, tried), { lasts: 'transcript' })
}

// Opens the fork where the app can. True only says that it was asked for: the fork reports itself.
async function opensFork($: EngineInterface, trial: Trial): Promise<boolean> {
  const words = await ownWords($)
  try {
    const answer = await $.tool.call({
      tool: START_SESSION,
      initiation: 'user_asked',
      context: 'fork',
      title: words.forkTitle(trial.option).slice(0, 58),
      prompt: `${words.brief(trial.option, trial.question)}\n\n${markOf(trial.key)}`,
    } as never)
    if (answer.deny === undefined && answer.isError !== true) return true
    $.ui.log(`the fork was refused: ${answer.deny ?? answer.text ?? ''}`, { to: 'debug' })
  } catch (error) {
    $.ui.log(`no fork opened: ${String(error)}`, { to: 'debug' })
  }

  return false
}

// Begins a trial of an option in a session of its own.
async function tryOption($: EngineInterface, node: TreeNode) {
  const main = await $.session.id()
  const trial = newTrial(main, await read($, tree), node, await $.clock.now())
  await update($, home, () => main, { lasts: 'transcript' })
  await $.store.set(trial.key, trial)
  await putTried($, node.id, {})
  if (!(await opensFork($, trial))) await putTried($, node.id, { command: forkCommand(main) })
  watch($)
}

const forkCommand = (main: string) => `claude --resume ${main} --fork-session`

async function stopTrial($: EngineInterface, node: TreeNode) {
  await putTried($, node.id, undefined)
  await $.store.delete(keyOf(await $.session.id(), node.id))
}

function watch($: EngineInterface) {
  watcher ??= $.clock.every(LOOK_EVERY_MS, () => void collect($))
}

function unwatch() {
  watcher?.cancel()
  watcher = undefined
}

// Fetches what the forks have left in the store, and goes on looking while there is a trial.
async function collect($: EngineInterface) {
  if ((await read($, own)).held) return unwatch()
  const main = await $.session.id()
  const now = await $.clock.now()
  const gone = new Set<string>()
  let isNew = false
  for (const node of (await read($, tree)).nodes) {
    if (!node.tried) continue
    const trial = await $.store.get(keyOf(main, node.id))
    if (!isTrial(trial)) {
      gone.add(node.id)
      continue
    }
    const isLate = !trial.isTaken && now - trial.at > LATE_MS
    const command = trial.isTaken ? undefined : isLate ? forkCommand(main) : node.tried.command
    if (trial.verdict === node.tried.verdict && command === node.tried.command) continue
    await putTried($, node.id, { ...(trial.verdict ? { verdict: trial.verdict } : {}), ...(command && !trial.verdict ? { command } : {}) })
    isNew = true
  }
  // A fork can update its conclusion at any time, so one that is there does not end the looking.
  if ((await read($, tree)).nodes.some(node => node.tried && !gone.has(node.id))) watch($)
  else unwatch()
  // A new conclusion may lack the language on show.
  if (isNew) $.clock.after(0, () => void drain($))
}

// Makes this session the fork that a trial is waiting for.
async function takeTrial($: EngineInterface, key: string) {
  if ((await read($, own)).held?.trial.key === key) return
  const trial = await $.store.get(key)
  if (!isTrial(trial) || trial.main === (await $.session.id())) return
  const rows = await $.session.messages()
  await update($, own, () => ({ held: { trial, from: 'deny' in rows ? 0 : rows.length } }), { lasts: 'transcript' })
  await update($, tree, dropOngoing, { lasts: 'transcript' })
  await $.store.set(key, { ...trial, isTaken: true })
}

// A copy of a session is either the fork of a trial or a conversation of its own.
async function settleCopy($: EngineInterface) {
  const id = await $.session.id()
  const from = await read($, home)
  if (from === '' || from === id || (await read($, own)).held) return
  const now = await $.clock.now()
  const trials: Trial[] = []
  for (const key of await $.store.keys()) {
    const trial = isOf(key, from) ? await $.store.get(key) : undefined
    if (isTrial(trial) && !trial.isTaken && now - trial.at < FRESH_MS) trials.push(trial)
  }
  const latest = trials.sort((a, b) => b.at - a.at)[0]
  if (latest) {
    await takeTrial($, latest.key)
    return
  }
  await update($, home, () => id, { lasts: 'transcript' })
  await update($, tree, dropOngoing, { lasts: 'transcript' })
}

// In the fork: one sentence for the main conversation, and nothing else.
async function bringBack($: EngineInterface) {
  const { held } = await read($, own)
  if (!held) return
  const all = await conversation($, held.from)
  // After a compaction the count no longer fits: then the whole of what is left is read.
  const lines = all.length > 0 ? all : await conversation($)
  if (!lines.some(line => line.who === 'assistant')) return tell($, 'idle', 'nothing')
  await tell($, 'working', 'concluding')
  try {
    const reply = await $.model.complete({
      model: 'haiku',
      system: CONCLUDER,
      prompt: askVerdict(held.trial, await read($, tree), asText(lines)),
      schema: VERDICT_SCHEMA,
      effort: 'low',
      maxTokens: 1000,
      timeoutMs: 60_000,
    })
    const verdict = reply.isAnswered ? clean(readReply(reply.text)?.verdict, MAX_VERDICT) : undefined
    if (!verdict) return await tell($, 'failed', 'unconcluded', reply.isAnswered ? '?' : reply.reason)
    if (!isTrial(await $.store.get(held.trial.key))) return await tell($, 'idle', 'cancelled')
    const trial = { ...held.trial, isTaken: true, verdict }
    await $.store.set(trial.key, trial)
    await update($, own, () => ({ held: { ...held, trial } }), { lasts: 'transcript' })
    await tell($, 'idle', 'brought')
  } catch (error) {
    await tell($, 'failed', 'unconcluded', String(error).slice(0, 120))
  }
}

// Leaves the side topic and has the assistant take up the main line where it stopped.
async function goBack($: EngineInterface) {
  const held = await read($, tree)
  const aside = held.nodes.find(node => node.id === held.aside)
  if (!aside) return
  const words = await ownWords($)
  await update($, tree, now => ({ ...now, aside: undefined }), { lasts: 'transcript' })
  // The way back stays on offer when the message did not get through.
  const failed = async (why: string) => {
    await update($, tree, now => ({ ...now, aside: aside.id }), { lasts: 'transcript' })
    await tell($, 'failed', 'broken', why.slice(0, 120))
  }
  try {
    const sent = await $.prompt.submit({ text: words.backPrompt(aside.title, stopOf(held)?.title ?? ''), asUser: true, consent: words.back })
    if (sent.drop !== undefined) await failed(sent.drop)
  } catch (error) {
    await failed(String(error))
  }
}

async function promote($: EngineInterface) {
  await update($, tree, held => (held.aside ? takeIn(held, held.aside) : held), { lasts: 'transcript' })
}

// The language the pane speaks: the one chosen, else the person's own.
async function shownLang($: EngineInterface): Promise<Lang> {
  const chosen = await read($, view)
  const own = ownLang(await read($, tree))
  if (chosen !== 'own') return chosen

  return own === 'other' ? 'en' : own
}

async function show($: EngineInterface) {
  await $.ui.open({ id: PANE, title: PANE_WORDS[await shownLang($)].title, columns: 90 })
}

async function start($: EngineInterface) {
  await update($, follow, held => ({ ...held, isOn: true }), { lasts: 'transcript' })
  // First the conversation, so that the pane opens in its language.
  if ((await read($, tree)).nodes.length === 1) await rebuild($)
  if (!(await read($, own)).held) {
    const id = await $.session.id()
    await update($, home, () => id, { lasts: 'transcript' })
  }
  await show($)
}

async function pause($: EngineInterface) {
  await update($, follow, held => ({ ...held, isOn: false }), { lasts: 'transcript' })
}

async function setZoom($: EngineInterface, by: number) {
  await update($, zoom, held => (by === 0 ? 1 : Math.min(3, Math.max(0.4, held * by))))
}

// The person's own language is the tree itself; another is made when first asked for.
async function setView($: EngineInterface, to: 'own' | Lang) {
  const own = ownLang(await read($, tree))
  await update($, view, () => (to === own ? 'own' : to), { lasts: 'transcript' })
  await show($)
  $.clock.after(0, () => void drain($))
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'tree', description: PANE_WORDS[await shownLang($)].command })
    await settleCopy($)
    // A fork may have brought or updated its conclusion while this session was closed.
    if ((await read($, tree)).nodes.some(node => node.tried)) await collect($)
    // Opens by itself only in a conversation that was already being followed.
    if ((await read($, follow)).isOn) void show($)

    return next(e)
  })

  on('command.run', { command: 'tree' }, async $ => {
    await start($)

    return { text: PANE_WORDS[await shownLang($)].opened }
  })

  on('prompt.submit', async ($, e, next) => {
    // The person's own words go at once: a choice shows before the answer comes.
    if (e.command !== undefined || e.isMeta === true) return next(e)
    const mark = readMark(e.text)
    if (mark) {
      await takeTrial($, mark)
      if (!(await read($, follow)).isOn) await start($)
    }
    if (!(await read($, follow)).isOn) return next(e)
    if ((await read($, tree)).nodes.some(node => node.tried)) await collect($)
    const rules = rulesFor(await read($, tree), (await read($, own)).held?.trial)
    await hear($, { who: 'user', text: tidy(e.text, 4000) })

    return next({ ...e, context: [...(e.context ?? []), rules] })
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) await hear($, { who: 'assistant', text: tidy(e.answer, 6000) })

    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const held = await read($, tree)
    const chosen = await read($, view)
    const now = inView(held, await read($, texts), chosen)
    const state = await read($, follow)
    const spoken = ownLang(held)
    const { held: mine } = await read($, own)
    const shown = await shownLang($)
    const words = PANE_WORDS[shown]
    const doubts = pending(held, await read($, review))
    const doubt = doubts[0]
    const picture = draw(now, doubt?.id, words.trying)
    // Fits the pane down to a size that still reads; past that it scrolls sideways.
    const fit = Math.min(1, Math.max(0.7, (e.props.bodyColumns * 7.5) / picture.width))
    const size = fit * (await read($, zoom))
    const status = `${words.told(state.told, state.isOn)} · ${words.legend}`
    const { Box, Button, Text } = $.ui.resolve(e)

    const bar = (
      <Box gap="sm" flexWrap="wrap">
        {state.isOn ? (
          <Button key="pause" label={words.pause} onPress={() => pause($)} />
        ) : (
          <Button key="start" label={words.start} variant="primary" onPress={() => start($)} />
        )}
        <Button key="rebuild" label={words.rebuild} onPress={() => rebuild($)} />
        <Button key="out" label={words.out} onPress={() => setZoom($, 0.8)} />
        <Button key="in" label={words.in} onPress={() => setZoom($, 1.25)} />
        <Button key="fit" label={words.fit} onPress={() => setZoom($, 0)} />
        {LANGS.map(one => (
          <Button
            key={`lang-${one}`}
            label={LANG_NAMES[one]}
            variant={one === (chosen === 'own' ? spoken : chosen) ? 'primary' : 'secondary'}
            onPress={() => setView($, one)}
          />
        ))}
        {spoken === 'other' && (
          <Button
            key="lang-own"
            label={words.original}
            variant={chosen === 'own' ? 'primary' : 'secondary'}
            onPress={() => setView($, 'own')}
          />
        )}
      </Box>
    )

    const titleOf = (id: string | undefined) => now.nodes.find(node => node.id === id)?.title ?? ''
    // One at a time: the next shows when this one is decided.
    const card = doubt && (
      <Box key="doubt" flexDirection="column" borderStyle="round" paddingX={1} gap="sm">
        <Text bold>{`${words.doubt(1, doubts.length)}: ${words.change(doubt, titleOf(doubt.id), titleOf(doubt.to))}`}</Text>
        <Text>{`${words.why}: ${doubt.why}`}</Text>
        <Text dimColor>{`${words.proof[doubt.who]}: “${doubt.quote}”`}</Text>
        <Box gap="sm">
          <Button key="take" label={words.take} variant="primary" onPress={() => decide($, doubt, true)} />
          <Button key="leave" label={words.leave} onPress={() => decide($, doubt, false)} />
        </Box>
      </Box>
    )

    const asideCard = held.aside && (
      <Box key="aside" flexDirection="column" borderStyle="round" paddingX={1} gap="sm">
        <Text bold>{words.aside(titleOf(held.aside), titleOf(stopOf(held)?.id))}</Text>
        <Box gap="sm">
          <Button key="back" label={words.back} variant="primary" onPress={() => goBack($)} />
          <Button key="is-main" label={words.isMain} onPress={() => promote($)} />
        </Box>
      </Box>
    )
    const trialCard = mine && (
      <Box key="own-trial" flexDirection="column" borderStyle="round" paddingX={1} gap="sm">
        <Text bold>{words.inTrial(mine.trial.option)}</Text>
        {mine.trial.verdict && <Text>{`⑂ ${mine.trial.verdict}`}</Text>}
        <Box>
          <Button key="bring" label={mine.trial.verdict ? words.bringAgain : words.bring} variant="primary" onPress={() => bringBack($)} />
        </Box>
      </Box>
    )
    const ongoing = held.nodes.filter(isOngoing)
    const options = mine || !state.isOn ? [] : toTry(held)
    const trials = !mine && (ongoing.length > 0 || options.length > 0) && (
      <Box key="trials" flexDirection="column" gap="sm">
        {ongoing.map(node => (
          <Box key={`ongoing-${node.id}`} flexDirection="column">
            {node.tried?.command && <Text>{`${words.byHand} ${node.tried.command}`}</Text>}
            <Box>
              <Button key={`stop-${node.id}`} label={words.stopTrying(titleOf(node.id))} onPress={() => stopTrial($, node)} />
            </Box>
          </Box>
        ))}
        {options.length > 0 && (
          <Box gap="sm" flexWrap="wrap">
            <Text dimColor>{words.tryOne}</Text>
            {options.map(node => (
              <Button key={`try-${node.id}`} label={titleOf(node.id)} onPress={() => tryOption($, node)} />
            ))}
          </Box>
        )}
      </Box>
    )
    const cards = [trialCard, asideCard, card, trials].filter(Boolean)

    if (e.surface === 'terminal') {
      return (
        <Box flexDirection="column">
          {bar}
          <Text dimColor>{status}</Text>
          {cards}
          <Text>{outline(now)}</Text>
        </Box>
      )
    }

    const { Svg } = $.ui.resolve(e)

    return (
      <Box flexDirection="column" gap="sm">
        {bar}
        <Text dimColor>{status}</Text>
        {cards}
        <Box overflowX="scroll">
          <Svg
            source={picture.source}
            alt={outline(now)}
            width={Math.round(picture.width * size)}
            height={Math.round(picture.height * size)}
          />
        </Box>
      </Box>
    )
  })
}
