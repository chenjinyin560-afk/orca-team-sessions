/** For 待办: this person's own sessions whose agent stands still until they allow a step or answer it. */
import { isClaude } from '../../agents'
import type { App } from '../acts'
import { confirming } from '../logic/offers'
import { isAsking, waitsFor, waitsSince } from '../logic/waiting'
import type { Row } from './todo'

/** Those that the panel has heard of: what is on the server, what is open in this person's Orca (see `readWaitingHere`), and what 我的 has listed. */
export function waitingRows(app: App): Row[] {
  const { state, acts } = app
  return Object.values(state.records).filter(({ mine, state: at }) => mine && at === 'waiting').map((rec): Row => {
    const [asks, there] = [isAsking(rec.doing), confirming(app, rec)]
    const reminds = state.circle.inbox.find(({ kind, sessionId }) => kind === 'remind' && sessionId === rec.id)?.by
    return {
      id: `session ${rec.key}`, about: `session ${rec.key}`, urgency: 'approve', agent: rec.agent, at: waitsSince(rec) ?? rec.waitsFrom ?? rec.updatedAt,
      text: `${asks ? `「${rec.title}」在问你` : isClaude(rec.agent) ? `「${rec.title}」等你批准` : `「${rec.title}」在等你`}${reminds ? `，${reminds.name} 提醒你` : ''}`,
      ...(rec.doing && (asks ? { quote: waitsFor(rec.doing) } : { code: rec.doing.about || rec.doing.name })),
      acts: there ? [{ name: there.name, act: there.act, isMain: true, isBusy: there.going !== '' }] : [],
      ...(rec.canOpen ? { open: () => acts.openSession(rec.key) } : there && { open: there.act })
    }
  })
}
