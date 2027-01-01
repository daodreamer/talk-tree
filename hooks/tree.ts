// The tree and the only ways it changes. Pure code: the model names operations,
// and whatever does not fit the tree is dropped here.
import type { Kind, Status, Tree, TreeNode } from '../types'

export const ROOT = 'root'
const MAX_NODES = 150
// German and English need more letters than Chinese for the same thing.
export const MAX_TITLE = 80
export const MAX_NOTE = 120
// One sentence with a condition and a finding, which the model does not always keep short.
export const MAX_VERDICT = 220

export type Op = {
  op: 'add' | 'set' | 'move' | 'focus'
  id: string
  parent?: string
  kind?: Kind
  status?: Status
  title?: string
  note?: string
}

export const emptyTree = (): Tree => ({
  nodes: [{ id: ROOT, parent: null, kind: 'topic', status: 'open', title: '', note: '' }],
  focus: ROOT,
})

const KINDS: readonly string[] = ['question', 'option']
const STATUSES: readonly string[] = ['open', 'chosen', 'rejected', 'parked']

export const clean = (text: unknown, max: number): string | undefined => {
  if (typeof text !== 'string') return undefined
  const one = text.replace(/\s+/g, ' ').trim()
  const chars = [...one]

  return chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : one
}

export const pathTo = (tree: Tree, id: string): string[] => {
  const byId = new Map(tree.nodes.map(node => [node.id, node]))
  const path: string[] = []
  let at = byId.get(id)
  while (at !== undefined && !path.includes(at.id)) {
    path.unshift(at.id)
    at = at.parent === null ? undefined : byId.get(at.parent)
  }

  return path
}

const applyOne = (tree: Tree, op: Op): Tree => {
  const held = tree.nodes.find(node => node.id === op.id)
  const status = STATUSES.includes(op.status ?? '') ? op.status : undefined
  const title = clean(op.title, MAX_TITLE)
  const note = clean(op.note, MAX_NOTE)

  if (op.op === 'focus') return held ? { ...tree, focus: op.id } : tree

  if (op.op === 'move') {
    const parent = tree.nodes.find(node => node.id === op.parent)
    // Never the root, and never under itself or what hangs on it.
    if (!held || !parent || held.id === ROOT) return tree
    if (pathTo(tree, parent.id).includes(held.id)) return tree

    return {
      ...tree,
      nodes: tree.nodes.map(node => (node.id === held.id ? { ...node, parent: parent.id } : node)),
    }
  }

  // An `add` of an id that is there already changes it: no twin appears.
  if (held) {
    const next: TreeNode = {
      ...held,
      title: title || held.title,
      note: note ?? held.note,
      status: held.id === ROOT ? held.status : (status ?? held.status),
    }

    return { ...tree, nodes: tree.nodes.map(node => (node.id === held.id ? next : node)) }
  }

  if (op.op !== 'add' || !title || tree.nodes.length >= MAX_NODES) return tree
  if (!/^[\w-]{1,40}$/.test(op.id)) return tree
  const parent = tree.nodes.some(node => node.id === op.parent) ? (op.parent as string) : ROOT
  const kind = KINDS.includes(op.kind ?? '') ? (op.kind as Kind) : 'question'

  return {
    ...tree,
    nodes: [...tree.nodes, { id: op.id, parent, kind, status: status ?? 'open', title, note: note ?? '' }],
  }
}

export const applyOps = (tree: Tree, ops: readonly Op[]): Tree => ops.reduce(applyOne, tree)

export const childrenOf = (tree: Tree, id: string): TreeNode[] =>
  tree.nodes.filter(node => node.parent === id)

/** The trunk: the main questions in their order. What is parked is off the main line. */
export const trunkOf = (tree: Tree): TreeNode[] =>
  childrenOf(tree, ROOT).filter(node => node.kind === 'question' && node.status !== 'parked')

/** The parked question a node belongs to, if it is off the main line. */
export const asideOf = (tree: Tree, id: string): string | undefined => {
  const top = tree.nodes.find(node => node.id === pathTo(tree, id)[1])

  return top?.status === 'parked' ? top.id : undefined
}

/** Where the main line waits: the last question on the way to the focus, else on the trunk. */
export const stopOf = (tree: Tree): TreeNode | undefined => {
  const path = asideOf(tree, tree.focus) ? [] : pathTo(tree, tree.focus)
  const questions = path.map(id => tree.nodes.find(node => node.id === id)).filter(node => node?.kind === 'question')

  return questions[questions.length - 1] ?? trunkOf(tree).at(-1) ?? tree.nodes.find(node => node.id === ROOT)
}

/** What was taken for an aside is on the main line after all. */
export const takeIn = (tree: Tree, id: string): Tree => ({
  ...applyOps(tree, [{ op: 'set', id, status: 'open' }, { op: 'focus', id }]),
  aside: undefined,
})

/** The tree in words, as the model reads it: one line a node, indented. */
export const outline = (tree: Tree): string => {
  const lines: string[] = []
  const walk = (node: TreeNode, depth: number) => {
    const focus = node.id === tree.focus ? ' <- focus' : ''
    const note = node.note ? ` | ${node.note}` : ''
    const tried = node.tried ? ` | tried in another session: ${node.tried.verdict ?? 'not finished'}` : ''
    lines.push(`${'  '.repeat(depth)}${node.id} [${node.kind}, ${node.status}] ${node.title || '(no title yet)'}${note}${tried}${focus}`)
    for (const child of childrenOf(tree, node.id)) walk(child, depth + 1)
  }
  for (const root of tree.nodes.filter(node => node.parent === null)) walk(root, 0)

  return lines.join('\n')
}
