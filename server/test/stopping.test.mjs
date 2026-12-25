/**
 * What becomes of a message when its session's owner stops the agent, has it go on, takes the right to write away, or goes on
 * with another session, each while the message is on its way: before its computer has asked whether it may still go in, after
 * that, and before Enter. In what order those go in that waited, and what is left of all that when the server or the owner's
 * Orca starts anew at the worst moment. Everything goes over the network here, and each stands still where a test has it.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { createUntilOwner } from '../until-owner.mjs'
import { queueScene } from './queue-scene.mjs'
import { refused, teamServer, until } from './team-server.mjs'

const team = teamServer({ log: console.error })
const { listening } = team
const { play } = queueScene(team)

/** What this person's panel was told by itself of messages that waited. */
const newsIn = ({ heard }) => heard.filter(({ type }) => type === 'waited').map(({ data }) => [data.id, data.fate, data.why])
const isAbout = (text) => (params) => params.text === text
/** Long enough for something to go in that must not. */
const settle = () => sleep(150)

/** 小李 has stopped the agent, and 小王 has written these since. @returns the scene, and what each of them is called while it waits */
async function stoppedWith(...texts) {
  const played = await play()
  played.orca.busy = false
  await played.ownerStops()
  const ids = []
  for (const text of texts) {
    const { queued } = await played.says(played.wang, text)
    assert.equal(queued.waitsForOwner, true)
    ids.push(queued.id)
  }
  assert.deepEqual([played.orca.went, played.orca.cards], [[], []], 'nothing of it gets to the chat, where it would have the agent begin again')
  return { ...played, ids }
}

// ----- 停止 -----

// Guards: a stop that comes while a message is on its way counts, as it is asked for once more when its computer is about to put it in.
test('the owner stops the agent while a message is on its way: it waits, everybody sees that, and 继续 brings it in', async () => {
  const { li, wang, zhou, says, act, ownerStops, gate, orca, sees, listed, words, fatesOf } = await play()
  orca.busy = false
  const brought = gate('brought')
  const sending = says(wang, '再跑一遍')
  await brought.reached
  await ownerStops()
  brought.open()
  const { queued } = await sending
  assert.deepEqual([queued.waitsForOwner, orca.went], [true, []])
  for (const person of [li, wang, zhou]) {
    const list = await listed(person)
    assert.deepEqual([words(list), list.entries[0].place, list.paused, list.mayResume, Boolean(list.waitsForOwner)], [['小王：再跑一遍'], 'stopped', 'stopped', person === li, person !== li])
  }
  await act(li, 'resume')
  await until(() => orca.went.length === 1)
  assert.deepEqual([orca.went, orca.cards], [['【小王】再跑一遍'], []])
  await sees(zhou, ({ entries }) => entries.length === 0)
  assert.equal((await fatesOf(wang, queued.id))[0].fate, 'in')
})

// Guards: once its computer has asked, nobody says of a message that it did not go in.
test('the owner stops the agent right after the computer of a message had asked: it is in, and is not told as one that waits', async () => {
  const { wang, says, ownerStops, gate, orca } = await play()
  orca.busy = false
  const claimed = gate('claimed')
  const sending = says(wang, '再跑一遍')
  await claimed.reached
  await ownerStops()
  claimed.open()
  assert.deepEqual([await sending, orca.went], [{ repeated: false }, ['【小王】再跑一遍']])
})

// Guards: the owner's own words go in, and with them the agent is at work again: what waited goes in behind them.
test('the owner writes something themselves after the stop: what colleagues wrote since goes in behind it', async () => {
  const { ownerWrites, orca } = await stoppedWith('一', '二')
  await ownerWrites('先看日志')
  await until(() => orca.cards.length === 2)
  assert.deepEqual([orca.went, orca.cards.map(({ text }) => text)], [['先看日志'], ['【小王】一', '【小王】二']])
})

// Guards: by what was told of a session a while ago it went on in a terminal, of which nobody says that it was stopped. Its computer says that it is about to put the message into a chat: then the owner's Orca is asked once more.
test('the owner went on in a chat meanwhile and stopped the agent there, and nobody has told of that: the next message waits all the same', async () => {
  const { wang, says, orca } = await play()
  Object.assign(orca, { inChat: false, busy: false })
  assert.deepEqual(await says(wang, '在终端里说的'), { repeated: false })
  Object.assign(orca, { inChat: true, paused: 'stopped', stopped: 'turn-7' })
  const { queued } = await says(wang, '再跑一遍')
  assert.deepEqual([queued.waitsForOwner, orca.went], [true, ['【小王】在终端里说的']])
})

