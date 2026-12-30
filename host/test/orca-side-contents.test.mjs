/** What a colleague's session looks like for an Orca, and how a message gets from there into it. */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { test } from 'node:test'
import { ServerError } from '../link.mjs'
import { createContents, MAY_WRITE, NEWEST, NotSent, PAGE } from '../orca-side/contents.mjs'
import { inParts, lastPart, rowsOf } from '../orca-side/rows.mjs'

const time = (seq) => new Date(Date.UTC(2026, 11, 24, 8, 0, seq)).toISOString()
const said = (seq, text, more = {}) => ({ seq, id: `i${seq}`, kind: 'user', at: time(seq), blocks: [{ t: 'text', text }], ...more })
const answered = (seq, ...blocks) => ({ seq, id: `i${seq}`, kind: 'assistant', at: time(seq), blocks: blocks.map((one) => (typeof one === 'string' ? { t: 'text', text: one } : one)) })
const step = (id, name, input) => ({ t: 'use', id, name, input })
const result = (seq, id, text, more = {}) => ({ seq, id: `i${seq}`, kind: 'user', at: time(seq), blocks: [{ t: 'result', id, text, ...more }] })
const TEAM = new Set(['小李', '小王', '小张'])
const LI = { id: 'one', sharedId: 'one', agent: 'claude', owner: '小李', ownerId: 'u-小李', title: '支付回调', state: 'idle' }
const rows = (items, session = {}, here = {}) => rowsOf({ ...LI, ...session }, items, { me: '小王', team: TEAM, ...here })
const bodies = (items, session, here) => rows(items, session, here).rows.map(({ body }) => body)
const texts = (all) => all.map(({ kind, text, blocks, name, state }) => (kind === 'message' ? blocks[0].text : kind === 'status' ? text : kind === 'turn' ? `turn ${state}` : `${name ?? kind} ${state ?? ''}`.trim()))

test('who said something stands in front of it, but not of what this person wrote', () => {
  const all = bodies([said(1, '看看回调'), answered(2, '好'), said(3, '【小张】加个重试'), said(4, '【小王】多少秒'), said(5, '【紧急】线上挂了')])
  assert.deepEqual(texts(all.filter(({ kind }) => kind === 'message')), ['小李：看看回调', '好', '小张：加个重试', '多少秒', '小李：【紧急】线上挂了'])
  assert.deepEqual(all.filter(({ kind }) => kind === 'message').map(({ role }) => role), ['user', 'assistant', 'user', 'user', 'user'])
})

test('a step and its result are one row, which says how it went', () => {
  const [, , ...all] = bodies([said(1, '跑测试'), answered(2, step('a', 'Bash', { command: 'npm test' }), step('b', 'Read', { file_path: '{{PROJECT_ROOT}}/a.ts' })), result(3, 'a', '1 failed', { error: true }), result(4, 'b', 'x', { more: 500 })])
  assert.deepEqual(all.map(({ name, state, input, output }) => [name, state, input, output.head, output.truncated]), [
    ['Bash', 'failed', { command: 'npm test' }, '1 failed', false], ['Read', 'completed', { file_path: './a.ts' }, 'x', true]
  ])
  assert.equal(all[1].output.byteLength, 501)
})

test('a step without a result goes on only while the agent does', () => {
  const items = [said(1, '跑'), answered(2, step('a', 'Bash', { command: 'sleep 9' }))]
  const last = (state) => bodies(items, { state }).at(-1)
  assert.equal(last('working').state, 'running')
  assert.deepEqual([last('closed').state, last('closed').endedAs], ['failed', 'interrupted'])
})

test('what Codex changed in a file is a change to look at; a new file, which has no signs of one, stays a step', () => {
  const codex = { agent: 'codex' }
  const patch = '@@ -1,2 +1,2 @@\n-a\n+b\n c'
  const [, , changed, added, failed] = bodies([
    said(1, '改'), answered(2, step('a', 'apply_patch', { path: 'src/a.ts' }), step('b', 'apply_patch', { path: 'src/new.ts' }), step('c', 'apply_patch', { path: 'src/c.ts' })),
    result(3, 'a', patch), result(4, 'b', 'export const a = 1\n'), result(5, 'c', patch, { error: true })
  ], codex)
  assert.deepEqual([changed.kind, changed.path, changed.patch.head], ['diff', 'src/a.ts', patch])
  assert.deepEqual([added.kind, added.name, added.output.head], ['tool-call', 'apply_patch', 'export const a = 1\n'])
  assert.deepEqual([failed.kind, failed.state], ['tool-call', 'failed'])
})

test('what Orca has no row for is said in words', () => {
  const all = bodies([
    { seq: 1, id: 's', kind: 'summary', at: time(1), blocks: [{ t: 'text', text: '之前修了回调' }] },
    { ...said(2, '看这张图'), blocks: [{ t: 'text', text: '看这张图' }, { t: 'image' }] },
    said(3, 'x'.repeat(5000), { auto: true }),
    { ...answered(4, 'Claude AI usage limit reached'), failed: {} },
    answered(5, step('p', 'ExitPlanMode', { plan: '# 计划\n1. 重试' })), result(6, 'p', '好')
  ])
  assert.equal(all[0].presentation, 'compaction')
  assert.match(all[1].text, /压缩成摘要：\n之前修了回调/)
  assert.ok(texts(all).includes('小李：看这张图\n［图片没有随会话共享］'), 'one bubble, with the place of the picture')
  const auto = all.find(({ text }) => text?.startsWith('自动消息：'))
  assert.ok(auto.text.length < 400 && auto.text.endsWith('全部到面板里看）'))
  assert.deepEqual(all.filter(({ tone }) => tone === 'error').map(({ text }) => text.startsWith('没有得到回答：额度用完了')), [true])
  assert.equal(all.find(({ presentation }) => presentation === 'plan-document').text, '# 计划\n1. 重试')
})

