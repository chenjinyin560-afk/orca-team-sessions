/** 知识 in the dialog about sharing: that a session for the whole team is read at night, by whose AI, and the switch for this one. */
import { html, useEffect, useState } from '../lib/preact-htm.mjs'
import type { InSharing } from '../shell/page'
import { OnOff, Section } from '../ui/form'
import type { Given } from './parts'
import { madeBy } from './words'

/** Nothing as long as no agent is connected to the team server: nothing is read then. What is chosen goes with the sharing, and counts from the same moment on. */
export function ReadAtNight({ own: { state, acts }, rec: { id }, isRead, isLocked, setRead }: Given & InSharing) {
  /** How it is on the server; it may have been said there before that this one is not to be read. */
  const [known, setKnown] = useState<boolean | null>(id ? null : true)
  const isUnread = state.page.value === null
  useEffect(() => { if (isUnread) void acts.readPage() }, [])
  useEffect(() => {
    if (!id) return undefined
    let isLate = false
    void acts.askIsRead(id).then((said) => { if (!isLate) setKnown(said) })
    return () => { isLate = true }
  }, [id])
  const agent = state.page.value?.night.agent
  if (!agent) return null
  return html`
    <${Section} title="每晚整理" about=${`每晚整理时，内容（去掉认得出的密码以后）会发给 ${madeBy(agent)} 的 AI。`}>
      <${OnOff} label="读这个会话" about="不想给它读就关掉，以后在“知识 → 每晚整理”里也能改。" on=${isRead ?? known ?? true} isBusy=${isRead === undefined && known === null} why=${isLocked ? '正在保存，好了再改。' : undefined} onChange=${setRead} />
    <//>`
}
