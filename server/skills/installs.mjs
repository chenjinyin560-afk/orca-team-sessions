/** What a person's own computers say of the skills and MCP servers on them: that one is there now, or no more. Nobody else hears of it, and it goes once they sign out there. */
import { Refusal, text } from '../http.mjs'

/**
 * @param {{ store: import('../store.mjs').Store, skills: import('./store.mjs').SkillStore, tell: (userIds: string[], type: string, data?: object) => void, existing: (id: string) => any }} server `existing` gives the skill, or refuses
 */
export function createInstalls({ store, skills, tell, existing }) {
  /** Whoever has one may read it once it is not shared any more: so of such a one nobody is believed that they have it who had not said so before. */
  return function noteInstall(user, id, { computer, name, version: said, state }) {
    const skill = existing(id)
    const version = Number(said) || skill.version
    const isKnown = skill.state === 'shared' ? Boolean(skills.versionOf(id, version)) : skills.installsOf(user.id, [id]).some((one) => one.version === version)
    if (!isKnown) throw new Refusal(409, 'not_handed', '这一版不是从这个服务器拿的，没有记')
    const login = store.lastUseOf(user.token)?.id ?? null
    skills.noteInstall(id, user.id, { login, computer: text(computer, 'computer', 100), name: text(name, 'name'), version, state: state === 'installed' || state === undefined ? 'installed' : 'removed' })
    tell([user.id], 'skills.changed')
  }
}
