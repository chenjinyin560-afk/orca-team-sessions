/**
 * 把这个开成缺陷: what somebody ran into in a session becomes a defect in Feishu. The card is that of the iterations page
 * (feishu/project/new-defect.ts); here it is filled in with what the session says of it, for this person to read and change.
 */
import type { Made } from '../../feishu/project/protocol'
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { olderFrom, turnsOf, type Conversation } from '../logic/conversation'
import type { Offer } from '../logic/offers'
import { sessionIdOf, type Rec } from '../logic/records'
import { idOf } from '../feishu/project/state'
import { DefectOf, NewDefect } from '../feishu/project/new-defect'

const [WORDS, OUTPUT] = [400, 1_200]
const flat = (text: string) => text.replace(/\s+/g, ' ').trim()
const beginning = (text: string, most: number) => (text.length > most ? `${text.slice(0, most)}…` : text)
/** What went wrong stands at the end of what a command says. */
const end = (text: string, most: number) => (text.length > most ? `…${text.slice(-most)}` : text)

const hasFeishu = ({ status }: App['state']) => Boolean(status.value?.me && status.value.blocks?.includes('feishu'))
/** Of one session there is one defect, whoever makes it. */
const aboutOf = (rec: Rec) => `session ${rec.id ?? sessionIdOf(rec)}`

/** For the menu of a session: it opens the session with the card on top, as what it says is needed for that. */
export function asDefect({ state, acts }: App, rec: Rec): Offer | null {
  if (!hasFeishu(state) || !(rec.canOpen || rec.mine)) return null
  return { name: '把这个开成缺陷', hint: '标题和经过从这个会话里填好，你看一眼、改一改再开', act: () => acts.makeDefect(rec.key), going: '' }
}

/** What was asked for first, what went wrong last, and what the agent said of it. Only what was read of the conversation is known. */
export function told(rec: Rec, read: Conversation | null): { title: string; note: string } {
  const turns = read ? turnsOf(read) : []
  const first = read && olderFrom(read) === null ? turns.find(({ from }) => from === 'person')?.text : undefined
  const failed = turns.flatMap(({ steps }) => steps).flatMap((step) => (step.kind === 'calls' ? step.calls : [])).findLast((call) => call.failed && !call.refusal)
  const said = turns.flatMap(({ steps }) => steps).findLast((step) => step.kind === 'text')
  return {
    title: beginning(flat(rec.title), 60),
    note: [
      first && `在做的事：${beginning(flat(first), WORDS)}`,
      failed && `最后一次出错：${failed.command ?? `${failed.name} ${failed.about}`}\n${end(failed.output.trim(), OUTPUT)}`,
      said?.kind === 'text' && `AI 说的：${beginning(flat(said.text), WORDS)}`,
      `（来自${rec.mine ? '我' : ` ${rec.owner} `}的会话「${flat(rec.title)}」${rec.branch ? `，分支 ${rec.branch}` : ''}）`
    ].filter(Boolean).join('\n\n')
  }
}

/** Under the head of a session: the card while it is filled in; and once there is a defect, how far that is. */
export function SessionDefect({ app, rec, read }: { app: App; rec: Rec; read: Conversation | null }) {
  const { state, acts } = app
  if (!hasFeishu(state)) return null
  const about = aboutOf(rec)
  const open = (made: Made) => {
    acts.makeDefect(null)
    acts.openBeside({ page: 'feishu', kind: 'defect', id: idOf(made) })
  }
  // What the card begins with is taken from the conversation once that is there.
  if (state.circle.defectOf === rec.key) {
    if (!read) return html`<div class="small muted mt8" role="status">正在读这个会话，好把经过填进单子里……</div>`
    return html`<div class="making"><${NewDefect} needs=${acts.asking} what=${{ about, ...told(rec, read) }} onClose=${() => acts.makeDefect(null)} onMade=${open} /></div>`
  }
  return html`<div class="mt4"><${DefectOf} key=${about} needs=${acts.asking} about=${about} otherwise=${null} onOpen=${open} /></div>`
}
