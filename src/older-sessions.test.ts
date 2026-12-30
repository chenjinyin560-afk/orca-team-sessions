/** Older sessions of one's own the whole way: the panel's request, the real worker, team server and program, and files as Claude and Codex write them. Only Orca is a stand-in. */
import { mkdirSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, assert, beforeEach, hostError, test } from 'orca/testing'
import { listOlder, momentOf } from '../host/sessions.mjs'
import { appendLines, codexFile, codexWriter } from '../test/codex-sessions.mjs'
import { OlderSessions } from './older-sessions'
import type { Computer, ListedSession, OlderList, OwnList } from './protocol'
import { openFlow, until, type Flow } from './view/test/flow'

const HOUR = 3_600_000
let flow: Flow
let hostId: string
/** What is older than all the rest was used at this time, and the one after that an hour before. */
let latest: number

beforeEach(async () => {
  await listOlder([], Infinity, 1) // begins anew: what was found for the test before is not gone on with
  flow = await openFlow()
  await ask('team.join', { server: flow.server, name: '安', code: await flow.invite() })
  hostId = (await until(async () => (await ask<Computer[]>('computers.list')).find(({ online }) => online))).hostId!
  latest = Date.now() - 24 * HOUR
})
afterEach(() => flow.close())

async function ask<T>(name: string, input?: unknown): Promise<T> {
  // As the panel that is open: joining and the like are done for nobody else since the command line can ask the worker, too.
  const answer = await flow.ask(name, input) as { ok: boolean; value: T; text: string }
  if (!answer.ok) throw new Error(answer.text)
  return answer.value
}
const idOf = (nth: number) => `00000000-0000-4000-8000-${String(nth).padStart(12, '0')}`
const web = () => path.join(process.env.HOME!, 'web')
const usedAt = (file: string, at: number) => utimesSync(file, at / 1_000, at / 1_000)
function claudes(nth: number, at: number): void {
  const file = path.join(process.env.HOME!, '.claude', 'projects', '-web', `${idOf(nth)}.jsonl`)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify({ type: 'user', uuid: 'u1', parentUuid: null, isSidechain: false, timestamp: '2026-01-01T00:00:00.000Z', cwd: web(), sessionId: idOf(nth), version: '1', message: { role: 'user', content: `第 ${nth} 个` } })}\n`)
  usedAt(file, at)
}
function codexs(nth: number, at: number, fields = {}): void {
  const [file, w] = [codexFile(path.join(process.env.HOME!, '.codex'), idOf(nth)), codexWriter({ thread: idOf(nth), cwd: web() })]
  appendLines(file, w.begins(fields), w.starts(), w.turn(), w.says('u1', `第 ${nth} 个`), w.ends())
  usedAt(file, at)
}
/** Has Orca list these: of all of them the five newest, and each workspace's when it is asked for those. */
function orcaHas(sessions: { nth: number; agent: string; at: number; workspaceId: string | null }[]): void {
  const row = ({ nth, agent, at, workspaceId }: (typeof sessions)[number]) => ({ sessionId: idOf(nth), agent, title: `第 ${nth} 个`, workspaceId, hostId: 'local', branch: null, createdAt: null, updatedAt: at, messageCount: 4, totalTokens: 9, running: false })
  const all = sessions.toSorted((a, b) => b.at - a.at)
  flow.host.respond('workspace.list', { truncated: false, workspaces: ['web', 'api', 'gone'].map((id) => ({ id, kind: 'worktree', name: id, path: `/${id}`, branch: 'main', hostId: 'local' })) })
  flow.host.respond('agent.listSessions', ({ workspaceId }: { workspaceId?: string }) => {
    if (workspaceId === 'gone') throw hostError('action_failed', 'no workspace has this id')
    return { truncated: true, sessions: (workspaceId ? all.filter((one) => one.workspaceId === workspaceId) : all.slice(0, 5)).map(row) }
  })
}
/** From where the first list ends to the very last one, so many at a time. `between` is done after each batch. */
async function throughAll(limit: number, between = async (_nth: number) => {}): Promise<ListedSession[]> {
  const all: ListedSession[] = []
  let { allSince: before } = await ask<OwnList>('computers.allSessions', { hostId })
  for (let nth = 0, more = true; more; nth++) {
    const batch = await ask<OlderList>('computers.olderSessions', { place: 'local', before, limit })
    assert.ok(batch.sessions.length <= limit && batch.sessions.every(({ updatedAt }) => updatedAt < before!))
    all.push(...batch.sessions)
    ;({ more } = batch)
    before = batch.sessions.at(-1)?.updatedAt
    await between(nth)
  }
  return all
}
const numbers = (sessions: ListedSession[]) => sessions.map(({ title }) => Number(title.split(' ')[1]))

test('older sessions of every agent come in one order, each once, also while new ones begin and Orca has some of them under another time', async () => {
  const lists: Parameters<typeof orcaHas>[0] = [0, 1, 2, 3, 4].map((nth) => ({ nth: 900 + nth, agent: 'gemini', at: latest + (5 - nth) * 60_000, workspaceId: 'web' }))
  for (let nth = 0; nth < 36; nth++) {
    const at = latest - nth * HOUR
    // Of what the program reads, Orca goes by the last words, which are older than what else was written into the file.
    if (nth % 6 < 3) lists.push({ nth, agent: nth % 6 ? 'codex' : 'claude', at: at - 5.5 * HOUR, workspaceId: 'web' })
    if (nth % 6 === 0) claudes(nth, at)
    if (nth % 6 === 1) codexs(nth, at)
    if (nth % 6 === 2) codexs(nth, at, { source: 'exec' })
    if (nth % 6 === 3) lists.push({ nth, agent: 'gemini', at, workspaceId: 'web' })
    if (nth % 6 === 4) lists.push({ nth, agent: 'cursor', at, workspaceId: 'api' })
    if (nth % 6 === 5) lists.push({ nth, agent: 'claude', at, workspaceId: 'api' }) // in WSL: there is no file of it here
  }
  orcaHas(lists)
  const all = await throughAll(5, async (nth) => {
    claudes(100 + nth, Date.now())
    if (nth === 1) claudes(6, Date.now()) // one that was given is used again
    if (nth === 2) await ask('computers.allSessions', { hostId }) // the first list is read anew all the time
  })
  assert.deepEqual(numbers(all).filter((nth) => nth < 900), Array.from({ length: 36 }, (_, nth) => nth))
  const row = (nth: number) => all.find(({ title }) => title === `第 ${nth} 个`)!
  assert.deepEqual([row(7), row(8), row(9), row(11)].map(({ agent, hostId: at, byProgram, workspaceId, project }) => [agent.name, at, byProgram, workspaceId, project]), [
    ['Codex', hostId, undefined, 'web', 'web'], ['Codex', null, true, 'web', 'web'], ['Gemini', null, undefined, 'web', 'web'], ['Claude', null, undefined, 'api', 'api']
  ])
  const asked = flow.host.callsOf('agent.listSessions') as { workspaceId?: string }[]
  assert.deepEqual(asked.flatMap(({ workspaceId }) => workspaceId ?? []), ['web', 'api', 'gone'], 'each workspace is asked for its own once, not for each batch')
  assert.deepEqual(flow.host.refusals, [], 'the manifest asks for all that this needs')
})

test('sessions that were all used in the same moment, in files and in Orca’s list, are each given once', async () => {
  for (let nth = 0; nth < 24; nth++) (nth % 2 ? claudes : codexs)(nth, latest)
  orcaHas([...Array.from({ length: 5 }, (_, nth) => ({ nth: 900 + nth, agent: 'gemini', at: latest + HOUR, workspaceId: 'web' })), ...Array.from({ length: 12 }, (_, nth) => ({ nth: 100 + nth, agent: 'cursor', at: latest, workspaceId: 'web' }))])
  const all = numbers(await throughAll(7)).filter((nth) => nth < 900)
  assert.deepEqual(all.toSorted((a, b) => a - b), [...Array.from({ length: 24 }, (_, nth) => nth), ...Array.from({ length: 12 }, (_, nth) => 100 + nth)])
})

test('the first list says since when it has all, also when Orca’s ends before the program’s; with nothing older it says nothing', async () => {
  for (let nth = 0; nth < 3; nth++) claudes(nth, latest - nth * HOUR)
  orcaHas([0, 1, 2, 3, 4].map((nth) => ({ nth: 900 + nth, agent: 'gemini', at: latest - 1.5 * HOUR + nth, workspaceId: 'web' })))
  assert.equal((await ask<OwnList>('computers.allSessions', { hostId })).allSince, latest - 1.5 * HOUR + 1)
  flow.host.respond('agent.listSessions', { truncated: false, sessions: [] })
  assert.equal((await ask<OwnList>('computers.allSessions', { hostId })).allSince, undefined)
})

test('more sessions than a batch holds, all used in the very same moment, are all given, each once (W13: an empty batch had the next one begin after all of them)', async () => {
  // Within the millisecond each has a moment by its name: these are some whose names come out at the same one.
  const together = Map.groupBy(Array.from({ length: 30_000 }, (_, nth) => 1_000 + nth), (nth) => momentOf(0, idOf(nth)))
  const same = [...together.values()].find((all) => all.length >= 6)!.slice(0, 6)
  for (const nth of same) claudes(nth, latest)
  claudes(1, latest - HOUR)
  // The panel that is open lists the sessions by itself. When it did so before these were written, on a slow machine, they would be missed for ten seconds:
  // nothing but a backup that is put back brings files that are old already.
  await listOlder([], Infinity, 1)
  orcaHas([0, 1, 2, 3, 4].map((nth) => ({ nth: 900 + nth, agent: 'gemini', at: latest + HOUR, workspaceId: 'web' })))
  const all: ListedSession[] = []
  for (let [before, more] = [latest + 1, true]; more;) {
    const batch = await ask<OlderList>('computers.olderSessions', { place: 'local', before, limit: 2 })
    assert.ok(batch.sessions.length > 0, 'a batch that says that there are more is not empty')
    all.push(...batch.sessions)
    ;({ more } = batch)
    before = batch.sessions.at(-1)!.updatedAt
  }
  assert.deepEqual(numbers(all).toSorted((a, b) => a - b), [1, ...same])
})

// Against: the first batch came after 17 seconds, once Orca had gone through twenty workspaces (2026-12-26).
test('while Orca still looks for its own, a batch comes without those, and they are there as soon as it is done', async () => {
  let isDone = (_sessions: object[]): void => {}
  const looking = new Promise<object[]>((resolve) => { isDone = resolve })
  const files = [3, 2, 1].map((at) => ({ id: `c${at}`, updatedAt: at }))
  const rowsOf = ({ files: read }: { files: typeof files }, inOrca: typeof files) => [...read, ...inOrca].toSorted((a, b) => b.updatedAt - a.updatedAt)
  const older = new OlderSessions(
    { ask: async () => ({ older: files, agents: [] }) } as never, { older: () => looking } as never, { hostIdAt: async () => 'h1', rows: async () => rowsOf, rewound: { without: async (rows: object[]) => rows } } as never
  )
  const read = async () => (({ sessions, isPart }) => [sessions.map(({ id }) => id).join(), isPart])(await older.list('local', 10, 10))
  assert.deepEqual(await read(), ['c3,c2,c1', true])
  isDone([{ id: 'wsl', agent: { kind: 'gemini', name: 'Gemini' }, updatedAt: 1.5 }])
  assert.deepEqual((await older.inOrcaAlone('local', 10)).map(({ id }) => id), ['wsl'])
  assert.deepEqual(await read(), ['c3,c2,wsl,c1', undefined])
})
