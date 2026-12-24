/** What waits in a session, as each of those who see it gets to know it, and what each may do with it. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { afterEach, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { refused, teamServer, until } from './team-server.mjs'

const team = teamServer({ times: { wentFirst: 300 }, log: console.error })
const run = promisify(execFile)
/** What ends the listening of the computer and the Orca of a test: what goes on listening keeps the whole run from ending. */
const ends = []
afterEach(() => {
  for (const end of ends.splice(0)) end()
})
const { join, listening } = team
const item = (id, text) => ({ id, kind: 'user', at: '2026-12-24T08:00:00.000Z', blocks: [{ t: 'text', text }] })

/**
 * 小李 with a session that 小王 may write into and 小周 may only look at; their computer, which puts messages into the
 * session's chat; and their Orca with the queue of that chat, which does with it what Orca does.
 */
async function play({ oldProgram = false, oldPlugin = false } = {}) {
  const li = await join('小李', 'setup')
  const [wang, zhou] = [await join('小王', (await li.call('POST', '/api/invites')).code), await join('小周', (await li.call('POST', '/api/invites')).code)]
  const { id: hostId } = await li.call('POST', '/api/hosts', { name: '小李的电脑', place: 'local' })
  const access = { visibility: 'people', role: 'view', grants: [{ userId: wang.user.id, role: 'edit' }, { userId: zhou.user.id, role: 'view' }] }
  const { id } = await li.call('POST', '/api/sessions', { hostId, sourceId: 'claude-1', title: '修登录', project: 'web', branch: 'main', commit: 'abc', remote: '', version: '1', shared: true, access })
  await li.call('PUT', `/api/sessions/${id}/items`, { hostId, items: [item('1', '一')], currentFrom: 0 })

  const orca = { cards: [], fates: {}, paused: null, asked: [], busy: true, waiting: false, takesNothing: false, inChat: true, delay: 0, went: [], last: 0 }
  const nameIn = (text) => /^【([^】]+)】/.exec(text)?.[1] ?? null
  const told = () => ({
    paused: orca.paused, gone: [],
    cards: orca.cards.map(({ id: card, text, ...more }) => ({ id: card, by: nameIn(text), from: 'person', text: text?.replace(/^【[^】]+】/, '') ?? null, at: 1, ...more }))
  })
  const goes = (card) => {
    orca.cards = orca.cards.filter((one) => one !== card)
    orca.fates[card.id] = 'in'
    orca.went.push(card.text)
  }
  const does = {
    now({ id: card }) {
      const one = orca.cards.find((other) => other.id === card)
      if (orca.waiting) return { refused: 'waiting' }
      if (!one) return { refused: orca.fates[card] === 'in' ? 'gone' : 'removed' }
      if (orca.takesNothing) orca.cards = [one, ...orca.cards.filter((other) => other !== one)]
      else goes(one)
      return { done: orca.takesNothing ? 'next' : 'in' }
    },
    move({ id: card, before, after, first }) {
      const one = orca.cards.find((other) => other.id === card)
      if (!one) return { refused: 'gone' }
      const rest = orca.cards.filter((other) => other !== one)
      const at = first ? 0 : rest.findIndex((other) => other.id === (before ?? after)) + (after ? 1 : 0)
      if (at === -1) return { refused: 'stale' }
      orca.cards = rest.toSpliced(at, 0, one)
      return { done: 'moved' }
    },
    delete({ id: card }) {
      if (!orca.cards.some((other) => other.id === card)) return { refused: orca.fates[card] === 'in' ? 'gone' : 'removed' }
      orca.cards = orca.cards.filter((other) => other.id !== card)
      orca.fates[card] = 'withdrawn'
      return { done: 'deleted' }
    },
    hold({ id: card }) {
      const one = orca.cards.find((other) => other.id === card)
      return one ? { done: 'held', seen: one.text, text: one.text.replace(/^【[^】]+】/, '') } : { refused: 'gone' }
    },
    renew: () => ({ done: 'held' }), release: () => ({ done: 'released' }),
    edit({ id: card, seen, text, keepsName }) {
      const one = orca.cards.find((other) => other.id === card)
      if (!one) return { refused: 'gone' }
      if (one.text !== seen) return { refused: 'changed' }
      one.text = keepsName && nameIn(one.text) ? `【${nameIn(one.text)}】${text}` : text
      return { done: 'edited' }
    },
    resume() {
      orca.paused = null
      return { done: 'resumed' }
    }
  }
  const plugin = async ({ method, params }) => {
    if (method === 'ping') return { value: null }
    orca.asked.push([method, params.act].filter(Boolean).join(' '))
    if (oldPlugin) return { error: { code: 'failed', message: `这个版本不认识 ${method}，请更新插件` } }
    await sleep(orca.delay)
    if (method === 'queue.follow') return { value: orca.inChat ? { kind: 'chat', queue: told() } : { kind: 'terminal' } }
    if (params.act === 'fates') return { value: { fates: Object.fromEntries(params.ids.map((one) => [one, orca.cards.some((card) => card.id === one) ? 'waits' : orca.fates[one] ?? 'missing'])) } }
    return { value: { ...does[params.act](params), queue: told() } }
  }
  const computer = async ({ method, params, callId }) => {
    if (method !== 'say') return { value: null }
    if (orca.waiting) return { error: { code: 'busy', message: '这个会话正在等它的主人确认一步操作，确认之后才能送消息' } }
    await sleep(orca.sending ?? 0)
    try {
      await li.call('POST', `/api/calls/${callId}/claim`, {})
    } catch (error) {
      return { error: { code: error.code, message: error.message } }
    }
    const text = `【${params.from}】${params.text}`
    if (!orca.busy) {
      orca.went.push(text)
      return { value: null }
    }
    const card = { id: `${1_798_000_000_000 + ++orca.last}-a`, text }
    orca.cards.push(card)
    return { value: orca.inChat && !oldProgram ? { queued: card.id } : null }
  }
  const answering = (answer) => async ({ type, data }) => {
    if (type === 'call') void li.call('POST', `/api/calls/${data.callId}`, await answer(data)).catch(() => {})
  }
  const connect = async (where, answer) => {
    const over = new AbortController()
    ends.push(() => over.abort())
    await new Promise((resolve) => void li.listen(where, (event) => (event.type === 'connected' ? resolve() : void answering(answer)(event)), over.signal))
    return () => over.abort()
  }
  await connect(`/api/hosts/${hostId}/events?claims=1`, computer)
  const orcaGoes = await connect('/api/events', plugin)

  const at = `/api/sessions/${id}`
  const queue = (person) => person.call('GET', `${at}/queue`)
  /** What this person sees once it is so. */
  const sees = (person, check) => until(async () => {
    const list = await queue(person)
    return check(list) && list
  })
  const words = ({ entries = [] }) => entries.map(({ by, text }) => `${by?.name ?? '?'}：${text}`)
  return {
    li, wang, zhou, id, hostId, at, orca, queue, sees, words, access, orcaGoes, orcaComes: () => connect('/api/events', plugin), goes,
    says: (person, text, now) => person.call('POST', `${at}/messages`, { text, ...(now && { now }) }),
    act: (person, act, card, more = {}) => person.call('POST', `${at}/queue/acts`, { act, id: card, ...more }),
    /** The Orca tells by itself that something changed. */
    tells: (gone = []) => li.call('PUT', `${at}/queue`, { ...told(), gone }),
    listed: (person) => sees(person, ({ kind }) => kind === 'listed')
  }
}