test('what was left out stays left out', () => {
  const all = JSON.stringify(rows([said(1, '密码是 [REDACTED:password]'), answered(2, step('a', 'Bash', { command: 'curl -H [REDACTED:token]' })), result(3, 'a', '[REDACTED:key]')]))
  for (const mark of ['[REDACTED:password]', '[REDACTED:token]', '[REDACTED:key]']) assert.ok(all.includes(mark))
})

/** The lines under a conversation that are of this program and not of the session. */
const linesIn = (all) => all.filter(({ kind, tone }) => kind === 'status' && tone === 'warning').map(({ text }) => text)
const DEPLOY = [said(1, '部署'), answered(2, step('a', 'Bash', { command: 'npm run deploy' }))]
const ASKED = { state: 'waiting', doing: { name: 'Bash', about: 'npm run deploy' } }

test('14 号：等主人同意时，末尾一行写着在等什么，没有卡片可点', () => {
  const all = bodies(DEPLOY, ASKED)
  assert.equal(all.at(-1).text, '等 小李 在他的电脑上点同意，别人不能替他点：\nBash  npm run deploy')
  assert.deepEqual(all.filter(({ kind }) => ['approval', 'question'].includes(kind)), [], 'of a card that has nothing to press, Orca says that it needs a newer Orca')
  const asks = [{ text: '用哪个库？', options: ['tenacity', '自己写'] }]
  assert.deepEqual(linesIn(bodies(DEPLOY, { state: 'waiting', doing: { name: 'AskUserQuestion', about: '', asks } })), ['AI 在问 小李，只有他能在自己的电脑上回答：\n用哪个库？\n· tenacity\n· 自己写'])
  assert.deepEqual(linesIn(bodies(DEPLOY, { state: 'waiting', doing: null })), ['等 小李 在他的电脑上点同意，别人不能替他点。'], 'what for, its computer has not said yet')
  assert.deepEqual(linesIn(bodies(DEPLOY)), [])
})

test('14 号：对方没连上，末尾只有这一行，步骤不再转圈', () => {
  const lost = '小李 的电脑没连上，现在送不到。'
  const note = { n: 1, text: '没有送出去：那台电脑现在没有连上', at: 0, after: 2 }
  for (const state of ['working', 'waiting', 'unknown']) {
    const all = bodies(DEPLOY, { ...ASKED, state, lost }, { note })
    assert.deepEqual(linesIn(all), [lost])
    assert.ok(!JSON.stringify(all).includes('"running"'), state)
  }
  assert.deepEqual(linesIn(bodies(DEPLOY, { ...ASKED, lost: '' }, { note })), ['等 小李 在他的电脑上点同意，别人不能替他点：\nBash  npm run deploy\n没有送出去：那台电脑现在没有连上'], 'one line that says both')
})

test('rows stand in order, each name once, and a turn goes from what somebody said to what they said next', () => {
  const { rows: all, turn } = rows([said(1, '一'), answered(2, '甲', step('a', 'Bash', {})), result(3, 'a', ''), said(4, '二'), answered(5, '乙')], { state: 'working' })
  assert.equal(new Set(all.map(({ itemId }) => itemId)).size, all.length)
  const places = all.map(({ sequence }) => sequence)
  assert.deepEqual(places, [...new Set(places)].toSorted((one, other) => one - other), 'no two in one place: a page that ends between them would lose one')
  assert.deepEqual(all.filter(({ body }) => body.kind === 'turn').map(({ body }) => body.state), ['completed', 'running'])
  assert.equal(all.at(-1).turnScope.turnItemId, turn.itemId)
  assert.equal(turn.turn.state, 'running')
})

test('14 号：一轮做了多久，算到它最后一句为止，不算到下一句；还没有人答的那句，后面不写“工作了 0 秒”', () => {
  const later = (seq, item) => ({ ...item, at: new Date(Date.parse(time(seq)) + 5 * 60_000).toISOString() })
  const items = [said(1, '一'), answered(2, step('a', 'Bash', {})), result(3, 'a', ''), answered(7, '甲'), later(8, said(8, '【小王】二'))]
  const turnsOf = (session) => rows(items, session).rows.filter(({ body }) => body.kind === 'turn').map(({ body: { state, startedAt, completedAt } }) => [state, (completedAt - startedAt) / 1000 || null])
  assert.deepEqual([turnsOf(), rows(items).turn], [[['completed', 6]], null])
  assert.deepEqual(turnsOf({ state: 'working' }), [['completed', 6], ['running', null]], 'once the agent is at it, that is to be seen')
  items.push(later(10, answered(10, '乙')))
  assert.deepEqual(turnsOf(), [['completed', 6], ['completed', 2]])
  assert.equal(rows(items).turn.turn.state, 'completed')
})

