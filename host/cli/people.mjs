/** Colleagues and sessions as an agent names them. */
import { inLine } from './output.mjs'
import { TeamError } from './part.mjs'

/** As many as the server lists at most. */
const MANY = 200

/** @param {import('./part.mjs').Given} given @returns {Promise<{ id: string, name: string }>} */
export async function personCalled({ ask, here }, typed) {
  if (!typed) throw new TeamError('usage', '没有写是哪位同事。', ['team session find --of 小王'])
  const others = (await ask('team.people')).filter(({ id }) => id !== here.me?.id)
  const wanted = typed.replace(/^@/, '').trim().toLowerCase()
  const exact = others.filter(({ name }) => name.toLowerCase() === wanted)
  const found = exact.length > 0 ? exact : others.filter(({ name }) => name.toLowerCase().includes(wanted))
  if (found.length === 1) return found[0]
  if (found.length > 1) throw new TeamError('usage', `叫“${inLine(typed, 20)}”的有 ${found.length} 位：${found.map(({ name }) => name).join('、')}。写全名字。`)
  throw new TeamError('nothing', others.length === 0 ? '团队里还没有别人。' : `团队里没有叫“${inLine(typed, 20)}”的。有这些人：${others.slice(0, 20).map(({ name }) => name).join('、')}。`)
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
