/**
 * What the server passes on between the computers of one person, of sessions that it does not have: for whom, for how long,
 * and what it tells of it. The computers and the Orcas here say what the test has them say; with the real programs it is
 * in test/unshared.test.mjs. The numbers in brackets are those of the review of 我的 over all computers.
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { afterEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { refused, teamServer, until } from './team-server.mjs'

const run = promisify(execFile)
const team = teamServer()
const { join, another, computer } = team
/** What ends the listening of a test: what goes on listening keeps the whole run from ending. */
const ends = []
afterEach(() => {
  for (const end of ends.splice(0)) end()
})
const turn = (how, name) => run(process.execPath, [fileURLToPath(new URL('../switch.mjs', import.meta.url)), how, name], { env: { DATA: team.folder } })

/**
 * A program or an Orca that listens, and says to each question what `does` has for it; a promise that it does not keep is a
 * question that stays open. `claims`: it asks first, as a program does before it types.
 */
async function listens(link, where, does) {
  const stop = new AbortController()
  const asked = []
  ends.push(() => stop.abort())
  await new Promise((resolve) => {
    void link.listen(where, ({ type, data }) => {
      if (type === 'connected') return resolve(undefined)
      if (type !== 'call') return
      const { callId, method, params } = data
      if (method !== 'ping') asked.push([method, params])
      const claim = () => link.call('POST', `/api/calls/${callId}/claim`, {})
      void Promise.resolve().then(() => does[method]?.(params, claim)).then((value) => ({ value: value ?? null }), ({ code = 'failed', message }) => ({ error: { code, message } }))
        .then((answer) => link.call('POST', `/api/calls/${callId}`, answer)).catch(() => {})
    }, stop.signal)
  })
  return asked
}
const fails = (code, message) => Object.assign(new Error(message), { code })
/** An answer that the test lets go when it chooses. */
function held() {
  let release
  const answer = new Promise((resolve) => { release = resolve })
  return { answer, release }
}

/** 安 at two desks, with a computer behind SSH that does this. */
async function desks(does = {}) {
  const ann = await join('安', 'setup')
  const desk = await another(ann)
  const box = await computer(ann, 'box')
  const asked = await listens(box, `/api/hosts/${box.hostId}/events?claims=1`, does)
  const ask = (method, params = {}, by = desk) => by.call('POST', `/api/hosts/${box.hostId}/call`, { method, params: { sessionId: 's', ...params } })
  const say = (text = '在吗', by = desk) => by.call('POST', '/api/own/messages', { hostId: box.hostId, sourceId: 's', text, messageId: crypto.randomUUID() })
  const fates = (ids, by = desk) => by.call('POST', '/api/own/fates', { hostId: box.hostId, sourceId: 's', ids })
  return { ann, desk, box, asked, ask, say, fates }
}

test('nobody else gets at them, not even an administrator: their computer is not even asked', async () => {
  const { ann, asked, ask, say, fates } = await desks()
  const bob = await join('博', (await ann.call('POST', '/api/invites')).code)
  await ann.call('POST', `/api/users/${bob.user.id}/promote`)
  for (const method of ['own.items', 'own.about', 'own.handOut', 'own.copy']) await assert.rejects(ask(method, {}, bob), refused('no_host'), method)
  await assert.rejects(say('在吗', bob), refused('no_host'))
  await assert.rejects(fates(['a'], bob), refused('no_host'))
  assert.deepEqual(asked, [])
})

test('while whoever runs the server has it turned off, nothing is passed on, also for somebody who knows how to ask; turned on again it is (11)', async () => {
  const { desk, asked, ask, say, fates } = await desks({ 'own.items': () => ['一'], say: async (_, claim) => void await claim() })
  assert.deepEqual((await ask('own.items')).value, ['一'])
  asked.length = 0
  await turn('off', 'own')
  assert.equal((await desk.call('GET', '/api/features')).features.includes('own'), false)
  for (const method of ['own.items', 'own.about', 'own.handOut', 'own.copy']) await assert.rejects(ask(method), refused('no_route'), method)
  await assert.rejects(say(), refused('no_route'))
  await assert.rejects(fates(['a']), refused('no_route'))
  assert.deepEqual(asked, [])
  await assert.rejects(ask('rm'), refused('bad_input'), 'what no block has is another matter')
  await turn('on', 'own')
  assert.deepEqual((await ask('own.items')).value, ['一'])
})

