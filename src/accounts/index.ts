/**
 * This person's accounts with the agents, at the worker: which one is nearly used up, by which sessions, and what else there
 * is. All of it is read on this computer and goes to the panel alone, never to the team server. Whatever does not work out
 * here, there is no row: nobody asked for one.
 */
import { realpath } from 'node:fs/promises'
import path from 'node:path'
import { claudeDirs } from '../../host/files.mjs'
import { isOutsideChats, programOf, runningSessions } from '../../host/live-session.mjs'
import { intoAccount } from '../../host/other-account.mjs'
import { agentOf, CLAUDE, sourceOf } from '../agents'
import { askRuntime } from '../orca-runtime'
import type { ListedSession } from '../protocol'
import { changing, reading } from '../worker/answers'
import type { Parts } from '../worker/parts'
import { forecast, isShort } from './forecast'
import { accountsIn, DEFAULT, type Account } from './limits'
import type { Short, Switched } from './protocol'
import { readings } from './readings'
import { chooseAccount, follows, goOnWith } from './switching'

const LIMIT = 10_000
const OPEN: ListedSession['state'][] = ['starting', 'working', 'waiting', 'idle']

export function answerAccounts(parts: Parts): void {
  const { orca } = parts
  orca.panels.handle('accounts.short', reading(() => shortOnes(parts, Date.now())))
  orca.panels.handle('accounts.switch', changing(({ agent, accountId }) => switchTo(parts, agent, accountId)))
}

/** What Orca knows of the accounts. An older one does not know the question, and one that is just starting has no answer yet. */
async function known(parts: Parts, now: number): Promise<Account[]> {
  const answer = await askRuntime('accounts.list', { refreshUsage: false }, LIMIT).catch((error: Error) => {
    parts.orca.log(`没能问到账号的额度：${error.message}`)
    return null
  })
  return accountsIn(answer, now)
}

async function shortOnes(parts: Parts, now: number): Promise<Short[]> {
  const [accounts, before] = [await known(parts, now), await readings()]
  const short = accounts.filter(({ isUsed }) => isUsed).flatMap((account) => {
    const ends = account.windows.map((window) => {
      const { endsAt, lasts } = forecast(before(account.provider, account.id ?? DEFAULT, window.key), window, window.span)
      return { window, left: Math.round(100 - window.used), endsAt, isShort: isShort(100 - window.used, { endsAt, lasts }, window.span, now) }
    }).filter((one) => one.isShort)
    // Of several that end, the one that ends first is what stops the work.
    const [first] = ends.sort((one, other) => (one.left <= 0 ? 0 : one.endsAt ?? Infinity) - (other.left <= 0 ? 0 : other.endsAt ?? Infinity) || one.left - other.left)
    return first ? [{ account, ...first }] : []
  })
  if (short.length === 0) return [] // and nobody looks for sessions
  const open = await openSessions(parts)
  const all = await Promise.all(short.map(async ({ account, window, left, endsAt }): Promise<Short> => {
    const { sessions, unsure } = await usedBy(account, accounts, open)
    const same = accounts.filter((one) => one.agent === account.agent && one !== account && one.canBeUsed)
    return {
      id: [account.agent, account.id ?? DEFAULT, window.key, window.resetsAt === null ? '' : Math.round(window.resetsAt / 3_600_000)].join(' '),
      agent: agentOf(account.agent), accountId: account.id, name: same.length > 0 ? account.name : '', of: window.of, left, span: window.span, endsAt, backAt: window.resetsAt,
      sessions, unsure,
      others: same.map((one) => ({ id: one.id, name: one.name, left: leftOf(one) })).sort((one, other) => (other.left ?? -1) - (one.left ?? -1)),
      follows: follows(account.agent)
    }
  }))
  // It is of no matter to anybody who works with something else.
  return all.filter(({ sessions, unsure }) => sessions.length + unsure > 0)
}

/** What is left of the span of which the least is. */
const leftOf = ({ windows }: Account) => (windows.length > 0 ? Math.round(100 - Math.max(...windows.map(({ used }) => used))) : null)

