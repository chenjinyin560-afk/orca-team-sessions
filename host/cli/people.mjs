/** Colleagues and sessions as an agent names them. */
import { inLine } from './output.mjs'
import { TeamError } from './part.mjs'

/** As many as the server lists at most. */
const MANY = 200

/** @param {import('./part.mjs').Given} given @returns {Promise<{ id: string, name: string }>} */
export async function personCalled({ ask, here }, typed, example) {
  if (!typed) throw new TeamError('usage', '没有写是哪位同事。', [example])
  const others = (await ask('team.people')).filter(({ id }) => id !== here.me?.id)
  const wanted = typed.replace(/^@/, '').trim().toLowerCase()
  const exact = others.filter(({ name }) => name.toLowerCase() === wanted)
  const found = exact.length > 0 ? exact : others.filter(({ name }) => name.toLowerCase().includes(wanted))
  if (found.length === 1) return found[0]
  if (found.length > 1) throw new TeamError('usage', `叫“${inLine(typed, 20)}”的有 ${found.length} 位：${found.map(({ name }) => name).join('、')}。写全名字。`)
  throw new TeamError('nothing', others.length === 0 ? '团队里还没有别人。' : `团队里没有叫“${inLine(typed, 20)}”的。有这些人：${others.slice(0, 20).map(({ name }) => name).join('、')}。`)
}

/** By their id, for what this person sees before they send something. @param {{ ask: import('./part.mjs').Given['ask'] }} needs @returns {Promise<{ id: string, name: string }>} */
export async function personAt({ ask }, id) {
  const found = (await ask('team.people')).find((one) => one.id === id)
  if (!found) throw new TeamError('nothing', '这位同事已经不在团队里了。')
  return found
}

/** What a list calls a session: as much of its id as tells it from the others. */
export const nameOf = ({ id }) => id.slice(0, 8)

/** One that this person may open, by its id, the beginning of that, or words of its title. @param {import('./part.mjs').Given} given */
export async function sessionCalled({ ask }, typed) {
  const wanted = typed.trim().toLowerCase()
  const all = (await ask('sessions.list', { limit: MANY })).filter(({ canOpen }) => canOpen)
  const found = [all.filter(({ id }) => id.toLowerCase().startsWith(wanted) && wanted.length >= 6), all.filter(({ title }) => title.toLowerCase().includes(wanted))].find(({ length }) => length > 0) ?? []
  if (found.length === 1) return found[0]
  if (found.length > 1) throw new TeamError('usage', ['有好几个，写前面的编号：', ...found.slice(0, 8).map((one) => `${nameOf(one)}  ${one.owner}「${inLine(one.title, 60)}」`)].join('\n'), [`team session read ${nameOf(found[0])}`])
  throw new TeamError('nothing', `没有找到“${inLine(typed, 40)}”这个会话，或者没有共享给他。`, [`team session find "${inLine(typed, 40)}"`])
}

/**
 * One of this person's own, by the name that it has on its computer. `sharedId`: null while it is on that computer alone.
 * @param {{ ask: import('./part.mjs').Given['ask'], look: import('./part.mjs').Given['look'] }} needs @param {string} sourceId @param {string | null} hostId
 */
export async function ownSession({ ask, look }, sourceId, hostId) {
  const { me } = await ask('team.status')
  const there = me && (await ask('sessions.list', { ownerId: me.id, limit: MANY })).find((one) => one.sourceId === sourceId)
  if (there) return { sharedId: there.id, title: there.title, branch: there.branch, messages: there.messages, visibility: there.visibility, grants: there.grants ?? [], hostId: there.hostId ?? hostId, sourceId }
  const listed = hostId && (await look('computers.allSessions', { hostId }))?.sessions.find(({ id }) => id === sourceId)
  if (!listed) throw new TeamError('nothing', 'Orca 的会话列表里还没有这一个。过一会儿再试，或者让他在面板的“会话 → 我的”里操作。')
  return { sharedId: listed.sharedId, title: listed.title, branch: listed.branch ?? '', messages: listed.messages, visibility: 'private', grants: [], hostId, sourceId }
}