// Guards: a stop holds until the owner's Orca says otherwise, also while it is closed.
test('while the Orca of the owner is closed, what is written after the stop waits, and does not go in when that Orca is back', async () => {
  const { li, wang, says, act, ownerStops, orcaGoes, orcaComes, orca, sees } = await play()
  orca.busy = false
  await ownerStops()
  await sees(wang, ({ kind }) => kind === 'listed')
  orcaGoes()
  await sees(wang, ({ away }) => away)
  assert.equal((await says(wang, '再跑一遍')).queued.waitsForOwner, true)
  await orcaComes()
  await sees(wang, ({ away }) => !away)
  await settle()
  assert.deepEqual(orca.went, [])
  await act(li, 'resume')
  await until(() => orca.went.length === 1)
})

// ----- in what order -----

// Guards: what is written while those before it are being brought in stands behind them, also when only the last of them is still on its way.
for (const [at, isLast] of [['the first', false], ['the last', true]]) {
  test(`after 继续, a message that comes while ${at} of those that waited is on its way goes in behind all of them`, async () => {
    const { li, wang, says, act, gate, orca } = await stoppedWith('一', '二')
    const brought = gate('brought', isAbout(isLast ? '二' : '一'))
    await act(li, 'resume')
    await brought.reached
    const { queued } = await says(wang, '三')
    assert.ok(queued, 'it is told that it waits')
    await settle()
    assert.deepEqual([...orca.went, ...orca.cards.map(({ text }) => text)], isLast ? ['【小王】一'] : [])
    brought.open()
    await until(() => orca.went.length + orca.cards.length === 3)
    assert.deepEqual([...orca.went, ...orca.cards.map(({ text }) => text)], ['【小王】一', '【小王】二', '【小王】三'])
  })
}

// Guards: a second stop while they go in holds the one that is on its way, and it is the first one still.
test('the owner stops again while what waited is going in: the one on its way waits again, before the others', async () => {
  const { li, zhou, act, gate, ownerStops, orca, sees, words } = await stoppedWith('一', '二')
  const brought = gate('brought')
  await act(li, 'resume')
  await brought.reached
  await ownerStops()
  brought.open()
  await sees(zhou, ({ entries }) => entries.length === 2 && entries.every(({ place }) => place === 'stopped'))
  assert.deepEqual([words(await sees(zhou, ({ kind }) => kind === 'listed')), orca.went], [['小王：一', '小王：二'], []])
  await act(li, 'resume')
  await until(() => orca.went.length + orca.cards.length === 2)
  assert.deepEqual([orca.went, orca.cards.map(({ text }) => text)], [['【小王】一'], ['【小王】二']])
})

// Guards: 继续 pressed twice, or in two windows, brings each message in once.
test('two presses on 继续 at the same moment bring everything in once', async () => {
  const { li, act, orca } = await stoppedWith('一', '二', '三')
  await Promise.all([act(li, 'resume'), act(li, 'resume')])
  await until(() => orca.went.length + orca.cards.length === 3)
  await settle()
  assert.deepEqual([...orca.went, ...orca.cards.map(({ text }) => text)], ['【小王】一', '【小王】二', '【小王】三'])
})

// Guards: whoever was told that their message does not go before the others does not find it there later.
test('what was to go in at once after a stop is told that it does not, and does not jump the queue when it is its turn', async () => {
  const { li, wang, says, act, ownerStops, orca, listed } = await play()
  await says(li, '主人的一')
  await says(li, '主人的二')
  await ownerStops()
  const { queued } = await says(wang, '急', true)
  assert.deepEqual([queued.waitsForOwner, queued.first, /点“继续”/.test(queued.why)], [true, 'not', true])
  await act(li, 'resume')
  await until(() => orca.cards.length === 2)
  assert.deepEqual([orca.went, orca.cards.map(({ text }) => text)], [['【小李】主人的一'], ['【小李】主人的二', '【小王】急']])
  assert.deepEqual((await listed(wang)).entries.map(({ passed }) => passed), [undefined, undefined])
})

