/**
 * Whoever did not hear what became of a message has it brought once more, by itself or with a button. The server knows it by
 * its name then: its computer is not told of it twice, also when that is an older one, which would put it in again.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pass } from '../clock.mjs'
import { queueScene } from './queue-scene.mjs'
import { refused, teamServer, until } from './team-server.mjs'

const TIMES = { call: 400 }
const team = teamServer({ times: TIMES, log: console.error })
const { play } = queueScene(team)
const DONE = { value: null }

/** 小李 shares a session with 小王. Their computer knows no message again: `says` is what it answers to each, one after the other; nothing to say nothing at all. */
async function shared(...says) {
  const li = await team.join('小李', 'setup')
  const wang = await team.join('小王', (await li.call('POST', '/api/invites')).code)
  const { id: hostId } = await li.call('POST', '/api/hosts', { name: '小李的电脑', place: 'local' })
  const { id } = await li.call('POST', '/api/sessions', { hostId, sourceId: 'claude-1', title: '修登录', project: 'web', shared: true, access: { visibility: 'team', role: 'edit' } })
  const { heard } = await team.listening(li, `/api/hosts/${hostId}/events`, { present: true })
  const told = () => heard.filter(({ type, data }) => type === 'call' && data.method === 'say').map(({ data }) => data)
  const answering = async (nth) => {
    await until(() => told().length > nth)
    const said = says[nth]
    if (said) await li.call('POST', `/api/calls/${told()[nth].callId}`, said)
  }
  const bring = (messageId, where = `/api/sessions/${id}/messages`, by = wang, more = {}) => by.call('POST', where, { text: '再跑一遍', messageId, ...more })
  const isKnown = async (messageId, since, by = wang, to = id) => (await by.call('POST', '/api/messages/known', { messageId, to, since })).isKnown
  return { li, wang, hostId, id, heard, told, answering, bring, isKnown }
}

test('one that got there is not brought there again, and whoever sends it is told that it is there; another one with the same words is', async () => {
  const { li, told, answering, bring } = await shared(DONE, DONE, DONE)
  const first = bring('m1')
  await answering(0)
  assert.deepEqual([await first, await bring('m1'), await bring('m1')], [{ repeated: false }, { repeated: true }, { repeated: true }])
  assert.equal(told().length, 1)
  const [other, ofSomebodyElse] = [bring('m2'), bring('m1', undefined, li)]
  await Promise.all([answering(1), answering(2)])
  assert.deepEqual([await other, await ofSomebodyElse], [{ repeated: false }, { repeated: false }], 'nobody can take the name of somebody else’s')
})

test('brought again while the first is still on its way, it is one message, and both hear what became of it', async () => {
  const { told, answering, bring } = await shared(DONE)
  const both = [bring('m1'), bring('m1')]
  await answering(0)
  assert.deepEqual(await Promise.all(both), [{ repeated: false }, { repeated: true }])
  assert.equal(told().length, 1)
})

test('where nobody knows whether it is there, its computer is asked again, which may know; one that surely did not get there goes again', async () => {
  const { told, answering, bring } = await shared(null, { value: { repeated: true } }, { error: { code: 'working', message: '等它停下来再发' } }, DONE)
  await assert.rejects(bring('m1'), refused('timeout'))
  const again = bring('m1')
  await answering(1)
  assert.deepEqual([await again, await bring('m1'), told().length], [{ repeated: true }, { repeated: true }, 2])
  const atWork = assert.rejects(bring('m2'), refused('working'))
  await answering(2)
  await atWork
  const later = bring('m2')
  await answering(3)
  assert.deepEqual(await later, { repeated: false })
})

