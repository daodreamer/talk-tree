// The pane's own words in its three languages.
import type { Fix, Lang, Status, Told } from '../types'

export const LANGS: readonly Lang[] = ['zh', 'en', 'de']
export const LANG_NAMES: Record<Lang, string> = { zh: '中文', en: 'English', de: 'Deutsch' }

type Pane = {
  title: string
  command: string
  opened: string
  start: string
  pause: string
  rebuild: string
  out: string
  in: string
  fit: string
  original: string
  legend: string
  told: (told: Told | undefined, isOn: boolean) => string
  doubt: (at: number, of: number) => string
  /** What the fix would do; `node` and `to` are titles. */
  change: (fix: Fix, node: string, to: string) => string
  why: string
  proof: Record<Fix['who'], string>
  take: string
  leave: string
  tryOne: string
  trying: string
  /** Shown while no other session has taken the trial. */
  byHand: string
  stopTrying: (option: string) => string
  /** The fork's name and first message, in the person's language. */
  forkTitle: (option: string) => string
  brief: (option: string, question: string) => string
  inTrial: (option: string) => string
  bring: string
  bringAgain: string
  aside: (aside: string, stop: string) => string
  back: string
  isMain: string
  backPrompt: (aside: string, stop: string) => string
}

const STATUS: Record<Lang, Record<Status, string>> = {
  zh: { open: '未决定', chosen: '已选定', rejected: '已排除', parked: '暂缓' },
  en: { open: 'open', chosen: 'chosen', rejected: 'ruled out', parked: 'parked' },
  de: { open: 'offen', chosen: 'gewählt', rejected: 'ausgeschlossen', parked: 'zurückgestellt' },
}

