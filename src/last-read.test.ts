/** What the panel was told the last time: there at once after Orca was closed, without what was said in a session, and gone with the login that read it. */
import { assert, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import { LastRead } from './last-read'
import type { Answer } from './protocol'
import { own, ownList } from './view/test/kit'
import { storageLikeOrcas } from './worker/testing'

type Handler = (input: unknown) => Promise<Answer<unknown>>

/** Orca is opened, by whoever is signed in then. */
function begin(storage: ReturnType<typeof storageLikeOrcas>, login: string) {
  const orca = { ...storage.orca, panels: { handle: (_name: string, handler: Handler) => handler } } as unknown as OrcaWorkerApi
  const last = new LastRead(orca, async () => ({ id: login }))
  const { panels } = last.listening() as unknown as { panels: { handle(name: string, handler: Handler): Handler } }
  return {
    last, answers: (name: string, input: unknown, value: unknown) => panels.handle(name, async () => ({ ok: true, value }))(input),
    async knows(name: string, input?: unknown) { return (await last.look([{ name, input }]))[0]?.value ?? null }
  }
}
const [LIST, HERE] = ['computers.allSessions', { hostId: 'h1' }]
const PAGE = { turns: [{ words: '密码在这里' }], before: null }

test('a list is there again after Orca was closed, what was said in a session only as long as Orca runs; for another login nothing of it is, and with the login it is deleted', async () => {
  const storage = storageLikeOrcas()
  const first = begin(storage, '安')
  await first.answers(LIST, { ...HERE, soon: true }, ownList([own({ title: '我的会话', state: 'working', preview: { from: 'agent', text: '密码在这里' } })]))
  await first.answers('session.page', { id: 's1' }, PAGE)
  assert.deepEqual(await first.knows('session.page', { id: 's1' }), PAGE)
  await first.last.save()

  const next = begin(storage, '安')
  const { sessions } = await next.knows(LIST, HERE) as ReturnType<typeof ownList>
  assert.deepEqual(sessions.map(({ title, state }) => [title, state]), [['我的会话', 'closed']], 'what it is at nobody knows by now')
  assert.equal(await next.knows('session.page', { id: 's1' }), null)
  assert.ok(![...storage.state.kept.values()].some((text) => text.includes('密码在这里')))

  await next.last.forget()
  assert.deepEqual([await next.knows(LIST, HERE), storage.state.kept.size], [null, 0])

  await next.answers(LIST, HERE, ownList([own()]))
  await next.last.save()
  assert.equal(await begin(storage, '博').knows(LIST, HERE), null)
})