for (const count of [0, 1, 5]) {
  test(`${count} messages wait: everybody who sees the session sees the same ones in the same order, and who wrote them`, async () => {
    const { li, wang, zhou, says, listed, words, orca } = await play()
    for (let n = 1; n <= count; n++) {
      const person = n % 2 ? wang : li
      const { queued } = await says(person, `第 ${n} 条`)
      assert.equal(queued.id, orca.cards.at(-1).id, 'its author learns that it waits')
    }
    const wanted = Array.from({ length: count }, (_, at) => `${at % 2 ? '小李' : '小王'}：第 ${at + 1} 条`)
    for (const person of [li, wang, zhou]) {
      const list = await listed(person)
      assert.deepEqual([words(list), list.paused], [wanted, null])
    }
  })
}

test('while the agent rests a message goes in at once, and nobody is told that it waits', async () => {
  const { wang, says, orca, listed } = await play()
  orca.busy = false
  assert.deepEqual(await says(wang, '在吗'), { repeated: false })
  assert.deepEqual([orca.went, (await listed(wang)).entries], [['【小王】在吗'], []])
})

test('the owner may do all with all, whoever may write only with their own, and whoever may only look nothing', async () => {
  const { li, wang, zhou, says, listed, act, orca } = await play()
  await says(wang, '小王的')
  orca.cards.push({ id: 'typed-in-orca', text: '主人在 Orca 里打的' }, { id: 'mail', text: '别的智能体发来的', from: 'agent' })
  await says(li, '主人从面板发的')
  const may = async (person) => (await listed(person)).entries.map((entry) => entry.may.join(' '))
  await listed(li)
  const all = 'now move edit delete'
  assert.deepEqual(await may(li), [all, all, 'now move delete', all])
  assert.deepEqual(await may(wang), [all, '', '', ''])
  assert.deepEqual(await may(zhou), ['', '', '', ''])
  assert.deepEqual((await listed(zhou)).entries.map(({ by, from }) => by?.name ?? from), ['小王', '小李', 'agent', '小李'])
  const [own] = orca.cards
  for (const what of ['now', 'move', 'hold', 'delete']) {
    await assert.rejects(act(wang, what, 'typed-in-orca', { editId: 'e' }), refused('forbidden', /只能动你自己写的/), what)
    await assert.rejects(act(zhou, what, own.id, { editId: 'e' }), refused('forbidden'), what)
  }
  await assert.rejects(act(wang, 'resume'), refused('forbidden', /只有会话的主人/))
  assert.equal(orca.cards.length, 4, 'and nothing of it was done')
})

