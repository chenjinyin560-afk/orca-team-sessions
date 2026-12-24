/** What people's computers say of the skills and MCP servers on them: that one is there now, how often it was used, and that it does not work for somebody. */
import { Refusal, text } from '../http.mjs'
import { wordIn, wordsFrom } from './rules.mjs'

const DAY = 86_400_000

/**
 * @param {{ skills: import('./store.mjs').SkillStore, store: import('../store.mjs').Store, inbox: ReturnType<typeof import('../inbox.mjs').createInbox>, tell: (userIds: string[], type: string, data?: object) => void,
 *   changed: () => void, existing: (id: string) => any, visible: (user: any, id: string) => any }} server `existing` and `visible` give the skill, or refuse
 */
export function createInstalls({ skills, store, inbox, tell, changed, existing, visible }) {
  const troubleKey = (id) => `skills trouble ${id}`
  /** Whoever settles them does something about them: nothing has to tell of them any more. */
  const settle = (id, trouble) => skills.settleTroubles(id, trouble).forEach((one) => inbox.done(troubleKey(one)))
  return { settle, statesOf, noteInstall, noteUses, addTrouble, settleTrouble }

  /** How it stands with those that a computer has: nothing that tells of any other, also not that there is one. */
  function statesOf(user, { ids }) {
    if (!Array.isArray(ids)) throw new Refusal(400, 'bad_input', 'ids 不对')
    return ids.slice(0, 1_000).flatMap((id) => {
      const skill = skills.get(String(id))
      if (!skill || (skill.state !== 'shared' && !user.isAdmin && skills.handedTo(skill.id, user.id).length === 0)) return []
      const { kind, name, about, state, version, why, by, owner } = skill
      return [{ id: skill.id, kind, name, about, state, version, why, by: by ?? owner }]
    })
  }

  /**
   * What a computer says is only noted of what this server gave to that person: the files of a skill, or the card of an
   * MCP server, which everybody is given with the list as long as it is shared.
   */
  function noteInstall(user, id, { computer, name, version: said, state }) {
    const skill = existing(id)
    const version = Number(said) || skill.version
    if (skill.kind === 'mcp' && skill.state === 'shared' && skills.versionOf(id, version)) skills.noteHanded(id, user.id, version)
    if (!skills.handedTo(id, user.id).includes(version)) throw new Refusal(409, 'not_handed', '这一版不是从这个服务器拿的，没有记')
    const isNew = skills.noteInstall(id, user.id, {
      computer: text(computer, 'computer', 100), name: text(name, 'name'), version,
      state: ['installed', 'removed', 'withdrawn'].includes(state) ? state : 'installed'
    })
    // Nobody is interrupted for that: it stands among what is only told, and the next one takes its place. That everybody has what they are to have is no news.
    if (isNew && skill.ownerId && !skill.needed) inbox.put(skill.ownerId, { key: `skills installed ${id}`, block: 'skills', kind: 'installed', by: user.id, text: `装了你的${wordIn(skill.kind)} ${skill.name}`, about: { skill: id }, isNews: true, isQuiet: true })
    // When something is for everybody, everybody's computers say this at the same time: only those hear of it who look after it.
    tell([user.id, ...store.listMembers().filter(({ isAdmin }) => isAdmin).map((one) => one.id), ...(skill.ownerId ? [skill.ownerId] : [])], 'skills.changed')
  }

  /** Only how often on a day, never in which session. */
  function noteUses(user, { uses }) {
    if (!Array.isArray(uses)) throw new Refusal(400, 'bad_input', 'uses 不对')
    const known = new Set(skills.listFor(user.id, user.isAdmin).map(({ id }) => id))
    const today = Math.floor(Date.now() / DAY)
    for (const { id, day, count } of uses.slice(0, 1_000)) {
      if (known.has(id) && Number.isInteger(day) && day > today - 30 && day <= today + 1 && Number.isInteger(count) && count > 0) skills.noteUses(id, day, Math.min(count, 10_000))
    }
  }

  /** To those who can do something about it, and to whoever it is from. */
  function addTrouble(user, id, { words, version }) {
    const skill = visible(user, id)
    const said = text(wordsFrom(words), '那句话')
    const trouble = skills.addTrouble(id, user.id, Number(version) || skill.version, said)
    const told = store.listMembers().filter((one) => one.isAdmin || one.id === skill.ownerId).map((one) => one.id)
    inbox.put(told, { key: troubleKey(trouble), block: 'skills', kind: 'trouble', by: user.id, text: `用${wordIn(skill.kind)} ${skill.name}，不好用`, quote: said, about: { skill: id } })
    tell(told, 'skills.changed')
    return { id: trouble }
  }

  function settleTrouble(troubleId) {
    const id = skills.skillOfTrouble(troubleId)
    if (!id) return
    settle(id, troubleId)
    changed()
  }
}