test('whoever signs out while it is on its way gets nothing of it, and no closed session is opened for them any more (6)', async () => {
  const [items, closed] = [held(), held()]
  const { ann, desk, asked, ask, say } = await desks({ 'own.items': () => items.answer, say: () => closed.answer.then(() => { throw fails('closed', '没开着') }) })
  const home = await another(ann)
  const orca = await listens(home, '/api/events', { open: () => null })
  const [reading, writing] = [ask('own.items'), say('私下的话')].map((work) => work.then((value) => ({ value }), (error) => ({ code: error.code, message: error.message })))
  await until(() => asked.length === 2)
  await desk.call('POST', '/api/logout')
  items.release([{ blocks: [{ t: 'text', text: 'zebrawords' }] }])
  closed.release()
  assert.equal((await reading).code, 'signed_out')
  assert.equal(JSON.stringify(await reading).includes('zebrawords'), false)
  assert.equal((await writing).code, 'not_started')
  assert.deepEqual(orca, [], 'the Orca at home opens nothing')
  assert.deepEqual((await ask('own.items', {}, home)).value, [{ blocks: [{ t: 'text', text: 'zebrawords' }] }], 'who is still signed in has it')
})

test('a message is not typed any more once its writer has signed out (6)', async () => {
  const [ready, typed] = [held(), []]
  const { desk, asked, say } = await desks({
    async say({ text }, claim) {
      await ready.answer
      await claim()
      typed.push(text)
    }
  })
  const writing = say().then(() => '', ({ code }) => code)
  await until(() => asked.length === 1)
  await desk.call('POST', '/api/logout')
  ready.release()
  assert.equal(await writing, 'not_started')
  assert.deepEqual(typed, [])
})

test('one that waits in a chat comes back with its name there, and what became of it whichever Orca has that chat says; one that does not know is no answer (10)', async () => {
  let queued = 'q-1'
  const { ann, box, say, fates } = await desks({ say: async (_, claim) => { await claim(); return { queued } } })
  assert.deepEqual(await say(), { repeated: false, queued: { id: 'q-1' } })
  queued = null
  assert.deepEqual(await say(), { repeated: false }, 'it went straight in')

  await assert.rejects(fates(['q-1']), refused('offline'), 'no Orca is there: that is not the same as knowing')
  const home = await listens(await another(ann), '/api/events', { 'queue.act': () => ({ fates: { 'q-1': 'withdrawn' } }) })
  const elsewhere = await listens(ann, '/api/events', { 'queue.act': () => { throw fails('not_here', '不在这里') } })
  assert.deepEqual(await fates(['q-1']), { fates: { 'q-1': 'withdrawn' } })
  assert.deepEqual([elsewhere.length, home], [1, [['queue.act', { hostId: box.hostId, sessionId: 's', sharedId: `at ${box.hostId} s`, act: 'fates', ids: ['q-1'] }]]], 'the one that cannot say is asked, and then the other')
})

test('a copy is not written any more once whoever asked for it has signed out: the computer asks right before (V5)', async () => {
  const [made, written] = [held(), []]
  const { desk, asked, ask } = await desks({
    async 'own.copy'({ mustClaim }, claim) {
      await made.answer
      if (mustClaim) await claim()
      written.push('a file')
      return { sessionId: 'copy' }
    }
  })
  const copying = ask('own.copy', { owner: '安', cwd: '/work' }).then(() => '', ({ code }) => code)
  await until(() => asked.length === 1)
  assert.equal(asked[0][1].mustClaim, true)
  await desk.call('POST', '/api/logout')
  made.release()
  assert.equal(await copying, 'signed_out')
  assert.deepEqual(written, [])
})

test('what is for nobody else is not typed into a session that colleagues see by now, nor into a copy of one; into one that is stored for its owner alone it is (V2)', async () => {
  const typed = []
  const { ann, box, say } = await desks({ say: async ({ text }, claim) => { await claim(); typed.push(text) } })
  await join('博', (await ann.call('POST', '/api/invites')).code)
  const other = await computer(ann, 'other')
  await ann.call('PUT', '/api/rules', { repositories: ['git.example.com/team'], visibility: 'private', keepDays: 0 })
  const { id } = await box.call('POST', '/api/sessions', { hostId: box.hostId, sourceId: 's', title: '私下的', project: 'web', remote: 'git.example.com/team/web', shared: false })
  assert.equal((await ann.call('GET', `/api/sessions/${id}`)).visibility, 'private')
  await say('存上去了，还是只有我')
  await ann.call('PATCH', `/api/sessions/${id}`, { visibility: 'team', role: 'view' })
  await assert.rejects(say('刚共享'), refused('shared_meanwhile', /^这个会话已经共享给全团队 1 个人，他们会看到这句，所以没有送进去$/))
  const asked = await listens(other, `/api/hosts/${other.hostId}/events?claims=1`, { say: async (_, claim) => { await claim(); typed.push('into the copy') } })
  await assert.rejects(ann.call('POST', '/api/own/messages', { hostId: other.hostId, sourceId: 's', text: '给那一份', messageId: 'm' }), refused('shared_meanwhile', /^同一个会话在你的另一台电脑上共享给了全团队 1 个人/))
  assert.equal(asked.length, 1, 'it is asked at the last moment, by the computer')
  assert.deepEqual(typed, ['存上去了，还是只有我'])
})