/** This person's sessions that are open on this computer. */
async function openSessions({ team, computers }: Parts): Promise<ListedSession[]> {
  if (!team.hostId) return []
  const { sessions } = await computers.allSessions(team.hostId)
  return sessions.filter(({ state, byBot, byProgram }) => OPEN.includes(state) && !byBot && !byProgram)
}

/**
 * Of these, those that run on an account, and of how many nobody can tell. One that was started before another was chosen
 * still runs on that: of Claude the folder tells it. Of any other agent it is only known of a chat that goes on with
 * whichever is chosen, and where there is only one account.
 */
async function usedBy(account: Account, accounts: Account[], open: ListedSession[]): Promise<Pick<Short, 'sessions' | 'unsure'>> {
  const its = open.filter(({ agent }) => agent.kind === account.agent)
  const others = accounts.filter((one) => one.agent === account.agent && one !== account)
  if (others.length === 0) return { sessions: its, unsure: 0 }
  if (account.agent !== CLAUDE.kind || others.some(({ home }) => !home)) {
    const sessions = follows(account.agent) ? its.filter(({ inChat }) => inChat) : []
    return { sessions, unsure: its.length - sessions.length }
  }
  const notesOf = (home: string) => realpath(path.join(home, 'sessions')).catch(() => '')
  const own = account.home ? await notesOf(account.home) : ''
  const elsewhere = (await Promise.all(others.map(async ({ home }) => ({ home, notes: await notesOf(home) })))).filter(({ notes }) => notes && notes !== own)
  const running = new Set((await Promise.all(elsewhere.map(({ home }) => runningSessions([home])))).flatMap((found) => [...found.keys()]))
  return { sessions: its.filter(({ id }) => !running.has(id)), unsure: 0 }
}

async function switchTo(parts: Parts, agent: string, accountId: string | null): Promise<Switched> {
  const { orca } = parts
  const open = (await openSessions(parts).catch(() => [])).filter((session) => session.agent.kind === agent)
  const follow = agent === CLAUDE.kind ? await inThisOrca(open) : open
  const home = agent === CLAUDE.kind ? (await known(parts, Date.now())).find((one) => one.agent === agent && one.id === accountId)?.home : ''
  // The other account has to find them before it is chosen. Where Orca does not say in which folder it is, that is Orca's to see to.
  const found = await Promise.all(follow.map(({ id }) => (home ? intoAccount(sourceOf(id).id, home) : null)))
  const [there, apart] = [true, false].map((is) => follow.filter((_, at) => (found[at]?.isThere ?? true) === is))
  await chooseAccount(agent, accountId).catch(async (error: Error & { code?: string }) => {
    const chosen = await isChosen(parts, agent, accountId)
    if (chosen) return // Orca did it, and only its answer was lost
    if (chosen === false) for (const one of found) await one?.takeBack().catch((why: Error) => orca.log(`没能收回接到另一个账号里的会话：${why.message}`))
    throw error
  })
  const inChats = there.filter(({ inChat }) => inChat).length
  return { goOn: await goOnWith(agent, accountId, (line) => orca.log(line)), inChats, inTerminals: there.length - inChats, apart: apart.map(({ title }) => title) }
}

/** Which account Orca uses by now, asked when it did not say whether it chose this one. null: it does not say that either, and what was got ready for that account stays. */
async function isChosen(parts: Parts, agent: string, accountId: string | null): Promise<boolean | null> {
  const used = (await known(parts, Date.now())).filter((one) => one.agent === agent && one.isUsed)
  return used.length > 0 ? used.some(({ id }) => id === accountId) : null
}

/** Of Claude's that are open, those that Orca has go on with another account: none that another program has, or a chat of another Orca, which would write into it beside this one. */
async function inThisOrca(open: ListedSession[]): Promise<ListedSession[]> {
  const running = await runningSessions(claudeDirs())
  return open.filter(({ id, inChat }) => {
    const its = running.get(sourceOf(id).id)
    return !its || (isOutsideChats(its) ? programOf(its) === undefined : inChat)
  })
}
