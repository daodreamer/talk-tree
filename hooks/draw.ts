// The tree as one SVG: the trunk runs down the left side, branches go to the right.
import { ROOT, childrenOf, pathTo, trunkOf } from './tree'
import type { Tree, TreeNode } from '../types'

const W = 210
const TRUNK_W = 236
const GAP_X = 48
const GAP_Y = 14
// Between the trunk's boxes, so that its line shows.
const GAP_TRUNK = 26
// Where a line meets a box: level with the first words, so a first branch runs straight.
const ANCHOR = 19
const INK = '#1f3a5f'
const FOCUS = '#e07b39'
const ASIDE = '#d99a2b'
const PAD = 16
const TITLE = 14
const NOTE = 12

const LOOK = {
  topic: { fill: '#1f3a5f', line: '#1f3a5f', ink: '#ffffff' },
  question: { fill: '#dbeafe', line: '#5b8dd6', ink: '#12263f' },
  open: { fill: '#f6f5f1', line: '#a8a59b', ink: '#26251f' },
  chosen: { fill: '#cdebd3', line: '#2f9e55', ink: '#0f3d20' },
  rejected: { fill: '#ecebe8', line: '#c4c1b9', ink: '#8a877e' },
  parked: { fill: '#fdebc8', line: '#d99a2b', ink: '#5a3c06' },
} as const

const MARK = { open: '', chosen: '✓ ', rejected: '✕ ', parked: '⏸ ' } as const

const lookOf = (node: TreeNode) => {
  if (node.kind === 'topic') return LOOK.topic
  if (node.status !== 'open') return LOOK[node.status]

  return node.kind === 'question' ? LOOK.question : LOOK.open
}

const isWide = (char: string) => /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/.test(char)
const widthOf = (text: string, size: number) =>
  [...text].reduce((sum, char) => sum + (isWide(char) ? size : size * 0.58), 0)

/** Lines no wider than `max`, broken between words, or between any two wide characters. */
export const wrap = (text: string, size: number, max: number, rows: number): string[] => {
  // A word too long for a line, as German has them, is broken with a hyphen.
  const most = Math.floor(max / (size * 0.58)) - 1
  const parts = (text.match(/[\x21-\x7e\u00a1-\u024f]+|\s+|./gu) ?? []).flatMap(part =>
    widthOf(part, size) <= max ? [part] : (part.match(new RegExp(`.{1,${most}}`, 'gu')) ?? []).map((bit, i, all) => (i < all.length - 1 ? `${bit}-` : bit)),
  )
  const lines: string[] = []
  let line = ''
  for (const part of parts) {
    if (line && widthOf(line + part, size) > max) {
      lines.push(line.trimEnd())
      line = part.trimStart()
    } else {
      line += part
    }
  }
  if (line.trim()) lines.push(line.trimEnd())
  // Whatever still does not fit is cut to the box.
  const fit = lines.map(one => {
    let cut = one
    while (widthOf(cut, size) > max) cut = [...cut].slice(0, -1).join('')

    return cut
  })
  if (fit.length <= rows) return fit

  return [...fit.slice(0, rows - 1), `${[...(fit[rows - 1] ?? '')].slice(0, -1).join('')}…`]
}

const esc = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

type Role = 'trunk' | 'branch'
type Placed = { node: TreeNode; role: Role; x: number; y: number; w: number; h: number; title: string[]; note: string[]; tried: string[] }

export const layout = (tree: Tree, trying = '…'): { placed: Placed[]; width: number; height: number } => {
  const placed: Placed[] = []
  let bottom = PAD

  // Column 0 is the trunk. Each node starts level with its parent and has its band to itself.
  const place = (node: TreeNode, column: number, kids: readonly TreeNode[]) => {
    const w = column === 0 ? TRUNK_W : W
    const title = wrap(`${MARK[node.status]}${node.title || '…'}`, TITLE, w - 24, 3)
    const note = node.status === 'rejected' ? [] : wrap(node.note, NOTE, w - 24, 4)
    const tried = node.tried ? wrap(`⑂ ${node.tried.verdict ?? trying}`, NOTE, w - 24, 9) : []
    const small = note.length + tried.length
    const h = 18 + title.length * 19 + (small > 0 ? 3 + small * 16 : 0)
    const y = bottom
    const x = column === 0 ? PAD : PAD + TRUNK_W + GAP_X + (column - 1) * (W + GAP_X)
    placed.push({ node, role: column === 0 ? 'trunk' : 'branch', x, y, w, h, title, note, tried })
    for (const kid of kids) place(kid, column + 1, childrenOf(tree, kid.id))
    bottom = Math.max(bottom, y + h + (column === 0 ? GAP_TRUNK : GAP_Y))
  }

  const trunk = trunkOf(tree)
  const onRoot = childrenOf(tree, ROOT).filter(node => !trunk.includes(node))
  const isAside = (node: TreeNode) => node.status === 'parked'
  const root = tree.nodes.find(node => node.id === ROOT)
  if (root) place(root, 0, onRoot.filter(node => !isAside(node)))
  for (const node of trunk) place(node, 0, childrenOf(tree, node.id))
  // What is off the main line comes last, beside the trunk and not on it.
  for (const node of onRoot.filter(isAside)) place(node, 1, childrenOf(tree, node.id))

  return {
    placed,
    width: Math.max(...placed.map(one => one.x + one.w)) + PAD,
    height: Math.max(...placed.map(one => one.y + one.h)) + PAD,
  }
}

