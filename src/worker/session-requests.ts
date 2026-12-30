/** What the panel asks about sessions on the team server: listing and reading them, sharing, writing into them, taking them over. */
import { ServerError } from '../../host/link.mjs'
import { type Item, pageReader, wholeIn } from '../page'
import type { Filter, Session, SessionDetails } from '../protocol'
import { isUnshared, unsharedIn } from '../unshared'
import { changing, reading } from './answers'
import { finished } from './job-requests'
import { done, type Parts } from './parts'
import { withSpeakers } from './speakers'
import { forPanel, withComposers } from './writing'

const PAGE = 80

export function answerSessions({ orca, team, computers, jobs }: Parts): void {
  const get = (path: string) => team.link.call('GET', path)
  const pageOf = pageReader()
  /** The newest of what was said in a session before a place: of one that is not on the server, as its computer has it. */
  const itemsOf = async (id: string, limit: number, before?: number): Promise<{ items: Item[]; earlier?: Session['earlier'] | null }> => {
    const own = unsharedIn(id)
    const said = own ? await team.askOwn(own, 'own.items', { before, limit }) : await get(`/api/sessions/${id}/items?limit=${limit}&withEarlier=1${before ? `&before=${before}` : ''}`)
    return Array.isArray(said) ? { items: said } : said // a server from before says nothing else, nor does a computer: there all of it is
  }

  orca.panels.handle('sessions.list', reading(async (filter) => {
    const [sessions, reached] = await Promise.all([get(`/api/sessions?${queryFrom(filter)}`) as Promise<Session[]>, computers.reached()])
    return withComposers(team, sessions, reached)
  }))
  orca.panels.handle('session.get', reading(async ({ id, thread }) => {
    const details: SessionDetails | null = await get(`/api/sessions/${id}${thread ? `?thread=${encodeURIComponent(thread)}` : ''}`).catch((error: unknown) => {
      if (error instanceof ServerError && error.status === 404) return null
      throw error
    })
    if (!details) return null
    const [session] = await forPanel(team, [details], await computers.reached())
    if (!session.mine) return session
    const { state, lastState, hostId, sourceId, composer, doing } = session
    const isAsked = state === 'closed' && !lastState && hostId && sourceId && composer.kind !== 'none'
    // What it waits for, the server says once it has heard of that; its file here says it at once.
    const isNews = state === 'waiting' && doing === undefined && sourceId !== undefined && hostId === team.hostId
    const [needsPlace, step] = await Promise.all([
      isAsked ? computers.needsPlace(hostId, sourceId) : false, isNews ? team.aboutWaiting(sourceId).then((about) => about.doing, () => undefined) : undefined
    ])
    return { ...session, ...(step && { doing: step }), needsPlace }
  }))
  orca.panels.handle('session.asking', reading(({ hostId, sessionId }) => computers.asking(hostId, sessionId)))
  orca.panels.handle('session.code', reading(({ hostId, sessionId }) => computers.codeOf(hostId, sessionId)))
  orca.panels.handle('session.page', reading(async ({ id, before }) => {
    // One more than is shown tells whether there are older ones.
    const { items, earlier } = await itemsOf(id, PAGE + 1, before)
    const isComing = earlier === 'coming' && items.length <= PAGE
    if (isComing && before !== undefined && items.length === 0) return { turns: [], before: null, isComing }
    const page = pageOf(id, before, items.slice(-PAGE), isComing || items.length > PAGE)
    // Nobody writes through the team into one that is not on the server: a name in front of something is what its owner typed.
    return isUnshared(id) ? page : withSpeakers(page, () => get('/api/users'))
  }))
  orca.panels.handle('session.leftBehind', reading(async ({ id }) => {
    const own = unsharedIn(id)
    if (own) return (await team.askOwn(own, 'own.about')).leftBehind ?? null
    return get(`/api/sessions/${id}/left-behind`).catch((error: unknown) => {
      if (error instanceof ServerError && error.code === 'no_route') return null
      throw error
    })
  }))
  orca.panels.handle('session.whole', reading(async ({ id, of }) => {
    const { items: [item] } = await itemsOf(id, 1, of.seq + 1)
    const whole = wholeIn(item, of)
    if (!whole) throw new Error('这个会话的内容刚重新传了一遍。关掉它再打开，就能看这一段')
    // What was said into the session through the team has its writer's name in front, here as on the page.
    const { text, cut } = 'from' in whole && !isUnshared(id) ? (await withSpeakers({ turns: [whole], before: null }, () => get('/api/users'))).turns[0] : whole
    return { text, ...(cut && { cut }) }
  }))
  orca.panels.handle('session.show', changing(({ hostId, sessionId }) => computers.show(hostId, sessionId)))
  // The panel begins this as a job. Whoever sends what an agent wrote down, waits here until it is done (host/cli/session.mjs).
  orca.panels.handle('session.share', (input) => finished(jobs, { kind: 'share', title: '', ...input }))
  /** What nobody else is to see any more goes from the server. One from before kept it where it stored sessions by itself: there it is deleted once more. */
  const goesAway = async (id: string): Promise<void> => {
    const isGone = await get(`/api/sessions/${id}`).then(() => false, (error: unknown) => {
      if (error instanceof ServerError && error.status === 404) return true
      throw error
    })
    if (!isGone) await team.link.call('DELETE', `/api/sessions/${id}?ifPrivate=1`)
  }
  orca.panels.handle('session.setAccess', changing(async ({ id, access, decision }) => {
    try {
      await team.link.call('PATCH', `/api/sessions/${id}`, { ...access, ...(decision !== undefined && { decision }) })
    } catch (error) {
      if (error instanceof ServerError && error.code === 'changed_meanwhile') return 'changed' as const
      throw error
    }
    if (access.visibility === 'private') await goesAway(id)
    return null
  }))
  orca.panels.handle('session.remove', changing(({ id, ifPrivate }) => done(team.link.call('DELETE', `/api/sessions/${id}${ifPrivate ? '?ifPrivate=1' : ''}`))))
}

export function queryFrom({ running, shared, shelved, ...filter }: Filter): string {
  const wanted = Object.entries({ ...filter, running: running && 1, shared: shared && 1, shelved: shelved && 1 })
  return String(new URLSearchParams(wanted.filter(([, value]) => value).map(([key, value]) => [key, String(value)])))
}
