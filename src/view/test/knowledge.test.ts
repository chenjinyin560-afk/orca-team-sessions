/**
 * 知识 on screen, apart from what is published (`knowledge-publish.test.ts`): what is found and read, the versions of one entry, what has to be
 * chosen when two have changed the same, the standard that everybody writes at, and the page about the nights. The worker is a stand-in.
 *
 * Behind each test stands what it guards: the review of this block by its number (`codex #11`; `last #4` for the last one), or
 * a line of what was to be tested when it was handed over (`handover`).
 */
import { afterEach, assert, test } from 'orca/testing'
import type { AgentDeed, Deed, EntryChange, EntryDetail, StandardPage, Texts } from '../../knowledge/protocol'
import { admin, bob, fail, joined, NOON, type Page } from './kit'
import { buttonOn, deedsOn, entry, FIELDS, known, night, opens, run } from './knowledge-kit'
import { pageOf, text, turn } from './talk'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const deeds = () => deedsOn(page)
const boxOf = (label: string) => page.root.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`)
const button = (words: string) => buttonOn(page, words)
const buttons = (words: string) => [...page.root.querySelectorAll('button')].filter((one) => one.textContent?.trim() === words)

// ----- all that is known -----

const LOGIN = entry({ id: 23, when: '要登录预发', do: '先跑 make login', repository: 'git.example.com/shop/web' })
const written = (id: number, about: Partial<EntryChange> = {}): EntryChange => ({ ...FIELDS, id, version: id, at: NOON - (10 - id) * 86_400_000, userId: bob.id, name: bob.name, words: '发布了 1 处', state: 'on', ...about })
const detail = (about: Partial<EntryDetail> = {}): EntryDetail => ({ ...entry(), usedBy: [], history: [written(1)], ...about })

test('under heads that say what it is about; a search goes over all of it, and where nothing is found there is one press to be rid of the words', async () => {
  // Guards: the picture that he took (按主题分组，搜问题和做法).
  page = await opens(joined, known({ entries: [entry(), LOGIN], groups: [{ name: '本地环境', repository: '', ids: [17] }, { name: '登录和权限', repository: LOGIN.repository, ids: [23] }] }))
  assert.ok(page.shows('本地环境') && page.shows('登录和权限') && page.shows('web') && page.shows(FIELDS.do), page.text())
  await page.type('[aria-label="搜知识"]', 'make login')
  assert.ok(page.shows('要登录预发') && !page.shows('本地环境'), page.text())
  await page.type('[aria-label="搜知识"]', '没有的')
  await page.click('清掉搜索')
  assert.ok(page.shows('本地环境') && page.shows('要登录预发'), page.text())
})

test('a member reads one, where it is from and who has used it, and takes it into a session; there is nothing else to press on it', async () => {
  // Guards: 知识只有一个来源；普通成员：查、看全文、“用到会话里”.
  const place = { sessionId: 's1', title: '修登录', agent: { kind: 'claude', name: 'Claude' } }
  page = await opens(joined, known(), { 'knowledge.entry': detail({ places: [{ ...place, seq: 1, quote: 'port 5433' }], usedBy: [{ ...place, sessionId: 's2', title: '找回密码' }] }) })
  await page.click(FIELDS.when)
  assert.ok(page.shows('本地环境 · 第 1 版') && page.shows('从哪个会话整理出来的') && page.shows('修登录') && page.shows('用过它的会话 1') && page.shows('找回密码'), page.text())
  assert.ok(button('用到会话里') && !button('更多') && !page.shows('每一版改了什么'), page.text())
  for (const gone of ['记一条', '有用', '不对', '提个改法', '照这条查一遍']) assert.ok(!page.shows(gone), gone)
})

test('an administrator reads what each version has changed, looks at what it said then, and has this one alone go back to it', async () => {
  // Guards: the picture that he took (每一版改了什么，退回这一版); 撤下.
  page = await opens(admin, known(), { 'knowledge.entry': detail({ history: [written(3, { do: '换一个端口' }), written(2), written(1, { good: '不报了' })] }), 'knowledge.do': { undo: 'u1' } })
  await page.click(FIELDS.when)
  assert.ok(page.shows('改了“照这个做”') && page.shows('改了“怎样算成了”') && page.shows('第一版') && page.shows('现在用的'), page.text())
  await page.click('第一版')
  assert.ok(page.shows('不报了'), page.text())
  assert.equal(buttons('退回这一版').length, 2)
  buttons('退回这一版')[1]!.click()
  await page.tick(0)
  assert.deepEqual(deeds(), [{ do: 'back', id: 17, to: 1, rev: 4 }])
  assert.ok(page.shows('退回去了') && button('撤销'), page.text())
  await page.click('更多')
  await page.click('撤下')
  assert.deepEqual(deeds().at(-1), { do: 'withdraw', id: 17 })
})

test('one that was taken out while somebody reads it: the page says so, and it cannot be taken into a session', async () => {
  // Guards: function review of 知识 #6 (停用以后还能发出去).
  page = await opens(joined, known(), { 'knowledge.entry': detail({ state: 'no' }) })
  await page.click(FIELDS.when)
  assert.ok(page.shows('已撤下') && button('用到会话里')?.disabled, page.text())
})

test('what a session has used of it is one line; opened, each leads to its entry, and nothing is asked about it', async () => {
  // Guards: publish 3, as it was decided since (只能点开看，不评价).
  page = await opens(joined, known({ entries: [entry(), LOGIN, entry({ id: 30, when: '别的' })] }), {
    'session.page': pageOf([turn('t1', '再跑一遍', { steps: [text('用了团队知识 #17。先停掉再起。'), text('用了团队知识 #23，登上了。')] })]), 'knowledge.entry': fail('refused', '没有')
  })
  await page.click('会话')
  await page.click('[data-key="s1"]')
  assert.ok(!page.asked.some(([name]) => name === 'knowledge.usedIn'), 'it is what the agent says there, and asked of nobody')
  assert.ok(page.shows('用了 2 条团队知识') && !page.shows('要登录预发 →'), page.text())
  await page.click('用了 2 条团队知识')
  assert.ok(page.shows(`${FIELDS.when} →`) && page.shows('要登录预发 → 先跑 make login') && !page.shows('别的 →'), page.text())
  assert.deepEqual([button('有用'), button('不对')], [undefined, undefined])
  await page.click('要登录预发 → 先跑 make login')
  assert.ok(button('用到会话里'), page.text())
})

// ----- two at once -----

/** 安 changes 17, and meanwhile somebody else has: `now` is what it says by then. */
async function changes(mine: Partial<Texts>, now: Partial<Texts>): Promise<void> {
  let isChanged = false
  page = await opens(admin, known(), {
    'knowledge.entry': fail('refused', '没有'), 'knowledge.page': () => known({ entries: [entry(isChanged ? { ...now, rev: 5 } : {})] }),
    'knowledge.do': (deed: Deed) => {
      if (deed.do !== 'edit' || deed.rev === 5) return { undo: null }
      isChanged = true
      return fail('refused', '你写的这会儿，别人也改了“照这个做”。看看他写的，挑一个')
    }
  })
  await page.click(FIELDS.when)
  await page.click('更多')
  await page.click('改字')
  const LABELS: Record<keyof Texts, string> = { when: '什么时候', do: '照这个做', good: '怎样算成了' }
  for (const [name, words] of Object.entries(mine)) await page.type(`[aria-label="${LABELS[name as keyof Texts]}"]`, words)
  await page.click('保存')
}

test('both have changed the same field: both are on screen, nothing can be saved before one is chosen, and mine goes on from there', async () => {
  // Guards: codex #11 (第二次保存盖掉对方刚改的).
  await changes({ do: '乙的办法', good: '乙看到的' }, { do: '甲的办法' })
  assert.ok(page.shows('甲的办法') && boxOf('照这个做')?.value === '乙的办法', page.text())
  assert.equal(button('保存')?.disabled, true)
  await page.click('用我的')
  assert.equal(button('保存')?.disabled, false)
  await page.click('保存')
  const [, second] = deeds() as Extract<Deed, { do: 'edit' }>[]
  assert.deepEqual([second!.rev, second!.fields.do, second!.fields.good], [5, '乙的办法', '乙看到的'])
})

test('theirs is chosen: it stands in the field, and what this person has changed elsewhere stays', async () => {
  // Guards: codex #11.
  await changes({ do: '乙的办法', good: '乙看到的' }, { do: '甲的办法' })
  await page.click('用他的')
  assert.deepEqual([boxOf('照这个做')?.value, boxOf('怎样算成了')?.value, page.find('用他的')], ['甲的办法', '乙看到的', null])
})

test('a field that this person has not touched has what somebody else wrote meanwhile, and is not asked about', async () => {
  // Guards: codex #11.
  await changes({ do: '乙的办法' }, { do: '甲的办法', good: '甲看到的' })
  assert.equal(boxOf('怎样算成了')?.value, '甲看到的')
})

// ----- the standard -----

const HEADINGS: StandardPage['headings'] = [{ id: 'keep', name: '留什么', about: '一行一种' }, { id: 'leave', name: '不留什么', about: '碰到这些，AI 就不提。' }]
const standard = (leave = '- 今天的进度'): StandardPage => ({ standard: { keep: '- 坑和解法：说明', leave, shape: '', focus: '', good: '', bad: '' }, additions: [{ repository: 'git.example.com/shop/web', text: '价格以分为单位' }], headings: HEADINGS })
const NO_HISTORY = { changes: [], hasMore: false }

test('a member writes one section anew: that alone goes out, with what stood there before; and whatever is written, no password and nothing personal is kept', async () => {
  // Guards: what was decided (标准：团队的人都能改，有历史，能退回；“不管怎么改，密码和个人信息都不会记。”).
  page = await opens(joined, known(), { 'knowledge.standard': standard(), 'knowledge.standardHistory': NO_HISTORY, 'knowledge.do': {} }, '标准')
  assert.ok(page.shows('所有仓库') && page.shows('价格以分为单位'), page.text())
  await page.click('所有仓库')
  assert.ok(page.shows('不管怎么改，密码和个人信息都不会记。') && page.shows('装好时就有的'), page.text())
  await page.click('改“2. 不留什么”')
  assert.equal(button('保存')?.disabled, true, 'nothing is another yet')
  await page.type('[aria-label="2. 不留什么"]', '- 今天的进度\n- 只跑一次的命令')
  await page.click('保存')
  assert.deepEqual(deeds(), [{ do: 'saveStandard', repository: '', section: 'leave', text: '- 今天的进度\n- 只跑一次的命令', was: '- 今天的进度' }])
  assert.ok(!boxOf('2. 不留什么'), page.text())
})

test('what is typed on while a section is being saved is not thrown away: the box stays open with it, nothing is said of anybody else, and it goes out with the next press', async () => {
  // Guards: the review of 知识 on 2026-12-25, #10.
  let stands = '- 今天的进度'
  let answer = () => {}
  page = await opens(joined, known(), {
    'knowledge.standard': () => standard(stands), 'knowledge.standardHistory': NO_HISTORY,
    'knowledge.do': (deed: Deed) => new Promise((resolve) => {
      answer = () => {
        if (deed.do === 'saveStandard') stands = deed.text
        resolve({})
      }
    })
  }, '标准')
  await page.click('所有仓库')
  await page.click('改“2. 不留什么”')
  await page.type('[aria-label="2. 不留什么"]', '- 今天的进度\n- 只跑一次的命令\n')
  await page.click('保存')
  await page.type('[aria-label="2. 不留什么"]', '- 今天的进度\n- 只跑一次的命令\n- 谁请假')
  answer()
  await page.tick(0)
  assert.equal(boxOf('2. 不留什么')?.value, '- 今天的进度\n- 只跑一次的命令\n- 谁请假')
  assert.ok(!page.shows('别人也改了') && button('保存')?.disabled === false, page.text())
  await page.click('保存')
  answer()
  await page.tick(0)
  assert.ok(!boxOf('2. 不留什么'), page.text())
  assert.deepEqual(deeds().map((deed) => deed.do === 'saveStandard' && [deed.text, deed.was]), [['- 今天的进度\n- 只跑一次的命令', '- 今天的进度'], ['- 今天的进度\n- 只跑一次的命令\n- 谁请假', '- 今天的进度\n- 只跑一次的命令']])
})

test('the same for an entry: what is typed on while it is being saved stays, and is saved against what holds by then', async () => {
  // Guards: the same as for the standard.
  let [now, answer] = [entry(), () => {}]
  page = await opens(admin, known(), {
    'knowledge.entry': fail('refused', '没有'), 'knowledge.page': () => known({ entries: [now] }),
    'knowledge.do': (deed: Deed) => new Promise((resolve) => {
      answer = () => {
        if (deed.do === 'edit') now = { ...now, ...deed.fields, rev: now.rev + 1 }
        resolve({ undo: null })
      }
    })
  })
  await page.click(FIELDS.when)
  await page.click('更多')
  await page.click('改字')
  await page.type('[aria-label="照这个做"]', '换一个端口')
  await page.click('保存')
  await page.type('[aria-label="照这个做"]', '换一个端口，再跑一遍')
  answer()
  await page.tick(0)
  assert.equal(boxOf('照这个做')?.value, '换一个端口，再跑一遍')
  assert.ok(!page.find('用他的') && button('保存')?.disabled === false, page.text())
  await page.click('保存')
  answer()
  await page.tick(0)
  assert.ok(!boxOf('照这个做'), page.text())
  assert.deepEqual((deeds() as Extract<Deed, { do: 'edit' }>[]).map(({ rev, fields }) => [rev, fields.do]), [[4, '换一个端口'], [5, '换一个端口，再跑一遍']])
})

test('somebody else has written the same section meanwhile: it is not written over without a word, and mine goes out once I have seen theirs', async () => {
  // Guards: codex #11, for the standard.
  let theirs = false
  page = await opens(joined, known(), {
    'knowledge.standard': () => standard(theirs ? '- 晨写的' : undefined), 'knowledge.standardHistory': NO_HISTORY,
    'knowledge.do': (deed: Deed) => {
      if (deed.do === 'saveStandard' && deed.was === '- 晨写的') return {}
      theirs = true
      return fail('refused', '你写的时候，别人也改了这一段。先看看他写的')
    }
  }, '标准')
  await page.click('所有仓库')
  await page.click('改“2. 不留什么”')
  await page.type('[aria-label="2. 不留什么"]', '- 安写的')
  await page.click('保存')
  assert.ok(page.shows('- 晨写的') && boxOf('2. 不留什么')?.value === '- 安写的' && button('保存')?.disabled, page.text())
  await page.click('用我写的')
  await page.click('保存')
  assert.deepEqual(deeds().map((deed) => deed.do === 'saveStandard' && [deed.text, deed.was]), [['- 安写的', '- 今天的进度'], ['- 安写的', '- 晨写的']])
})

test('what a repository adds has versions of its own, and anybody has it go back; that of the others stays', async () => {
  // Guards: what was decided (团队的人都能退回).
  const change = (id: number, nth: number) => ({ id, nth, at: NOON, userId: bob.id, name: bob.name, words: '改了几句', before: '价格以元为单位', after: '价格以分为单位' })
  page = await opens(joined, known({ repositories: ['git.example.com/shop/web', 'git.example.com/shop/api'] }), { 'knowledge.standard': standard(), 'knowledge.standardHistory': { changes: [change(9, 2), change(4, 1)], hasMore: false }, 'knowledge.do': {} }, '标准')
  assert.ok(page.shows('api') && page.shows('没有另加的话'), page.text())
  await page.click('web')
  assert.ok(page.shows('web 另加的') && page.shows('第 2 版 · 博') && !page.shows('装好时就有的'), page.text())
  await page.click('退回这一版')
  assert.deepEqual(deeds(), [{ do: 'standardBack', repository: 'git.example.com/shop/web', id: 4 }])
  assert.ok(page.asked.some(([name, input]) => name === 'knowledge.standardHistory' && (input as { repository: string }).repository === 'git.example.com/shop/web'))
})

// ----- the nights -----

test('nobody has given the server an agent: a member reads that there will be no night, and has nothing to press', async () => {
  // Guards: handover (没接 AI 时，普通成员打开知识页).
  page = await opens(joined, known({ entries: [], night: night({ agent: null }) }))
  assert.ok(page.shows('还没有给团队服务器接上整理用的 AI'), page.text())
  assert.deepEqual([button('去看看'), button('接上 AI')], [undefined, undefined])
  await page.click('每晚整理')
  assert.deepEqual([button('接上 AI'), button('现在整理一次')], [undefined, undefined])
  assert.ok(page.shows('还没整理过') && !page.shows('管理员设置'), page.text())
})

test('the last night in four figures; and beside them only what was not read, or why nothing came of it', async () => {
  // Guards: what was decided (上次几点、读了几个会话、出了几处、花了多少、没成的原因); codex #13, last #6, last #4.
  const spent = { input: 900_000, output: 20_000, cached: 0, dollars: 1.234 }
  page = await opens(joined, known({ night: night({ last: run({ read: 12, count: 4, spent }) }) }), {}, '每晚整理')
  assert.ok(page.shows('12 个会话') && page.shows('4 处') && page.shows('$1.23') && !page.shows('没有读成') && !page.shows('没有整理成'), page.text())
  page.close()
  page = await opens(joined, known({ night: night({ last: run({ state: 'failed', why: '没有写出结果', unread: [{ title: '读不进去的', why: '3 次都没有成，这一段跳过了' }] }) }) }), {}, '每晚整理')
  assert.ok(page.shows('上次没有整理成') && page.shows('没有写出结果') && page.shows('「读不进去的」没有读成：3 次都没有成，这一段跳过了'), page.text())
  page.close()
  page = await opens(joined, known({ night: night({ last: run({ notOpen: '它读过的会话里，有的已经删掉，或者不再给读' }) }) }), {}, '每晚整理')
  assert.ok(page.shows('有的已经删掉，或者不再给读'), page.text())
})

test('while it goes on, those that could not be read are not counted among those that were; and an administrator can end it', async () => {
  // Guards: function review of 知识 #26 (把失败会话算进「读完」).
  page = await opens(admin, known({ night: night({ now: run({ state: 'running', endedAt: null, step: '读会话', progress: { read: 7, unread: 1, all: 10 } }) }) }), { 'knowledge.do': {} }, '每晚整理')
  assert.ok(page.shows('一共 10 个会话，读完 7 个，没读成 1 个') && !button('现在整理一次'), page.text())
  await page.click('停下')
  assert.deepEqual(deeds(), [{ do: 'halt' }])
})

test('too little is left for the month: the page says what was spent, and does not say that the whole amount was; nothing can be begun', async () => {
  // Guards: function review of 知识 #27 (剩不到 0.50 美元就显示已经到上限).
  page = await opens(admin, known({ night: night({ last: run(), month: { spent: 29.7, isOver: true } }) }), {}, '每晚整理')
  assert.ok(page.shows('这个月花了 $29.7，上限是 $30，剩下的不够再整理一次') && button('现在整理一次')?.disabled, page.text())
})

test('an administrator stops the nights and starts them again with one switch; the most for a month is kept by a press, and only if it is a number', async () => {
  // Guards: what was decided (总开关留着；每月上限).
  let isOn = true
  page = await opens(admin, known(), { 'knowledge.page': () => known({ night: night({ isOn }) }), 'knowledge.do': (deed: Deed) => { if (deed.do === 'night' && deed.change.isOn !== undefined) isOn = deed.change.isOn; return {} } }, '每晚整理')
  assert.ok(page.shows('开着，02:00'), page.text())
  await page.click('每晚整理')
  await page.click('[role=switch][aria-label="每晚整理"]')
  assert.ok(page.shows('停着'), page.text())
  await page.type('[aria-label="每月上限"]', '五十')
  assert.ok(page.shows('请填一个整数') && button('保存')?.disabled, page.text())
  await page.type('[aria-label="每月上限"]', '50')
  await page.click('保存')
  assert.deepEqual(deeds(), [{ do: 'night', change: { isOn: false } }, { do: 'night', change: { monthlyDollars: 50 } }])
})

test('an agent that says only at its end what it has used, and one whose account is paid by the month: whoever sets it up reads that', async () => {
  // Guards: codex #9; function review of 待办 #20 (团队账号没有每月上限).
  const codex = { kind: 'codex', name: 'Codex', state: 'ok' as const, unit: 'tokens' as const, isPlan: false, by: bob, at: NOON }
  page = await opens(admin, known({ night: night({ agent: codex }) }), {}, '每晚整理')
  assert.ok(page.shows('可能多花一点') && page.shows('每月上限（百万 token）'), page.text())
  page.close()
  page = await opens(admin, known({ night: night({ agent: { ...codex, isPlan: true } }) }), {}, '每晚整理')
  assert.ok(page.shows('不另外花钱，每一次整理有上限') && !page.shows('每月上限'), page.text())
})

const SETUP = {
  hasRoom: true, failed: '', busy: null, now: { way: 'key', why: '', version: '2', triedAt: NOON },
  kinds: [{ kind: 'claude', name: 'Claude', isAdvised: true, about: '', installs: '2', models: [], isLooking: false, program: { version: '2', isOurs: true, isEnough: true }, ways: [{ id: 'key', name: 'API key', about: '按用量付费', hint: 'sk-', isLink: false }, { id: 'plan', name: '团队账号', about: '不另外花钱', hint: '', isLink: true }] }]
}

test('the wrong account is being signed in: there is a press that calls it off; and one that takes the agent off the server, which is asked about first', async () => {
  // Guards: function review of 知识 #30 (没有取消登录、断开).
  let busy: object | null = { what: 'signing', kind: 'claude', link: 'https://login.example.com/x', code: 'AB12' }
  page = await opens(admin, known(), { 'knowledge.agent': () => ({ ...SETUP, busy }), 'knowledge.connect': (deed: AgentDeed) => { if (deed.do === 'cancel') busy = null; return null } }, '每晚整理')
  await page.click('换')
  assert.ok(page.shows('https://login.example.com/x') && page.shows('AB12'), page.text())
  await page.click('取消登录')
  assert.ok(!page.shows('https://login.example.com/x') && button('接上，试一下'), page.text())
  await page.click('断开')
  assert.ok(page.shows('断开以后晚上不再整理，已经有的知识不动'), page.text())
  buttons('断开').at(-1)!.click()
  await page.tick(0)
  assert.deepEqual(page.asked.filter(([name]) => name === 'knowledge.connect').map(([, input]) => (input as AgentDeed).do), ['cancel', 'disconnect'])
})

test('94 号：DeepSeek is installed, which can be seen going on, and connected with a key, which does not stay on the page', async () => {
  let [busy, program]: [object | null, object | null] = [null, null]
  const deepseek = () => ({ kind: 'deepseek', name: 'DeepSeek', isAdvised: false, about: '', installs: '3', isExact: true, size: '约 850 MB', whyNot: '', models: [], isLooking: false, program, ways: [{ id: 'key', name: 'API key', about: '', hint: 'sk-…', isLink: false }] })
  page = await opens(admin, known(), {
    'knowledge.agent': () => ({ ...SETUP, busy, kinds: [...SETUP.kinds, deepseek()] }),
    'knowledge.connect': (deed: AgentDeed) => {
      if (deed.do === 'install') busy = { what: 'installing', kind: 'deepseek', megabytes: 212, minutes: 3 }
      return null
    }
  }, '每晚整理')
  await page.click('换')
  const choose = async () => {
    [...page.root.querySelectorAll<HTMLElement>('[role=radio]')].find((one) => one.textContent?.includes('DeepSeek'))!.click()
    await page.tick(0)
  }
  await choose()
  assert.ok(page.shows('850 MB'), page.text())
  await page.click('装上')
  assert.ok(page.shows('212 MB') && page.shows('3 分钟') && !button('接上，试一下'), page.text())
  busy = null
  program = { version: '3', isOurs: true, isEnough: true }
  await page.post({ what: 'page', page: 'knowledge', about: 'ai' })
  await choose()
  const secret = `sk-${'EXAMPLE0123456789abcdef'}`
  await page.type('input[type=password]', secret)
  await page.click('接上，试一下')
  assert.deepEqual(page.asked.filter(([name]) => name === 'knowledge.connect').map(([, input]) => input), [{ do: 'install', kind: 'deepseek' }, { do: 'connect', kind: 'deepseek', way: 'key', secret }])
  assert.equal(page.root.querySelector<HTMLInputElement>('input[type=password]')?.value, '')
})

test('each of one’s own sessions can be kept from being read, however many there are', async () => {
  // Guards: function review of 知识 #18, of 待办 #28 (找不到第 51 条).
  const sessions = Array.from({ length: 60 }, (_, nth) => ({ id: `s${nth + 1}`, title: `会话 ${nth + 1} 号`, agent: { kind: 'claude', name: 'Claude' }, isRead: true }))
  page = await opens(joined, known(), { 'knowledge.reading': sessions, 'knowledge.do': {} }, '每晚整理')
  const rows = () => page.root.querySelectorAll('.knowledge-mine').length
  assert.equal(rows(), 20)
  await page.type('[aria-label="搜我的会话"]', '会话 57 号')
  assert.equal(rows(), 1)
  await page.click('[role=switch][aria-label="每晚整理时读「会话 57 号」"]')
  assert.deepEqual(deeds(), [{ do: 'read', sessionId: 's57', isRead: false }])
  await page.type('[aria-label="搜我的会话"]', '')
  await page.click('再看 40 个')
  assert.equal(rows(), 60)
})