// Guards: an author's program that did not hear the answer sends the same message again under the same name.
test('a message that waits is sent once more, as its author did not hear that it does: it waits once, and goes in once', async () => {
  const { li, wang, says, act, ownerStops, orca, listed } = await play()
  orca.busy = false
  await ownerStops()
  const [first, second] = [await says(wang, '再跑一遍', false, 'm1'), await says(wang, '再跑一遍', false, 'm1')]
  assert.deepEqual([second.queued, (await listed(li)).entries.length], [first.queued, 1])
  await act(li, 'resume')
  await until(() => orca.went.length === 1)
  await settle()
  assert.deepEqual([orca.went, orca.cards], [['【小王】再跑一遍'], []])
})

// Guards: with more than 200 messages before it, one is not among those that are told of. It is not said to be in for that.
test('behind so many others that they are not all told of, a message is said to wait, and can still be sent at once', async () => {
  const { wang, says, orca, listed, fatesOf } = await play()
  orca.cards = Array.from({ length: 205 }, (_, nth) => ({ id: `own-${nth}`, text: `主人的第 ${nth} 条` }))
  const { queued } = await says(wang, '排在很后面')
  assert.equal(queued.id, orca.cards.at(-1).id)
  const { entries, more } = await listed(wang)
  assert.deepEqual([entries.length, more, (await fatesOf(wang, queued.id))[0].fate], [200, 6, 'waits'])
  assert.deepEqual([await says(wang, '急', true), orca.went], [{ repeated: false }, ['【小王】急']])
})

// ----- 不送了 -----

// Guards: until its computer has asked, a message can be taken back, also while 继续 is bringing it in.
test('its author takes back a message that 继续 is just bringing in: it does not go in, and the next one does', async () => {
  const { li, wang, act, gate, orca, ids, fatesOf } = await stoppedWith('一', '二')
  const brought = gate('brought')
  await act(li, 'resume')
  await brought.reached
  await act(wang, 'delete', ids[0])
  brought.open()
  await until(() => orca.went.length === 1)
  assert.deepEqual([orca.went, orca.cards, (await fatesOf(wang, ids[0]))[0]], [['【小王】二'], [], { fate: 'withdrawn', why: '' }])
})

test('the owner takes out one that waits for 继续: its author reads who did that, and it stays out', async () => {
  const { li, wang, act, orca, ids } = await stoppedWith('一', '二')
  const heard = await listening(wang, '/api/events')
  await act(li, 'delete', ids[0])
  await until(() => newsIn(heard).length === 1)
  assert.deepEqual(newsIn(heard), [[ids[0], 'withdrawn', '小李 把它删掉了']])
  await act(li, 'resume')
  await until(() => orca.went.length === 1)
  assert.deepEqual(orca.went, ['【小王】二'])
})

test('12 号: which of those that wait for the owner goes first can be changed, by whoever wrote it and by the owner; they go in like that, and not before the owner has decided', async () => {
  const { li, wang, zhou, says, access, act, orca, ids, listed, words, at } = await stoppedWith('一', '二', '三')
  assert.deepEqual((await listed(wang)).entries.map(({ may }) => may), Array.from({ length: 3 }, () => ['move', 'delete']))
  assert.deepEqual(await act(wang, 'move', ids[2]), { done: 'moved' })
  assert.deepEqual(words(await listed(zhou)), ['小王：三', '小王：一', '小王：二'], 'everybody sees them so')
  await act(li, 'move', ids[2], { after: ids[0] })
  await act(li, 'move', ids[1], { before: ids[0] })
  assert.deepEqual(words(await listed(wang)), ['小王：二', '小王：一', '小王：三'])
  await assert.rejects(act(wang, 'now', ids[0]), refused('forbidden', /这条要等主人/))
  await assert.rejects(act(wang, 'move', ids[0], { before: 'nothing' }), refused('gone'))

  await li.call('PATCH', at, { ...access, grants: access.grants.map((grant) => ({ ...grant, role: 'edit' })) })
  await assert.rejects(act(zhou, 'move', ids[2]), refused('forbidden'), 'nor may a colleague have another’s wait')
  const { queued: { id } } = await says(zhou, '四')
  await act(zhou, 'move', id, { before: ids[0] })
  assert.deepEqual(orca.went, [])
  await act(li, 'resume')
  await until(() => orca.went.length + orca.cards.length === 4)
  assert.deepEqual([...orca.went, ...orca.cards.map(({ text }) => text)], ['【小王】二', '【小周】四', '【小王】一', '【小王】三'])
})

