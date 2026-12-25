/** One session of this person's own in 我的, in one line, of whichever agent: its mark, which says that it runs, what it is called, whether it waits for them, whether others see it, and when it was used. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { showing } from '../logic/offers'
import { isShared, type Rec } from '../logic/records'
import { sharedWith } from '../logic/shared-with'
import { isAtWork } from '../logic/states'
import { ago } from '../logic/time'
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
  const isOpen = state.open === key
  // Beside one that is open here it stands over what was said there.
  const failure = isOpen ? undefined : state.notShown[key]
  const said = state.inChats[key]?.said
  // One of the two, as a narrow panel has no room for the title beside both: that it waits for them comes first, and is over soon.
  const is = rec.state === 'waiting' ? html`<${StateTag} rec=${rec} />` : isShared(rec) && html`<${Tag} title=${rec.earlier === 'coming' ? `${sharedWith(rec)}。更早的还在传，不用等` : sharedWith(rec)}>${rec.earlier === 'coming' ? '已共享，还在传' : '已共享'}<//>`
  const marks = html`<${SessionMarks} app=${app} rec=${rec} /><${DraftMark} app=${app} rec=${rec} />${is}`
  return html`
    <${Row} id=${key} isLine isOn=${isOpen} title=${rec.isBranch ? `分支 · ${rec.title}` : rec.title} marks=${marks} at=${showing(app, rec)?.going || ago(rec.updatedAt, state.now)} open=${() => acts.openSession(key)}
      lead=${html`<${AgentLead} agent=${rec.agent} isRunning=${isAtWork(rec)} />`} menu=${menuOn({ kind: 'session', key, where: 'mine' }, state.menu)}
      below=${(failure || said) && html`<${InChatNote} app=${app} rec=${rec} /><${NotDone} what="没有打开" failure=${failure} />`} />`
}
