export type Kind = 'topic' | 'question' | 'option'
export type Status = 'open' | 'chosen' | 'rejected' | 'parked'

export type Lang = 'zh' | 'en' | 'de'

/** An option tried in a session of its own. No verdict yet: still going on. `command` opens that session by hand. */
export type Tried = { verdict?: string; command?: string }

export type TreeNode = {
  id: string
  parent: string | null
  kind: Kind
  status: Status
  title: string
  note: string
  tried?: Tried
}

/**
 * `lang` is the one the person writes in, and the nodes with them. `aside` is the parked
 * question being talked about while the main line waits at `focus`.
 */
export type Tree = { nodes: TreeNode[]; focus: string; lang?: Lang | 'other'; aside?: string }

/** A trial as the sessions share it in the store; `main` is the session that began it. */
export type Trial = {
  key: string
  main: string
  option: string
  question: string
  at: number
  isTaken: boolean
  verdict?: string
}

/** In the fork: which trial it is, and how many messages it was given at its start. */
export type OwnTrial = { trial: Trial; from: number }

/** One node in another language; `of` is the wording it was made from. */
export type Text = { of: string; title: string; note: string; tried?: string }

/** The translations asked for so far: by language, then by node id. */
export type Texts = Partial<Record<Lang, Record<string, Text>>>

/** A mistake the tree seems to hold, for the person to decide on. `to`: the new parent, or the node that stays. */
export type Fix = {
  kind: 'move' | 'merge' | 'status' | 'rename'
  id: string
  to?: string
  status?: Status
  title?: string
  why: string
  quote: string
  who: 'user' | 'assistant'
}

/** `dismissed` names the fixes the person turned down. */
export type Review = { fixes: Fix[]; dismissed: string[] }

/** What the status line says, held apart from any language. */
export type Told = {
  key: 'updating' | 'redrawing' | 'checking' | 'translating' | 'updated' | 'checked' | 'unreadable' | 'unanswered' | 'broken' | 'concluding' | 'brought' | 'nothing' | 'unconcluded' | 'cancelled'
  detail: string
}

export type Follow = {
  isOn: boolean
  phase: 'idle' | 'working' | 'failed'
  told?: Told
}

declare module 'claude-code' {
  interface PluginState {
    'talk-tree': {
      tree: Shaped<Tree>
      follow: Shaped<Follow>
      zoom: number
      view: 'own' | Lang
      texts: Shaped<Texts>
      review: Shaped<Review>
      home: string
      own: Shaped<{ held: OwnTrial | null }>
      tail: string
    }
  }
}
