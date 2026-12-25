/**
 * What was found at night, on screen: an administrator sees on one page what is different, takes the tick off what is not to go out, and
 * presses once; anybody else reads it; and what a session has used is one line. The worker is a stand-in.
 *
 * Behind each test stands what it guards, of the four points that were settled with the prototype (`publish 1` to `publish 4`).
 */
import { afterEach, assert, test } from 'orca/testing'
import type { Deed } from '../../knowledge/protocol'
import { admin, fail, joined, type Page } from './kit'
import { buttonOn, comes, deedsOn, entry, FIELDS, found, known, night, opens, run, skill } from './knowledge-kit'
import { pageOf, text, turn } from './talk'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})
const deeds = () => deedsOn(page)
const button = (words: string) => buttonOn(page, words)
const ticks = () => [...page.root.querySelectorAll<HTMLInputElement>('.knowledge-card input[type=checkbox]')]

test('an administrator: all of it is ticked, one press publishes it, and before that they read what to look for and what will be different', async () => {
  // Guards: publish 1 (一页看完差别，一个“发布 N 处”；“看一眼有没有人名、客户、地址”).
  page = await opens(admin, known({ proposals: [found(1), found(2, { what: 'out', entries: [17] })] }), { 'knowledge.do': { undo: 'u1', count: 2, version: 7 } })
  assert.ok(page.shows('整理出 2 处') && page.shows('看一眼有没有人名、客户、地址') && page.shows('“团队知识”换成第 7 版。'), page.text())
  await page.click('差在哪')
  assert.deepEqual([...page.root.querySelectorAll('.note .knowledge-in, .note .knowledge-was')].map((one) => one.textContent), ['第 1 种报错的目录', '第 2 种报错的目录'])
  await page.click('发布 2 处')
  assert.deepEqual(deeds(), [{ do: 'publish', seen: { 1: 'seal-1', 2: 'seal-2' }, skill: 'of 1,2' }])
  assert.ok(page.shows('发布了，“团队知识”现在是第 7 版') && page.find('撤销'), page.text())
})

test('nothing of a night is wanted: that is one press, and there is one to take it back', async () => {
  // Guards: publish 1 (“都不要”按了能撤销).
  page = await opens(admin, known({ proposals: [found(1), found(2)] }), { 'knowledge.do': { undo: 'u2', count: 2 } })
  await page.click('都不要')
  assert.ok(page.shows('都不要，还用现在这一版'), page.text())
  await page.click('撤销')
  assert.deepEqual(deeds(), [{ do: 'leaveAll', seen: { 1: 'seal-1', 2: 'seal-2' }, draft: '', why: '' }, { do: 'undo', undo: 'u2' }])
})

test('what has no tick does not go out, and the page says so; without any there is nothing to press', async () => {
  // Guards: publish 1 (不勾的不发).
  page = await opens(admin, known({ proposals: [found(1), found(2)] }), { 'knowledge.do': { count: 1 } })
  await page.click('[aria-label="发布这一处：新的，第 1 种报错"]')
  assert.ok(page.shows('没勾的 1 处不发，还留在这里，最多留 7 天。') && page.shows('不发'), page.text())
  await page.click('差在哪')
  assert.ok(!page.shows('第 1 种报错的目录') && page.shows('第 2 种报错的目录'), page.text())
  await page.click('[aria-label="发布这一处：新的，第 2 种报错"]')
  assert.equal(button('发布')?.disabled, true)
  await page.click('[aria-label="发布这一处：新的，第 2 种报错"]')
  await page.click('发布 1 处')
  assert.deepEqual(deeds(), [{ do: 'publish', seen: { 2: 'seal-2' }, skill: 'of 2' }])
})

test('only what an entry says is another: the page says that the skill stays as it is', async () => {
  // Guards: publish 1 (只改内容、目录没变的，技能不出新版).
  page = await opens(admin, known({ proposals: [found(1, { what: 'change', entries: [17] })] }), { 'knowledge.coming': { ...comes({ ids: [1] }), version: null, lines: [] }, 'knowledge.do': { count: 1, version: 0 } })
  assert.ok(page.shows('只改了内容，“团队知识”还是第 6 版。') && !page.find('差在哪'), page.text())
  await page.click('发布 1 处')
  assert.ok(page.shows('发布了 1 处，装了“团队知识”的 AI 下次就用新的'), page.text())
})

test('64 号：第一次发布时写明每个人要自己点一下安装，不说电脑上自己会有；还没有它的时候，“全部”里也这样说', async () => {
  const first = '每个人第一次要自己在“技能”里点一下“安装”，以后自动换新版。'
  page = await opens(admin, known({ proposals: [found(1)], skill: skill({ version: 0 }) }), { 'knowledge.coming': { ...comes({ ids: [1] }), version: 1 } })
  assert.ok(page.shows('技能“团队知识”有了第 1 版。') && page.shows(first) && !page.shows('自己会有') && !page.shows('下次就用新的'), page.text())
  await page.click('全部')
  assert.ok(page.shows(first) && !page.shows('自己会有'), page.text())
})

