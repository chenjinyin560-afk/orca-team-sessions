/**
 * 请他让我发话, from the question until the words are in the session or back with whoever wrote them. Behind each test stands
 * what it guards: the findings of the reviews of this block, by the name of the review and their number there
 * (`circle-fix`, `circle-fix2`: Codex; `gemini`), or what was decided besides.
 */
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { DAY, endAll, HOUR, play } from './circle-play.mjs'
import { refused, teamServer, until } from './team-server.mjs'

const team = teamServer()
afterEach(endAll)

const never = () => new Promise(() => {})
/** What 小王 is told about the words, and not that the session is shared with him. */
const TOLD = ['granted', 'refused', 'unsent', 'role']

test('the words go in once the owner has agreed, signed with who wrote them; from then on their author writes by themselves, and hears one sentence of it', async () => {
  // Guards: gemini #3 (two notices for one consent).
  const { li, wang, pc, wish, answers, says, inbox } = await play(team)
  await wish(wang, '在吗')
  assert.deepEqual((await inbox(li, 'wish')).map(({ by, quote }) => [by.name, quote]), [['小王', '在吗']])
  await assert.rejects(says(wang, '自己来'), refused('forbidden'), 'not before')
  assert.deepEqual(await answers(true), { sent: 'yes', why: '' })
  assert.deepEqual(pc.typed, ['【小王】在吗'])
  assert.deepEqual([(await inbox(wang, ...TOLD)).map(({ kind }) => kind), await inbox(li, 'wish')], [['granted'], []])
  await says(wang, '再跑一遍')
  assert.equal(pc.typed.at(-1), '【小王】再跑一遍')
})

test('what the owner reads and agrees to is letter by letter what a chat gets: line for line as it was typed, without what cannot be seen, and without passwords', async () => {
  // Guards: circle-fix #4 (the owner agreed to another layout than was typed), gemini #2 (what cannot be seen), the review of all functions, 会话 #12 (three lines of code came to the agent as one).
  const { li, wang, pc, wish, wishes, answers, inbox } = await play(team, { isChat: true })
  await wish(wang, 'if (ok) {\n   登录的\u200b\u202e测试()\n}\n密码是 Abc12345xyz')
  const [{ text }] = await wishes(li)
  assert.ok(text.startsWith('if (ok) {\n   登录的测试()\n}\n') && !/[\u200b\u202e]|Abc12345xyz/.test(text), JSON.stringify(text))
  assert.deepEqual([(await wishes(wang))[0].text, (await inbox(li, 'wish'))[0].quote], [text, text], 'all see the same')
  await answers(true)
  assert.deepEqual(pc.typed, [`【小王】${text}`])
})

test('into a terminal the same words go on one line, where a line break would be Enter', async () => {
  const { wang, pc, wish, answers } = await play(team)
  await wish(wang, '先跑\n   登录的测试')
  await answers(true)
  assert.deepEqual(pc.typed, ['【小王】先跑 登录的测试'])
})

test('who writes something else before the owner has answered is not let in with the words from before', async () => {
  // Guards: the first review (what is agreed to are those very words).
  const { li, wang, pc, wish, wishes, answers } = await play(team)
  await wish(wang, '删掉缓存')
  const [{ wish: first }] = await wishes(li)
  await wish(wang, '先别动')
  await assert.rejects(answers(true, first), refused('other_words'))
  assert.deepEqual([pc.typed, (await wishes(li)).map(({ text }) => text)], [[], ['先别动']])
  await answers(true)
  assert.deepEqual(pc.typed, ['【小王】先别动'])
})

test('no: nothing goes in, the author hears it with their own words, and still may only read', async () => {
  const { wang, pc, wish, wishes, answers, says, inbox } = await play(team)
  await wish(wang, '在吗')
  assert.equal((await answers(false)).sent, 'no')
  const [told] = await inbox(wang, ...TOLD)
  assert.deepEqual([told.kind, told.quote, told.about.text, await wishes(wang), pc.typed], ['refused', '在吗', '在吗', [], []])
  await assert.rejects(says(wang, '在吗'), refused('forbidden'))
})

// ----- 等它停下来 -----

