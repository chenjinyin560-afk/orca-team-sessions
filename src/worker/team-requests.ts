/** What the panel asks about the team: being in it, who is in it, and what administrators look after. */
import { ServerError } from '../../host/link.mjs'
import { reaches, whoseCode } from '../team'
import { addressOfThis } from '../two-copies'
import { changing, reading } from './answers'
import { done, type Parts } from './parts'

/** `older`: what holds with a server that does not know the question, being from before it, or having that part turned off. */
async function orIfOlder<T>(asked: Promise<T>, older: () => T): Promise<T> {
  try {
    return await asked
  } catch (error) {
    if (!(error instanceof ServerError) || error.code !== 'no_route') throw error
    return older()
  }
}

export function answerTeam({ orca, team, jobs }: Parts): void {
  const get = (path: string) => team.link.call('GET', path)

  orca.panels.handle('team.status', reading(() => team.status))
  orca.panels.handle('team.join', changing((input) => team.join(input)))
  orca.panels.handle('team.reaches', reading(({ server }) => reaches(server)))
  orca.panels.handle('team.checkCode', reading(async ({ server, code }) => {
    const whose = await whoseCode(server, code)
    return whose ? { id: whose.id, name: whose.name } : null
  }))
  orca.panels.handle('team.settle', changing(({ isMine }) => team.settle(isMine)))
  orca.panels.handle('team.leave', changing(() => {
    jobs.stopWaiting() // the server may be there again any moment, and hear of them before it hears of this
    return team.leave()
  }))
  orca.panels.handle('team.people', reading(async () => {
    const people = await get('/api/users')
    team.hasNames(people.map(({ name }: { name: string }) => name))
    return people
  }))
  orca.panels.handle('team.members', reading(() => get('/api/overview')))
  // A server from before deletes nothing of theirs.
  orca.panels.handle('team.goesWith', reading(({ userId }) => orIfOlder(get(`/api/users/${encodeURIComponent(userId)}/leaving`), () => ({}))))
  // A server until 0.2.0-beta.4 removes nobody without hearing who gets to see their sessions. Nobody does: it is to be updated first.
  orca.panels.handle('team.removeMember', changing(({ userId, ...how }) => done(team.link.call('POST', `/api/users/${userId}/remove`, how))))
  orca.panels.handle('team.rename', changing(({ name }) => done(team.rename(name))))
  orca.panels.handle('team.pages', reading(() => get('/api/settings/pages')))
  orca.panels.handle('team.turnPage', changing(({ name, isOn }) => done(team.link.call('PUT', `/api/settings/pages/${name}`, { isOn }))))
  // No server is told what stands behind a `#`, so the pass is in no log; the page takes it out of the address.
  orca.panels.handle('team.adminPage', changing(async () => {
    const { pass } = await team.link.call('POST', '/api/admin-page/pass')
    return { address: `${team.status.server}/admin#${pass}` }
  }))
  orca.panels.handle('team.log', reading(() => get('/api/log')))
  orca.panels.handle('team.promote', changing(({ userId }) => done(team.link.call('POST', `/api/users/${userId}/promote`))))
  orca.panels.handle('team.demote', changing(({ userId }) => done(team.link.call('POST', `/api/users/${userId}/demote`))))
  orca.panels.handle('team.invitations', reading(() => orIfOlder(get('/api/invites'), () => []))) // there, each works once, and none is listed
  orca.panels.handle('team.callOff', changing(({ id }) => done(team.link.call('DELETE', `/api/invites/${id}`))))
  orca.panels.handle('team.relogin', changing(async ({ userId }) => {
    const { code } = await team.link.call('POST', `/api/users/${userId}/relogin`)
    return { server: team.status.server, code }
  }))
  orca.panels.handle('team.invite', changing(async ({ self }) => {
    const { code, hasPage = false, installFrom, id } = await team.link.call('POST', '/api/invites', { self, many: true })
    // A server until 0.2.0-beta.4 does not say it: then the one that this person has.
    const at = self || installFrom ? '' : await addressOfThis().catch(() => '')
    return { server: team.status.server, code, hasPage, ...(id && { id }), ...(installFrom && { installFrom }), ...(at && { installFrom: { at, isLink: false } }) }
  }))
}