test('an administrator puts one right on its card: it is not published by that, and goes out with the others', async () => {
  // Guards: publish 1 (改好了，发布的时候一起).
  let isRight = false
  page = await opens(admin, known(), {
    'knowledge.page': () => known({ proposals: [found(1, isRight ? { do: '先停掉，再起', editedBy: '安', seal: 'right' } : {})] }),
    'knowledge.do': () => { isRight = true; return {} }
  })
  await page.click('改一下')
  await page.type('[aria-label="照这个做"]', '先停掉，再起')
  await page.click('改好了')
  assert.deepEqual(deeds(), [{ do: 'putRight', id: 1, fields: { ...FIELDS, when: '第 1 种报错', do: '先停掉，再起' }, seal: 'seal-1' }])
  assert.ok(page.shows('改好了，发布的时候一起') && ticks()[0]!.checked && button('发布 1 处'), page.text())
})

test('two administrators put the same one right: the second one chooses where both have written, and what they send then is about what they have seen', async () => {
  // Guards: review #6 (别人刚改的不被盖掉).
  let isTheirs = false
  page = await opens(admin, known(), {
    'knowledge.page': () => known({ proposals: [found(1, isTheirs ? { do: '晨改的办法', seal: 'theirs' } : {})] }),
    'knowledge.do': (deed: Deed) => {
      if (deed.do === 'putRight' && deed.seal === 'theirs') return {}
      isTheirs = true
      return fail('refused', '刚有新的改动，再看一眼')
    }
  })
  await page.click('改一下')
  await page.type('[aria-label="照这个做"]', '安改的办法')
  await page.click('改好了')
  assert.ok(page.shows('晨改的办法') && button('改好了')?.disabled, page.text())
  await page.click('用我的')
  await page.click('改好了')
  assert.deepEqual(deeds().map((deed) => deed.do === 'putRight' && [deed.seal, deed.fields.do]), [['seal-1', '安改的办法'], ['theirs', '安改的办法']])
})

test('the agent would have the skill say something else, and found nothing besides: that alone is looked at and published', async () => {
  // Guards: publish 1 (技能新的说法也只在这里发布).
  page = await opens(admin, known({ skill: skill({ draft: 'as written' }) }), {
    'knowledge.coming': { ids: [], version: 7, hasWords: true, why: '三个会话报错以后没有来查', lines: [{ how: 'in', line: '什么时候来查：一条命令报错的时候' }], seal: 'the words' }, 'knowledge.do': { version: 7 }
  })
  assert.ok(page.shows('整理的 AI 改了技能“团队知识”的说法') && page.shows('为什么改说法：三个会话报错以后没有来查') && page.shows('什么时候来查：一条命令报错的时候'), page.text())
  await page.click('发布')
  assert.deepEqual(deeds(), [{ do: 'publish', seen: {}, skill: 'the words' }])
})

test('something is another by the time that they press: it is not published, they read that, and see how it is now', async () => {
  // Guards: review #6, #10 (发出去的就是看过的那一版).
  let isNew = false
  page = await opens(admin, known(), {
    'knowledge.page': () => known({ proposals: [found(1, isNew ? { do: '晨改的办法', seal: 'another' } : {})], skill: skill({ draft: 'as written' }) }),
    'knowledge.do': () => { isNew = true; return fail('refused', '刚有新的改动，再看一眼') }
  })
  await page.click('发布 1 处')
  assert.ok(page.shows('刚有新的改动，再看一眼') && page.shows('晨改的办法'), page.text())
  await page.click('不要')
  assert.deepEqual(deeds().at(-1), { do: 'leaveAll', seen: { 1: 'another' }, draft: 'as written', why: '' })
})

test('what comes of it cannot be read: nothing can be published before that, and it can be read again', async () => {
  // Guards: review #6.
  let isThere = false
  page = await opens(admin, known({ proposals: [found(1)] }), { 'knowledge.coming': (asked: { ids: number[] }) => (isThere ? comes(asked) : fail('unreachable', '连不上团队服务器')) })
  assert.equal(button('发布 1 处')?.disabled, true)
  isThere = true
  await page.click('重试')
  assert.equal(button('发布 1 处')?.disabled, false)
})

