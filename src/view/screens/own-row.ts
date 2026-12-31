/** One session of this person's own in 我的, in one line, of whichever agent: its mark, which says that it runs, what it is called, whether it waits for them, whether others see it, and when it was used. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { sharing, showing } from '../logic/offers'
import { isShared, type Rec } from '../logic/records'
import { sharedWith } from '../logic/shared-with'
import { isAtWork } from '../logic/states'
import { ago } from '../logic/time'
import { menuOn } from '../menus/asking'
import { DraftMark } from '../parts/draft-mark'
import { InChatNote } from '../parts/in-chat'
import { People } from '../parts/icons'
import { NotDone } from '../parts/not-done'
import { OfferButton } from '../parts/offer-button'
import { SessionMarks } from '../parts/session-marks'
import { StateTag } from '../parts/state-tag'
import { TerminalMark } from '../parts/terminal-mark'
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
  const is = rec.state === 'waiting' ? html`<${StateTag} rec=${rec} />`
    : isShared(rec) && (rec.earlier === 'coming' ? html`<${Tag} title=${`${sharedWith(rec)}。更早的还在传，不用等`}>还在传<//>` : html`<span class="u-shared" role="img" aria-label="已共享" title=${sharedWith(rec)}><${People} /></span>`)
  const marks = html`<${SessionMarks} app=${app} rec=${rec} /><${DraftMark} app=${app} rec=${rec} /><${TerminalMark} rec=${rec} />${is}`
  return html`
    <${Row} id=${key} isLine isOn=${isOpen} title=${rec.isBranch ? `分支 · ${rec.title}` : rec.title} marks=${marks} at=${showing(app, rec)?.going || ago(rec.updatedAt, state.now)} open=${() => acts.openSession(key)}
      lead=${html`<${AgentLead} agent=${rec.agent} isRunning=${isAtWork(rec)} />`} menu=${menuOn({ kind: 'session', key, where: 'mine' }, state.menu)}
      quick=${rec.own && html`<${OfferButton} offer=${sharing(app, rec)} />`}
      below=${(failure || said) && html`<${InChatNote} app=${app} rec=${rec} /><${NotDone} what="没有打开" failure=${failure} />`} />`
}