test('a message that is sent now goes before all others; everybody reads who did that, and it is written down without its words', async () => {
  const { li, wang, zhou, says, listed, act, orca, queue, sees } = await play()
  await says(li, '主人的')
  await says(wang, '先看这个')
  const heard = await listening(zhou, '/api/events')
  await listed(zhou)
  const { done } = await act(wang, 'now', orca.cards[1].id)
  assert.deepEqual([done, orca.went, orca.cards.length], ['in', ['【小王】先看这个'], 1])
  const list = await queue(zhou)
  assert.deepEqual(list.wentFirst.map(({ by, of }) => [by, of]), [['小王', null]])
  assert.ok(heard.heard.some(({ type }) => type === 'queue'), 'whoever has it on screen hears that it changed')
  await sees(zhou, ({ wentFirst }) => wentFirst.length === 0)
  await act(li, 'now', orca.cards[0].id)
  assert.deepEqual((await queue(zhou)).wentFirst, [], 'nobody else waited: nobody was passed')
  const [last, before] = (await li.call('GET', '/api/deeds')).filter(({ kind }) => kind === 'queue')
  assert.deepEqual([last.name, before.name, before.title], ['小李', '小王', '修登录'])
  assert.match(before.text, /插队/)
  assert.ok(![last, before].some(({ text }) => /先看这个|主人的$/.test(text)), 'never what it says')
})

test('from the box, a message can go before the others at once', async () => {
  const { li, wang, says, orca } = await play()
  await says(li, '排着的')
  assert.deepEqual(await says(wang, '急', true), { repeated: false }, 'it is in, and waits nowhere')
  assert.deepEqual([orca.went, orca.cards.map(({ text }) => text)], [['【小王】急'], ['【小李】排着的']])
  orca.takesNothing = true
  const { queued } = await says(wang, '更急', true)
  assert.deepEqual([queued.first, orca.cards[0].text], ['next', '【小王】更急'], 'it is not in, and stands first')
})

test('an agent that takes nothing right now is not stopped: the message stands first, and the list says who did that', async () => {
  const { li, wang, zhou, says, act, listed, orca } = await play()
  await says(li, '一')
  await says(wang, '二')
  await listed(wang)
  orca.takesNothing = true
  assert.equal((await act(wang, 'now', orca.cards[1].id)).done, 'next')
  const [first] = (await listed(zhou)).entries
  assert.deepEqual([first.text, first.passed], ['二', { by: '小王', how: 'now' }])
})

