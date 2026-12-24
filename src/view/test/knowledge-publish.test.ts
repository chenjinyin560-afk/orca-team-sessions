/**
 * What was found at night, on screen: an administrator sees on one page what is different, takes the tick off what is not to go out, and
 * presses once; anybody else says what is wrong with one; and what a session has used is one line. The worker is a stand-in.
 *
 * Behind each test stands what it guards, of the four points that were settled with the prototype (`publish 1` to `publish 4`).
 */
import { afterEach, assert, test } from 'orca/testing'
import type { Coming, Deed, Entry, Fields, KnowledgePage, Proposal, SkillShown } from '../../knowledge/protocol'
import type { Status } from '../../protocol'
import { admin, bob, fail, joined, NOON, open, opening, sample, type Answers, type Page } from './kit'
import { pageOf, text, turn } from './talk'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const FIELDS: Fields = { when: '看到 port 5433 already in use', do: 'make db-stop，再跑一遍', good: '同一条命令不再报这个错', repository: '', kind: '坑和解法' }
const entry = (about: Partial<Entry> = {}): Entry => ({
  ...FIELDS, id: 17, rev: 4, state: 'on', isCuring: false, sure: null, origin: 'hand', by: bob, at: NOON, places: [], rank: 0, counts: { looked: 0, useful: 0, wrong: 0 }, wrong: null, cured: null, trial: null, doubt: null, ...about
})
const found = (id: number, about: Partial<Proposal> = {}): Proposal => ({
  ...FIELDS, id, when: `第 ${id} 种报错`, isOwn: false, by: null, at: NOON, isOutdated: false, runId: 1, what: 'new', entries: [], sure: 'high', why: '碰到两次', places: [], people: 1, doubts: [], editedBy: null, seal: `seal-${id}`, ...about
})
const skill = (about: Partial<SkillShown> = {}): SkillShown => ({ version: 6, now: null, before: null, draft: '', ...about })
/** What the server says comes of just these: a line in the list of the skill for each. */
const comes = ({ ids }: { ids: number[] }): Coming => ({
  ids, version: ids.length > 0 ? 7 : null, lines: ids.map((id) => ({ how: 'in', line: `第 ${id} 种报错的目录` })), hasWords: false, why: '', seal: `of ${ids.join()}`
})
const known = (about: Partial<KnowledgePage> = {}): KnowledgePage => ({
  entries: [entry()], proposals: [], roots: [], version: null, ideas: [], kinds: ['坑和解法'], repositories: [], skill: skill(),
  night: { isOn: true, at: '02:00', times: ['02:00'], sessions: 40, monthly: { dollars: 30, tokens: 50 }, model: '', agent: { kind: 'claude', name: 'Claude', state: 'ok', unit: 'dollars', isPlan: false, by: bob, at: NOON }, now: null, last: null, isFirst: false, month: { spent: 1, isOver: false }, admins: ['博'] },
  ...about
})

/** 安 opens the panel, and in it 知识. */
async function opens(status: Status, what: KnowledgePage, special: Answers = {}): Promise<Page> {
  const seen = { ...status, blocks: ['knowledge'] }
  const opened = await open({ answers: sample({ 'panel.open': opening(seen), 'team.status': seen, 'knowledge.page': what, 'knowledge.coming': comes, 'knowledge.reading': [], 'knowledge.agent': fail('refused', '没有'), 'cli.drafts.list': [], ...special }) })
  await opened.click('知识')
  return opened
}
const deeds = () => page.asked.filter(([name]) => name === 'knowledge.do').map(([, input]) => input as Deed)
const ticks = () => [...page.root.querySelectorAll<HTMLInputElement>('.knowledge-card input[type=checkbox]')]
const button = (words: string) => [...page.root.querySelectorAll('button')].find((one) => one.textContent?.trim() === words) as HTMLButtonElement | undefined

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

test('what has no tick does not go out, and the page says so; without any there is nothing to press', async () => {
  // Guards: publish 1 (不勾的不发).
  page = await opens(admin, known({ proposals: [found(1), found(2)] }), { 'knowledge.do': { count: 1 } })
  await page.click('[aria-label="发布这一处：新的，第 1 种报错"]')
  assert.ok(page.shows('没勾的 1 处不发，还留在这里。') && page.shows('不发'), page.text())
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
  assert.ok(page.shows('发布了 1 处，大家的 AI 下次就用新的'), page.text())
})

test('what somebody says is wrong, or has changed since, goes out only once an administrator has ticked it', async () => {
  // Guards: publish 2 (别人说的“不对”写在管理员那张卡上), publish 1.
  page = await opens(admin, known({ proposals: [found(1, { doubts: [{ by: '博', isMine: false, why: '没说清楚' }] }), found(2, { isOutdated: true }), found(3)] }))
  assert.ok(page.shows('博 说不对：没说清楚'), page.text())
  assert.deepEqual(ticks().map(({ checked }) => checked), [false, false, true])
  assert.ok(button('发布 1 处'))
  await page.click('[aria-label="发布这一处：新的，第 1 种报错"]')
  assert.ok(button('发布 2 处'))
})

