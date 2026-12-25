/** Who somebody in Feishu is by what is known now: a member of the team, or a name that is read in a group. How a member gets known, `people.mjs` says. */
import { now } from '../../clock.mjs'
import { cleanName } from '../../names.mjs'

/** Who is in a group is asked for again after so long. */
const MEMBERS_KEPT = 10 * 60_000
const NOBODY = '飞书里的同事'

/** @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, clientOf: (botId: string) => any }} server */
export function createWho({ store, records, clientOf }) {
  /** Group of a bot -> when its people were read, and the reading. */
  const members = new Map()
  return { whoIs, holderOf, linkOf, linkedOpenId }

  /**
   * @param {string | null} chatId a group that they are in, where their name can be read
   * @returns {Promise<{ botId: string, openId: string, name: string, user: { id: string, name: string } | null }>} `user`: who
   *   they are in the team, if they are
   */
  async function whoIs(botId, openId, chatId) {
    const user = holderOf(botId, openId)
    if (user) return { botId, openId, name: user.name, user }
    const name = records.person(botId, openId)?.name || await nameIn(botId, openId, chatId) || NOBODY
    return { botId, openId, name, user: null }
  }

  /** The member that a person in Feishu counts as. */
  function holderOf(botId, openId) {
    const userId = records.person(botId, openId)?.userId
    const user = userId ? store.findUser(userId) : null
    return user && !user.leftAt ? { id: user.id, name: user.name } : null
  }

  async function nameIn(botId, openId, chatId) {
    const groups = [chatId, ...records.placesOf(botId).filter(({ kind }) => kind === 'group').map((place) => place.chatId)]
    for (const group of new Set(groups.filter(Boolean))) {
      const found = (await peopleIn(botId, group)).find((one) => one.openId === openId)
      if (!found?.name) continue
      const name = cleanName(found.name).slice(0, 30)
      if (name) records.nameOne(botId, openId, name)
      return name
    }
    return ''
  }

  function peopleIn(botId, chatId) {
    const key = `${botId} ${chatId}`
    const known = members.get(key)
    if (known && now() - known.at < MEMBERS_KEPT) return known.people
    const people = (clientOf(botId)?.peopleIn(chatId) ?? Promise.resolve([])).catch(() => [])
    members.set(key, { at: now(), people })
    return people
  }

  function linkOf(botId, userId) {
    return records.linksOf(userId).find((link) => link.botId === botId)
  }

  /** What Feishu calls a member for this bot; undefined while it does not know them. */
  function linkedOpenId(botId, userId) {
    return linkOf(botId, userId)?.openId
  }
}