test('“工作了 0 秒”：一轮从几时到几时，照主人那个聊天里的；没人知道的就不写。正在写的那句接在末尾，落进会话以后只有一句', () => {
  const at = (seconds) => Date.parse(time(0)) + seconds * 1000
  const all = [said(1, '一'), { ...answered(2, '甲'), at: time(1) }, said(30, '二')]
  const turnsOf = (now) => rows(all, { now }).rows.filter(({ body }) => body.kind === 'turn').map(({ body: { startedAt, completedAt, outcome } }) => [startedAt, completedAt, outcome])
  assert.deepEqual(turnsOf(), [[at(1), undefined, undefined]], 'its agent notes the same second for both')
  const turns = [{ from: at(-300), to: at(-200) }, { from: at(2), to: at(14), how: 'success' }, { from: at(31) }]
  assert.deepEqual(turnsOf({ turns, saying: null }), [[at(2), at(14), 'success']])

  const now = { turns, saying: { at: at(33), text: '**乙**的前半' } }
  const end = (more = []) => rows([...all, ...more], { state: 'working', now }).rows.filter(({ body }) => body.role === 'assistant').map(({ body }) => [body.blocks[0].text, body.state])
  assert.deepEqual(end(), [['甲', undefined], ['**乙**的前半', 'running']])
  assert.deepEqual(end([answered(34, '**乙**的前半和后半')]), [['甲', undefined], ['**乙**的前半和后半', undefined]])
  assert.deepEqual(rows(all, { lost: '没连上', now }).rows.filter(({ body }) => body.state === 'running'), [], 'nobody knows what became of it')
})

test('many long outputs are not one frame that would be too much, and none of them is lost', () => {
  const items = Array.from({ length: 60 }, (_, at) => [answered(2 * at + 1, step(`s${at}`, 'Bash', { command: `cat ${at}` })), result(2 * at + 2, `s${at}`, '字'.repeat(150_000))]).flat()
  const { rows: all } = rows(items)
  assert.ok(all[0].body.output.truncated && all[0].body.output.byteLength === 450_000)
  const parts = inParts(all)
  assert.deepEqual(parts.flat(), all)
  assert.ok(parts.every((part) => Buffer.byteLength(JSON.stringify(part)) < 1.1 * 1024 * 1024))
  assert.equal(lastPart(all, 75).at(-1), all.at(-1))
  assert.deepEqual([lastPart(all.slice(0, 3), 2).length, lastPart([], 5)], [2, []])
})

// ----- read from the server, and written into -----

/** A server with one session, whose items the test changes. */
function scene({ items = [], say = () => ({ repeated: false }) } = {}) {
  const asked = []
  const world = { items, say, asked, told: 0, heard: [], people: [...TEAM].map((name) => ({ id: `u-${name}`, name })) }
  const link = {
    async call(method, path, body) {
      asked.push(`${method} ${path}`)
      if (path.endsWith('/queue/fates')) return { fates: world.fates }
      if (method === 'POST') return world.say(body)
      if (world.fails) throw await world.fails
      if (path === '/api/users') return world.people
      const query = new URL(path, 'http://x').searchParams
      const there = structuredClone(world.items.filter(({ seq }) => seq < (Number(query.get('before')) || Infinity)).slice(-Number(query.get('limit'))))
      await world.waits
      return there
    }
  }
  const contents = createContents({ link, me: { id: 'w', name: '小王' }, changed: () => { world.told++; world.heard.push(...session.submissions.map(({ clientMessageId, dispatchState }) => `${clientMessageId} ${dispatchState}`)) } })
  const session = { ...LI }
  return { world, contents, session, words: () => texts(session.items.map(({ body }) => body).filter(({ kind }) => kind !== 'turn')) }
}
const settled = () => sleep(200)
const many = (count, from = 1) => Array.from({ length: count }, (_, at) => (at % 2 ? answered(from + at, `答 ${from + at}`) : said(from + at, `问 ${from + at}`)))

test('who is in the team is asked for once, and only where something is in front that can be a name', async () => {
  const { world, contents, session, words } = scene({ items: many(2) })
  await contents.open(session)
  assert.equal(world.asked.length, 1)
  for (const [seq, text] of [[3, '【小张】加个重试'], [4, '【紧急】线上挂了'], [5, '【小王】好']]) {
    world.items.push(said(seq, text))
    contents.heard(session)
    await settled()
  }
  assert.deepEqual(words().slice(-3), ['小张：加个重试', '小李：【紧急】线上挂了', '好'])
  assert.equal(world.asked.filter((one) => one === 'GET /api/users').length, 1)
})

test('a long conversation is read page by page, and only what is new is read again', async () => {
  const { world, contents, session, words } = scene({ items: many(PAGE * 2 + 10) })
  await Promise.all([contents.open(session), contents.open(session)])
  assert.equal(world.asked.length, 1)
  assert.equal(session.hasOlder, true)
  await contents.older(session)
  await contents.older(session)
  assert.equal(session.hasOlder, false)
  assert.equal(await contents.older(session), false)
  assert.equal(words().length, PAGE * 2 + 10)
  const before = [...session.items]
  world.items.push(answered(PAGE * 2 + 11, '又一句'))
  contents.heard(session)
  contents.heard(session)
  await settled()
  assert.equal(world.asked.at(-1), `GET /api/sessions/one/items?limit=${NEWEST}`)
  assert.equal(words().at(-1), '又一句')
  assert.deepEqual(texts(session.items.filter((row) => !before.includes(row)).map(({ body }) => body)), ['turn completed', '又一句'], 'the new row, and the turn that ends with it; all others are the same')
})

test('a password that is only known by now is gone from what was read long before, and nothing else is sent anew', async () => {
  const items = many(PAGE * 3)
  items[20] = said(21, '用 Abc12345xyz 登录')
  const { world, contents, session, words } = scene({ items })
  await contents.open(session)
  while (session.hasOlder) await contents.older(session)
  assert.ok(words().includes('小李：用 Abc12345xyz 登录'))
  const [before, { epoch }] = [[...session.items], session]
  // Its computer brings all of it once more: in the same places, and with it what was said meanwhile.
  world.items = [...items.with(20, said(21, '用 [REDACTED:env:DB_PASS] 登录')), said(PAGE * 3 + 1, '又一句')]
  contents.heard(session, { isAnew: true })
  await settled()
  assert.ok(!JSON.stringify(session).includes('Abc12345xyz'))
  const news = session.items.filter((row) => !before.includes(row))
  assert.deepEqual(texts(news.map(({ body }) => body).filter(({ kind }) => kind !== 'turn')), ['小李：用 [REDACTED:env:DB_PASS] 登录', '小李：又一句'])
  assert.deepEqual([news[0].revision, session.epoch, words().length], [2, epoch, PAGE * 3 + 1])
})

