/** What the panel asks about the team: being in it, who is in it, and what administrators look after. */
import { whoseCode } from '../team'
import { changing, reading } from './answers'
import { done, type Parts } from './parts'

export function answerTeam({ orca, team, jobs }: Parts): void {
  const get = (path: string) => team.link.call('GET', path)

  orca.panels.handle('team.status', reading(() => team.status))
  orca.panels.handle('team.join', changing((input) => team.join(input)))
  orca.panels.handle('team.checkCode', reading(async ({ server, code }) => {
    const whose = await whoseCode(server, code)
    return whose ? { id: whose.id, name: whose.name } : null
  }))
  orca.panels.handle('team.settle', changing(({ isMine }) => team.settle(isMine)))
  orca.panels.handle('team.leave', changing(() => {
    jobs.stopWaiting() // the server may be there again any moment, and hear of them before it hears of this
    return team.leave()
  }))
  orca.panels.handle('team.people', reading(() => get('/api/users')))
  orca.panels.handle('team.rules', reading(() => get('/api/rules')))
  orca.panels.handle('team.setRules', changing((rules) => team.link.call('PUT', '/api/rules', rules)))
  orca.panels.handle('team.members', reading(() => get('/api/overview')))
  // A server until 0.2.0-beta.4 removes nobody without hearing who gets to see their sessions. Nobody does: it is to be updated first.
  orca.panels.handle('team.removeMember', changing(({ userId }) => done(team.link.call('POST', `/api/users/${userId}/remove`))))
  orca.panels.handle('team.log', reading(() => get('/api/log')))
  orca.panels.handle('team.promote', changing(({ userId }) => done(team.link.call('POST', `/api/users/${userId}/promote`))))
  orca.panels.handle('team.relogin', changing(async ({ userId }) => {
    const { code } = await team.link.call('POST', `/api/users/${userId}/relogin`)
    return { server: team.status.server, code }
  }))
  orca.panels.handle('team.invite', changing(async ({ self }) => {
    const { code, hasPage = false } = await team.link.call('POST', '/api/invites', { self })
    return { server: team.status.server, code, hasPage }
  }))
}
