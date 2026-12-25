/**
 * One thing that is done with skills or MCP servers on a computer, as a program of its own, so that it can be ended in the
 * middle (`cut-off.mjs`): `node skills-steps.mjs <what> <JSON>`, with HOME as the computer. There is no network here.
 */
import { homedir } from 'node:os'
import path from 'node:path'
import { SkillsComputer } from '../host/skills/computer.mjs'
import { fingerprintOf, packed } from '../host/skills/package.mjs'
import { filesOf } from './skills-play.mjs'

globalThis.fetch = async () => { throw new TypeError('there is no network here') }
const [what, given = '{}'] = process.argv.slice(2)
const { files, ...input } = JSON.parse(given)
const all = files && filesOf(files)
const computer = new SkillsComputer({ folder: path.join(homedir(), '.orca-team-sessions'), log: (line) => console.log(line), fetch: async () => ({ files: packed(all) }) })
const skill = input.skill && { server: 'https://team.example.com', by: { id: 'li', name: '小李' }, ...(all && { shared: fingerprintOf(all) }), ...input.skill }

const STEPS = {
  recover: () => computer.whole.recover(),
  install: () => computer.install({ ...input, skill }),
  update: () => computer.update({ ...input, skill }),
  takeAway: () => computer.takeAway(input),
  putBack: () => computer.installer.putBack(input.name),
  installServer: () => computer.installServer({ ...input, skill }),
  putServerBack: async () => {
    const [{ id, aside }] = (await computer.notes.read()).servers
    return computer.putServerBack({ id, aside })
  }
}
await STEPS[what]()