test('what has changed since goes out only once an administrator has ticked it; and that tick is for what stood there, not for other words', async () => {
  // Guards: publish 1; function #4 (提前勾过，内容变了还带着旧勾).
  let now = found(1, { isOutdated: true })
  page = await opens(admin, known(), { 'knowledge.page': () => known({ proposals: [now, found(3)] }) })
  assert.deepEqual(ticks().map(({ checked }) => checked), [false, true])
  await page.click('[aria-label="发布这一处：新的，第 1 种报错"]')
  assert.ok(button('发布 2 处'))
  now = found(1, { isOutdated: true, do: '晨改的办法', seal: 'another' })
  await page.post({ what: 'page', page: 'knowledge' })
  await page.tick(5_000)
  assert.deepEqual([page.shows('晨改的办法'), ticks().map(({ checked }) => checked)], [true, [false, true]])
})

test('anybody else reads what was found, and that it waits for an administrator: there is nothing on it to press', async () => {
  // Guards: what was decided (其他人只查、用到会话里).
  page = await opens(joined, known({ proposals: [found(1), found(2)] }))
  assert.ok(page.shows('整理出 2 处，等管理员发布'), page.text())
  assert.deepEqual([ticks().length, button('发布 2 处'), button('都不要'), page.shows('看一眼有没有人名'), page.root.querySelectorAll('.knowledge-card button').length], [0, undefined, undefined, false, 0])
})

test('something is not wanted, and why does not get through: the words are there still, and go with the next press', async () => {
  // Guards: function #11, for the one reason that is asked for still.
  const answers: unknown[] = [{ undo: 'u1' }, fail('unreachable', '连不上团队服务器'), {}]
  page = await opens(admin, known({ proposals: [found(1), found(2)] }), { 'knowledge.do': () => answers.shift() })
  await page.click('不要')
  await page.click('太琐碎')
  const typed = () => page.root.querySelector<HTMLInputElement>('input[aria-label="为什么"]')
  assert.ok(!page.shows('记下了') && page.shows('连不上团队服务器') && typed()?.value === '太琐碎', page.text())
  await page.click('说完了')
  assert.ok(page.shows('记下了，整理的 AI 看得到') && !typed(), page.text())
  assert.deepEqual(deeds().map((deed) => deed.do === 'leave' && [deed.id, deed.why]), [[1, ''], [1, '太琐碎'], [1, '太琐碎']])
})

test('a run that did not come to its end: how much was written by then, and one press puts it where that of any other night is looked at', async () => {
  // Guards: what was decided (上次没整理完，已经写好 N 处 → 看差别).
  let isIn = false
  const cut = (written: number) => night({ last: run({ state: 'failed', why: '没有写出结果', written }) })
  page = await opens(admin, known(), { 'knowledge.page': () => known(isIn ? { proposals: [found(1)], night: cut(0) } : { night: cut(1) }), 'knowledge.do': () => { isIn = true; return { count: 1 } } })
  assert.ok(page.shows('上次没整理完，已经写好 1 处。'), page.text())
  await page.click('看差别')
  assert.ok(button('发布 1 处') && !page.shows('已经写好'), page.text())
})

test('待办 has one row for all that was found, for administrators alone; what is looked at there leads to 知识', async () => {
  // Guards: what was decided (待办里知识只留“整理出新知识”这一行).
  page = await opens(admin, known({ proposals: [found(1), found(2)], night: night({ last: run() }) }))
  await page.click('待办')
  assert.ok(page.shows('整理出 2 处知识，等你发布'), page.text())
  await page.click('看差别')
  assert.ok(button('发布 2 处'))
  page.close()
  page = await opens(joined, known({ proposals: [found(1)] }))
  await page.click('待办')
  assert.ok(!page.shows('处知识'), page.text())
})

test('what a session has used of it is one line; opened, each leads to its entry, and nothing is asked about it', async () => {
  // Guards: publish 3, as it was decided since (只能点开看，不评价).
  page = await opens(joined, known({ entries: [entry(), entry({ id: 23, when: '要登录预发', do: '先跑 make login' }), entry({ id: 30, when: '别的' })] }), {
    'session.page': pageOf([turn('t1', '再跑一遍', { steps: [text('用了团队知识 #17。先停掉再起。'), text('用了团队知识 #23，登上了。')] })]), 'knowledge.usedIn': [{ id: 17, when: FIELDS.when, do: FIELDS.do }], 'knowledge.entry': fail('refused', '没有')
  })
  await page.click('会话')
  await page.click('[data-key="s1"]')
  assert.ok(page.shows('用了 2 条团队知识') && !page.shows('要登录预发 →'), page.text())
  await page.click('用了 2 条团队知识')
  assert.ok(page.shows(`${FIELDS.when} →`) && page.shows('要登录预发 → 先跑 make login') && !page.shows('别的 →'), page.text())
  assert.deepEqual([button('有用'), button('不对')], [undefined, undefined])
  await page.click('要登录预发 → 先跑 make login')
  assert.ok(button('用到会话里'), page.text())
})