test('while the agent works in a terminal the words wait, both see that, and they go in by themselves, once', async () => {
  // Guards: what was decided about waiting for the agent; circle-fix #14 (one way to decide that it is time).
  const { li, wang, pc, is, wish, wishes, answers, inbox, settled, aMinute } = await play(team)
  await is('working')
  await wish(wang, '在吗')
  assert.deepEqual(await answers(true), { sent: 'waits', for: 'rest', why: '' })
  for (const person of [li, wang]) assert.deepEqual((await wishes(person)).map(({ state, waitsFor }) => [state, waitsFor]), [['waits', 'rest']])
  await aMinute()
  assert.deepEqual(pc.typed, [], 'it is at work still')
  await is('idle')
  await until(() => pc.typed.length > 0)
  for (const state of ['working', 'idle']) await is(state)
  await aMinute()
  await settled()
  assert.deepEqual([pc.typed, await wishes(li), (await inbox(wang, ...TOLD)).length], [['【小王】在吗'], [], 1])
})

for (const [who, told] of [['li', ['refused']], ['wang', []]]) {
  test(`${who === 'li' ? 'the owner says 不送了' : 'the author says 收回'} while the words wait: they never go in, and ${told.length > 0 ? 'their author has them back' : 'nobody is told what they did themselves'}`, async () => {
    // Guards: what was decided about waiting for the agent; circle-3, the second of the two small ones.
    const on = await play(team)
    await on.is('working')
    await on.wish(on.wang, '在吗')
    await on.answers(true)
    const granted = (await on.inbox(on.wang, 'granted')).map(({ id }) => id)
    await on.wang.call('POST', '/api/session-circle/inbox/away', { ids: granted })
    await on.takesBack(on[who])
    await on.is('idle')
    await on.aMinute()
    await on.settled()
    const heard = await on.inbox(on.wang, ...TOLD)
    assert.deepEqual([on.pc.typed, heard.map(({ kind }) => kind), await on.inbox(on.li, 'wish')], [[], told, []])
    if (told.length > 0) assert.equal(heard[0].about.text, '在吗')
  })
}

test('a day is counted from when the waiting began, not from the question; after it nothing goes in, whatever happens then', async () => {
  // Guards: circle-fix #14 (told to be too late right after the consent; sent after the day was over).
  const { li, wang, pc, is, wish, wishes, answers, later, comesTo, settled } = await play(team)
  await wish(wang, '在吗')
  await later(23 * HOUR)
  await is('working')
  await answers(true)
  await later(2 * HOUR)
  assert.equal((await wishes(li))[0]?.state, 'waits', '25 hours after the question, two after the consent')
  await later(DAY)
  const told = await comesTo(wang, 'unsent')
  assert.match(told.quote, /等了一天，AI 一直没有停下来/)
  assert.equal(told.about.text, '在吗')
  await is('idle')
  await settled()
  assert.deepEqual(pc.typed, [])
})

// ----- 那台电脑没有连上 -----

test('a computer that is not connected is waited for: the words go in once it is there, under the same name as at first', async () => {
  // Guards: circle-fix #9 (words that were let in were thrown away while the computer was away).
  const { li, wang, pc, leaves, wish, wishes, answers, aMinute, comesTo } = await play(team)
  await leaves()
  await wish(wang, '在吗')
  assert.deepEqual(await answers(true), { sent: 'waits', for: 'computer', why: '' })
  assert.equal((await wishes(li))[0].waitsFor, 'computer')
  await pc.connect()
  await aMinute()
  await until(() => pc.typed.length > 0)
  assert.deepEqual([pc.typed, pc.asked.length], [['【小王】在吗'], 1])
  await comesTo(wang, 'granted')
})

test('a computer that goes away after it was asked, and before it began: the words wait for it, and are in there once', async () => {
  // Guards: circle-fix2 #6 (what surely was not sent was given up).
  const { wang, pc, wish, answers, aMinute, settled, inbox } = await play(team)
  pc.beforeClaim = () => {
    pc.leave()
    return never()
  }
  await wish(wang, '在吗')
  assert.deepEqual(await answers(true), { sent: 'waits', for: 'computer', why: '' })
  pc.beforeClaim = async () => {}
  await pc.connect()
  await aMinute()
  await until(() => pc.typed.length > 0)
  await aMinute()
  await settled()
  assert.deepEqual([pc.typed, new Set(pc.asked).size, await inbox(wang, 'unsent')], [['【小王】在吗'], 1, []])
})