test('14 号：抹掉密码之前发出的那一页，晚到了也不会把密码带回来', async () => {
  const items = many(PAGE * 2)
  items[4] = said(5, '用 Abc12345xyz 登录')
  for (const isFirst of [false, true]) {
    const { world, contents, session } = scene({ items: isFirst ? items.slice(0, 20) : items })
    if (!isFirst) await contents.open(session)
    let answer
    world.waits = new Promise((resolve) => { answer = resolve })
    const reading = isFirst ? contents.open(session) : contents.older(session) // answered with the old words, and late
    world.items = world.items.with(4, said(5, '用 [REDACTED:env:DB_PASS] 登录'))
    const late = world.waits
    world.waits = null
    contents.heard(session, { isAnew: true })
    await settled()
    answer()
    await late
    await reading
    await settled()
    assert.ok(JSON.stringify(session.items).includes('[REDACTED:env:DB_PASS]'), isFirst ? 'opened' : 'older')
    assert.ok(!JSON.stringify(session).includes('Abc12345xyz'), isFirst ? 'opened' : 'older')
  }
})

test('brought anew under other numbers, it begins with its last page', async () => {
  const { world, contents, session, words } = scene({ items: many(PAGE * 2) })
  await contents.open(session)
  const { epoch } = session
  world.items = many(PAGE * 3, 1000)
  contents.heard(session, { isAnew: true })
  await settled()
  assert.deepEqual([words().length, words().at(-1), session.hasOlder], [PAGE, `答 ${1000 + PAGE * 3 - 1}`, true])
  assert.notEqual(session.epoch, epoch)
})

test('an older page that comes while something new is read stays', async () => {
  const { world, contents, session, words } = scene({ items: many(PAGE * 2) })
  await contents.open(session)
  let answer
  world.waits = new Promise((resolve) => { answer = resolve })
  world.items.push(said(PAGE * 2 + 1, '又一句'))
  contents.heard(session)
  await settled()
  const news = world.waits
  world.waits = null
  await contents.older(session)
  answer()
  await news
  await settled()
  assert.deepEqual([words().length, words()[0], words().at(-1)], [PAGE * 2 + 1, '小李：问 1', '小李：又一句'])
})

test('what could not be read is read again by itself', async () => {
  const { world, contents, session, words } = scene({ items: many(2) })
  await contents.open(session)
  world.items.push(said(3, '最后一句'))
  world.fails = new ServerError(0, 'unreachable', '连不上服务器')
  contents.heard(session)
  await settled()
  assert.equal(words().at(-1), '答 2')
  world.fails = null
  await sleep(3_200)
  assert.equal(words().at(-1), '小李：最后一句')
})

test('the first words of a session that had none are seen', async () => {
  const { world, contents, session, words } = scene()
  await contents.open(session)
  assert.deepEqual(words(), [])
  world.items.push(said(1, '开始'))
  contents.heard(session)
  await settled()
  assert.deepEqual(words(), ['小李：开始'])
})

test('a result makes its step another revision of the same row', async () => {
  const { world, contents, session } = scene({ items: [said(1, '跑'), answered(2, step('a', 'Bash', { command: 'ls' }))] })
  session.state = 'working'
  await contents.open(session)
  const first = session.items.at(-1)
  world.items.push(result(3, 'a', 'a.ts'))
  contents.heard(session)
  await settled()
  const now = session.items.at(-1)
  assert.deepEqual([now.itemId, now.revision, now.body.state], [first.itemId, first.revision + 1, 'completed'])
})

test('after a rewind what was taken back is gone; one that is all new begins under another name', async () => {
  const { world, contents, session, words } = scene({ items: many(20) })
  await contents.open(session)
  const { epoch } = session
  world.items = [...many(18), said(30, '换个说法')]
  contents.heard(session)
  await settled()
  assert.deepEqual([words().slice(-2), session.epoch], [['答 18', '小李：换个说法'], epoch])
  world.items = many(5, 100)
  contents.heard(session)
  await settled()
  assert.deepEqual(words(), ['小李：问 100', '答 101', '小李：问 102', '答 103', '小李：问 104'])
  assert.notEqual(session.epoch, epoch)
})

test('what somebody writes is there at once, once, and stays the same row when it comes back from the session', async () => {
  const { world, contents, session, words } = scene({ items: many(2) })
  await contents.open(session)
  const bodies = []
  world.say = (body) => { bodies.push(body); return { repeated: false } }
  const sent = await contents.say(session, '超时改成\n多少秒', 'op-1', 'print')
  assert.deepEqual([sent.submission.dispatchState, sent.submission.payloadFingerprint], ['accepted', 'print'])
  assert.deepEqual(bodies, [{ text: '超时改成\n多少秒', messageId: 'op-1' }])
  assert.equal(words().at(-1), '超时改成\n多少秒')
  const { itemId } = session.items.at(-1)
  assert.equal(itemId, 'orca:op-1')
  // A terminal takes it as one line.
  world.items.push(said(3, '【小王】超时改成 多少秒'), answered(4, '30 秒'))
  contents.heard(session)
  await settled()
  assert.deepEqual(words().slice(-2), ['超时改成 多少秒', '30 秒'])
  assert.equal(session.items.filter((row) => row.itemId === itemId).length, 1)
  await contents.say(session, '超时改成\n多少秒', 'op-1', 'print')
  assert.equal(bodies.length, 1, 'brought again by Orca, it does not go in twice')
})