test('while the agent waits for its owner nothing goes in, with 立即发送 neither, and not from the owner; the order can be changed all the same', async () => {
  const { li, wang, says, act, listed, orca, at, hostId } = await play()
  await says(wang, '一')
  await says(wang, '二')
  await listed(wang)
  orca.waiting = true
  const [one, two] = orca.cards
  for (const person of [wang, li]) await assert.rejects(act(person, 'now', two.id), refused('waiting', /批准或者回答/), 'Orca says so')
  await li.call('PUT', `${at}/state`, { hostId, state: 'waiting' })
  await assert.rejects(act(li, 'now', two.id), refused('waiting'), 'and the server does not even ask it')
  for (const now of [false, true]) await assert.rejects(says(wang, '三', now), refused('busy'))
  await act(wang, 'move', two.id)
  await act(wang, 'delete', one.id)
  assert.deepEqual([orca.cards.map(({ text }) => text), orca.went], [['【小王】二'], []])
})

test('a message is moved to the front, beside another one, and back; only going ahead of others is said', async () => {
  const { li, wang, zhou, says, act, listed, words, orca } = await play()
  for (const text of ['一', '二', '三']) await says(wang, text)
  await listed(zhou)
  const [one, two, three] = orca.cards.map(({ id }) => id)
  const order = async () => words(await listed(zhou)).map((text) => text.slice(3)).join('')
  await act(wang, 'move', three)
  assert.equal(await order(), '三一二')
  await act(wang, 'move', three, { after: two })
  assert.equal(await order(), '一二三')
  await act(li, 'move', two, { before: one })
  const { entries } = await listed(zhou)
  assert.deepEqual(entries.map(({ passed }) => passed?.by), ['小李', undefined, '小王'], 'as long as it waits, it says who had it pass')
  await assert.rejects(act(wang, 'move', one, { before: 'not-there' }), refused('stale', /队列在此移动前发生了变化/))
})

test('two people move at the same moment: both are done, one after the other, and all see the same order', async () => {
  const { li, wang, zhou, says, act, listed, words, orca } = await play()
  for (const text of ['一', '二', '三', '四']) await says(wang, text)
  await listed(zhou)
  orca.delay = 30
  const [, , three, four] = orca.cards.map(({ id }) => id)
  await Promise.all([act(wang, 'move', three), act(li, 'move', four)])
  orca.delay = 0
  const all = await Promise.all([li, wang, zhou].map(async (person) => words(await listed(person)).join()))
  assert.equal(new Set(all).size, 1)
  assert.deepEqual(new Set(orca.cards.map(({ id }) => id)).size, 4, 'each is there once')
})

test('changing a message: meanwhile others read who does that; its author’s stays theirs, and what the owner changes is the owner’s', async () => {
  const { li, wang, zhou, says, act, listed, words, orca } = await play()
  await says(wang, '跑测试')
  await listed(wang)
  const [{ id }] = orca.cards
  const heard = await listening(wang, '/api/events')
  const held = await act(wang, 'hold', id, { editId: 'e1' })
  assert.equal(held.text, '跑测试')
  assert.deepEqual([(await listed(zhou)).entries[0].editedBy, (await listed(wang)).entries[0].editedBy], ['小王', undefined])
  await act(wang, 'edit', id, { editId: 'e1', seen: held.seen, text: '跑测试\n先跑登录的' })
  assert.deepEqual([orca.cards[0].text, (await listed(zhou)).entries[0].editedBy], ['【小王】跑测试\n先跑登录的', undefined])
  await assert.rejects(act(wang, 'edit', id, { editId: 'e1', seen: held.seen, text: '晚了一步' }), refused('changed', /已更改/))
  const again = await act(li, 'hold', id, { editId: 'e2' })
  await act(li, 'edit', id, { editId: 'e2', seen: again.seen, text: '先别跑' })
  assert.deepEqual([orca.cards[0].text, words(await listed(zhou))], ['先别跑', ['小李：先别跑']])
  const news = await until(() => heard.heard.find(({ type }) => type === 'waited'))
  assert.deepEqual([news.data.id, news.data.fate, /小李 改了它/.test(news.data.why)], [id, 'withdrawn', true])
  await assert.rejects(act(li, 'edit', id, { editId: 'e2', seen: '先别跑', text: ' \n ' }), refused('bad_input'))
})

