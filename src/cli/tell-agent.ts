/**
 * Tells an agent in its chat what became of what it wrote down. Only where that is open in one of Orca's chats: a chat is
 * spoken to by its name, and has the words wait while its agent is at work. Into a terminal nothing is typed: another
 * session, or a shell, may be in there by then. Whoever is not told here hears it with the next `team` that they run.
 */
import type { OrcaWorkerApi } from 'orca/worker'
import { wentWrong } from '../../host/reports/why.mjs'
import type { OrcaChats } from '../orca-chats'
import type { OrcaSessions } from '../orca-sessions'
import { newsOf, type AgentDrafts, type Kept, type Origin } from './drafts'

type Needs = { orca: OrcaWorkerApi; sessions: OrcaSessions; chats: OrcaChats; drafts: () => AgentDrafts }

export async function tellAgents(needs: Needs, draft: Kept): Promise<void> {
  for (const origin of draft.origins.filter(({ isTold, session, hostId }) => !isTold && session && hostId === null)) {
    await tellOne(needs, draft, origin).catch((error: Error) => wentWrong(needs.orca.log, '没能告诉 AI 草稿发了没有', error))
  }
}

async function tellOne({ sessions, chats, drafts }: Needs, draft: Kept, origin: Origin): Promise<void> {
  const place = await sessions.whereIs(origin.session!)
  if (!place || place.terminalId !== null) return
  const chat = await chats.find(origin.session!.sessionId)
  if (!chat) return
  await chats.say(chat, `【团队会话】${newsOf(draft, String(draft.id), { isHere: true, isItsOwn: true })}`)
  drafts().heard([draft.id], origin)
}