test('the same words twice are two messages, and a password that was taken out does not make a third', async () => {
  const { world, contents, session, words } = scene({ items: many(1) })
  await contents.open(session)
  await contents.say(session, '继续', 'op-1')
  await contents.say(session, '继续', 'op-2')
  await contents.say(session, '用 hunter2-secret 登录', 'op-3')
  world.items.push(said(2, '【小王】继续'), said(3, '【小王】继续'), said(4, '【小王】用 [REDACTED:password] 登录'))
  contents.heard(session)
  await settled()
  assert.deepEqual(words().slice(1), ['继续', '继续', '用 [REDACTED:password] 登录'])
  assert.deepEqual(session.items.filter(({ itemId }) => itemId.startsWith('orca:')).map(({ itemId }) => itemId), ['orca:op-1', 'orca:op-2', 'orca:op-3'])
})

test('14 号：被退回的那句，Orca 从没听说过它在路上，不会一直当它还没送完', async () => {
  const { world, contents, session, words } = scene({ items: many(2) })
  await contents.open(session)
  let answer
  world.say = () => new Promise((_, reject) => { answer = reject })
  const saying = contents.say(session, '你好', 'op-1')
  assert.deepEqual([words(), session.submissions], [['小李：问 1', '答 2'], []])
  answer(new ServerError(403, 'forbidden', '主人已经改成只能看，这条没有送进去'))
  await assert.rejects(saying, NotSent)
  assert.deepEqual([world.heard, session.submissions], [[], []])
  world.say = () => ({ repeated: false })
  await contents.say(session, '你好', 'op-2')
  assert.deepEqual([...new Set(world.heard)], ['op-2 accepted'])
})

test('14 号：以前说过同一句，再发一遍，是新的一条，不会跳到老的那里去', async () => {
  const { world, contents, session, words } = scene({ items: [said(1, '看看回调'), said(2, '【小王】继续'), answered(3, '好')] })
  await contents.open(session)
  await contents.say(session, '继续', 'op-1')
  assert.deepEqual(words(), ['小李：看看回调', '继续', '好', '继续'])
  assert.equal(session.items.at(-1).itemId, 'orca:op-1')
  world.items.push(said(4, '【小王】继续'), answered(5, '做完了'))
  contents.heard(session)
  await settled()
  assert.deepEqual(words(), ['小李：看看回调', '继续', '好', '继续', '做完了'])
  assert.equal(session.items.filter(({ itemId }) => itemId === 'orca:op-1').length, 1)
})

test('14 号：两句一样的，一句不知道送到没有、一句送到了：不会把没送到的说成送到', async () => {
  const { world, contents, session } = scene({ items: many(1) })
  const states = () => Object.fromEntries(session.submissions.map(({ clientMessageId, dispatchState }) => [clientMessageId, dispatchState]))
  await contents.open(session)
  world.say = () => { throw new ServerError(504, 'timeout', '不确定送到没有') }
  await contents.say(session, '继续', 'op-1')
  world.say = () => ({ repeated: false })
  await contents.say(session, '继续', 'op-2')
  world.items.push(said(2, '【小王】继续'))
  contents.heard(session)
  await settled()
  assert.deepEqual(states(), { 'op-1': 'unknown', 'op-2': 'accepted' })
  assert.equal(session.items.filter(({ itemId }) => itemId === 'orca:op-2').length, 1)
})

test('2 号：不知道送到没有的，过后自己弄清楚：在会话里，或者没送进去和为什么；不再送一遍', async () => {
  const { world, contents, session } = scene({ items: many(1) })
  const states = () => Object.fromEntries(session.submissions.map(({ clientMessageId, dispatchState, reason }) => [clientMessageId, [dispatchState, reason]]))
  await contents.open(session)
  world.say = () => { throw new ServerError(422, 'unsure', '不确定送到没有') }
  await contents.say(session, '第一句', 'op-1')
  await contents.say(session, '第二句', 'op-2')
  assert.deepEqual(Object.values(states()).map(([state]) => state), ['unknown', 'unknown'])
  const { length } = world.asked
  world.say = ({ messageId }) => (messageId === 'op-1' ? { hasArrived: true } : { hasArrived: false, lost: 'Claude 没有收到这句话，多半是它正好停下来问主人' })
  await sleep(5_400)
  assert.deepEqual(states(), { 'op-1': ['accepted', null], 'op-2': ['rejected', '没有送到：Claude 没有收到这句话，多半是它正好停下来问主人'] })
  assert.ok(world.asked.slice(length).filter((one) => one.startsWith('POST')).every((one) => one.endsWith('/messages/arrived')), world.asked.slice(length).join())
})

test('14 号：排着的被删掉以后又发一遍，新的那句送到，不算在删掉的那句头上', async () => {
  const { world, contents, session } = scene({ items: many(1) })
  await contents.open(session)
  world.say = () => ({ repeated: false, queued: { id: 'card-1' } })
  await contents.say(session, '继续', 'op-1')
  contents.became(session, { id: 'card-1', fate: 'withdrawn', why: '小李 把它删掉了' })
  world.say = () => { world.items.push(said(2, '【小王】继续')); return { repeated: false } }
  await contents.say(session, '继续', 'op-2')
  await settled()
  assert.deepEqual(session.submissions.map(({ dispatchState }) => dispatchState), ['rejected', 'accepted'])
})

