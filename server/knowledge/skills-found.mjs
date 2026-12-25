/** What agents found that a skill can be made of: something that was done in the same steps again and again. It waits with the skills until an administrator publishes it. */
import * as skillsBlock from '../skills/index.mjs'

/** An agent proposes one skill in a night at most: nobody reads more of them. */
const AT_ONCE = 1

/** @param {{ store: import('../store.mjs').Store, log: (line: string) => void }} parts */
export function createSkillsFound({ store, log }) {
  /** @param {number} runId @param {{ name: string, about: string, steps: string, why: string, places: { sessionId: string }[] }[]} skills */
  return function propose(runId, skills) {
    for (const { name, about, steps, why, places } of skills.slice(0, AT_ONCE)) {
      const line = about.replace(/\s+/g, ' ').trim()
      try {
        skillsBlock.proposedIn(store)?.propose({
          name, files: [{ path: 'SKILL.md', text: `---\nname: ${name}\ndescription: ${JSON.stringify(line)}\n---\n\n# ${line}\n\n${steps.trim()}\n` }], from: { sessions: [...new Set(places.map(({ sessionId }) => sessionId))] }, why
        })
      } catch (error) {
        log(`第 ${runId} 次整理提的技能没有提成：${error.message}`)
      }
    }
  }
}