// ----- 主人停止了智能体 -----

const stopped = async () => {
  const on = await play(team, { isChat: true })
  on.orca.paused = 'stopped'
  await on.wish(on.wang, '在吗')
  assert.equal((await on.answers(true)).sent, 'held')
  return on
}

test('what the owner stopped is not begun again by the words of a colleague; with 继续 they go in', async () => {
  const { li, pc, act, settled, aMinute } = await stopped()
  await aMinute()
  await settled()
  assert.deepEqual(pc.typed, [])
  await act(li, 'resume')
  await until(() => pc.typed.length > 0)
  assert.deepEqual(pc.typed, ['【小王】在吗'])
})

for (const who of ['wang', 'li']) {
  test(`${who === 'wang' ? 'their author' : 'the owner'} takes the words out of the queue: a server that is started anew right after that does not put them in`, async () => {
    // Guards: circle-fix #2 (taken out, and in there after a restart); circle-3, the second of the two small ones.
    const on = await stopped()
    const [entry] = await on.waiting(on[who])
    assert.deepEqual(await on.act(on[who], 'delete', entry), { done: 'deleted' })
    on.orca.paused = null
    await on.serverStartsAnew()
    await on.settled()
    assert.deepEqual([on.pc.typed, on.pc.asked], [[], []])
    const told = await on.inbox(on.wang, 'unsent')
    assert.deepEqual(told.map(({ quote, about }) => [quote, about.text]), who === 'wang' ? [] : [['小李 把它删掉了', '在吗']], 'whoever took out their own knows that')
  })
}

test('the computer is away when the owner says 继续: the words wait for it, and go in once it is back', async () => {
  // Guards: circle-fix2 #6 (the same after 继续, where the words had been given up).
  const { li, wang, pc, act, leaves, wishes, aMinute, inbox } = await stopped()
  await leaves()
  await act(li, 'resume')
  await until(async () => (await wishes(li))[0]?.waitsFor === 'computer')
  await pc.connect()
  await aMinute()
  await until(() => pc.typed.length > 0)
  assert.deepEqual([pc.typed, await inbox(wang, 'unsent')], [['【小王】在吗'], []])
})

test('in Orca’s queue nobody but the owner changes the words that were agreed to, also after the server was started anew; whatever else their author writes is theirs to change', async () => {
  // Guards: circle-fix #4 (agreed to, and changed in the queue by whoever wrote it).
  const { li, wang, orca, pc, wish, answers, waiting, act, says, serverStartsAnew } = await play(team, { isChat: true })
  orca.isBusy = true
  await wish(wang, '在吗')
  assert.equal((await answers(true)).sent, 'going')
  await says(wang, '另一句')
  const check = async () => {
    const [agreed, own] = await waiting(wang)
    assert.deepEqual([agreed.text, agreed.may.includes('edit'), agreed.may.includes('delete'), own.text, own.may.includes('edit')], ['在吗', false, true, '另一句', true])
    await assert.rejects(act(wang, 'hold', agreed, { editId: 'e' }), refused('agreed', /主人同意的就是这几个字/))
    assert.ok((await waiting(li))[0].may.includes('edit'))
  }
  await check()
  await serverStartsAnew()
  await check()
  orca.takesOne()
  assert.deepEqual(pc.typed, ['【小王】在吗'])
})

// ----- 同意以后，会话变了 -----

test('the chat is rewound after the consent: what was agreed to does not go into another file, and comes back', async () => {
  // Guards: circle-fix2 #4 (agreed to in one context, typed into another).
  const { li, wang, pc, id, about, is, wish, answers, aMinute, comesTo, settled } = await play(team)
  await is('working')
  await wish(wang, '按刚才说的改')
  await answers(true)
  await li.call('POST', '/api/sessions', { ...about, sourceId: 'claude-2', continues: id })
  await is('idle')
  await aMinute()
  const told = await comesTo(wang, 'unsent')
  assert.match(told.quote, /回退/)
  await settled()
  assert.deepEqual([told.about.text, pc.typed, pc.asked.length], ['按刚才说的改', [], 1], 'its computer was asked once, while the agent was at work')
})