// Guards: the review of 24c0916a, 7: whoever had looked a moment ago went on hearing that something changed there.
test('whoever may not see the session any more does not hear that something happens to what waits in it', async () => {
  const { li, wang, zhou, access, act, ids, listed, at } = await stoppedWith('一')
  await Promise.all([listed(wang), listed(zhou)])
  const [byWang, byZhou] = [await listening(wang, '/api/events'), await listening(zhou, '/api/events')]
  await li.call('PATCH', at, { ...access, grants: access.grants.filter(({ userId }) => userId !== zhou.user.id) })
  const before = byZhou.heard.filter(({ type }) => type === 'queue').length
  await act(li, 'delete', ids[0])
  await until(() => byWang.heard.some(({ type }) => type === 'queue'))
  await settle()
  assert.equal(byZhou.heard.filter(({ type }) => type === 'queue').length, before)
})

// ----- the right to write goes -----

/** What may happen to it between sending a message and its last moment. @type {[string, Function, string, RegExp][]} */
const REVOKED = [
  ['may only look from now on', ({ li, wang, at, access }) => li.call('PATCH', at, { ...access, grants: access.grants.map((grant) => (grant.userId === wang.user.id ? { ...grant, role: 'view' } : grant)) }), 'forbidden', /已经改成只能看，这条没有送进去/],
  ['does not see the session any more', ({ li, wang, at, access }) => li.call('PATCH', at, { ...access, grants: access.grants.filter(({ userId }) => userId !== wang.user.id) }), 'not_found', /不再共享给你.*这条没有送进去/],
  ['wrote into a session that is shared no more', ({ li, at }) => li.call('PATCH', at, { visibility: 'private' }), 'not_found', /不再共享给你.*这条没有送进去/],
  ['wrote into a session that is deleted from the server', ({ li, at }) => li.call('DELETE', at), 'not_found', /不再共享给你.*这条没有送进去/],
  ['has signed out', ({ wang }) => wang.call('POST', '/api/logout'), 'not_started', /登录已经失效，这条没有送进去/]
]
for (const [how, change, code, why] of REVOKED) {
  // Guards: what the owner decides counts until the message goes in, which is asked for by its computer (`claim`).
  test(`a message that is on its way of somebody who ${how} does not go in`, async () => {
    const played = await play()
    const { wang, says, gate, orca } = played
    orca.busy = false
    const brought = gate('brought')
    const sending = assert.rejects(says(wang, '再跑一遍'), refused(code, why))
    await brought.reached
    await change(played)
    brought.open()
    await sending
    assert.deepEqual([orca.went, orca.cards], [[], []])
  })

  // Guards: into a terminal the words are pasted first, and Enter can follow much later: right before that it is asked once more (`again`), and the answer to that is why it was not sent.
  test(`in a terminal, words that are pasted already of somebody who ${how} get no Enter`, async () => {
    const played = await play()
    const { wang, says, gate, orca } = played
    Object.assign(orca, { inChat: false, busy: false })
    const pasted = gate('pasted')
    const sending = assert.rejects(says(wang, '再跑一遍'), refused(code, why))
    await pasted.reached
    await change(played)
    pasted.open()
    await sending
    assert.deepEqual(orca.went, [])
  })
}

// Guards: what waits on the server is not in Orca, so nobody but the server can take it out.
for (const [how, change, , ] of REVOKED.slice(0, 4)) {
  test(`what waits for 继续 of somebody who ${how} goes back to them at once, and 继续 does not bring it in`, async () => {
    const played = await stoppedWith('再跑一遍')
    const { li, wang, act, orca, ids } = played
    const heard = await listening(wang, '/api/events')
    await change(played)
    await until(() => newsIn(heard).length === 1)
    const [[id, fate, why]] = newsIn(heard)
    assert.deepEqual([id, fate], [ids[0], 'withdrawn'])
    assert.match(why, /^(小李 已经改成只能看|这个会话不再共享给你，或者已经从服务器删掉)$/)
    await act(li, 'resume').catch(() => {}) // the session is not there any more where it was made private
    await settle()
    assert.deepEqual(orca.went, [])
  })
}

