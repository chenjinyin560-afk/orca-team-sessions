/** One session of this person's own in 我的, in one line, of whichever agent: its mark, which says that it runs, what it is called, whether it waits for them, whether others see it, and when it was used. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { showing } from '../logic/offers'
import { isShared, type Rec } from '../logic/records'
import { sharedWith } from '../logic/shared-with'
import { isAtWork } from '../logic/states'
import { ago } from '../logic/time'
import { whyNotOpened } from '../logic/what-is-listed'
import { menuOn } from '../menus/asking'
import { DraftMark } from '../parts/draft-mark'
import { InChatNote } from '../parts/in-chat'
import { NotDone } from '../parts/not-done'
import { SessionMarks } from '../parts/session-marks'
import { StateTag } from '../parts/state-tag'
import { AgentLead } from '../ui/agent-lead'
import { Row } from '../ui/list'
import { Tag } from '../ui/states'

export function OwnRow({ app, rec }: { app: App; rec: Rec }) {
  const { state, acts } = app
  const { key } = rec
  const [show, not] = [showing(app, rec), whyNotOpened(rec)]
  // One that nothing of ours can read opens in Orca; where that cannot be either, the press says why.
  const open = rec.canOpen ? () => acts.openSession(key) : show && !not ? show.act : () => acts.sayNotOpened(key, not?.why ?? 'Orca 没有说它在哪里')
  const failure = state.notShown[key]
  const said = state.inChats[key]?.said
  // One of the two, as a narrow panel has no room for the title beside both: that it waits for them comes first, and is over soon.
  const is = rec.state === 'waiting' ? html`<${StateTag} rec=${rec} />` : isShared(rec) && html`<${Tag} title=${sharedWith(rec)}>已共享<//>`
  const marks = html`<${SessionMarks} app=${app} rec=${rec} /><${DraftMark} app=${app} rec=${rec} />${is}`
  return html`
    <${Row} id=${key} isLine isOn=${state.open === key} title=${rec.isBranch ? `分支 · ${rec.title}` : rec.title} marks=${marks} at=${show?.going || ago(rec.updatedAt, state.now)} open=${open}
      lead=${html`<${AgentLead} agent=${rec.agent} isRunning=${isAtWork(rec)} />`} menu=${menuOn({ kind: 'session', key, where: 'mine' }, state.menu)}
      below=${(failure || said) && html`<${InChatNote} app=${app} rec=${rec} /><${NotDone} what="没有打开" failure=${failure} />`} />`
}