test('the session goes on at another computer after the consent: the words do not follow it there', async () => {
  // Guards: circle-fix2 #4.
  const { li, wang, pc, id, is, wish, answers, aMinute, comesTo } = await play(team)
  await is('working')
  await wish(wang, '在吗')
  await answers(true)
  const box = await team.computer(li, '开发机')
  const far = Date.UTC(2100, 0, 1)
  await box.call('PUT', `/api/sessions/${id}/items`, { hostId: box.hostId, items: [{ id: '1', kind: 'user', at: '2026-12-24T09:00:00.000Z', blocks: [{ t: 'text', text: '在开发机上接着做' }] }], currentFrom: 0, claim: { lastAt: far, settledAt: far, state: 'idle' } })
  await aMinute()
  assert.match((await comesTo(wang, 'unsent')).quote, /换到另一台电脑/)
  assert.deepEqual(pc.typed, [])
})

test('may only look again before the computer is back, whose program is from before one asked right before it types: it is not even told to type', async () => {
  // Guards: circle-fix2 #2 (rights were looked at only when the computer asked, and an older one never does).
  const { li, wang, pc, circle, leaves, wish, answers, aMinute, comesTo, settled } = await play(team, { oldProgram: true })
  await leaves()
  await wish(wang, '在吗')
  await answers(true)
  await li.call('PUT', `${circle}/people/${wang.user.id}`, { role: 'view' })
  await pc.connect()
  await aMinute()
  assert.match((await comesTo(wang, 'unsent')).quote, /只能看/)
  await settled()
  assert.deepEqual([pc.asked, pc.typed], [[], []])
})

for (const isStored of [false, true]) {
  for (const isAgreed of [true, false]) {
    test(`the owner stops sharing while the words wait ${isAgreed ? 'for the agent' : 'for the consent'}, ${isStored ? 'and the session stays, as the team stores it' : 'and the session leaves the server'}: their author has them back`, async () => {
      // Guards: circle-3, the first of the two small ones (the words were gone with the session, and nobody said so).
      const { li, wang, pc, is, shares, wish, answers, inbox, comesTo, aMinute, settled } = await play(team, { isStored })
      await is('working')
      await wish(wang, '在吗')
      if (isAgreed) await answers(true)
      await shares({ visibility: 'private' })
      const told = await comesTo(wang, 'unsent')
      assert.deepEqual([told.by.name, told.text, told.quote, told.sessionId], ['小李', '停止了共享「修登录」，你的这句没有送进去', '在吗', null])
      if (isStored) await is('idle')
      await aMinute()
      await settled()
      assert.deepEqual([pc.typed, await inbox(li, 'wish')], [[], []])
    })
  }
}

test('an administrator deletes the session while the words wait: their author has them back, and nobody is said to have stopped sharing', async () => {
  const { li, wang, zhou, at, is, wish, answers, comesTo } = await play(team)
  await li.call('POST', `/api/users/${zhou.user.id}/promote`)
  await is('working')
  await wish(wang, '在吗')
  await answers(true)
  await zhou.call('DELETE', at)
  const told = await comesTo(wang, 'unsent')
  assert.deepEqual([told.by, told.text, told.quote], [null, '「修登录」从服务器上删掉了，你的这句没有送进去', '在吗'])
})

test('the session is deleted while the words are on their way: the server goes on, and their author hears that they are not in there', async () => {
  // Guards: gemini #7 (an error that nobody caught ended the server for the whole team).
  const { li, wang, zhou, pc, at, wish, answers, comesTo } = await play(team)
  let goOn
  pc.beforeClaim = () => new Promise((resolve) => { goOn = resolve })
  await wish(wang, '在吗')
  const answer = answers(true)
  await until(() => goOn)
  await li.call('DELETE', at)
  goOn()
  assert.equal((await answer).sent, 'no')
  assert.equal((await comesTo(wang, 'unsent')).quote, '在吗')
  assert.deepEqual([pc.typed, (await zhou.call('GET', '/api/me')).name], [[], '小周'])
})

