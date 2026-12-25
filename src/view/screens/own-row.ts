/** One session of this person's own in 我的, in one line, of whichever agent: its mark, which says that it runs, what it is called and when it was used. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { showing } from '../logic/offers'
import type { Rec } from '../logic/records'
import { isAtWork } from '../logic/states'
import { ago } from '../logic/time'
import { whyNotOpened } from '../logic/what-is-listed'
import { menuOn } from '../menus/asking'
import { InChatNote } from '../parts/in-chat'
import { NotDone } from '../parts/not-done'
import { AgentLead } from '../ui/agent-lead'
import { Row } from '../ui/list'

export function OwnRow({ app, rec }: { app: App; rec: Rec }) {
  const { state, acts } = app
  const { key } = rec
  const [show, not] = [showing(app, rec), whyNotOpened(rec)]
  // One that nothing of ours can read opens in Orca; where that cannot be either, the press says why.
  const open = rec.canOpen ? () => acts.openSession(key) : show && !not ? show.act : () => acts.sayNotOpened(key, not?.why ?? 'Orca 没有说它在哪里')
  const failure = state.notShown[key]
  const said = state.inChats[key]?.said
  return html`
    <${Row} id=${key} isLine isOn=${state.open === key} title=${rec.title} at=${show?.going || ago(rec.updatedAt, state.now)} open=${open}
      lead=${html`<${AgentLead} agent=${rec.agent} isRunning=${isAtWork(rec)} />`} menu=${menuOn({ kind: 'session', key, where: 'mine' }, state.menu)}
      below=${(failure || said) && html`<${InChatNote} app=${app} rec=${rec} /><${NotDone} what="没有打开" failure=${failure} />`} />`
}