test('whether one is in the session, its author can ask without sending it: of what the server heard it knows that, of any other the computer is asked by its name, and what that cannot say is not known', async () => {
  const { li, wang, id, heard, told, answering, bring } = await shared(DONE, null)
  const asked = () => heard.filter(({ type, data }) => type === 'call' && data.method === 'say.hasArrived').map(({ data }) => data)
  const hasArrived = async (messageId, by = wang) => (await by.call('POST', `/api/sessions/${id}/messages/arrived`, { messageId, text: '再跑一遍' })).hasArrived
  const answered = async (messageId, value, by) => {
    const [nth, answer] = [asked().length, hasArrived(messageId, by)]
    await until(() => asked().length > nth)
    await li.call('POST', `/api/calls/${asked()[nth].callId}`, value)
    return [await answer, asked()[nth].params]
  }
  const first = bring('m1')
  await answering(0)
  await first
  assert.deepEqual([await hasArrived('m1'), asked()], [true, []])
  await assert.rejects(bring('m2'), refused('timeout'))
  const [is, how] = await answered('m2', { value: true })
  assert.deepEqual([is, how.text, how.from, how.sessionId], [true, '再跑一遍', '小王', 'claude-1'])
  assert.equal(how.messageId, told()[1].params.messageId, 'under the name that it was sent with')
  assert.deepEqual((await answered('m2', { value: false }))[0], false)
  assert.deepEqual((await answered('m2', { error: { code: 'failed', message: '这个版本不认识 say.hasArrived，请更新插件' } }))[0], false, 'a program from before')
  assert.notEqual((await answered('m2', { value: false }, li))[1].messageId, how.messageId, 'nobody asks under the name of somebody else')
  // It surely is not there: each reads why in their own words.
  const lost = { value: { lost: { toColleague: '它正好停下来问主人', toOwner: '它正好停下来问你' } } }
  for (const [by, words] of [[wang, '它正好停下来问主人'], [li, '它正好停下来问你']]) {
    const [nth, asks] = [asked().length, by.call('POST', `/api/sessions/${id}/messages/arrived`, { messageId: 'm2', text: '再跑一遍' })]
    await until(() => asked().length > nth)
    await li.call('POST', `/api/calls/${asked()[nth].callId}`, lost)
    assert.deepEqual(await asks, { hasArrived: false, lost: words })
  }
  assert.equal(told().length, 2, 'nothing was sent for that')
})

test('what the owner was typing then is kept by Claude: they alone are told, and once, how they get it back', async () => {
  const { li, wang, told, answering, bring } = await shared({ value: { kept: true } })
  const first = bring('m1')
  // An Orca that is open is asked first whether anything waits there: this one is only to hear.
  await until(() => told().length > 0)
  const [hers, his] = await Promise.all([li, wang].map((person) => team.listening(person, '/api/events')))
  await answering(0)
  assert.deepEqual([await first, await bring('m1')], [{ repeated: false }, { repeated: true }], 'it is in, and its author has nothing to do about the other thing')
  const notices = ({ heard }) => heard.filter(({ type }) => type === 'notice').map(({ data }) => data.text)
  await until(() => notices(hers).length > 0)
  assert.deepEqual([notices(hers), notices(his)], [['你刚才在「修登录」里打的几个字，被 Claude 收着，没有丢。到那里按 Ctrl+S 就回来'], []])
})

test('into a session of one’s own on another computer it goes once as well', async () => {
  const { li, hostId, told, answering, bring } = await shared(DONE)
  const own = { hostId, sourceId: 'claude-2' }
  const first = bring('m1', '/api/own/messages', li, own)
  await answering(0)
  assert.deepEqual([await first, await bring('m1', '/api/own/messages', li, own), told().length], [{ repeated: false }, { repeated: true }, 1])
})

// Guards the review of this: what had arrived in one session was the answer for the other one as well, and the words were nowhere.
test('the same name for another session is another message: words that were to go there after all do', async () => {
  const { li, hostId, told, answering, bring } = await shared(DONE, DONE, DONE)
  const own = '/api/own/messages'
  const first = bring('box 1', own, li, { hostId, sourceId: 'claude-2' })
  await answering(0)
  await first
  const second = bring('box 1', own, li, { hostId, sourceId: 'claude-3' })
  await answering(1)
  const shared3 = bring('box 1', undefined, li)
  await answering(2)
  assert.deepEqual([await second, await shared3, told().map(({ params }) => params.sessionId)], [{ repeated: false }, { repeated: false }, ['claude-2', 'claude-3', 'claude-1']])
})

