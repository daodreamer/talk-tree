// Checking a tree that is there against the whole conversation. What is missing is
// added; what looks wrong is only proposed, with the words that show it. The code
// holds to this whatever the model answers.
import type { Fix, Review, Tree, TreeNode } from '../types'
import { SCHEMA } from './follow'
import type { Line } from './follow'
import { MAX_NOTE, MAX_TITLE, ROOT, applyOps, clean, pathTo } from './tree'
import type { Op } from './tree'

const MOST = 3

export const REVISE = `The messages are the whole conversation so far, and the tree was made from it. Check the tree against them. Do not draw it anew.
- The tree stands: ids, titles, notes and places stay as they are, also where you would have chosen other words, another order or another grouping. No operations and no fixes is the usual answer.
- "ops" holds only what is missing: "add" for a main question or an option that no node covers, in other words either; "set" with a status for an open node the user's own words have decided; "set" with a note for a node that has none.
- "fixes" holds only clear mistakes, at most ${MOST}, the worst first. The user decides on each. Kinds:
  - move: the node hangs in the wrong place, such as an option under a question it does not answer. "to" is the right parent.
  - merge: two nodes mean the same. "id" goes, "to" stays.
  - status: the status contradicts what the user said. "status" is the right one.
  - rename: the title says something the conversation contradicts. "title" is the right one.
- Each fix needs proof. "quote": one passage copied character by character from one message, short, that shows the mistake; for status it must be the user's. "why": one sentence, at most 30 Chinese characters or 15 words, in the language of the tree. Without such a passage there is no fix.`

const string = { type: 'string' }

export const REVISE_SCHEMA = {
  ...SCHEMA,
  required: [...SCHEMA.required, 'fixes'],
  properties: {
    ...SCHEMA.properties,
    fixes: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['kind', 'id', 'why', 'quote'],
        properties: {
          kind: { type: 'string', enum: ['move', 'merge', 'status', 'rename'] },
          id: string,
          to: string,
          status: { type: 'string', enum: ['open', 'chosen', 'rejected', 'parked'] },
          title: string,
          why: string,
          quote: string,
        },
      },
    },
  },
}

const isDecided = (node: TreeNode) => node.status === 'chosen' || node.status === 'rejected'

/** Letters and digits alone, so that markdown and spacing do not hide a match. */
const bare = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

/** Adds what is missing. No node that was there is moved, reworded or, once decided, touched. */
export const complete = (tree: Tree, ops: readonly Op[]): Tree => {
  const old = new Map(tree.nodes.map(node => [node.id, node]))
  // A new id for a node that is there under another one stands for that one.
  const same = new Map<string, string>()
  let grown = tree

  for (const given of ops) {
    const op = { ...given, id: same.get(given.id) ?? given.id, parent: same.get(given.parent ?? '') ?? given.parent }
    const held = old.get(op.id)
    if (held) {
      if (isDecided(held)) continue
      const status = held.status === 'open' && held.id !== ROOT ? op.status : undefined
      grown = applyOps(grown, [
        { op: 'set', id: held.id, status, title: held.title ? undefined : op.title, note: held.note ? undefined : op.note },
      ])
      continue
    }
    if (op.op !== 'add') continue
    const twin = grown.nodes.find(node => bare(node.title) !== '' && bare(node.title) === bare(op.title ?? ''))
    if (twin) same.set(op.id, twin.id)
    else if (grown.nodes.some(node => node.id === op.parent)) grown = applyOps(grown, [op])
  }

  return grown
}

/** What a fix is about, whatever its words: one turned down is not proposed again. */
const signOf = (fix: Fix): string =>
  [fix.kind, fix.id, fix.kind === 'rename' ? '' : fix.kind === 'status' ? fix.status : fix.to].join(':')

/** Whether the fix still fits the tree and would change it. */
export const fits = (tree: Tree, fix: Fix): boolean => {
  const node = tree.nodes.find(one => one.id === fix.id)
  if (!node) return false
  if (fix.kind === 'rename') return fix.title !== undefined && bare(fix.title) !== bare(node.title)
  if (node.id === ROOT) return false
  if (fix.kind === 'status') return fix.status !== undefined && fix.status !== node.status
  // Neither goes to itself nor to what hangs on it.
  if (fix.to === undefined || pathTo(tree, fix.to).includes(fix.id)) return false
  if (!tree.nodes.some(one => one.id === fix.to)) return false

  return fix.kind === 'move' ? fix.to !== node.parent : fix.to !== ROOT
}

/** The fixes of a reply that hold: they fit the tree, and their proof is in the conversation. */
export const readFixes = (given: unknown, tree: Tree, lines: readonly Line[], dismissed: readonly string[]): Fix[] => {
  if (!Array.isArray(given)) return []
  const fixes: Fix[] = []
  for (const one of given) {
    const why = clean(one?.why, MAX_NOTE)
    const quote = clean(one?.quote, 200)
    if (!why || !quote || bare(quote).length < 4) continue
    const proof = bare(quote.replace(/…$/, ''))
    const said = lines.filter(line => bare(line.text).includes(proof))
    const who = said.some(line => line.who === 'user') ? 'user' : said.length > 0 ? 'assistant' : undefined
    // Only the person's own words decide.
    if (!who || (one.kind === 'status' && who !== 'user')) continue
    const fix: Fix = { kind: one.kind, id: String(one.id), why, quote, who }
    if (fix.kind === 'rename') fix.title = clean(one.title, MAX_TITLE) || undefined
    else if (fix.kind === 'status') {
      if (['open', 'chosen', 'rejected', 'parked'].includes(one.status)) fix.status = one.status
    } else if (fix.kind === 'move' || fix.kind === 'merge') {
      if (typeof one.to === 'string') fix.to = one.to
    } else continue
    if (!fits(tree, fix) || dismissed.includes(signOf(fix)) || fixes.some(other => other.id === fix.id)) continue
    fixes.push(fix)
  }

  return fixes.slice(0, MOST)
}

/** Does what the person agreed to. */
export const applyFix = (tree: Tree, fix: Fix): Tree => {
  if (!fits(tree, fix)) return tree
  if (fix.kind === 'move') return applyOps(tree, [{ op: 'move', id: fix.id, parent: fix.to }])
  if (fix.kind === 'rename') return applyOps(tree, [{ op: 'set', id: fix.id, title: fix.title }])
  if (fix.kind === 'status') return applyOps(tree, [{ op: 'set', id: fix.id, status: fix.status }])
  const gone = tree.nodes.find(node => node.id === fix.id) as TreeNode
  const to = fix.to as string

  return {
    ...tree,
    focus: tree.focus === gone.id ? to : tree.focus,
    nodes: tree.nodes
      .filter(node => node.id !== gone.id)
      .map(node => {
        // A decision, a note and what hung on the one that goes are not lost.
        if (node.id === to) return { ...node, status: isDecided(node) ? node.status : isDecided(gone) ? gone.status : node.status, note: node.note || gone.note, ...(node.tried ?? gone.tried ? { tried: node.tried ?? gone.tried } : {}) }

        return node.parent === gone.id ? { ...node, parent: to } : node
      }),
  }
}

/** The proposals still to decide on. */
export const pending = (tree: Tree, review: Review): Fix[] => review.fixes.filter(fix => fits(tree, fix))

export const settle = (review: Review, fix: Fix, isTaken: boolean): Review => ({
  fixes: review.fixes.filter(one => signOf(one) !== signOf(fix)),
  dismissed: isTaken ? review.dismissed : [...review.dismissed, signOf(fix)].slice(-50),
})
