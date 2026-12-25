/**
 * A shared session whose owner took all of it back and has said nothing since: what was in it is nobody's to read any more, so
 * something has to stand in its place. Which agent's file says that: Codex's does. Of Claude's there is no file until something is
 * said, and only Orca knows it: see `Library.hasAnother`.
 */

/** That alone is in it then, as an item like any other: a panel or a server from before shows it as something that a program sent. @param {string} at when it was taken back */
export const beganAnew = (at) => ({ id: `begun anew ${at}`, kind: 'user', auto: true, begunAnew: true, at, blocks: [{ t: 'text', text: '回到了开头，还没有接着说' }] })

/** What a session goes by while there is nothing that it could be called by: web · 12-24 15:20. @param {string} project @param {number} when */
export function untitled(project, when) {
  const [at, two] = [new Date(when), (number) => String(number).padStart(2, '0')]
  return `${project} · ${at.getMonth() + 1}-${at.getDate()} ${two(at.getHours())}:${two(at.getMinutes())}`
}