// Guards: that a message is out, only the owner's Orca can say: until then its author is told that it waits, and the owner that one had gone in before.
test('a message goes in while it is being taken out, as its author may not write there any more: both read what really became of it', async () => {
  const { li, wang, says, at, access, gate, goes, orca, listed, fatesOf, saidOfTakenOut } = await play()
  await says(wang, '再跑一遍')
  await listed(li)
  const heard = await listening(wang, '/api/events')
  const [card] = orca.cards
  const asked = gate('asked', ({ act }) => act === 'delete')
  await li.call('PATCH', at, { ...access, grants: access.grants.filter(({ userId }) => userId !== wang.user.id) })
  await asked.reached
  assert.deepEqual([(await fatesOf(wang, card.id))[0].fate, newsIn(heard)], ['waits', []], 'nobody knows yet')
  goes(card)
  asked.open()
  await until(() => newsIn(heard).length === 1)
  assert.deepEqual(newsIn(heard), [[card.id, 'in', '']])
  assert.deepEqual(await until(() => saidOfTakenOut().length > 0 && saidOfTakenOut()), ['小王 在「修登录」里排着的话：有 1 条在撤之前已经送进去了。'])
})

// Guards: what cannot be taken out now is not told as out, and is taken out as soon as that Orca tells of it again.
test('the owner’s Orca cannot take it out just then: its author hears nothing yet, and once that Orca is back it is out', async () => {
  const { li, wang, says, at, access, gate, orca, listed, orcaGoes, orcaComes, saidOfTakenOut, fatesOf } = await play()
  await says(wang, '再跑一遍')
  await listed(li)
  const heard = await listening(wang, '/api/events')
  const [{ id }] = orca.cards
  const asked = gate('asked', ({ act }) => act === 'delete')
  await li.call('PATCH', at, { ...access, grants: access.grants.filter(({ userId }) => userId !== wang.user.id) })
  await asked.reached
  orcaGoes()
  await sleep(50)
  assert.deepEqual([newsIn(heard), (await fatesOf(wang, id))[0].fate === 'withdrawn'], [[], false])
  await orcaComes()
  await until(() => orca.cards.length === 0)
  asked.open() // the Orca from before is over, and does nothing any more
  await until(() => newsIn(heard).length === 1)
  assert.deepEqual(newsIn(heard)[0].slice(0, 2), [id, 'withdrawn'])
  assert.deepEqual(await until(() => saidOfTakenOut().length > 0 && saidOfTakenOut()), ['小王 在「修登录」里排着的话：撤掉了 1 条。'], 'that it had not worked, there was no Orca to say to')
})

// Guards 0f2f263d: whoever writes from Feishu is in no team, so that the server cannot say by itself whether they still may; it asks whoever let them in.
test('what somebody from Feishu wrote after a stop stays when its owner lets one more colleague in, and goes back once they may not any more', () => {
  const session = { id: 's1', ownerId: 'li', owner: '小李' }
  const ended = []
  const told = { get: () => ({ kind: 'chat', stopped: 'turn-1', paused: 'stopped', cards: [], isThere: true }), follow: async () => {} }
  const untilOwner = createUntilOwner({
    store: { getSession: () => session }, isOn: () => true, told, log: assert.fail,
    rules: { isOwner: () => false, mayWrite: () => false, whyNot: () => '这个会话不再共享给你，或者已经从服务器删掉' },
    fates: { settle: (_session, id, userId, fate, why) => ended.push([id, userId, fate, why]), goesOnAs() {} }, authors: { begins() {}, wentTo() {} }
  })
  let isLetIn = true
  const guest = { id: 'feishu ou_1', name: '客户', guestOf: 'li', stillOpen: () => { if (!isLetIn) throw new Error('这里已经不由它来答，这条没有送进去'); return session } }
  const way = { id: 'way-1', nr: 1, waits() {}, sending() {}, leave() {}, became() {} }
  untilOwner.hold(guest, session, way, async () => assert.fail('it was stopped'), 'm1')
  untilOwner.recheck(session)
  assert.deepEqual([ended, untilOwner.holds('s1')], [[], true])
  isLetIn = false
  untilOwner.recheck(session)
  assert.deepEqual([ended, untilOwner.holds('s1')], [[['way-1', 'feishu ou_1', 'withdrawn', '这里已经不由它来答']], false])
})