/** `doubt` is the node a proposed fix is about, `trying` what an option says while its trial goes on. */
export const draw = (tree: Tree, doubt?: string, trying?: string): { source: string; width: number; height: number } => {
  const { placed, width, height } = layout(tree, trying)
  const byId = new Map(placed.map(one => [one.node.id, one]))
  const path = new Set(pathTo(tree, tree.focus))
  const isOnPath = (one: Placed) => path.has(one.node.id)
  const trunk = placed.filter(one => one.role === 'trunk')
  const foot = trunk[trunk.length - 1]
  const middle = PAD + TRUNK_W / 2

  const spine = foot && trunk.length > 1 ? `<path d="M${middle} ${PAD + 10}V${foot.y + 10}" fill="none" stroke="${INK}" stroke-width="6"/>` : ''

  const lines = placed
    .filter(one => one.role === 'branch')
    .sort((a, b) => Number(isOnPath(a)) - Number(isOnPath(b)))
    .map(one => {
      const from = byId.get(one.node.parent as string)
      if (!from || !foot) return ''
      const to = one.y + ANCHOR
      if (from.node.id === ROOT && one.node.status === 'parked') {
        return `<path d="M${middle} ${foot.y + foot.h}V${to}H${one.x}" fill="none" stroke="#d99a2b" stroke-width="1.6" stroke-dasharray="5 5"/>`
      }
      const out = from.x + from.w
      const look = isOnPath(one) ? `stroke="${FOCUS}" stroke-width="4"` : 'stroke="#9a978d" stroke-width="1.6"'

      return `<path d="M${out} ${from.y + ANCHOR}H${out + GAP_X / 2}V${to}H${one.x}" fill="none" stroke-linejoin="round" ${look}/>`
    })

  const boxes = placed.map(one => {
    const { node, role, x, y, w, h, title, note, tried } = one
    const look = lookOf(node)
    const isFocus = node.id === tree.focus
    const edge = isFocus || node.id === tree.aside
      ? `stroke="${isFocus ? FOCUS : ASIDE}" stroke-width="3.5"`
      : role === 'trunk'
        ? `stroke="${isOnPath(one) && node.id !== ROOT ? FOCUS : INK}" stroke-width="2.4"`
        : `stroke="${look.line}" stroke-width="1.4"`
    const strike = node.status === 'rejected' ? ' text-decoration="line-through"' : ''
    const titles = title.map(
      (line, i) => `<text x="${x + 12}" y="${y + 23 + i * 19}" font-size="${TITLE}" font-weight="${role === 'trunk' ? 700 : 600}"${strike}>${esc(line)}</text>`,
    )
    const under = y + 23 + title.length * 19
    const notes = note.map(
      (line, i) => `<text x="${x + 12}" y="${under + i * 16}" font-size="${NOTE}" opacity="0.8">${esc(line)}</text>`,
    )

    const trials = tried.map(
      (line, i) => `<text x="${x + 12}" y="${under + (note.length + i) * 16}" font-size="${NOTE}" font-weight="600" fill="#0f6e74">${esc(line)}</text>`,
    )
    const mark = node.id === doubt ? `<rect x="${x - 5}" y="${y - 5}" width="${w + 10}" height="${h + 10}" rx="12" fill="none" stroke="#c8372d" stroke-width="2.5" stroke-dasharray="7 4"/>` : ''

    return `${mark}<g fill="${look.ink}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="9" fill="${look.fill}" ${edge}/>${titles.join('')}${notes.join('')}${trials.join('')}</g>`
  })

  const source = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="'Segoe UI','Microsoft YaHei','PingFang SC',sans-serif">${spine}${lines.join('')}${boxes.join('')}</svg>`

  return { source, width, height }
}
