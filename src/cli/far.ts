/**
 * What another computer of this person's may ask of this Orca (`team` on a computer behind SSH or in WSL). It comes by the
 * team server, with a login that lies in a file on that computer and that others there may be able to read; and the
 * answer goes back the same way. So nothing is given to it that is on this computer alone: no session that is not on the
 * team server already, and of drafts only those that were put from there. Whatever is not named by a part of the command
 * (`asksFar` in host/cli/part.mjs) is not answered at all.
 */
import { ASKS_FAR } from '../../host/cli/index.mjs'
import { TeamError } from '../../host/cli/part.mjs'
import { isUnshared } from '../unshared'

type Asked = Record<string, unknown>
/** Asks this Orca. */
type Ask = (name: string, input: object) => Promise<any>
const no = (text: string) => new TeamError('failed', text)

/** What is looked at besides the name. */
const LOOKS: Record<string, (input: Asked, hostId: string, ask: Ask) => unknown> = {
  'session.page': ({ id }) => {
    if (isUnshared(String(id))) throw no('这个会话没有共享，只在他自己的电脑上，从这里看不到。')
  },
  'computers.allSessions': ({ hostId: asked }, hostId) => {
    if (asked !== hostId) throw no('从这里只看得到这台电脑上的会话。')
  },
  // Whoever has the link signs in for this person from then on.
  'feishu.project.signIn': async (_, __, ask) => {
    if ((await ask('feishu.project.account', {}))?.is === 'in') throw no('飞书项目已经登录着。要换一个账号，在 Orca 的面板里换。')
  },
  'skills.files': ({ id }) => {
    if (typeof id !== 'string') throw no('这个只在 Orca 那台电脑上，没有放进团队，从这里看不到。')
  }
}

/** Of what this person has on their computers, what came from the team or went there: that is known to the server. Where else it lies is not said. */
const ofTeam = (all: any) => ({
  ...all, rest: [], news: [], ...(all.wanted && { wanted: all.wanted.map(({ folders: _, ...one }: any) => ({ ...one, folders: [] })) }),
  local: all.local.filter(({ id }: any) => id).map(({ key, id, name, title, about, state, group, where, lines }: any) => ({ key, id, name, title, about, state, group, where, lines, scripts: [], keys: [] }))
})
/** What an answer has in it that is on this computer alone is taken out before it goes. */
const LEAVES: Record<string, (value: any, hostId: string, ask: Ask) => unknown> = {
  'skills.list': ofTeam,
  'skills.servers': ofTeam,
  'skills.serverChanges': ({ before: _, ...changes }) => ({ ...changes, before: '' }),
  // Projects are told by their folders: those of the computer that asks.
  'skills.choices': async (choices, hostId, ask) => {
    const place = (await ask('computers.list', {}))?.find((one: any) => one.hostId === hostId)?.place
    return { ...choices, workspaces: choices.workspaces.filter((one: any) => one.place === place) }
  }
}

export const mayAskFar = (name: string): boolean => ASKS_FAR.has(name)
export const lookAtFar = async (name: string, input: unknown, hostId: string, ask: Ask): Promise<void> => {
  await LOOKS[name]?.((input ?? {}) as Asked, hostId, ask)
}
/** What goes there of an answer. */
export const goesFar = async (name: string, value: unknown, hostId: string, ask: Ask): Promise<unknown> => (LEAVES[name] ? LEAVES[name](value, hostId, ask) : value)