export const PANE_WORDS: Record<Lang, Pane> = {
  zh: {
    title: '讨论树',
    command: '打开讨论树，并让 Haiku 跟着对话更新它',
    opened: '讨论树已打开，会跟着对话更新。',
    start: '开始跟随',
    pause: '暂停',
    rebuild: '重新整理',
    out: '缩小',
    in: '放大',
    fit: '适应',
    original: '原文',
    legend: '橙线是当前讨论的分支',
    doubt: (at, of) => `可能整理错了（${at}/${of}），由你决定`,
    change: (fix, node, to) => {
      switch (fix.kind) {
        case 'move': return `把「${node}」移到「${to}」下面`
        case 'merge': return `把「${node}」并入「${to}」`
        case 'status': return `把「${node}」改为${STATUS.zh[fix.status ?? 'open']}`
        case 'rename': return `把「${node}」改名为「${fix.title}」`
      }
    },
    why: '理由',
    proof: { user: '依据（你说的）', assistant: '依据（Claude 说的）' },
    take: '修正',
    leave: '保持原样',
    tryOne: '开分叉试一试：',
    trying: '正在另一个会话里试',
    byHand: '分叉没有自动打开。请在终端里运行，或自己分叉这个会话：',
    stopTrying: option => `不再等「${option}」的结论`,
    forkTitle: option => `试选项：${option}`,
    brief: (option, question) =>
      `这是从主对话分叉出来的会话，只用来试「${question}」的一个选项：「${option}」。先用一句话说明选它会怎样，再说最大的风险，然后问我最想先弄清哪一点。除非我要求，不要修改文件。最终选哪个在主对话里决定。`,
    inTrial: option => `这个会话只用来试「${option}」。主对话的树不会变，只会收到结论。`,
    bring: '带回结论',
    bringAgain: '更新带回的结论',
    aside: (aside, stop) => `正在聊题外话「${aside}」，主线停在「${stop}」`,
    back: '返回主线',
    isMain: '这就是主线',
    backPrompt: (aside, stop) => `回到主线：「${stop}」。先用一句话说明上次停在哪里，再给出下一步。「${aside}」先放下。`,
    told: (told, isOn) => {
      switch (told?.key) {
        case 'updating': return '更新中…'
        case 'redrawing': return '整理中…'
        case 'checking': return '对照对话核对中…'
        case 'translating': return '翻译中…'
        case 'updated': return `已更新，用时 ${told.detail} 秒`
        case 'checked': return '已核对，没有要补充的'
        case 'unreadable': return '没更新成功（回答读不懂），下一条消息时重试'
        case 'unanswered': return `没更新成功（${told.detail}），下一条消息时重试`
        case 'broken': return `没更新成功：${told.detail}`
        case 'concluding': return '正在总结结论…'
        case 'brought': return '结论已带回主对话'
        case 'nothing': return '还没有可以带回的内容，先聊几句'
        case 'unconcluded': return `没带回结论（${told.detail}），请再点一次`
        case 'cancelled': return '主对话已经不再等这个结论'
        default: return isOn ? '跟随中' : '未跟随'
      }
    },
  },
  en: {
    title: 'Talk tree',
    command: 'Open the talk tree and let Haiku keep it in step with the conversation',
    opened: 'The talk tree is open and follows the conversation.',
    start: 'Follow',
    pause: 'Pause',
    rebuild: 'Tidy up',
    out: 'Zoom out',
    in: 'Zoom in',
    fit: 'Fit',
    original: 'Original',
    legend: 'orange line: the branch being discussed',
    doubt: (at, of) => `This may be wrong (${at}/${of}), you decide`,
    change: (fix, node, to) => {
      switch (fix.kind) {
        case 'move': return `Move “${node}” under “${to}”`
        case 'merge': return `Merge “${node}” into “${to}”`
        case 'status': return `Mark “${node}” as ${STATUS.en[fix.status ?? 'open']}`
        case 'rename': return `Rename “${node}” to “${fix.title}”`
      }
    },
    why: 'Why',
    proof: { user: 'Proof (you said)', assistant: 'Proof (Claude said)' },
    take: 'Fix it',
    leave: 'Leave it',
    tryOne: 'Try in a fork:',
    trying: 'being tried in another session',
    byHand: 'The fork did not open by itself. Run this in a terminal, or fork this session yourself:',
    stopTrying: option => `Stop waiting for “${option}”`,
    forkTitle: option => `Try: ${option}`,
    brief: (option, question) =>
      `This session was forked from the main conversation only to try one option for “${question}”: “${option}”. First say in one sentence what choosing it would mean, then the biggest risk, then ask me what I most want to find out. Do not change files unless I ask. The decision is made in the main conversation.`,
    inTrial: option => `This session only tries “${option}”. The main conversation's tree stays as it is and only gets the conclusion.`,
    bring: 'Bring back the conclusion',
    bringAgain: 'Update the conclusion',
    aside: (aside, stop) => `Off topic: “${aside}”. The main line waits at “${stop}”`,
    back: 'Back to the main line',
    isMain: 'This is the main line',
    backPrompt: (aside, stop) => `Back to the main line: “${stop}”. First say in one sentence where we stopped, then give the next step. Leave “${aside}” for now.`,
    told: (told, isOn) => {
      switch (told?.key) {
        case 'updating': return 'Updating…'
        case 'redrawing': return 'Building…'
        case 'checking': return 'Checking against the conversation…'
        case 'translating': return 'Translating…'
        case 'updated': return `Updated in ${told.detail} s`
        case 'checked': return 'Checked, nothing to add'
        case 'unreadable': return 'Update failed (unreadable answer), will retry with the next message'
        case 'unanswered': return `Update failed (${told.detail}), will retry with the next message`
        case 'broken': return `Update failed: ${told.detail}`
        case 'concluding': return 'Writing the conclusion…'
        case 'brought': return 'The main conversation has the conclusion'
        case 'nothing': return 'Nothing to bring back yet, talk about the option first'
        case 'unconcluded': return `No conclusion brought back (${told.detail}), please press again`
        case 'cancelled': return 'The main conversation no longer waits for this'
        default: return isOn ? 'Following' : 'Not following'
      }
    },
  },
  de: {
    title: 'Gesprächsbaum',
    command: 'Gesprächsbaum öffnen und von Haiku mit dem Gespräch aktualisieren lassen',
    opened: 'Der Gesprächsbaum ist geöffnet und folgt dem Gespräch.',
    start: 'Folgen',
    pause: 'Pause',
    rebuild: 'Aufräumen',
    out: 'Verkleinern',
    in: 'Vergrößern',
    fit: 'Einpassen',
    original: 'Original',
    legend: 'orange Linie: der aktuell besprochene Zweig',
    doubt: (at, of) => `Das könnte falsch sein (${at}/${of}), du entscheidest`,
    change: (fix, node, to) => {
      switch (fix.kind) {
        case 'move': return `„${node}“ unter „${to}“ verschieben`
        case 'merge': return `„${node}“ mit „${to}“ zusammenführen`
        case 'status': return `„${node}“ als ${STATUS.de[fix.status ?? 'open']} markieren`
        case 'rename': return `„${node}“ in „${fix.title}“ umbenennen`
      }
    },
    why: 'Grund',
    proof: { user: 'Beleg (von dir)', assistant: 'Beleg (von Claude)' },
    take: 'Korrigieren',
    leave: 'So lassen',
    tryOne: 'In einem Fork ausprobieren:',
    trying: 'wird in einer anderen Sitzung ausprobiert',
    byHand: 'Der Fork hat sich nicht von selbst geöffnet. Im Terminal ausführen oder diese Sitzung selbst forken:',
    stopTrying: option => `Nicht mehr auf „${option}“ warten`,
    forkTitle: option => `Ausprobieren: ${option}`,
    brief: (option, question) =>
      `Diese Sitzung ist ein Fork des Hauptgesprächs, nur um eine Option für „${question}“ auszuprobieren: „${option}“. Sag zuerst in einem Satz, was diese Wahl bedeuten würde, dann das größte Risiko, und frag mich dann, was ich am ehesten klären will. Ändere keine Dateien, außer ich bitte darum. Entschieden wird im Hauptgespräch.`,
    inTrial: option => `Diese Sitzung probiert nur „${option}“ aus. Der Baum im Hauptgespräch bleibt, er bekommt nur das Fazit.`,
    bring: 'Fazit zurückbringen',
    bringAgain: 'Fazit aktualisieren',
    aside: (aside, stop) => `Nebenthema: „${aside}“. Das Hauptthema wartet bei „${stop}“`,
    back: 'Zurück zum Hauptthema',
    isMain: 'Das ist das Hauptthema',
    backPrompt: (aside, stop) => `Zurück zum Hauptthema: „${stop}“. Sag zuerst in einem Satz, wo wir stehen geblieben sind, dann den nächsten Schritt. „${aside}“ lassen wir erst einmal.`,
    told: (told, isOn) => {
      switch (told?.key) {
        case 'updating': return 'Wird aktualisiert…'
        case 'redrawing': return 'Wird aufgebaut…'
        case 'checking': return 'Wird mit dem Gespräch abgeglichen…'
        case 'translating': return 'Wird übersetzt…'
        case 'updated': return `Aktualisiert in ${told.detail.replace('.', ',')} s`
        case 'checked': return 'Geprüft, nichts zu ergänzen'
        case 'unreadable': return 'Aktualisierung fehlgeschlagen (Antwort nicht lesbar), neuer Versuch bei der nächsten Nachricht'
        case 'unanswered': return `Aktualisierung fehlgeschlagen (${told.detail}), neuer Versuch bei der nächsten Nachricht`
        case 'broken': return `Aktualisierung fehlgeschlagen: ${told.detail}`
        case 'concluding': return 'Fazit wird geschrieben…'
        case 'brought': return 'Das Fazit ist im Hauptgespräch'
        case 'nothing': return 'Noch nichts zum Zurückbringen, erst über die Option sprechen'
        case 'unconcluded': return `Kein Fazit zurückgebracht (${told.detail}), bitte noch einmal drücken`
        case 'cancelled': return 'Das Hauptgespräch wartet nicht mehr darauf'
        default: return isOn ? 'Folgt dem Gespräch' : 'Folgt nicht'
      }
    },
  },
}
