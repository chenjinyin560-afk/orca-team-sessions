/**
 * A message that is sent once gets there once, and whoever wrote it reads what is known of it and no more: when a computer says
 * nothing after it took it, when its author did not hear the answer, and when it had waited for the owner first. Each of
 * these stood in no test: the code was made wrong on purpose there, and nothing had failed.
 */
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { queueScene } from './queue-scene.mjs'
import { refused, teamServer, until } from './team-server.mjs'

/** For so long a computer is waited for here. */
const PATIENCE = 1_500
const team = teamServer({ times: { call: PATIENCE }, log: console.error })
const { play } = queueScene(team)
/** What ends the listening of the programs of a test. */
const ends = []
afterEach(() => {
  for (const end of ends.splice(0)) end()
})

/** 小李 shares a session with 小王, who may write into it. `program` connects one more program of the computer that it is on: it has the words typed as soon as it is told to, and then says what `answer` says; nothing at all where that is null. */
async function shared() {
  const li = await team.join('小李', 'setup')
  const wang = await team.join('小王', (await li.call('POST', '/api/invites')).code)
  const { id: hostId } = await li.call('POST', '/api/hosts', { name: '小李的电脑', place: 'local' })
  const { id } = await li.call('POST', '/api/sessions', { hostId, sourceId: 'claude-1', title: '修登录', project: 'web', branch: 'main', commit: '', remote: '', version: '1', shared: true, access: { visibility: 'people', role: 'view', grants: [{ userId: wang.user.id, role: 'edit' }] } })
  await li.call('PUT', `/api/sessions/${id}/items`, { hostId, items: [{ id: '1', kind: 'user', at: '2026-12-24T08:00:00.000Z', blocks: [{ t: 'text', text: '一' }] }], currentFrom: 0 })
  const typed = []
  const program = async (name, answer) => {
    const over = new AbortController()
    ends.push(() => over.abort())
    const hear = async ({ callId, method, params }) => {
      if (method !== 'say') return
      await li.call('POST', `/api/calls/${callId}/claim`, {})
      const said = answer(params)
      if (!said?.value?.repeated) typed.push(`${name}：${params.text}`)
      if (said) await li.call('POST', `/api/calls/${callId}`, said)
    }
    await new Promise((resolve) => void li.listen(`/api/hosts/${hostId}/events?claims=1`, ({ type, data }) => {
      if (type === 'connected') resolve()
      if (type === 'call') void hear(data).catch(() => {}) // nobody waits for it any more
    }, over.signal))
  }
  const says = (text, messageId) => wang.call('POST', `/api/sessions/${id}/messages`, { text, messageId })
  return { li, wang, id, program, typed, says }
}

test('小王 writes into the session of 小李, whose computer takes it and then says nothing: 小王 reads that nobody knows whether it is there, and no other program of that computer is told to type it a second time', async () => {
  const { program, typed, says } = await shared()
  // The one from before is still connected, as after an update of the plugin.
  await program('旧的', () => ({ value: null }))
  await program('新的', () => null)
  await assert.rejects(says('再跑一遍', 'message-1'), refused('timeout', /不确定送到没有/))
  await sleep(100)
  assert.deepEqual(typed, ['新的：再跑一遍'])
})

test('小王 did not hear that a message got there, and their Orca sends it once more: it is typed once, and 小李 reads of one message', async () => {
  const { li, program, typed, says } = await shared()
  const known = new Set()
  await program('电脑', ({ messageId }) => {
    const isRepeated = known.has(messageId)
    known.add(messageId)
    return { value: isRepeated ? { repeated: true } : null }
  })
  assert.deepEqual(await says('再跑一遍', 'message-1'), { repeated: false })
  assert.deepEqual(await says('再跑一遍', 'message-1'), { repeated: true })
  await says('谢谢', 'message-2')
  assert.deepEqual(typed, ['电脑：再跑一遍', '电脑：谢谢'])
  assert.deepEqual((await li.call('GET', '/api/deeds')).filter(({ kind }) => kind === 'message').map(({ name, text }) => [name, text]), [['小王', '2 个字'], ['小王', '4 个字']])
})

test('what 小王 wrote waits as 小李 has stopped the agent; 小李 presses 继续, and the computer says nothing any more after it took it: 小王 reads that nobody knows, and not that it is in', async () => {
  const { li, wang, says, act, ownerStops, orca, gate, fatesOf } = await play()
  orca.busy = false
  await ownerStops()
  const { queued } = await says(wang, '再跑一遍')
  assert.equal(queued.waitsForOwner, true)
  const { heard } = await team.listening(wang, '/api/events')
  const taken = gate('claimed') // and never goes on from there
  await act(li, 'resume')
  await taken.reached
  const { data } = await until(() => heard.find(({ type }) => type === 'waited'))
  assert.deepEqual([data.id, data.fate], [queued.id, 'unknown'])
  assert.match(data.why, /不确定送到没有/)
  assert.equal((await fatesOf(wang, queued.id))[0].fate, 'unknown', 'also when they ask later')
  taken.open()
})
