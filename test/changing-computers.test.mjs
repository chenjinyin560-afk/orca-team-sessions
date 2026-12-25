/**
 * The whole way, with real programs: 安 has the same project on two computers, and goes on with a shared session on the other
 * one. What was left out of it on the first never comes back, whatever the second knows. Reviews: Codex, all agents, fix, 2;
 * Codex, all agents, fix 2, 1 and 3. Step by step on the server alone, also for what happens in the same moment (2):
 * server/test/changing-computers.test.mjs.
 */
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { computersOfOne, said, until } from './one-computer.mjs'
import { startClaude } from './stand-ins.mjs'

const all = computersOfOne()
const [PASSWORD, HIDDEN] = ['old-violet-secret-17', '[REDACTED:env:DB_PASSWORD]']
const texts = async (id) => (await all.bob.call('GET', `/api/sessions/${id}/items`)).flatMap(({ blocks }) => blocks.map(({ text }) => text))

/** All that 博 can see of a session, each time that it is something else, from now until `end` is called. */
function watch(id) {
  const seen = new Set()
  const look = async () => {
    const [session, items] = await Promise.all(['', '/items'].map((what) => all.bob.call('GET', `/api/sessions/${id}${what}`).catch((error) => error.code)))
    seen.add(JSON.stringify([session?.title, items]))
  }
  const timer = setInterval(() => void look(), 50)
  timer.unref() // a test that fails does not come to the end of this
  return { seen, end: () => clearInterval(timer) }
}

/** Two computers, and a session with a password in it that the first one shared. The second has a copy of its file, as from a home folder that was copied, and no `.env`. */
async function shared(names, words = `库的口令是 ${PASSWORD}，看看`) {
  const [a, b] = [await all.computer(names[0]), await all.computer(names[1])]
  const id = crypto.randomUUID()
  await a.env_(`DB_PASSWORD=${PASSWORD}\n`)
  await a.write(id, said(id, `${id} 1`, null, words, { cwd: a.cwd }), said(id, `${id} 2`, `${id} 1`, '好的', { cwd: a.cwd }))
  const { sharedId } = await a.share(id)
  await until(async () => (await a.noted()).known[id]?.size > 0)
  // On two real computers the project is in the same folder; here that would give the second one the first one's `.env` to read.
  await writeFile(b.sessionFile(id), (await readFile(a.sessionFile(id), 'utf8')).replaceAll(a.cwd, b.cwd))
  return { a, b, id, sharedId }
}

test('gone on with on the other computer, without an .env there', async () => {
  const { b, id, sharedId } = await shared(['goes-on-a', 'goes-on-b'])
  await b.restart() // what was shared elsewhere, a computer hears when it connects
  const watching = watch(sharedId)
  await sleep(5_500)
  await b.write(id, said(id, `${id} 3`, `${id} 2`, `在另一台上又说了 ${PASSWORD}`, { cwd: b.cwd }))
  await until(async () => (await texts(sharedId)).length === 3, 30_000)
  await sleep(1_500)
  watching.end()
  assert.equal([...watching.seen].some((one) => one.includes(PASSWORD)), false, 'at no moment, and what was said anew is known for the same one')
  assert.equal((await texts(sharedId))[0], `库的口令是 ${HIDDEN}，看看`)
})

test('rewound there in one of Orca’s chats, which goes on in a new file with other ids: it stays the same session, and nothing comes back', async (t) => {
  const { b, id, sharedId } = await shared(['rewound-a', 'rewound-b'])
  await b.restart()
  await mkdir(path.join(b.home, '.claude', 'sessions'), { recursive: true })
  const stub = path.join(b.home, 'stub')
  await mkdir(stub)
  const chat = await startClaude({ root: stub, home: b.home, sessionId: id, env: { ORCA_STRUCTURED_SESSION: '1', ORCA_AGENT_SESSION_ID: 'chat-9' }, startedByOrca: true })
  t.after(chat.end)
  await chat.become('idle')
  await until(async () => (await b.noted()).known[id]?.place?.chat, 30_000) // the first one counts, and this one knows where Orca has it here
  const watching = watch(sharedId)
  const next = crypto.randomUUID()
  await b.write(next, said(next, `${next} 1`, null, `库的口令是 ${PASSWORD}，看看`, { cwd: b.cwd, from: { sessionId: id, messageUuid: `${id} 1` } }), said(next, `${next} 2`, `${next} 1`, '换个问法', { cwd: b.cwd }))
  await chat.become('idle', undefined, next)
  await until(async () => (await texts(sharedId)).at(-1) === '换个问法', 40_000)
  await sleep(1_500)
  watching.end()
  assert.deepEqual(await texts(sharedId), [`库的口令是 ${HIDDEN}，看看`, '换个问法'])
  assert.equal([...watching.seen].some((one) => one.includes(PASSWORD)), false, 'at no moment')
})

test('shared from the other computer, where it went on: one press is enough, and what is shown is what that one has', async () => {
  const { b, id, sharedId } = await shared(['pressed-a', 'pressed-b'])
  await sleep(5_500)
  await b.write(id, said(id, `${id} 3`, `${id} 2`, '在另一台上接着说', { cwd: b.cwd }))
  const watching = watch(sharedId)
  assert.equal((await b.share(id)).sharedId, sharedId)
  await until(async () => (await texts(sharedId)).at(-1) === '在另一台上接着说', 30_000)
  watching.end()
  assert.equal([...watching.seen].some((one) => one.includes(PASSWORD)), false)
  await b.write(id, said(id, `${id} 4`, `${id} 3`, '再说一句', { cwd: b.cwd }))
  await until(async () => (await texts(sharedId)).at(-1) === '再说一句')
})

test('of a folder that is gone, what a program from before noted of its repository says which project it was: `team/web` can have been a folder beside it', async () => {
  const a = await all.computer('older-notes')
  const gone = Object.fromEntries(['beside', 'server'].map((name) => [name, path.join(a.home, 'gone', name)]))
  const [beside, server, known] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()]
  await a.restart(async (state) => {
    state.repositories = { [gone.beside]: 'team/web', [gone.server]: 'git.example.com/team/web' }
    delete state.remotes
    await a.write(beside, said(beside, 'x1', null, '旁边文件夹里的', { cwd: gone.beside }))
    await a.write(server, said(server, 'x2', null, '服务器上的', { cwd: gone.server }))
    await a.write(known, said(known, 'x3', null, '还在的文件夹里的', { cwd: a.cwd }))
  })
  const listed = new Map((await a.ask('sessions.list')).map(({ title, project }) => [title, project]))
  assert.deepEqual([listed.get('旁边文件夹里的'), listed.get('服务器上的'), listed.get('还在的文件夹里的')], ['web', 'web', 'web'])
  await until(async () => (await a.noted()).remotes?.[a.cwd] === 'git.example.com/team/web') // what is noted now stands apart
})