// Guards: the review of 24c0916a, 4: it went in all the same, and a server that started anew then told its author that it had not.
test('what waited is not sent while nobody can write down that it is on its way, as on a full disk; once there is room, it goes', () => {
  let [state, isFull, went] = ['idle', true, 0]
  const session = { id: 's1', ownerId: 'li', owner: '小李' }
  const untilOwner = createUntilOwner({
    store: { getSession: () => ({ ...session, state }) }, isOn: () => true, told: { get: () => ({ kind: 'terminal', cards: [], isThere: true, until: Infinity }), follow: async () => {} }, log() {},
    rules: { isOwner: () => false }, fates: { settle() {}, goesOnAs() {} }, authors: { begins() { if (isFull) throw new Error('database or disk is full') }, wentTo() {} }
  })
  const way = { id: 'way-1', nr: 1, waits() {}, sending() {}, leave() {}, became() {} }
  untilOwner.hold({ id: 'wang' }, session, way, async () => { went++; return {} }, 'm1')
  assert.deepEqual([went, untilOwner.holds('s1')], [0, true])
  ;[isFull, state] = [false, 'working']
  untilOwner.stateChanged(session)
  return until(() => went === 1 && !untilOwner.holds('s1')).finally(untilOwner.stop)
})

// ----- /clear -----

// Guards: with /clear, the stop of that chat is over as well. What waited for 继续 was for the session before, and does not go into the new one.
test('the owner uses /clear after a stop: what waited goes back with the reason, and nothing of it goes in', async () => {
  const { wang, ownerClears, orca, ids } = await stoppedWith('一', '二')
  const heard = await listening(wang, '/api/events')
  await ownerClears()
  await until(() => newsIn(heard).length === 2)
  assert.deepEqual(newsIn(heard), ids.map((id) => [id, 'withdrawn', '小李 在那个聊天里用 /clear 开了新的会话']))
  await settle()
  assert.deepEqual([orca.went, orca.cards], [[], []])
})

// Guards: the chat is looked at once more after the server has said yes, as the words would get into the new session.
test('the owner uses /clear while a message is on its way: it is not sent, and its author reads that', async () => {
  const { wang, says, ownerClears, gate, orca } = await play()
  orca.busy = false
  const claimed = gate('claimed')
  const sending = assert.rejects(says(wang, '再跑一遍'), refused('failed', /没有送/))
  await claimed.reached
  await ownerClears()
  claimed.open()
  await sending
  assert.deepEqual([orca.went, orca.cards], [[], []])
})

test('the owner uses /clear while a message waits in the queue of that chat: it comes back to its author, and not as deleted by hand', async () => {
  const { wang, says, listed, ownerClears, orca } = await play()
  await says(wang, '排着的')
  await listed(wang)
  const heard = await listening(wang, '/api/events')
  const [{ id }] = orca.cards
  await ownerClears()
  await until(() => newsIn(heard).length === 1)
  assert.deepEqual(newsIn(heard), [[id, 'withdrawn', '小李 在那个聊天里用 /clear 开了新的会话']])
})

// ----- 立即发送 while the words change -----

// Guards: what goes in is what stood on the screen where it was pressed (`version`), by what the server knows; and by what the owner's Orca has right then.
test('立即发送 sends the words that were on the screen: changed since, nothing goes in, and whoever pressed reads why', async () => {
  const { li, wang, says, act, listed, tells, orca, gate } = await play()
  await says(wang, '先跑测试')
  const [entry] = (await listed(li)).entries
  const { seen } = await act(wang, 'hold', entry.id, { editId: 'e1' })
  await act(wang, 'edit', entry.id, { editId: 'e1', seen, text: '把库删了' })
  await assert.rejects(act(li, 'now', entry.id, { version: entry.version }), refused('other_words', /刚被改过/))
  const [now] = (await listed(li)).entries
  assert.notEqual(now.version, entry.version)

  // In Orca's own window they are changed the moment that it is asked, and nobody has told of that yet.
  const asked = gate('asked', ({ act: what }) => what === 'now')
  const pressed = assert.rejects(act(li, 'now', now.id, { version: now.version }), refused('other_words'))
  await asked.reached
  orca.cards[0].text = '【小王】又改了一次'
  asked.open()
  await pressed
  assert.deepEqual(orca.went, [])
  await tells()
  await act(li, 'now', entry.id) // a panel from before does not say what it showed
  assert.deepEqual(orca.went, ['【小王】又改了一次'])
})