test('14 号：Orca 没等到回音又送一次，已经在里面的那句不会出现两遍', async () => {
  // This program was started anew in between: it does not know that it brought it.
  const { world, contents, session, words } = scene({ items: [said(1, '看看回调'), said(2, '【小王】继续'), answered(3, '好')], say: () => ({ repeated: true }) })
  await contents.open(session)
  const { submission } = await contents.say(session, '继续', 'op-1')
  assert.deepEqual([words(), submission.dispatchState], [['小李：看看回调', '继续', '好'], 'accepted'])
  assert.equal(world.asked.filter((one) => one.startsWith('POST')).length, 1)
})

test('why it did not go in stands under the conversation, and the words are not taken for sent', async () => {
  const { world, contents, session, words } = scene({ items: many(2) })
  await contents.open(session)
  world.say = () => { throw new ServerError(403, 'forbidden', '你只能看这个会话') }
  await assert.rejects(contents.say(session, '你好', 'op-1'), NotSent)
  assert.deepEqual(words().slice(1), ['答 2', '没有送出去：你只能看这个会话'])
  world.say = () => { throw new ServerError(409, 'busy', '这个会话正在等它的主人确认一步操作，确认之后才能送消息') }
  await assert.rejects(contents.say(session, '你好', 'op-2'), NotSent)
  assert.equal(words().filter((one) => one.startsWith('没有送出去')).length, 1, 'only the last one')
  world.say = () => ({ repeated: false })
  await contents.say(session, '你好', 'op-3')
  assert.deepEqual(words().slice(1), ['答 2', '你好'])
})

test('a remark stands there as it was said, one at a time, and goes with the next message', async () => {
  const { world, contents, session, words } = scene({ items: many(2) })
  await contents.open(session)
  contents.remark(session, '只有小李本人能停下它。')
  assert.deepEqual([words().at(-1), world.told], ['只有小李本人能停下它。', 1])
  contents.remark(session, '只有小李本人能换模型。')
  assert.deepEqual(words().slice(1), ['答 2', '只有小李本人能换模型。'])
  assert.match(contents.refuse(session, '图片还发不过去').message, /^没有送出去：图片还发不过去$/)
  await contents.say(session, '你好', 'op-1')
  assert.deepEqual(words().slice(1), ['答 2', '你好'])
})

test('14 号：只能看的打了字，不去问服务器，说清找谁、选哪一项；能发话了，那一行就没了', async () => {
  const { world, contents, session } = scene({ items: many(2) })
  const lines = () => linesIn(session.items.map(({ body }) => body))
  session.mayWrite = false
  await contents.open(session)
  assert.deepEqual(lines(), [])
  await assert.rejects(contents.say(session, '你好', 'op-1'), NotSent)
  assert.deepEqual(lines(), ['没有送出去：你只能看。要发话，请 小李 在共享设置里选“还能往里发话”。'])
  assert.ok(!world.asked.some((one) => one.startsWith('POST')))
  assert.match(await readFile(new URL('../../src/view/logic/share-form.ts', import.meta.url), 'utf8'), new RegExp(`edit: \\{ label: '${MAY_WRITE}'`), 'it is called the same where the owner chooses it')
  session.mayWrite = true
  contents.restated(session)
  assert.deepEqual(lines(), [])
  await contents.say(session, '你好', 'op-1')
  assert.equal(world.asked.at(-1), 'POST /api/sessions/one/messages')
})

test('14 号：为什么没送进去，只写到情况变了为止', async () => {
  const { world, contents, session } = scene({ items: DEPLOY })
  const lines = () => linesIn(session.items.map(({ body }) => body))
  Object.assign(session, ASKED)
  await contents.open(session)
  world.say = () => { throw new ServerError(409, 'busy', '这个会话正在等它的主人确认一步操作，确认之后才能送消息') }
  await assert.rejects(contents.say(session, '先别部署', 'op-1'), NotSent)
  assert.equal(lines().length, 1)
  assert.match(lines()[0], /^等 小李 [^]*\n没有送出去：这个会话正在等它的主人确认/)
  Object.assign(session, { state: 'working', doing: null })
  contents.restated(session)
  assert.deepEqual(lines(), [])
})

test('14 号：末尾那一行拿掉以后，位置不往回走，不然 Orca 不收，那一行会一直留着', async () => {
  const { contents, session } = scene({ items: DEPLOY })
  const lines = () => linesIn(session.items.map(({ body }) => body))
  await contents.open(session)
  const heads = [session.head]
  for (const [change, count] of [[{ lost: '小李 的电脑没连上，现在送不到。' }, 1], [{ lost: '' }, 0], [ASKED, 1], [{ state: 'working', doing: null }, 0]]) {
    Object.assign(session, change)
    contents.restated(session)
    assert.equal(lines().length, count)
    heads.push(session.head)
  }
  assert.deepEqual(heads, heads.toSorted((one, other) => one - other))
  assert.ok(session.head >= session.items.at(-1).sequence)
})

test('14 号：收回以后再打字，说清为什么；正排着的那句还看得到', async () => {
  const { world, contents, session, words } = scene({ items: many(2) })
  await contents.open(session)
  world.say = () => ({ repeated: false, queued: { id: 'card-1' } })
  await contents.say(session, '然后部署', 'op-1')
  session.isGone = true // as names.mjs has it
  contents.withdrawn(session)
  assert.equal(words().length, 1)
  assert.match(words()[0], /不再共享这个会话了[^]*没确认送到的话：“然后部署”/)
  const asked = world.asked.length
  await assert.rejects(contents.say(session, '还在吗', 'op-2'), NotSent)
  assert.deepEqual([words(), world.asked.length], [['没有送出去：小李 不再共享这个会话了，或者它已经删掉。'], asked])
  Object.assign(session, { isGone: undefined, state: 'idle' })
  await contents.open(session)
  assert.deepEqual(words(), ['小李：问 1', '答 2'])
})