test('a message goes in while somebody does something with it: they read that it was sent, and it is not done', async () => {
  const { li, wang, says, act, listed, goes, orca } = await play()
  await says(wang, '一')
  await listed(wang)
  const [card] = orca.cards
  goes(card)
  for (const [what, more] of [['now'], ['move'], ['delete'], ['hold', { editId: 'e' }], ['edit', { editId: 'e', seen: card.text, text: '改' }]]) {
    await assert.rejects(act(what === 'delete' ? li : wang, what, card.id, more), (error) => ['gone', 'removed'].includes(error.code), what)
  }
  assert.deepEqual(orca.went, ['【小王】一'], 'once')
})

test('the owner takes a message out: its author reads that, once', async () => {
  const { li, wang, says, act, listed, orca, at } = await play()
  await says(wang, '一')
  await says(wang, '二')
  await listed(li)
  const heard = await listening(wang, '/api/events')
  const [one, two] = orca.cards.map(({ id }) => id)
  await act(li, 'delete', one)
  await act(wang, 'delete', two)
  await until(() => heard.heard.filter(({ type }) => type === 'waited').length === 2)
  const fates = heard.heard.filter(({ type }) => type === 'waited').map(({ data }) => [data.id, data.fate, data.why])
  assert.deepEqual(fates, [[one, 'withdrawn', '小李 把它删掉了'], [two, 'withdrawn', '']], 'who takes out their own knows that')
  assert.deepEqual((await wang.call('POST', `${at}/queue/fates`, { ids: [one, two] })).fates[one], { fate: 'withdrawn', why: '小李 把它删掉了' }, 'also when they ask later')
})

test('the owner takes a message out in Orca’s own window: its author reads that, too', async () => {
  const { wang, says, listed, tells, orca } = await play()
  await says(wang, '一')
  await listed(wang)
  const heard = await listening(wang, '/api/events')
  const [{ id }] = orca.cards.splice(0)
  await tells([{ id, fate: 'withdrawn' }])
  assert.equal((await until(() => heard.heard.find(({ type }) => type === 'waited'))).data.why, '小李 在 Orca 里把它删掉了')
})

for (const [how, change, why] of [
  ['may only look from now on', ({ li, at, access, wang }) => li.call('PATCH', at, { ...access, grants: access.grants.map((grant) => (grant.userId === wang.user.id ? { ...grant, role: 'view' } : grant)) }), '小李 已经改成只能看'],
  ['does not see the session any more', ({ li, at, access }) => li.call('PATCH', at, { ...access, grants: [] }), '这个会话不再共享给你，或者已经从服务器删掉'],
  ['has left the team', ({ li, wang, zhou }) => li.call('POST', `/api/users/${wang.user.id}/remove`, { successorId: zhou.user.id }), null],
  ['wrote into a session that is shared no more', ({ li, at }) => li.call('PATCH', at, { visibility: 'private' }), '这个会话不再共享给你，或者已经从服务器删掉']
]) {
  test(`what waits of somebody who ${how} does not go in; the others stay`, async () => {
    const played = await play()
    const { li, wang, says, listed, orca, at, sees } = played
    await says(wang, '小王的')
    await says(li, '主人的')
    await listed(li)
    const heard = await listening(wang, '/api/events')
    const [{ id }] = orca.cards
    await change(played)
    await until(() => orca.cards.length === 1)
    assert.deepEqual([orca.cards[0].text, orca.went], ['【小李】主人的', []])
    if (how !== 'wrote into a session that is shared no more') await sees(li, ({ entries }) => entries?.length === 1) // and it is not in the list any more
    if (!why) return
    const { data } = await until(() => heard.heard.find(({ type }) => type === 'waited'))
    assert.deepEqual([data.id, data.fate, data.why], [id, 'withdrawn', why])
    assert.deepEqual((await wang.call('POST', `${at}/queue/fates`, { ids: [id] })).fates[id], { fate: 'withdrawn', why }, 'whoever was away asks, and hears it')
  })
}

test('the right to write goes while the owner’s Orca is away: what waits is taken out as soon as it is back', async () => {
  const { li, wang, says, listed, orca, at, access, orcaGoes, orcaComes, sees } = await play()
  await says(wang, '一')
  await listed(wang)
  orcaGoes()
  const away = await sees(wang, (list) => list.away)
  assert.deepEqual([away.entries.map(({ text, may }) => [text, may])], [[['一', []]]], 'it is still to be seen, and nothing can be done with it')
  await li.call('PATCH', at, { ...access, grants: [] })
  assert.equal(orca.cards.length, 1)
  await orcaComes()
  await until(() => orca.cards.length === 0)
})