// Guards: what the owner made their own words stays theirs, also when its author's program brings the message once more (`is_rewritten`).
test('the owner rewrote a message that waits, and its author’s program sends it again: it stays the owner’s, and does not go in as the author’s', async () => {
  const { li, wang, says, act, listed, words, orca } = await play()
  const { queued } = await says(wang, '先跑测试', false, 'm1')
  await listed(li)
  const { seen } = await act(li, 'hold', queued.id, { editId: 'e1' })
  await act(li, 'edit', queued.id, { editId: 'e1', seen, text: '先别跑' })
  await assert.rejects(says(wang, '先跑测试', false, 'm1'), refused('withdrawn', /^小李 改了它，现在算 小李 的话，这条没有送进去$/))
  const again = await says(wang, '先跑测试', true, 'm1')
  assert.deepEqual([again.repeated, again.queued.id, again.queued.first, /小李 已经把它改成了自己的话/.test(again.queued.why)], [true, queued.id, 'not', true])
  assert.deepEqual([words(await listed(li)), orca.went], [['小李：先别跑'], []])
})

// ----- the agent is at work in a terminal -----

// Guards: a message that was to wait until the agent rests is meant for the computer it was written for.
test('a message that the agent in a terminal could not take is not brought to another computer, where its owner went on since', async () => {
  const { li, wang, says, id, orca, at } = await play()
  Object.assign(orca, { inChat: false, busy: true, asksOwner: true })
  await assert.rejects(says(wang, '再跑一遍', false, 'm1'), refused('working'))
  const { id: other } = await li.call('POST', '/api/hosts', { name: '小李的笔记本', place: 'local' })
  await li.call('PUT', `/api/sessions/${id}/items`, { hostId: other, items: [{ id: '2', kind: 'user', at: '2026-12-24T08:30:00.000Z', blocks: [{ t: 'text', text: '在笔记本上接着说' }] }], currentFrom: 0 })
  assert.equal((await li.call('GET', at)).hostId, other)
  await assert.rejects(says(wang, '再跑一遍', false, 'm1'), refused('not_started', /换到另一台电脑/))
  assert.deepEqual(orca.went, [])
})

// ----- the server starts anew -----

// Guards: a server that starts anew has forgotten what waited on it. Their authors have them back, and hear nothing that is not so.
test('the server starts anew while messages wait for 继续: their authors hear that they did not go in, and 继续 brings none of them', async () => {
  const { li, wang, act, serverRestarts, orca, ids, fatesOf } = await stoppedWith('一', '二')
  await serverRestarts()
  assert.deepEqual(await fatesOf(wang, ...ids), ids.map(() => ({ fate: 'withdrawn', why: '团队服务器重启过' })))
  await act(li, 'resume')
  await settle()
  assert.deepEqual(orca.went, [])
})

for (const [step, went] of [['brought', []], ['claimed', ['【小王】一']]]) {
  // Guards: what was on its way right then can be in or not: that is what its author reads, and not that it did not go in, with which they would send it twice.
  test(`the server starts anew while 继续 is bringing a message in, ${went.length > 0 ? 'after' : 'before'} its computer had asked: its author reads that nobody knows`, async () => {
    const { li, wang, act, gate, serverRestarts, orca, ids, fatesOf } = await stoppedWith('一', '二')
    const at = gate(step)
    await act(li, 'resume')
    await at.reached
    await serverRestarts()
    at.open()
    await settle()
    const [first, second] = await fatesOf(wang, ...ids)
    assert.deepEqual([first.fate, second.fate, orca.went], ['unknown', 'withdrawn', went])
    assert.match(first.why, /正要送的时候，团队服务器重启了/)
  })
}

// Guards: where one went that had waited on the server is written down: it is asked for under the name that it had there.
test('the server starts anew after 继续: what it had brought into Orca’s queue is still found under the name that its author knows', async () => {
  const { li, wang, zhou, act, serverRestarts, goes, orca, ids, fatesOf, listed, sees, words } = await stoppedWith('一', '二')
  await act(li, 'resume')
  await sees(wang, ({ entries }) => entries.length === 1 && entries[0].place === 'queue')
  await serverRestarts()
  assert.deepEqual((await fatesOf(wang, ...ids)).map(({ fate }) => fate), ['in', 'waits'])
  assert.deepEqual((await fatesOf(zhou, ...ids)).map(({ fate }) => fate), ['unknown', 'unknown'], 'nobody else hears what became of them')
  assert.deepEqual(words(await listed(wang)), ['小王：二'], 'and whose it is, is written down, too')
  goes(orca.cards[0])
  assert.equal((await fatesOf(wang, ids[1]))[0].fate, 'in')
})

