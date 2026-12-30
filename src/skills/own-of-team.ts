/**
 * What the team provides itself, 团队助手 and 团队知识: whoever has installed one goes on to each newer version by itself,
 * on every computer where it is. 团队知识 is another one with each piece of knowledge that is published, and an agent would
 * go by an old one as long as somebody had to press for that. What a colleague has shared never goes on by itself.
 *
 * It is words alone, or it is not done: the server brings out nothing else (server/skills/provided.mjs), and here it is
 * looked at once more, all of it: what is new in it on this computer says nothing of the others. What this person has
 * changed themselves stays, and waits for them like any other.
 */
import { logged } from '../../host/reports/why.mjs'
import type { Reach } from './reach'
import type { SharedSkills } from './shared'
import type { SkillsHere } from './skills-here'

export class OwnOfTeam {
  readonly #shared: SharedSkills
  readonly #reach: Reach
  readonly #skills: SkillsHere
  readonly #log: (line: string) => void

  constructor(given: { shared: SharedSkills; reach: Reach; skills: SkillsHere; log: (line: string) => void }) {
    this.#shared = given.shared
    this.#reach = given.reach
    this.#skills = given.skills
    this.#log = given.log
  }

  /** @returns whether any of them is another one than before */
  async goOn(): Promise<boolean> {
    const [skills, there] = await Promise.all([this.#shared.skills(), this.#reach.everywhere()])
    let isAny = false
    for (const one of skills.filter(({ isTeams, state }) => isTeams && state === 'shared')) {
      const isBehind = there.some(({ installed }) => installed.some(({ id, version, state }) => id === one.id && version < one.version && state !== 'changed'))
      if (!isBehind) continue
      try {
        if (!await this.#skills.isWords(one.id, one.fingerprint)) continue
        const done = await this.#skills.update(one.id, one.fingerprint, false)
        isAny ||= done.some(({ text }) => text === null)
      } catch (error) {
        // It is tried again the next time.
        logged(this.#log, `技能：${one.name} 没有换成新版：${(error as Error).message}`, { what: '一个技能没有换成新版', error, code: 'skills.install' })
      }
    }
    return isAny
  }
}
