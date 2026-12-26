/**
 * What the block `safety` adds to what programs can ask the server, and who may ask it. While it is turned off, none
 * of this is there. What keeps people safe goes on all the same: a login that nobody used for 90 days still ends.
 * @param {{ store: import('./store.mjs').Store, live: import('./live.mjs').Live, features: ReturnType<typeof import('./features.mjs').createFeatures>,
 *   logins: ReturnType<typeof import('./logins.mjs').createLogins>, computers: ReturnType<typeof import('./computers.mjs').createComputers>,
 *   deeds: ReturnType<typeof import('./deeds.mjs').createDeeds> }} server
 */
export function safetyRoutes({ store, live, features, logins, computers, deeds }) {
  const block = features.optionsOf('safety')
  return [
    // In the place of the route that gives the names alone. Of each other, members learn who is an administrator and
    // whether their Orca is open or a computer of theirs is connected now: some only read along. How much someone has here and when they were last there is for administrators.
    ['GET', '/api/users', { ...block, kind: 'app' }, () => store.listMembers().map((person) => ({ ...person, online: live.isOpen(`user:${person.id}`) || computers.list(person).some(({ online }) => online) }))],
    // Not for a computer's login: that is no more than the computer, and may be in other hands.
    ['GET', '/api/logins', { ...block, kind: 'app' }, ({ user }) => logins.list(user)],
    ['DELETE', '/api/logins/:id', { ...block, kind: 'app' }, ({ user, params }) => logins.end(user, params.id)],
    // What people did: with sessions, only as far as this administrator may open them. `GET /api/log` still gives what administrators did, as it always has.
    ['GET', '/api/deeds', { ...block, kind: 'app', admin: true }, ({ user, query }) => deeds.list(user, query)]
  ]
}
