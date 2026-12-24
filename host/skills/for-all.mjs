/**
 * What everybody is to have goes to all agents and into all projects, whatever was chosen for others: only on which
 * computers is still to be said. The panel and the command `team` show it so before anything is pressed, and what was
 * shown is what is done: see `install` in src/skills/skills-here.ts and servers-here.ts.
 */

/**
 * The answer to the three questions, as in src/skills/protocol.ts.
 * @typedef {{ agents: 'all' | string[], where: 'everywhere' | 'once' | { workspaceId: string, git: 'mine' | 'code' }, computers: string[] }} How
 * @param {How} how @returns {How}
 */
export const forAll = ({ where, computers }) => ({ agents: 'all', where: 'everywhere', computers: where === 'everywhere' ? computers : ['local'] })