// Guards the review of this: 小李 had deleted it, and it stood there again once 小王 was back in the network.
test('one that somebody took out where it waited does not come back by itself: its author is told who did that, and what they send after that goes in', async () => {
  const { li, wang, act, says, queue, ownerStops, orca } = await play()
  orca.busy = false
  await ownerStops()
  const waits = async (messageId) => (await says(wang, '再跑一遍', false, messageId)).queued.id
  await act(li, 'delete', await waits('m1'))
  await assert.rejects(says(wang, '再跑一遍', false, 'm1'), refused('withdrawn', /^小李 把它删掉了，这条没有送进去$/))
  assert.deepEqual([(await queue(li)).entries, orca.went], [[], []])
  await act(wang, 'delete', await waits('m2'))
  await assert.rejects(says(wang, '再跑一遍', false, 'm2'), refused('taken_back'), 'they did that themselves, and are told nothing')
  await waits('m1')
  assert.equal((await queue(li)).entries.length, 1, 'whoever has read it and sends it all the same wants it there')
})

test('whoever could not bring one for a long time hears whether the server is sure what became of it: not of one that was tried before it was started, nor where the computer did not say', async () => {
  const { answering, bring, isKnown, li } = await shared(DONE, null)
  const first = bring('there')
  await answering(0)
  await first
  await assert.rejects(bring('unsure'), refused('timeout'))
  pass(60 * 60_000)
  const [halfAnHour, twoHours] = [30 * 60_000, 120 * 60_000]
  assert.deepEqual(await Promise.all([isKnown('there', twoHours), isKnown('unsure', halfAnHour), isKnown('never came', halfAnHour), isKnown('never came', twoHours)]), [true, false, true, false])
  assert.deepEqual([await isKnown('there', twoHours, li), await isKnown('there', twoHours, undefined, 'another')], [false, false], 'nor of somebody else’s, or of one for another session')
})

// Guards what was seen on 12-25: 小王 was back a second before 小李, and was told for good that nobody is there.
test('when the server has only just started, a computer that is not there may only not be back yet: that is said for ten minutes, and never of one that was here since', async () => {
  const { li, wang, hostId, id, bring } = await shared()
  /** Whether a message is refused as one that may get there in a moment. */
  const mayReturn = async (messageId, by = wang) => bring(messageId, undefined, by).then(() => assert.fail('it got there'), ({ code, reason }) => [code, reason === 'started'])
  const startAnew = async () => {
    await team.end()
    await team.start()
  }
  await startAnew()
  assert.deepEqual([await mayReturn('m1'), await mayReturn('m1')], [['offline', true], ['offline', true]])
  const before = await wang.call('POST', '/api/messages/known', { messageId: 'm1', to: id, since: 0 })
  assert.deepEqual(before, { isKnown: true }, 'it is sure that it did not get there')
  pass(11 * 60_000)
  assert.deepEqual(await mayReturn('m1'), ['offline', false])
  await startAnew()
  // Its computer is back, and has the session closed: only the owner's Orca can open it, and that is not back.
  const gone = new AbortController()
  const isHere = new Promise((resolve) => void li.listen(`/api/hosts/${hostId}/events`, ({ type, data }) => {
    if (type === 'connected') resolve()
    if (type === 'call') void li.call('POST', `/api/calls/${data.callId}`, data.method === 'say' ? { error: { code: 'closed', message: '这个会话没有打开' } } : { value: null }).catch(() => {})
  }, gone.signal))
  await isHere
  assert.deepEqual(await mayReturn('m2'), ['closed', true])
  gone.abort()
  assert.deepEqual(await until(async () => (await mayReturn('m3'))[0] === 'offline' && mayReturn('m3')), ['offline', false], 'it was here, and went')
})