test('on its way, a message is seen by all, with what it waits for, and can be taken back until it goes in', async () => {
  const { li, wang, zhou, says, listed, act, words, orca, sees } = await play()
  await listed(zhou)
  orca.sending = 400
  const sending = says(wang, '我想想')
  const [entry] = (await sees(zhou, ({ entries }) => entries?.length === 1)).entries
  assert.deepEqual([entry.place, entry.by.name, entry.text, entry.may], ['way', '小王', '我想想', []])
  assert.deepEqual((await listed(li)).entries[0].may, ['delete'])
  await assert.rejects(act(wang, 'now', entry.id), refused('forbidden', /还在路上/))
  await act(wang, 'delete', entry.id)
  await assert.rejects(sending, refused('taken_back', /你把它删掉了/))
  assert.deepEqual([orca.cards, orca.went, words(await listed(zhou))], [[], [], []])
})

test('the owner takes a message back that is on its way: its author reads that, and it does not go in', async () => {
  const { li, wang, says, listed, act, orca, sees } = await play()
  await listed(li)
  orca.sending = 300
  const sending = says(wang, '我想想')
  const [entry] = (await sees(li, ({ entries }) => entries?.length === 1)).entries
  await act(li, 'delete', entry.id)
  await assert.rejects(sending, refused('not_started', /小李 把它删掉了，这条没有送进去/))
  assert.deepEqual([orca.cards, orca.went], [[], []])
})

test('a message that its computer put into the queue while the owner’s Orca cannot be asked: its author learns that it waits, and later what became of it', async () => {
  const { wang, says, orca, orcaGoes, orcaComes, at } = await play()
  orcaGoes()
  await sleep(50)
  const { queued } = await says(wang, '一', true)
  assert.deepEqual([queued.id, queued.first], [orca.cards[0].id, 'not'])
  await orcaComes()
  const { fates } = await wang.call('POST', `${at}/queue/fates`, { ids: [queued.id] })
  assert.equal(fates[queued.id].fate, 'waits')
})

test('no message is seen twice while it gets from the way into the queue', async () => {
  const { wang, zhou, says, listed, words, orca, tells, queue } = await play()
  await listed(zhou)
  orca.delay = 60
  const seen = []
  let over = false
  const looking = (async () => { while (!over) seen.push(words(await queue(zhou)).length) })()
  await says(wang, '一样的话')
  await says(wang, '一样的话')
  await tells()
  over = true
  await looking
  assert.ok(Math.max(...seen) <= 2, `${seen}`)
  assert.deepEqual(words(await listed(zhou)), ['小王：一样的话', '小王：一样的话'], 'the same words twice are two messages')
})

test('the server starts anew: nothing is lost, and nothing is in twice', async () => {
  const played = await play()
  const { wang, says, listed, orca, words, at } = played
  await says(wang, '一')
  await listed(wang)
  const [{ id }] = orca.cards
  await team.end()
  await team.start()
  played.li.server = team.address
  await played.orcaComes()
  assert.deepEqual(words(await listed(wang)), ['小王：一'])
  assert.deepEqual((await wang.call('POST', `${at}/queue/fates`, { ids: [id, 'never-was'] })).fates, { [id]: { fate: 'waits', why: '' }, 'never-was': { fate: 'unknown', why: '' } })
  assert.equal(orca.went.length, 0)
})

test('a paused queue says why, and only its owner has it go on', async () => {
  const { li, wang, says, listed, act, orca, tells } = await play()
  await says(wang, '一')
  await listed(li)
  orca.paused = 'stopped'
  await tells()
  assert.deepEqual([(await listed(li)).paused, (await listed(li)).mayResume, (await listed(wang)).mayResume], ['stopped', true, false])
  await act(li, 'resume')
  assert.equal((await listed(wang)).paused, null)
})

test('passwords are left out of what waits, also when the owner’s program did not know them; such a message is not changed from here', async () => {
  const { li, zhou, listed, act, orca, says, tells } = await play()
  await says(li, '密码是 Abc12345xyz，用它登录')
  orca.cards.push({ id: 'hidden', text: null })
  await listed(zhou)
  await tells()
  const { entries } = await listed(zhou)
  assert.deepEqual([entries[1].text, entries[1].by.name], [null, '小李'], 'words that nobody could clean are not told, only whose they are')
  assert.ok(!JSON.stringify(entries).includes('Abc12345xyz'), JSON.stringify(entries))
  assert.equal(entries[0].cleaned, true)
  assert.ok(!(await listed(li)).entries[0].may.includes('edit'))
  await assert.rejects(act(li, 'hold', orca.cards[0].id, { editId: 'e' }), refused('cleaned', /去掉的密码/))
})