test('14 号：主人被移出团队：先说看不到了，问到了再写他已不在团队；没送到的话还在，再打字也这样说', async () => {
  const { world, contents, session, words } = scene({ items: many(2) })
  await contents.open(session)
  world.say = () => ({ repeated: false, queued: { id: 'card-1' } })
  await contents.say(session, '然后部署', 'op-1')
  world.people = world.people.filter(({ name }) => name !== '小李')
  session.isGone = true
  contents.withdrawn(session)
  assert.match(words()[0], /^小李 不再共享这个会话了/, 'at once, and nobody waits for the rest')
  const [{ itemId, revision }] = session.items
  await settled()
  assert.deepEqual(words(), ['小李 已不在团队，这个会话已经删掉。这里的内容已经收起来，这个标签可以关了。\n你写了、没确认送到的话：“然后部署”'])
  assert.deepEqual([session.items[0].itemId, session.items[0].revision], [itemId, revision + 1], 'the same line, said anew')
  await assert.rejects(contents.say(session, '还在吗', 'op-2'), NotSent)
  assert.deepEqual(words(), ['没有送出去：小李 已不在团队，这个会话已经删掉。'])
  assert.equal(world.asked.filter((one) => one.startsWith('POST ') && one.endsWith('/messages')).length, 1, 'only what was written before')
})

test('14 号：打字比问到的早，那一句也跟着换；几个会话一起没的，只问一次', async () => {
  const { world, contents, session, words } = scene({ items: many(2) })
  const other = { ...LI, id: 'two', sharedId: 'two', isGone: true }
  world.people = world.people.filter(({ name }) => name !== '小李')
  session.isGone = true
  for (const one of [session, other]) contents.withdrawn(one)
  await assert.rejects(contents.say(session, '还在吗', 'op-1'), NotSent)
  assert.deepEqual(words(), ['没有送出去：小李 不再共享这个会话了，或者它已经删掉。'])
  await settled()
  assert.deepEqual(words(), ['没有送出去：小李 已不在团队，这个会话已经删掉。'])
  assert.match(other.items[0].body.text, /^小李 已不在团队/)
  assert.equal(world.asked.filter((one) => one === 'GET /api/users').length, 1)
})

test('14 号：主人还在团队，或者问不到，就不说他走了；问的时候又共享回来，也不说', async () => {
  for (const how of ['is there', 'is not answered', 'is shared again']) {
    const { world, contents, session, words } = scene({ items: many(2) })
    if (how !== 'is there') world.people = []
    if (how === 'is not answered') world.fails = new ServerError(502, 'unreachable', '连不上')
    session.isGone = true
    contents.withdrawn(session)
    if (how === 'is shared again') session.isGone = undefined
    if (how === 'is shared again') await contents.open(session)
    await settled()
    assert.equal(words().some((one) => one.includes('已不在团队')), false, how)
    assert.equal(words().length, how === 'is shared again' ? 2 : 1, how)
  }
})

test('a command of Orca is not sent to a colleague; a path is', async () => {
  const { world, contents, session, words } = scene({ items: many(1) })
  await contents.open(session)
  let sent = 0
  world.say = () => { sent++; return {} }
  for (const command of ['/clear', '/model opus', ' /compact']) await assert.rejects(contents.say(session, command, `op${command}`), NotSent)
  assert.deepEqual([sent, words().at(-1).startsWith('「/compact」没有送出去')], [0, true])
  await contents.say(session, '/etc/hosts 里加一行', 'op-9')
  assert.equal(sent, 1)
})

test('of one that nobody knows of whether it got there, that is said, until it is seen', async () => {
  const { world, contents, session } = scene({ items: many(1) })
  await contents.open(session)
  world.say = () => { throw new ServerError(504, 'timeout', '那台电脑上的 Orca 没有及时回应，不确定送到没有') }
  const { submission } = await contents.say(session, '部署', 'op-1')
  assert.equal(submission.dispatchState, 'unknown')
  world.items.push(said(2, '【小王】部署'))
  contents.heard(session)
  await settled()
  assert.equal(session.submissions.at(-1).dispatchState, 'accepted')
})

test('one that waits is shown to wait, and then as what became of it', async () => {
  const { world, contents, session, words } = scene({ items: many(1) })
  await contents.open(session)
  world.say = () => ({ repeated: false, queued: { id: 'card-1' } })
  const { submission } = await contents.say(session, '然后部署', 'op-1')
  assert.deepEqual([submission.dispatchState, submission.handoverRecorded], ['pending', true])
  assert.ok(words().some((one) => one.startsWith('先排着')))
  contents.isBehind(session, { id: 'card-1' }, 2)
  assert.ok(words().includes('先排着，前面还有 2 条，轮到了就送进去。'))
  world.items.push(said(2, '【小王】然后部署'))
  contents.heard(session)
  await settled()
  assert.equal(session.submissions.at(-1).dispatchState, 'accepted')
  assert.ok(!words().some((one) => one.startsWith('先排着')))
  await contents.say(session, '再来', 'op-2')
  contents.became(session, { id: 'card-1', fate: 'withdrawn', why: '' })
  assert.equal(session.submissions[0].dispatchState, 'accepted', 'what is in stays in')
  world.say = () => ({ repeated: false, queued: { id: 'card-3' } })
  await contents.say(session, '第三句', 'op-3')
  contents.became(session, { id: 'card-3', fate: 'withdrawn', why: '小李 把它删掉了' })
  assert.deepEqual([session.submissions.at(-1).dispatchState, session.submissions.at(-1).reason], ['rejected', '没有送到：小李 把它删掉了'])
})