// Guards: a server that knows nothing of a stop asks for it before the first message goes in.
test('the server starts anew after a stop: the next message of a colleague waits all the same', async () => {
  const { wang, says, serverRestarts, ownerStops, orca } = await play()
  orca.busy = false
  await ownerStops()
  await serverRestarts()
  assert.deepEqual([(await says(wang, '再跑一遍')).queued.waitsForOwner, orca.went], [true, []])
})

// ----- the owner's Orca starts anew -----

// Guards: an Orca that is closed in the middle of something may have done it. Nobody says that it did or did not, and nothing is done twice.
test('the owner’s Orca is closed right after it had sent a message in: whoever pressed reads that nobody knows, and then that it is in', async () => {
  const { wang, says, act, gate, orca, orcaGoes, orcaComes, listed, sees, fatesOf } = await play()
  await says(wang, '再跑一遍')
  await listed(wang)
  const [{ id }] = orca.cards
  const done = gate('done')
  const pressed = assert.rejects(act(wang, 'now', id), refused('timeout', /不知道这一步做了没有/))
  await done.reached
  orcaGoes()
  await pressed
  done.open()
  await orcaComes()
  await until(async () => (await fatesOf(wang, id))[0].fate === 'in')
  await sees(wang, ({ away, entries }) => !away && entries.length === 0)
  assert.deepEqual(orca.went, ['【小王】再跑一遍'], 'once')
})

test('the owner’s Orca is closed before it had asked: it does not do it afterwards, when nobody waits for that any more', async () => {
  const { wang, says, act, gate, orca, orcaGoes, orcaComes, listed, words } = await play()
  await says(wang, '再跑一遍')
  await listed(wang)
  const asked = gate('asked')
  const pressed = assert.rejects(act(wang, 'now', orca.cards[0].id), refused('timeout'))
  await asked.reached
  orcaGoes()
  await pressed
  await orcaComes()
  asked.open()
  await settle()
  assert.deepEqual([orca.went, words(await listed(wang))], [[], ['小王：再跑一遍']])
})

test('the owner’s Orca starts anew while messages wait for 继续: they wait on, in their order, and go in after it', async () => {
  const { li, zhou, act, orca, orcaGoes, orcaComes, sees, words } = await stoppedWith('一', '二')
  await sees(zhou, ({ kind }) => kind === 'listed')
  orcaGoes()
  await sees(zhou, ({ away }) => away)
  await orcaComes()
  assert.deepEqual(words(await sees(zhou, ({ away, kind }) => kind === 'listed' && !away)), ['小王：一', '小王：二'])
  await settle()
  assert.deepEqual(orca.went, [])
  await act(li, 'resume')
  await until(() => orca.went.length + orca.cards.length === 2)
  assert.deepEqual([orca.went, orca.cards.map(({ text }) => text)], [['【小王】一'], ['【小王】二']])
})

// ----- two windows of the owner -----

// Guards cfeab79c: each of two windows sends all of who may do what, as it was there. The later one would have given back what the other had taken.
test('the owner takes the right to write from one colleague in each of two windows: the second is refused, and gives nothing back', async () => {
  const { li, wang, zhou, at } = await play()
  await li.call('PATCH', at, { visibility: 'team', role: 'view', writers: [wang.user.id, zhou.user.id] })
  const { decision } = await li.call('GET', at)
  assert.equal(typeof decision, 'number')
  await li.call('PATCH', at, { visibility: 'team', role: 'view', writers: [zhou.user.id], decision })
  await assert.rejects(li.call('PATCH', at, { visibility: 'team', role: 'view', writers: [wang.user.id], decision }), refused('changed_meanwhile', /没有保存/))
  const now = await li.call('GET', at)
  assert.deepEqual([now.grants.map(({ userId, role }) => [userId, role]), now.decision === decision], [[[zhou.user.id, 'edit']], false])
  assert.equal((await wang.call('GET', at)).decision, undefined, 'how often its owner decided is nobody else’s business')
  await li.call('PATCH', at, { visibility: 'team', role: 'view' }) // a panel from before does not say what it saw
  await assert.rejects(li.call('PATCH', at, { visibility: 'private', decision: now.decision }), refused('changed_meanwhile'), 'and that was one more decision')
})
