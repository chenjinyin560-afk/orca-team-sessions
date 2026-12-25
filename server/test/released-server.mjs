/** For tests of an update: the released server on the data of a test, in turns with the server of that test. It is the older one, from before most of what an update adds. */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before } from 'node:test'
import { ServerLink } from '../../host/link.mjs'
import { OLDER, releasedInto } from '../../test/released.mjs'
import { startProgram } from './team-server.mjs'

/**
 * Call it once, at the top of a test file, with what `teamServer` gave for a server that is not started.
 * @param {ReturnType<typeof import('./team-server.mjs').teamServer>} team
 */
export function releasedServer(team) {
  let root
  let released

  before(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'team-upgrade-'))
    released = path.join(root, 'released')
    await releasedInto(released, OLDER)
  })
  after(() => rm(root, { recursive: true, force: true }))
  return { onReleased, update, join, invite, computer }

  /** Does `work` with the released server on the data of this test. Whoever is in `people` asks that server meanwhile. */
  async function onReleased(people, work) {
    const program = await startProgram(released, team.folder)
    try {
      for (const person of people) person.server = program.address
      return await work(program.address)
    } finally {
      await program.end()
    }
  }

  /** From here on, the server of this test runs on that data. */
  async function update(people) {
    await team.start()
    for (const person of people) person.server = team.address
  }

  async function join(server, name, code) {
    const { token } = await new ServerLink({ server }).call('POST', '/api/join', { name, code })
    const link = new ServerLink({ server, token })
    return Object.assign(link, { user: await link.call('GET', '/api/me') })
  }

  async function invite(admin) {
    return (await admin.call('POST', '/api/invites')).code
  }

  async function computer(server, person, name) {
    const { token } = await new ServerLink({ server }).call('POST', '/api/host-login', { code: (await person.call('POST', '/api/host-codes')).code, name, place: `ssh:${name}` })
    return new ServerLink({ server, token })
  }
}
