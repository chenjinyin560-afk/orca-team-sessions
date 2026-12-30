/**
 * What another computer of this person's may ask of this Orca (`team` on a computer behind SSH or in WSL). It comes by the
 * team server, with a login that lies in a file on that computer and that others there may be able to read; and the
 * answer goes back the same way. So nothing is given to it that is on this computer alone: no session that is not on the
 * team server already, nothing that this person has in a skill of theirs, and of drafts only those that were put from there,
 * and of these only how they are (`far` in drafts.ts). What is asked and what is answered is put together anew here, by the
 * names that are meant, wherever this computer has a part in it: what is added to it one day does not go along unseen.
 * The rest is as the team server or Feishu gave it. Whatever is not named by a part of the command (`asksFar` in
 * host/cli/part.mjs) is not answered at all.
 */
import { ASKS_FAR } from '../../host/cli/index.mjs'
import { TeamError } from '../../host/cli/part.mjs'
import { isUnshared } from '../unshared'

type Asked = Record<string, unknown>
/** Asks this Orca. */
type Ask = (name: string, input: object) => Promise<any>
const no = (text: string) => new TeamError('failed', text)

/** What is asked for, once it was looked at. */
const LOOKS: Record<string, (input: Asked, hostId: string, ask: Ask) => object | Promise<object>> = {
  'session.page': ({ id, before }) => {
    if (isUnshared(String(id))) throw no('这个会话没有共享，只在他自己的电脑上，从这里看不到。')
    return { id, ...(before !== undefined && { before }) }
  },
  // Whoever has the link signs in for this person from then on.
  'feishu.project.signIn': async (_, __, ask) => {
    if ((await ask('feishu.project.account', {}))?.is === 'in') throw no('飞书项目已经登录着。要换一个账号，在 Orca 的面板里换。')
    return {}
  },
  'skills.files': (asked) => {
    if ('key' in asked || typeof asked.id !== 'string') throw no('这个只在 Orca 那台电脑上，没有放进团队，从这里看不到。')
    return { id: asked.id }
  }
}

/** Of what this person has on their computers, which of the team's they have, and how that stands. What is in it, how it is called there, and where it lies is not said: they may have changed all of that. */
const ofTeam = ({ isAdmin, local, team, waiting, own }: any) => {
  const known = new Map<string, any>(team.map((one: any) => [one.id, one]))
  return {
    isAdmin, team, waiting, own, ended: [],
    local: local.filter(({ id }: any) => known.has(id)).map(({ id, state, group }: any) => {
      const { name, title, about } = known.get(id)
      return { id, name, title, about, state, group, where: '', lines: [{ place: '', computer: '他的电脑', words: '装在哪，在 Orca 里看' }], scripts: [], keys: [] }
    })
  }
}
/** What goes of an answer that this computer has a part in. */
const GIVES: Record<string, (value: any, hostId: string, ask: Ask) => unknown> = {
  'team.status': ({ me, online, connects, blocks }) => ({ me, online, connects, ...(blocks && { blocks }) }),
  // What this person calls a session, and the groups they have, are for their eyes: what an agent reads may be shared with others.
  'sessions.list': (all) => all.map(({ note: _, shelf: __, ...session }: any) => session),
  'skills.list': ofTeam,
  'skills.servers': ofTeam,
  'skills.serverChanges': ({ from, newKeys, notes }) => ({ before: '', from, newKeys, notes }),
  // Projects are told by their folders: those of the computer that asks.
  'skills.choices': async ({ last, computers, workspaces, hasOrcaList }, hostId, ask) => {
    const place = (await ask('computers.list', {}))?.find((one: any) => one.hostId === hostId)?.place
    return { last, computers, hasOrcaList, workspaces: workspaces.filter((one: any) => one.place === place) }
  }
}

export const mayAskFar = (name: string): boolean => ASKS_FAR.has(name)
/** @returns what is really asked for */
export const lookAtFar = async (name: string, input: unknown, hostId: string, ask: Ask): Promise<unknown> => (LOOKS[name] ? LOOKS[name]((input ?? {}) as Asked, hostId, ask) : input)
/** What goes there of an answer. */
export const goesFar = async (name: string, value: unknown, hostId: string, ask: Ask): Promise<unknown> => (value && GIVES[name] ? GIVES[name](value, hostId, ask) : value)