test('14 号：断线的时候排着的那句被删掉，连上以后不会一直写着排着', async () => {
  const { world, contents, session } = scene({ items: many(1) })
  await contents.open(session)
  for (const n of [1, 2]) {
    world.say = () => ({ repeated: false, queued: { id: `card-${n}` } })
    await contents.say(session, `第 ${n} 句`, `op-${n}`)
  }
  world.fates = { 'card-1': { fate: 'withdrawn', why: '小李 把它删掉了' }, 'card-2': { fate: 'waits', why: '' } }
  contents.heard(session, { isAnew: true }) // as when the line to the server is there again
  await settled()
  assert.deepEqual(session.submissions.map(({ dispatchState, reason }) => [dispatchState, reason]), [['rejected', '没有送到：小李 把它删掉了'], ['pending', null]])
})

test('of a session that is not shared any more nothing stays but a line', async () => {
  const { contents, session, words } = scene({ items: many(9) })
  session.model = 'claude-opus-5'
  await contents.open(session)
  const { epoch } = session
  contents.withdrawn(session)
  assert.equal(words().length, 1)
  assert.match(words()[0], /小李 不再共享这个会话了/)
  assert.notEqual(session.epoch, epoch)
  assert.ok(!JSON.stringify(session).includes('答 2'))
  assert.ok(!JSON.stringify(session).includes('支付回调'), 'nor its title')
  assert.equal(session.model, undefined, 'nor which model it is with')
})

test('14 号：服务器说这个会话看不到了，不等名单也马上收起来', async () => {
  for (const wasOpen of [true, false]) {
    const { world, contents, session, words } = scene({ items: many(9) })
    if (wasOpen) await contents.open(session)
    world.fails = new ServerError(404, 'not_found', '没有找到，可能已经停止共享')
    if (wasOpen) contents.heard(session)
    else await contents.open(session)
    await settled()
    assert.equal(session.isGone, true)
    assert.equal(words().length, 1)
    assert.match(words()[0], /不再共享/)
  }
  // An address that is no team server any more says nothing about who may read what.
  const { world, contents, session, words } = scene({ items: many(9) })
  await contents.open(session)
  world.fails = new ServerError(404, 'no_server', '不是团队会话服务器')
  contents.heard(session)
  await settled()
  assert.equal(words().length, 9)
})

test('14 号：收回又马上共享回来，晚到的那句“看不到了”不会把会话再收走', async () => {
  const { world, contents, session, words } = scene({ items: many(200) })
  await contents.open(session)
  let late
  world.fails = new Promise((resolve, reject) => { late = () => reject(new ServerError(404, 'not_found', '没有找到，可能已经停止共享')) })
  const reading = contents.older(session)
  await settled()
  // Meanwhile it is taken back and shared again, and the list says that it is there.
  const refusal = world.fails
  world.fails = null
  late()
  await refusal.catch(() => {})
  await reading
  await settled()
  assert.equal(session.isGone, undefined)
  assert.equal(session.title, '支付回调')
  assert.equal(words().length, 160, 'and the older page is there')
})

test('what was asked for before a session was taken back does not come in after it', async () => {
  for (const wasOpen of [false, true]) {
    const { world, contents, session, words } = scene({ items: many(9) })
    if (wasOpen) await contents.open(session)
    let answer
    world.waits = new Promise((resolve) => { answer = resolve })
    world.items.push(answered(10, '又一句'))
    const reading = wasOpen ? contents.heard(session) : contents.open(session)
    await settled()
    session.isGone = true
    contents.withdrawn(session)
    answer()
    await reading
    await settled()
    assert.equal(words().length, 1, wasOpen ? 'read on' : 'opened')
    assert.match(words()[0], /不再共享/)
  }
})

test('14 号：正在打开的时候被收回、又马上共享回来：等着的人看到的是内容，不会一直停在“不再共享”', async () => {
  const { world, contents, session, words } = scene({ items: many(2) })
  let answer
  world.waits = new Promise((resolve) => { answer = resolve })
  const opening = contents.open(session)
  await settled()
  session.isGone = true
  contents.withdrawn(session)
  session.isGone = undefined
  world.items.push(said(3, '回来了'))
  const again = contents.open(session)
  answer()
  await Promise.all([opening, again])
  assert.deepEqual(words(), ['小李：问 1', '答 2', '小李：回来了'])
  assert.equal(contents.isOpen(session), true, 'and what comes next is read')
})

test('what is said while a session is being opened is not missed', async () => {
  const { world, contents, session, words } = scene({ items: many(2) })
  let answer
  world.waits = new Promise((resolve) => { answer = resolve })
  const opening = contents.open(session)
  world.items.push(said(3, '等等'))
  contents.heard(session)
  answer()
  await opening
  assert.equal(words().at(-1), '答 2')
  await settled()
  assert.equal(words().at(-1), '小李：等等')
})

test('shared again, it is read as any other, and nothing says any more that it is not', async () => {
  const { contents, session, words } = scene({ items: many(2) })
  await contents.open(session)
  session.isGone = true
  contents.withdrawn(session)
  session.isGone = undefined
  await contents.open(session)
  assert.deepEqual(words(), ['小李：问 1', '答 2'])
})

test('for the row on the left nothing is read of the conversation', () => {
  const { world, contents, session } = scene({ items: many(3) })
  session.state = 'waiting'
  contents.glance(session, { preview: { from: 'agent', text: '改好了' }, doing: { name: 'Bash', about: 'npm run deploy' } })
  assert.deepEqual([session.said, session.asks, session.items, world.asked], ['改好了', { tool: 'Bash', input: 'npm run deploy' }, [], []])
})
