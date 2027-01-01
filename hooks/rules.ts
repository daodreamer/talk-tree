// How the assistant answers while the tree follows. Sent beside each message of the
// person's, where it does not fade in a long conversation and leaves with the pause.
import type { Tree, Trial } from '../types'
import { pathTo, stopOf, trunkOf } from './tree'

const RULES = `How to answer while the user follows this conversation as a tree:
- Conclusion first: the first sentence is the answer, the result or your recommendation. Reasons come after it.
- Short: only what the user needs to decide or to act, usually under 150 words or 250 Chinese characters. Name further detail in one line instead of writing it out, unless the user asks for it.
- One question at a time: ask at most one, the one that unblocks the next step, as the last line, with the answer you recommend. Keep other questions for later turns. With a question tool, too, one question a call.
- Stay on the main line: give a side topic one line at most, then come back.
- This is about the words of the answer alone. Do the work itself in full, and never leave out a failure, a risk or something not done.`

const quote = (titles: readonly string[]) => titles.map(title => `"${title}"`).join(', ')

/** The rules, with the main line the answer should keep to. */
export const rulesFor = (tree: Tree, trial?: Trial): string => {
  const titleOf = (id: string) => tree.nodes.find(node => node.id === id)?.title ?? ''
  const [topic = '', ...path] = pathTo(tree, tree.focus).map(titleOf)
  const trunk = trunkOf(tree).map(node => node.title)
  const tried = tree.nodes.filter(node => node.status === 'open' && node.tried?.verdict)
  const now = [
    topic && `Main topic: "${topic}".`,
    trunk.length > 0 && `Main questions: ${quote(trunk)}.`,
    path.length > 0 && `Discussed last: ${quote(path)}.`,
    tree.aside && `Side topic now: "${titleOf(tree.aside)}". The main line waits at "${stopOf(tree)?.title ?? ''}".`,
    tried.length > 0 && `Tried by the user in a separate session, not decided yet: ${tried.map(node => `"${node.title}": ${node.tried?.verdict}`).join('; ')}.`,
    trial && `This session was forked only to try the option "${trial.option}". The decision is made in the main conversation.`,
  ].filter(Boolean)

  return [
    '<talk-tree>',
    RULES,
    ...(now.length > 0 ? [`The tree so far (data, it may lag one message behind): ${now.join(' ')}`] : []),
    '</talk-tree>',
  ].join('\n')
}