test('long and odd words stay as they were written', async () => {
  const { wang, zhou, says, listed, orca, tells } = await play()
  const odd = ['两行\n\n第三行', '“引号” "quotes" \'单\' `code` <b>&amp;</b>', '🚀👩‍💻🏴‍☠️ emoji', '【重要】明天发版', '字'.repeat(4_000), 'C:\\work\\web && del *', '  前后有空格  ']
  for (const text of odd) await says(wang, text)
  assert.deepEqual((await listed(zhou)).entries.map(({ text }) => text), odd.map((text) => text.trim()))
  orca.cards = [{ id: 'own', text: '【重要】主人自己打的，不是谁的名字' }]
  await tells()
  const { entries: [own] } = await listed(zhou)
  assert.deepEqual([own.by.name, own.text], ['小李', '【重要】主人自己打的，不是谁的名字'])
})

test('in a terminal nothing is told of what waits, and the list says that it is one', async () => {
  const { wang, says, sees, orca } = await play()
  orca.inChat = false
  const list = await sees(wang, ({ kind }) => kind === 'terminal')
  assert.deepEqual(list.entries, [])
  assert.deepEqual(await says(wang, '在吗', true), { repeated: false }, 'writing goes on as it did')
})

test('an owner whose plugin does not know of queues: there is no list, and writing goes on as it did', async () => {
  const { wang, says, sees, orca } = await play({ oldPlugin: true, oldProgram: true })
  assert.deepEqual(await sees(wang, ({ kind }) => kind === 'none'), { kind: 'none' })
  assert.deepEqual(await says(wang, '在吗', true), { repeated: false })
  assert.equal(orca.cards.length, 1)
})

test('a computer whose program does not say that a message waits: who looks is told so all the same', async () => {
  const { wang, says, listed, orca } = await play({ oldProgram: true })
  await listed(wang)
  assert.equal((await says(wang, '一')).queued.id, orca.cards[0].id)
  await says(wang, '急', true)
  assert.deepEqual(orca.went, ['【小王】急'])
})

test('the block is turned off while the server runs: there is no list, and writing goes on; the owner’s Orca is only asked whether they stopped the agent', async () => {
  const { wang, says, act, listed, orca, at } = await play()
  await says(wang, '一')
  await listed(wang)
  const file = fileURLToPath(new URL('../switch.mjs', import.meta.url))
  const turn = (how) => run(process.execPath, [file, how, 'queue'], { env: { DATA: team.folder } })
  await turn('off')
  const before = orca.asked.length
  await assert.rejects(wang.call('GET', `${at}/queue`), refused('no_route'))
  await assert.rejects(act(wang, 'now', orca.cards[0].id), refused('no_route'))
  assert.deepEqual([await says(wang, '二', true), orca.cards.length, orca.asked.length], [{ repeated: false }, 2, before + 1])
  orca.paused = 'stopped'
  await assert.rejects(says(wang, '三'), refused('agent_stopped', /小李 停止了智能体/))
  assert.equal(orca.cards.length, 2)
  orca.paused = null
  await turn('on')
  assert.equal((await listed(wang)).kind, 'listed')
})

test('nobody who may not see the session learns of its queue, and nobody but its owner’s Orca tells of it', async () => {
  const { li, wang, at, listed } = await play()
  const stranger = await join('小赵', (await li.call('POST', '/api/invites')).code)
  await listed(li)
  await assert.rejects(stranger.call('GET', `${at}/queue`), refused('not_found'))
  await assert.rejects(stranger.call('POST', `${at}/queue/acts`, { act: 'resume' }), refused('not_found'))
  await assert.rejects(wang.call('PUT', `${at}/queue`, { cards: [], gone: [] }), refused('forbidden'))
  const { fates } = await stranger.call('POST', `${at}/queue/fates`, { ids: ['x'] })
  assert.equal(fates.x.fate, 'unknown')
})