// ----- 服务器重启、磁盘满 -----

test('the server is started anew while the words wait: they still wait, and go in once', async () => {
  const { li, wang, pc, is, wish, wishes, answers, serverStartsAnew, settled } = await play(team)
  await is('working')
  await wish(wang, '在吗')
  await answers(true)
  await serverStartsAnew()
  assert.deepEqual([(await wishes(li)).map(({ state, waitsFor }) => [state, waitsFor]), pc.typed], [[['waits', 'rest']], []])
  await is('idle')
  await until(() => pc.typed.length > 0)
  await settled()
  assert.deepEqual(pc.typed, ['【小王】在吗'])
})

test('the server ends after the words were typed, and before it heard so: it asks once more under the same name, and they are in there once', async () => {
  // Guards: circle-fix #8 (what README still says can happen is only when both are started anew at the same time).
  const { wang, pc, wish, answers, serverStartsAnew, comesTo } = await play(team)
  pc.beforeAnswer = never
  await wish(wang, '在吗')
  answers(true).catch(() => {}) // nobody hears how that went
  await until(() => pc.typed.length > 0)
  pc.beforeAnswer = async () => {}
  await serverStartsAnew()
  await comesTo(wang, 'granted')
  assert.deepEqual([pc.typed, pc.asked.length, new Set(pc.asked).size], [['【小王】在吗'], 2, 1])
})

for (const [what, broken] of [['the inbox', 'INSERT ON inbox'], ['anything about them', 'UPDATE ON circle_wishes']]) {
  test(`the words are in, and the disk is too full to write down ${what}: they are not put in again, also when the computer was started anew; their author hears of it later`, async () => {
    // Guards: circle-fix2 #5 (telling failed, all of it was undone, and the words were sent a second time).
    const { wang, pc, wish, answers, aMinute, breaks, inbox, comesTo } = await play(team)
    let mend
    pc.beforeAnswer = async () => { mend = breaks(broken) }
    await wish(wang, '在吗')
    await answers(true)
    pc.startAnew()
    for (let times = 0; times < 3; times++) await aMinute()
    assert.deepEqual([pc.typed, pc.asked.length, await inbox(wang, 'granted')], [['【小王】在吗'], 1, []])
    mend()
    await aMinute()
    await comesTo(wang, 'granted')
    assert.equal(pc.typed.length, 1)
  })
}

test('an Orca that connects while nothing can be written down stays connected', async () => {
  // Guards: gemini #7, its second half (cut off right after it had connected, and again after each try).
  const { wang, is, breaks } = await play(team)
  const mend = breaks('UPDATE ON inbox')
  const stream = await team.listening(wang, '/api/events')
  mend()
  await is('working')
  await until(() => stream.heard.some(({ type }) => type === 'sessions'))
  assert.equal(stream.heard.filter(({ type }) => type === 'connected').length, 1)
})

// ----- 全团队只能看 -----

test('one of the whole team may write as well: nobody else may, they hear one sentence; and when that ends, what they have waiting is taken out', async () => {
  // Guards: gemini #3 (what waited went in after the right to write was gone; told twice, and as if it was shared with them alone).
  const { li, wang, zhou, pc, orca, id, circle, wish, answers, says, inbox } = await play(team, { isChat: true, access: () => ({ visibility: 'team', role: 'view' }) })
  orca.isBusy = true
  await wish(wang, '在吗')
  await answers(true)
  const canEdit = async (person) => (await person.call('GET', `/api/sessions/${id}`)).canEdit
  assert.deepEqual([await canEdit(wang), await canEdit(zhou)], [true, false])
  assert.deepEqual((await inbox(wang)).map(({ kind }) => kind), ['granted'])
  await says(wang, '再来一句')
  assert.equal(orca.cards.length, 2)
  await li.call('PUT', `${circle}/people/${wang.user.id}`, { role: 'view' })
  await until(() => orca.cards.length === 0)
  assert.deepEqual([pc.typed, await canEdit(wang)], [[], false])
  assert.match((await inbox(wang, 'role'))[0].text, /只能看/)
})
