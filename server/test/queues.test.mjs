/** What waits in a session, as each of those who see it gets to know it, and what each may do with it. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { queueScene } from './queue-scene.mjs'
import { refused, teamServer, until } from './team-server.mjs'
import { removeMember } from './removing.mjs'

const team = teamServer({ times: { wentFirst: 300 }, log: console.error })
const run = promisify(execFile)
const { join, listening } = team
const { play } = queueScene(team)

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

test('why one came back is passed on by the name that Orca has for it, and by nothing else', async () => {
  const { li, wang, says, listed, orca, tells } = await play()
  await says(wang, '还在吗')
  await listed(li)
  for (const [whyStuck, wanted] of [['launchFolderMissing', 'launchFolderMissing'], ['D:\\客户\\报表 不在了', undefined]]) {
    Object.assign(orca.cards[0], { stuck: 'returned', whyStuck })
    await tells()
    assert.deepEqual((await listed(li)).entries.map((one) => [one.text, one.stuck, one.whyStuck]), [['还在吗', 'returned', wanted]])
  }
})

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

test('2 号: while the agent waits for its owner a colleague can write all the same, and it waits; nothing goes in, with 立即发送 neither, and not from the owner; the order can be changed', async () => {
  const { li, wang, says, act, listed, orca, at, hostId } = await play()
  await says(wang, '一')
  await says(wang, '二')
  await listed(wang)
  orca.waiting = true
  const [one, two] = orca.cards
  for (const person of [wang, li]) await assert.rejects(act(person, 'now', two.id), refused('waiting', /批准或者回答/), 'Orca says so')
  await li.call('PUT', `${at}/state`, { hostId, state: 'waiting' })
  await assert.rejects(act(li, 'now', two.id), refused('waiting'), 'and the server does not even ask it')
  for (const now of [false, true]) {
    const { queued } = await says(wang, '三', now)
    assert.deepEqual([queued.waitsForOwner, queued.first], [true, now ? 'not' : undefined], 'it waits as well, before it gets to the chat')
    await act(wang, 'delete', queued.id)
  }
  await act(wang, 'move', two.id)
  await act(wang, 'delete', one.id)
  assert.deepEqual([orca.cards.map(({ text }) => text), orca.went], [['【小王】二'], []])
})

// Against: whoever had written while the agent asked its owner something had it back, with “主人把这个聊天回退了”, when the owner took the chat back instead of answering.
test('the chat is rewound while a colleague’s message waits for the owner: it goes into what the chat is by now, once', async () => {
  const { li, wang, says, gate, orca, at, id, hostId } = await play()
  orca.waiting = true
  await li.call('PUT', `${at}/state`, { hostId, state: 'waiting' })
  assert.ok((await says(wang, '还在等')).queued.waitsForOwner)
  await li.call('POST', '/api/sessions', { hostId, sourceId: 'claude-2', title: '修登录', project: 'web', branch: 'main', commit: 'abc', remote: '', version: '1', continues: id })
  const brought = gate('brought')
  Object.assign(orca, { waiting: false, busy: false })
  await li.call('PUT', `${at}/state`, { hostId, state: 'idle' })
  assert.equal((await brought.reached).sessionId, 'claude-2')
  brought.open()
  await until(() => orca.went.length > 0)
  assert.deepEqual([orca.went, orca.cards], [['【小王】还在等'], []])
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
  ['does not see the session any more', ({ li, wang, at, access }) => li.call('PATCH', at, { ...access, grants: access.grants.filter(({ userId }) => userId !== wang.user.id) }), '这个会话不再共享给你，或者已经从服务器删掉'],
  ['has left the team', ({ li, wang }) => removeMember(li, wang.user.id), null],
  ['wrote into a session that is shared no more', ({ li, at }) => li.call('PATCH', at, { visibility: 'private' }), '这个会话不再共享给你，或者已经从服务器删掉'],
  ['wrote into a session that is deleted from the server', ({ li, at }) => li.call('DELETE', at), '这个会话不再共享给你，或者已经从服务器删掉']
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
    if (!how.startsWith('wrote into')) await sees(li, ({ entries }) => entries?.length === 1) // and it is not in the list any more
    if (!why) return
    const { data } = await until(() => heard.heard.find(({ type }) => type === 'waited'))
    assert.deepEqual([data.id, data.fate, data.why], [id, 'withdrawn', why])
    assert.deepEqual((await wang.call('POST', `${at}/queue/fates`, { ids: [id] })).fates[id], { fate: 'withdrawn', why }, 'whoever was away asks, and hears it')
  })
}

test('86 号：the owner of the session is removed from the team: whoever has something waiting there has it back at once and reads why, and it is taken out there', async () => {
  const { li, wang, zhou, says, listed, orca, at } = await play()
  await says(wang, '小王的')
  await says(li, '主人的')
  await listed(wang)
  const heard = await listening(wang, '/api/events')
  const [{ id }] = orca.cards
  await li.call('POST', `/api/users/${zhou.user.id}/promote`)
  await removeMember(zhou, li.user.id)
  const { data } = await until(() => heard.heard.find(({ type }) => type === 'waited'))
  const why = '小李 已不在团队，这个会话已经删掉'
  assert.deepEqual([data.id, data.fate, data.why], [id, 'withdrawn', why])
  assert.deepEqual((await wang.call('POST', `${at}/queue/fates`, { ids: [id] })).fates[id], { fate: 'withdrawn', why }, 'whoever was away asks, and hears it')
  await until(() => orca.cards.length === 1)
  assert.deepEqual([orca.cards[0].text, orca.went], ['【小李】主人的', []], 'what they had written themselves is theirs')
  await assert.rejects(says(wang, '还在吗'), refused('not_found'))
})

// Found by review of 12-24: whoever wrote it had read that it came back, and it went in as soon as that Orca was open.
test('86 号：the owner is removed while their Orca is closed: it is noted what others have waiting there, for that Orca and nobody else; and once they are in the team again, it is taken out by the way of always', async () => {
  const { li, wang, zhou, says, listed, orca, hostId, orcaGoes, orcaComes } = await play()
  await says(wang, '小王的')
  await says(li, '主人的')
  await listed(wang)
  await li.call('POST', `/api/users/${zhou.user.id}/promote`)
  orcaGoes()
  const heard = await listening(wang, '/api/events')
  const [{ id }] = orca.cards
  await removeMember(zhou, li.user.id)
  await until(() => heard.heard.some(({ type, data }) => type === 'waited' && data.fate === 'withdrawn'))
  assert.equal(orca.cards.length, 2, 'that Orca is not there')
  assert.deepEqual(await li.call('GET', '/api/queues/left'), [{ id, hostId, sessionId: 'claude-1' }], 'with the login of somebody who was removed, this alone is answered')
  await assert.rejects(li.call('GET', '/api/me'), refused('signed_out'))
  assert.deepEqual([await wang.call('GET', '/api/queues/left'), await zhou.call('GET', '/api/queues/left')], [[], []])

  const { code } = await zhou.call('POST', `/api/users/${li.user.id}/relogin`)
  li.token = (await zhou.call('POST', '/api/join', { name: '', code })).token
  await orcaComes()
  await until(() => orca.cards.length === 1)
  assert.deepEqual([orca.cards[0].text, orca.went], ['【小李】主人的', []])
  await until(async () => (await li.call('GET', '/api/queues/left')).length === 0)
})

test('the right to write goes while the owner’s Orca is away: what waits is taken out as soon as it is back', async () => {
  const { li, wang, says, listed, orca, at, access, orcaGoes, orcaComes, sees } = await play()
  await says(wang, '一')
  await listed(wang)
  orcaGoes()
  const away = await sees(wang, (list) => list.away)
  assert.deepEqual([away.entries.map(({ text, may }) => [text, may])], [[['一', []]]], 'it is still to be seen, and nothing can be done with it')
  await li.call('PATCH', at, { ...access, grants: access.grants.filter(({ userId }) => userId !== wang.user.id) })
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

test('a session is looked at while it is closed, and is opened in a chat right after that: whoever looks is told of its queue at once, and not once they ask again', async () => {
  // Guards: what walking 发30 on a real Orca showed (for up to 40 seconds the list said that nothing can wait there, and what was sent stood nowhere).
  const { li, wang, says, sees, orca, at, hostId, words } = await play()
  Object.assign(orca, { inChat: false, isClosed: true })
  await sees(wang, ({ kind }) => kind === 'none')
  Object.assign(orca, { inChat: true, isClosed: false })
  const stream = await team.listening(wang, '/api/events')
  await li.call('PUT', `${at}/state`, { hostId, state: 'working', inChat: true })
  await until(() => stream.heard.some(({ type }) => type === 'queue'))
  await says(wang, '再加一条')
  assert.deepEqual(words(await sees(wang, ({ kind, entries }) => kind === 'listed' && entries.length > 0)), ['小王：再加一条'])
})

test('a message gets into the queue while the owner’s Orca is still being asked from before that: its author is told of it all the same', async () => {
  const { wang, says, sees, queue, orca, words } = await play()
  orca.delay = 300
  await queue(wang) // their Orca is being asked from here on
  const saying = says(wang, '再加一条')
  await until(() => orca.cards.length === 1)
  await sleep(50)
  Object.assign(orca, { inChat: false, isClosed: true }) // which it did not know yet when it was asked
  await until(() => orca.asked.filter((one) => one === 'queue.follow').length === 2)
  Object.assign(orca, { inChat: true, isClosed: false })
  assert.equal((await saying).queued.id, orca.cards[0].id)
  assert.deepEqual(words(await sees(wang, ({ kind, entries }) => kind === 'listed' && entries.length > 0)), ['小王：再加一条'])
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