test('an administrator puts one right on its card: it is not published by that, and goes out with the others', async () => {
  // Guards: publish 1 (改好了，发布的时候一起).
  let isRight = false
  page = await opens(admin, known(), {
    'knowledge.page': () => known({ proposals: [found(1, isRight ? { do: '先停掉，再起', editedBy: '安' } : { doubts: [{ by: '博', isMine: false, why: '没说清楚' }] })] }),
    'knowledge.do': () => { isRight = true; return {} }
  })
  await page.click('改一下')
  assert.ok(page.shows('博 说不对：没说清楚'), 'what it is about stays in sight')
  await page.type('[aria-label="照这个做"]', '先停掉，再起')
  await page.click('改好了')
  assert.deepEqual(deeds(), [{ do: 'putRight', id: 1, fields: { ...FIELDS, when: '第 1 种报错', do: '先停掉，再起' }, seal: 'seal-1' }])
  assert.ok(page.shows('改好了，发布的时候一起') && ticks()[0]!.checked && button('发布 1 处'), page.text())
})

test('two administrators put the same one right: the second one chooses where both have written, and what they send then is about what they have seen', async () => {
  // Guards: review #6 (别人刚改的不被盖掉).
  let isTheirs = false
  page = await opens(admin, known(), {
    'knowledge.page': () => known({ proposals: [found(1, isTheirs ? { do: '晨改的办法', seal: 'theirs', doubts: [{ by: '博', isMine: false, why: '没说清楚' }] } : {})] }),
    'knowledge.do': (deed: Deed) => {
      if (deed.do === 'putRight' && deed.seal === 'theirs') return {}
      isTheirs = true
      return fail('refused', '刚有新的改动，再看一眼')
    }
  })
  await page.click('改一下')
  await page.type('[aria-label="照这个做"]', '安改的办法')
  await page.click('改好了')
  assert.ok(page.shows('晨改的办法') && page.shows('博 说不对：没说清楚') && button('改好了')?.disabled, page.text())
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

test('anybody else reads that it waits, has no tick and nothing to publish, and says in one press what is wrong with one', async () => {
  // Guards: publish 2 (别人看昨晚整理的，能说“不对”).
  page = await opens(joined, known({ proposals: [found(1), found(2, { doubts: [{ by: '安', isMine: true, why: '过时了' }] })] }), { 'knowledge.do': {} })
  assert.ok(page.shows('整理出 2 处，等管理员发布') && page.shows('你 说不对：过时了'), page.text())
  assert.deepEqual([ticks().length, button('发布 2 处'), button('都不要'), page.shows('看一眼有没有人名')], [0, undefined, undefined, false])
  assert.equal([...page.root.querySelectorAll('.knowledge-card button')].filter((one) => one.textContent === '不对').length, 1, 'they have said it of the other one')
  await page.click('不对')
  assert.deepEqual(deeds(), [], 'they are asked what first')
  await page.click('没说清楚')
  assert.deepEqual(deeds(), [{ do: 'doubt', id: 1, why: '没说清楚' }])
  assert.ok(page.shows('记下了，管理员看得到'), page.text())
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

test('it is called 发布 wherever something goes out to the team; whoever is no administrator proposes it', async () => {
  // Guards: publish 4 (统一成“发布”).
  const proposed = found(3, { by: bob, runId: null })
  const own = found(4, { isOwn: true, runId: null })
  page = await opens(admin, known({ proposals: [proposed, own, found(1)] }))
  await page.click('记一条')
  assert.ok([...page.root.querySelectorAll('button')].filter((one) => one.textContent === '发布').length === 3 && button('退回'), page.text())
  assert.ok(!page.shows(/收下|记下来|正在存/), page.text())
  page.close()
  page = await opens(joined, known({ proposals: [own] }))
  await page.click('记一条')
  assert.equal([...page.root.querySelectorAll('button')].filter((one) => one.textContent === '提给管理员').length, 2)
})

test('what a session has used of it is one line; opened, each is there with whether it was of any use', async () => {
  // Guards: publish 3 (合成一行“用了 2 条团队知识”，点开是哪几条，各能说有用或不对).
  const entries = [entry(), entry({ id: 23, when: '要登录预发', do: '先跑 make login' }), entry({ id: 30, when: '别的' })]
  page = await opens(joined, known({ entries }), {
    'session.page': pageOf([turn('t1', '再跑一遍', { steps: [text('用了团队知识 #17。先停掉再起。'), text('用了团队知识 #23，登上了。')] })]),
    'knowledge.usedIn': [{ id: 17, when: FIELDS.when, do: FIELDS.do, state: 'on', mine: null }], 'knowledge.do': {}
  })
  await page.click('会话')
  await page.click('[data-key="s1"]')
  assert.ok(page.shows('用了 2 条团队知识') && !page.shows('要登录预发 →'), page.text())
  await page.click('用了 2 条团队知识')
  assert.ok(page.shows(`${FIELDS.when} →`) && page.shows('要登录预发 → 先跑 make login') && !page.shows('别的 →'), page.text())
  await page.click('有用')
  assert.deepEqual(deeds().map((deed) => [deed.do, 'id' in deed && deed.id]), [['useful', 17]])
  assert.ok(page.shows('记下了，今晚整理时看得到'), page.text())
  await page.click('不对')
  assert.deepEqual(deeds().map((deed) => [deed.do, 'id' in deed && deed.id])[1], ['wrong', 23])
})
