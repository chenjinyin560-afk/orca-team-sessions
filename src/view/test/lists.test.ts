/** 团队: the list, its groups and rows, searching and narrowing it down, and what it says when reading goes wrong. */
import { afterEach, assert, test } from 'orca/testing'
import type { Filter, Session, Shelf, TeamView } from '../../protocol'
import { ann, CODEX, colleague, NOON, admin, fail, held, joined, narrow, open, opening, own, sample, session, settle, teamView, testClock, wordsIn, type Page } from './kit'
import { chooseIn, entriesIn, rightClick } from './pointing'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

/** Where each of these words is on screen, to tell their order. */
const order = (...words: string[]) => words.map((one) => page.text().indexOf(one))
const inOrder = (...words: string[]) => {
  const places = order(...words)
  assert.ok(places.every((at) => at >= 0), `not all on screen: ${words.filter((_, at) => places[at] < 0).join('、')} in ${page.text()}`)
  assert.deepEqual(places, places.toSorted((a, b) => a - b), page.text())
}
/** The filter the list on screen was asked for. */
const listed = () => (page.last('panel.open') as { filter: Filter }).filter
const HOUR = 3_600_000
const NOW = NOON

test('lists who waits for a person first, then what runs, then the rest by day', async () => {
  const at = (hoursAgo: number) => NOW - hoursAgo * HOUR
  const sessions = [
    session({ id: 'run', title: '正在跑的', state: 'working', doing: { name: 'Bash', about: 'npm test' }, updatedAt: at(0) }),
    session({ id: 'wait', title: '等确认的', state: 'waiting', doing: { name: 'Bash', about: 'rm -rf build' }, updatedAt: at(0) }),
    session({ id: 'today', title: '今天的', updatedAt: at(1) }),
    session({ id: 'yesterday', title: '昨天的', updatedAt: at(30) }),
    session({ id: 'week', title: '前几天的', updatedAt: at(24 * 4) }),
    session({ id: 'old', title: '很久以前的', updatedAt: at(24 * 40) })
  ]
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions, active: sessions.slice(0, 2) })) }) })
  inOrder('等人确认', '等确认的', '正在运行', '正在跑的', '今天', '今天的', '昨天', '昨天的', '最近 7 天', '前几天的', '更早', '很久以前的')
  assert.deepEqual([...page.root.querySelectorAll('.u-group')].map((head) => head.textContent?.trim()), ['等人确认', '正在运行', '今天', '昨天', '最近 7 天', '更早'])
  assert.equal(page.root.querySelectorAll('[data-key]').length, 6, 'each session is listed once')
})

test('a row has the owner’s last character in a circle, the title, how long ago, and whose it is, of which project and which agent, and under that how it is', async () => {
  const states = [session({ id: 's2', state: 'working', doing: { name: 'Bash', about: 'npm test' } }), session({ id: 's3', state: 'waiting' }), session({ id: 's4', state: 'closed' })]
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: [session(), ...states] })) }) })
  const row = page.root.querySelector<HTMLElement>('[data-key="s1"]')!
  assert.equal(row.querySelector('.ava')?.textContent?.trim(), '博')
  assert.match(row.querySelector('.ava')!.getAttribute('style')!, /--who: ?hsl\(\d+ 52% 45%\)/)
  const wordsOf = (key: string) => wordsIn(page.root.querySelector(`[data-key="${key}"]`)!)
  assert.equal(wordsOf('s1'), '博 修登录 1 小时前 博 · web · Claude 停着')
  assert.deepEqual(['s2', 's3', 's4'].map((key) => page.root.querySelectorAll(`[data-key="${key}"] .u-how > .u-tag`).length), [1, 1, 1])
  assert.ok(wordsOf('s2').includes('正在运行') && wordsOf('s3').includes('等'), page.text())
  assert.equal(row.querySelector('img'), null, 'no picture is needed for it')
})

test('whoever comes for the first time is at their own sessions, which stand first; with no computer connected they are at the team’s; from then on it is where they were', async () => {
  const at = () => [...page.root.querySelectorAll('.seg[aria-label=谁的会话] button')].map((one) => `${one.textContent}${one.getAttribute('aria-checked') === 'true' ? ' *' : ''}`)
  const first = async (connects: boolean, panel: object) => {
    const status = { ...joined, connects }
    page = await open({ answers: sample({ 'panel.open': opening(status), 'team.status': status }), storage: { panel } })
    const now = at()
    page.close()
    return now
  }
  assert.deepEqual(await first(true, {}), ['我的 *', '团队'])
  assert.deepEqual(await first(false, {}), ['我的', '团队 *'])
  assert.deepEqual(await first(true, { tab: 'team' }), ['我的', '团队 *'])
  assert.deepEqual(await first(false, { tab: 'mine' }), ['我的 *', '团队'])
  page = await open({ answers: sample() })
})

test('团队 has what this person shared themselves as well: the row says 你, opens the page that it has from 我的, and the list can be narrowed down to it', async () => {
  const mine = session({ id: 's9', title: '我共享的', owner: '安', ownerId: 'ann', mine: true, hostId: 'h1', sourceId: 'own', composer: { kind: 'own' } })
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: [session(), mine] })), 'session.get': mine }) })
  const row = page.root.querySelector<HTMLElement>('[data-key="ann/own"]')!
  assert.ok(wordsIn(row).includes('你 · web · Claude'), wordsIn(row))
  row.click()
  await settle()
  assert.ok(page.root.querySelector('.right .u-meta')?.textContent?.includes('全团队能看') && page.find('共享设置'), page.text())
  await page.click('返回')
  await page.click('筛选')
  assert.deepEqual([...page.root.querySelectorAll('[aria-label=谁的] button')].map((one) => wordsIn(one)), ['你', '博', '陈'])
  await narrow(page, '谁的', '你')
  assert.deepEqual(listed(), { ownerId: 'ann', limit: 40 })
})

test('two things can be done with a colleague’s session, on its page: words into it, with the cursor in the box, and going on with all of it; whoever may only look has the second', async () => {
  const seen = session({ id: 's2', title: '只能看的', role: 'view', canEdit: false, composer: { kind: 'none', why: 'view' } })
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: [session(), seen] })), 'session.get': ({ id }: { id: string }) => (id === 's2' ? seen : session()) }) })
  const buttons = (where: string) => [...page.root.querySelectorAll(`${where} button.btn`)].map((one) => one.textContent)
  const isInBox = () => page.root.ownerDocument.activeElement === page.find('发话')
  assert.deepEqual([buttons('[data-key="s1"]'), buttons('[data-key="s2"]')], [[], []], 'a row has its ⋯ only')
  await page.click('[data-key="s1"]')
  assert.deepEqual(buttons('.right .u-head'), ['接着聊', '接管'])
  page.root.querySelector<HTMLElement>('.right [role=region]')!.focus()
  await page.click('接着聊')
  assert.ok(isInBox(), page.text())
  await page.click('[data-key="s2"]')
  assert.ok(!page.find('发话') && page.shows('只能看。要发话，请 博 在共享设置里选“还能往里发话”。'), page.text())
  assert.deepEqual(buttons('.right .u-head'), ['接管'])
})

test('a long title, one with line breaks and angle brackets, and one of nothing but emoji are all there, each on two lines at most', async () => {
  const titles = [`${'很长的标题'.repeat(40)}`, '第一行\n第二行 <b>不是粗体</b>', '🎉🎉🎉']
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: titles.map((title, at) => session({ id: `t${at}`, title })) })) }) })
  const drawn = [...page.root.querySelectorAll('[data-key] .t')]
  assert.deepEqual(drawn.map((one) => one.textContent), titles)
  assert.deepEqual(drawn.map((one) => [one.classList.contains('lines2'), one.getAttribute('title'), one.children.length]), titles.map((title) => [true, title, 0]))
})

test('of many running sessions the first six are listed, and the rest once asked for, none of them twice', async () => {
  const running = Array.from({ length: 8 }, (_, at) => session({ id: `r${at}`, title: `运行 ${at + 1}`, state: 'working' }))
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: running, active: running })) }) })
  assert.equal(page.root.querySelectorAll('[data-key]').length, 6)
  await page.click('再看 2 个')
  assert.deepEqual([...page.root.querySelectorAll('[data-key]')].map((row) => row.getAttribute('data-key')), running.map(({ id }) => id))
  assert.equal(page.shows('再看'), false)
})

test('searches on Enter, and narrows down and widens again one filter at a time; the button says how many there are', async () => {
  page = await open({ answers: sample({ 'panel.open': opening(admin) }) })
  await page.type('搜索', '回调')
  assert.deepEqual(listed(), { limit: 40 }, 'what is being typed is not searched for yet')
  await page.key('搜索')
  assert.deepEqual(listed(), { search: '回调', limit: 40 })
  await narrow(page, '谁的', '博')
  await narrow(page, '项目', 'web')
  assert.deepEqual(listed(), { search: '回调', ownerId: 'bob', project: 'web', limit: 40 })
  assert.ok(page.find('筛选 2') && page.root.querySelectorAll('.pick-one[aria-pressed=true]').length === 2, page.text())
  await narrow(page, '项目', 'web')
  assert.deepEqual([listed(), page.find('筛选 1') !== null], [{ search: '回调', ownerId: 'bob', limit: 40 }, true])
  await page.click('清除筛选')
  assert.deepEqual([listed(), page.find('清除筛选')], [{ search: '回调', limit: 40 }, null])
  await page.click('清空搜索')
  assert.deepEqual([listed(), (page.find('搜索') as HTMLInputElement).value], [{ limit: 40 }, ''])
})

test('more than fit are shown forty at first, and more of them are asked for with the words searched for', async () => {
  const many = (count: number) => Array.from({ length: count }, (_, at) => session({ id: `m${at}`, title: `第 ${at + 1} 个` }))
  page = await open({ answers: sample({ 'panel.open': ({ filter }: { filter: Filter }) => opening(joined, teamView({ sessions: many(Math.min(filter.limit ?? 0, 95)) })) }) })
  await page.type('搜索', '登录')
  await page.key('搜索')
  const rows = () => page.root.querySelectorAll('[data-key]').length
  assert.equal(rows(), 40)
  await page.click('更早的会话')
  assert.deepEqual([listed(), rows()], [{ search: '登录', limit: 80 }, 80])
  await page.click('更早的会话')
  assert.deepEqual([listed(), rows(), page.find('更早的会话')], [{ search: '登录', limit: 120 }, 95, null])
})

test('when older sessions cannot be read, those on screen stay, it says why, and the next try asks for as many again', async () => {
  const forty = Array.from({ length: 40 }, (_, at) => session({ id: `m${at}`, title: `第 ${at + 1} 个` }))
  let isAway = false
  page = await open({ answers: sample({ 'panel.open': () => opening(joined, isAway ? fail('unreachable', '连不上服务器 https://team.example.com，请检查地址和网络（ECONNREFUSED）') : teamView({ sessions: forty })) }) })
  isAway = true
  await page.click('更早的会话')
  assert.deepEqual(listed(), { limit: 80 })
  assert.ok(page.shows('更早的会话没读到') && page.shows('连不上服务器') && page.shows('第 40 个') && page.find('更早的会话'), page.text())
  await page.click('更早的会话')
  assert.deepEqual(listed(), { limit: 80 }, 'not 120')
  isAway = false
  await page.click('更早的会话')
  assert.deepEqual([listed(), page.shows('没读到')], [{ limit: 80 }, false])
})

test('a row says of which agent its session is, and where it can only be read, that; its page says so as well', async () => {
  const about = { state: 'closed' as const, preview: { from: 'agent' as const, text: '改好了' } }
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: [session(about), session({ ...about, id: 's2', agent: CODEX, title: '修支付' }), session({ ...about, id: 's3', agent: CODEX, title: '只给看', canEdit: false, composer: { kind: 'none', why: 'view' } })] })) }) })
  const [claudes, codexs, forReading] = ['s1', 's2', 's3'].map((id) => page.root.querySelector<HTMLElement>(`[data-key="${id}"]`)!)
  assert.deepEqual([claudes, codexs, forReading].map((row) => row.querySelector('.u-sub')?.textContent), ['博 · web · Claude', '博 · web · Codex', '博 · web · Codex'])
  assert.deepEqual([claudes, codexs, forReading].map((row) => row.querySelector('.u-how')!.textContent!.includes('只能看')), [false, false, true])
  await page.click('[data-key="s3"]')
  assert.ok(page.root.querySelector('.right')?.textContent?.includes('只能看'), page.text())
})

test('a session whose computer is not connected says what it was at, is not called closed, and is not among the running ones', async () => {
  const lost = session({ id: 'lost', title: '断开的', state: 'closed', lastState: 'working', doing: null })
  page = await open({ answers: sample({ 'panel.open': ({ filter }: { filter: Filter }) => opening(joined, teamView({ sessions: [lost], active: [] })) }) })
  assert.ok(page.shows('电脑没连上'), page.text())
  assert.equal(/没打开|正在运行/.test(page.text()), false)
  await page.type('搜索', '断开')
  await page.key('搜索')
  assert.ok(page.root.querySelectorAll('[data-key]').length === 1 && page.shows('电脑没连上'), 'among what a search finds, too')
})

test('says that nobody has shared anything, with the next thing to press', async () => {
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: [] })) }) })
  assert.ok(page.shows('还没有人共享会话'), page.text())
  await page.click('去“我的”')
  assert.equal(page.panel.store.get().tab, 'mine')
})

test('an administrator who is alone in the team has a colleague to invite, before anybody could share anything', async () => {
  page = await open({ answers: sample({ 'panel.open': opening(admin, teamView({ people: [colleague(ann, { isAdmin: true })], sessions: [] })), 'team.status': admin, 'team.members': [], 'team.invitations': [], 'team.log': [], 'team.invite': { server: 'https://team.example.com', code: 'c' } }) })
  assert.ok(page.shows('团队里还只有你') && !page.shows('还没有人共享会话'), page.text())
  await page.click('邀请同事')
  assert.equal(page.count('team.invite'), 1)
})

test('a search that finds nothing says where it looked', async () => {
  page = await open({ answers: sample({ 'panel.open': ({ filter }: { filter: Filter }) => opening(joined, teamView({ sessions: filter.search ? [] : [session()] })) }) })
  await page.type('搜索', '没有的词')
  await page.key('搜索')
  assert.ok(page.shows('没有找到“没有的词”') && page.shows('在共享出来的、你看得到的会话里搜过了，你自己共享出去的也在。'), page.text())
  await page.click('清除搜索和筛选')
  assert.ok(page.shows('修登录'))
})

test('of a colleague who has nothing shared with this person the list says that, and what to do about it', async () => {
  page = await open({ answers: sample({ 'panel.open': ({ filter }: { filter: Filter }) => opening(joined, teamView({ sessions: filter.ownerId ? [] : [session()] })) }) })
  await narrow(page, '谁的', '陈')
  assert.ok(page.shows('陈 没有会话共享给你') && page.shows('想看他在做的，请他共享给你。'), page.text())
  await narrow(page, '谁的', '你')
  assert.ok(page.shows('你还没有共享会话') && page.shows('没有共享的在“我的”里。'), page.text())
})

test('when the server goes away during a search it says why and stops saying that it searches; the words and the list stay, and the next try finds', async () => {
  let isAway = false
  const found = session({ id: 'f', title: '找到的' })
  page = await open({ answers: sample({ 'panel.open': ({ filter }: { filter: Filter }) => opening(joined, isAway ? fail('unreachable', '连不上服务器，请检查地址和网络') : teamView({ sessions: [filter.search ? found : session()] })) }) })
  isAway = true
  await page.type('搜索', '登录')
  await page.key('搜索')
  assert.equal(page.root.querySelector('[aria-label=正在搜索]'), null)
  assert.ok(page.shows('团队的会话没更新到，下面是上次读到的') && page.shows('连不上服务器，请检查地址和网络') && page.find('重新读取'), page.text())
  assert.deepEqual([(page.find('搜索') as HTMLInputElement).value, page.shows('修登录')], ['登录', true])
  isAway = false
  await page.key('搜索')
  assert.ok(page.shows('找到的') && !page.shows('修登录') && !page.shows('没更新到'), page.text())
})

test('of two searches right after each other the second one counts, also when the first one’s answer comes later', async () => {
  const first = held<TeamView>()
  const answers = sample({ 'panel.open': ({ filter }: { filter: Filter }) => (filter.search === '第一个' ? first.answer.then((team) => opening(joined, team)) : opening(joined, teamView({ sessions: [session({ id: filter.search ?? 'all', title: filter.search ? `找“${filter.search}”找到的` : '修登录' })] }))) })
  page = await open({ answers })
  await page.type('搜索', '第一个')
  await page.key('搜索')
  const isSearching = () => page.root.querySelector('[aria-label=正在搜索]') !== null
  assert.ok(isSearching())
  await page.type('搜索', '第二个')
  await page.key('搜索')
  assert.ok(page.shows('找“第二个”找到的') && !isSearching())
  first.release(teamView({ sessions: [session({ id: 'late', title: '来晚的' })] }))
  await page.tick(0)
  assert.ok(page.shows('找“第二个”找到的') && !page.shows('来晚的') && !isSearching(), page.text())
})

test('a search whose answer comes after it was called off changes nothing: the whole list is there, with who waits and what runs', async () => {
  const late = held<TeamView>()
  const waiting = session({ id: 'w', title: '等确认的', state: 'waiting' })
  const whole = teamView({ sessions: [session(), waiting], active: [waiting] })
  page = await open({ answers: sample({ 'panel.open': ({ filter }: { filter: Filter }) => (filter.search ? late.answer.then((team) => opening(joined, team)) : opening(joined, whole)) }) })
  await page.type('搜索', '登录')
  await page.key('搜索')
  await page.type('搜索', '')
  late.release(teamView({ sessions: [session({ id: 'late', title: '来晚的' })] }))
  await page.tick(0)
  assert.ok(page.shows('等人确认') && page.shows('等确认的') && page.shows('修登录') && !page.shows('来晚的'), page.text())
})

test('while it stands on the list and sessions go on changing, the list is read once in three seconds; not at all once “我的” is shown', async () => {
  page = await open({ answers: sample() })
  const reads = () => page.count('panel.open')
  const before = reads()
  for (let turn = 0; turn < 10; turn++) await page.post({ what: 'items', sessionId: 's1' })
  await page.tick(2_900)
  assert.equal(reads(), before)
  await page.tick(200)
  assert.equal(reads(), before + 1)
  await page.post({ what: 'sessions', mine: false })
  await page.tick(0)
  assert.equal(reads(), before + 2, 'who waits for a person changed: that is read at once')

  await page.click('我的')
  const then = reads()
  await page.post({ what: 'items', sessionId: 's1' })
  await page.post({ what: 'sessions', mine: false })
  await page.tick(5_000)
  assert.equal(reads(), then)
})

test('while it stands on the list and sessions go on changing what they are at, the list is not read more often than once in three seconds either', async () => {
  page = await open({ answers: sample() })
  const reads = () => page.count('panel.open')
  const before = reads()
  // As the worker tells of it while agents start, wait for their owners and stop: every 300 ms, that sessions changed.
  for (let turn = 0; turn < 10; turn++) {
    await page.post({ what: 'sessions', mine: false })
    await page.tick(300)
  }
  assert.ok(reads() - before <= 2, `read ${reads() - before} times in three seconds: at once is fine, and once more for what changed since`)
  await page.tick(3_000)
  assert.ok(reads() - before >= 1, 'and what changed last was read')
})

test('the same session says the same in the list and where it is open, whatever is read later', async () => {
  let now: Session = session({ state: 'working', doing: { name: 'Bash', about: 'npm test' } })
  page = await open({ answers: sample({ 'panel.open': () => opening(joined, teamView({ sessions: [now], active: now.state === 'closed' ? [] : [now] })) }) })
  await page.click('[data-key="s1"]')
  const sides = () => [page.root.querySelector('.left [data-key="s1"] .t')?.textContent, page.root.querySelector('.right .u-title .title')?.textContent, page.root.querySelectorAll('.left [data-key="s1"] .u-goes-on').length, page.root.querySelectorAll('.right .u-head .spin').length]
  assert.deepEqual(sides(), ['修登录', '修登录', 1, 1])
  now = session({ title: '修好了登录', state: 'idle', doing: null })
  await page.post({ what: 'sessions', mine: false })
  await page.tick(0)
  assert.deepEqual(sides(), ['修好了登录', '修好了登录', 0, 0])
  assert.equal(page.shows('正在运行 npm test'), false, 'what it was doing is gone with the running')
})

test('a session of one’s own that is on two of one’s computers says the same in the list and where it is open, also once the server goes by the other computer', async () => {
  // The same file is on both computers, as in a home folder they share; the server goes by one of them at a time.
  let now: Session = session({ id: 'srv', title: '写支付', owner: '安', ownerId: 'ann', mine: true, hostId: 'h1', sourceId: 'local' })
  page = await open({ answers: sample({ 'panel.open': () => opening(joined, teamView({ sessions: [now] })) }) })
  await page.click('[data-key]')
  const sides = () => [page.root.querySelector('.left [data-key] .t')?.textContent, page.root.querySelector('.right .u-title .title')?.textContent]
  assert.deepEqual(sides(), ['写支付', '写支付'])
  // She goes on with it on the other computer, which counts from then on.
  now = { ...now, hostId: 'h2', title: '写支付和退款' }
  await page.post({ what: 'sessions', mine: true })
  await page.tick(0)
  assert.deepEqual(sides(), ['写支付和退款', '写支付和退款'])
  assert.equal(page.root.querySelectorAll('.left [data-key]').length, 1, 'and it is listed once')
})

test('a colleague’s session that its owner stops sharing while it is open closes, and it is said that it is no longer shared', async () => {
  let shared: Session | null = session()
  page = await open({ answers: sample({ 'panel.open': () => opening(joined, teamView({ sessions: shared ? [shared] : [] })), 'session.get': () => shared }) })
  await page.click('[data-key="s1"]')
  assert.equal(page.root.querySelector('.right .u-title .title')?.textContent, '修登录')
  // Its owner stops sharing it: the server tells everyone who could see it, and has it for none of them any more.
  shared = null
  await page.post({ what: 'sessions', mine: false })
  await page.tick(1_000)
  assert.equal(page.panel.store.get().open, null, 'back at the list')
  assert.ok(page.shows('已经看不到了'), page.text())
  assert.equal(page.find('接管'), null, 'nothing is offered to be done with it')
})

test('five sessions that change all the time do not make the panel ask more than Orca allows, nor read the list more than once in three seconds; what this person asks for is asked at once', async () => {
  const running = Array.from({ length: 5 }, (_, at) => session({ id: `r${at}`, title: `运行 ${at + 1}`, state: 'working' }))
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: running, active: running })) }) })
  const reads = () => page.count('panel.open')
  const [asked, read] = [page.asked.length, reads()]
  // As the worker tells of it, every 300 ms for ten seconds: more was said in each session, and one of them is at something else.
  for (let turn = 0; turn < 33; turn++) {
    for (const { id } of running) await page.post({ what: 'items', sessionId: id })
    await page.post({ what: 'sessions', mine: false })
    await page.tick(300)
  }
  assert.equal(reads() - read, 4, 'the list was read at once, and then once in three seconds')
  assert.ok(page.asked.length - asked <= 60, `asked ${page.asked.length - asked} times in ten seconds`)
  // A search is this person's own doing: in the middle of all that it is asked for at once, and answered.
  await page.type('搜索', '运行')
  await page.key('搜索')
  assert.deepEqual([page.refused, listed(), page.root.querySelectorAll('[data-key]').length], [0, { search: '运行', limit: 40 }, 5])
})

test('when Orca says that the panel asks too often, it waits as long as it is told and asks again', async () => {
  let refusals = 2
  const answers = sample()
  const real = answers['panel.open']
  answers['panel.open'] = () => {
    if (refusals-- > 0) throw Object.assign(new Error('rate limited'), { code: 'rate_limited', retryAfterMs: 2_000 })
    return real
  }
  const clock = testClock()
  const opened = open({ answers, clock })
  for (let turn = 0; turn < 2; turn++) {
    await settle()
    await clock.tick(2_000)
  }
  page = await opened
  assert.ok(page.shows('修登录'), page.text())
  assert.equal(page.count('panel.open'), 3)
})

test('asking for older sessions does not stay “正在读取…” when another reading of the list overtakes it and fails', async () => {
  const forty = Array.from({ length: 40 }, (_, at) => session({ id: `m${at}`, title: `第 ${at + 1} 个` }))
  let release!: (team: TeamView) => void
  let isAway = false
  const answers = sample({ 'panel.open': ({ filter }: { filter: Filter }) => (isAway ? opening(joined, fail('unreachable', '连不上服务器')) : filter.limit === 80 && !isAway ? new Promise<TeamView>((resolve) => { release = resolve }).then((team) => opening(joined, team)) : opening(joined, teamView({ sessions: forty }))) })
  page = await open({ answers })
  await page.click('更早的会话')
  assert.equal((page.find('正在读取…') as HTMLButtonElement).disabled, true)
  isAway = true
  await page.click('我的')
  await page.click('团队') // the list is read anew, and that fails
  release(teamView({ sessions: forty }))
  await page.tick(0)
  assert.ok(page.shows('团队的会话没更新到') && page.shows('第 40 个'))
  assert.equal(page.find('正在读取…'), null, 'the way to try again is the one above the list')
})

/** A server that keeps the team's groups, and what this person calls a session. */
function withShelves(sessions: Session[], shelves: Shelf[]) {
  const change = (id: string, about: Partial<Session>) => { sessions = sessions.map((one) => (one.id === id ? { ...one, ...about } : one)) }
  return sample({
    'panel.open': () => opening(joined, teamView({ sessions, active: sessions.filter(({ state }) => state === 'working'), shelves, shelved: sessions.filter(({ shelf }) => shelf) })),
    'shelves.put': ({ session: id, shelf }: { session: string; shelf: string | null }) => { change(id, { shelf: shelf ?? undefined }); return null },
    'shelves.note': ({ session: id, note }: { session: string; note: string }) => { change(id, { note }); return null },
    'shelves.make': ({ name, session: id }: { name: string; session?: string }) => {
      const made = { id: `new ${name}`, name }
      if (shelves.some((one) => one.name === name)) return fail('refused', `已经有一个分组叫“${name}”了`)
      shelves = [made, ...shelves]
      if (id) change(id, { shelf: made.id })
      return made
    },
    'shelves.name': ({ id, name }: Shelf) => { shelves = shelves.map((one) => (one.id === id ? { id, name } : one)); return null },
    'shelves.order': ({ ids }: { ids: string[] }) => { shelves = ids.map((id) => shelves.find((one) => one.id === id)!); return null },
    'shelves.remove': ({ id }: { id: string }) => { shelves = shelves.filter((one) => one.id !== id); sessions = sessions.map((one) => (one.shelf === id ? { ...one, shelf: undefined } : one)); return null }
  })
}
const groupsOn = () => [...page.root.querySelectorAll('.u-group')].map((head) => head.textContent?.trim())
const PAY: Shelf = { id: 'pay', name: '支付' }

test('the team’s own groups stand over the others, and what is in one is not listed again below; what one calls a session takes the place of its title, for as long as it is called that', async () => {
  page = await open({ answers: withShelves([session({ id: 'a', title: '你好' }), session({ id: 'b', title: '回调丢了', shelf: 'pay', state: 'working' }), session({ id: 'c', title: '订单' })], [PAY]) })
  assert.deepEqual(groupsOn(), ['支付1', '今天'])
  inOrder('支付', '回调丢了', '今天', '你好', '订单')
  await page.click('支付')
  assert.ok(page.shows('1 个忙碌') && !page.shows('回调丢了'), 'folded, it says what runs in it')

  await chooseIn(page, '[data-key=a]', '修改备注')
  await page.type('备注', ' 告警排查 ')
  await page.key('备注')
  assert.ok(page.shows('告警排查') && page.shows('原名“你好”'), page.text())
  await chooseIn(page, '[data-key=a]', '移至“支付”')
  inOrder('支付', '回调丢了', '告警排查', '今天', '订单')
  await chooseIn(page, '[data-key=a]', '移出“支付”')
  inOrder('回调丢了', '今天', '告警排查')
  await chooseIn(page, '[data-key=a]', '修改备注')
  await page.type('备注', '')
  await page.key('备注')
  assert.ok(page.shows('你好') && !page.shows('原名'))

  await page.click('新建分组')
  await page.type('分组名字', '支付')
  await page.key('分组名字')
  assert.ok(page.shows('已经有一个分组叫“支付”了') && page.find('[aria-label=分组名字]'), 'it can be mended')
  await page.type('分组名字', '告警')
  await page.key('分组名字')
  assert.deepEqual([groupsOn(), page.find('[aria-label=分组名字]')], [['告警0', '支付1', '今天'], null])
  await chooseIn(page, '[data-shelf=pay]', '重命名分组')
  await page.type('分组名字', '收款')
  await page.key('分组名字', 'Escape')
  await chooseIn(page, '[data-shelf=pay]', '删除分组')
  assert.ok(page.shows('全团队都不再有这个分组') && page.shows('里面的 1 个会话都还在'), page.text())
  await page.click('[role=dialog] .danger')
  assert.deepEqual(groupsOn(), ['告警0', '忙碌', '今天'], page.text())
})

test('a row is dragged into a group, out of it, and onto the place for a new one; Escape and a short move leave it where it was, and none of it opens the session', async () => {
  page = await open({ answers: withShelves([session({ id: 'a', title: '你好' }), session({ id: 'b', title: '回调丢了', shelf: 'pay' })], [PAY]) })
  const document = page.root.ownerDocument
  const { PointerEvent } = document.defaultView as unknown as { PointerEvent: typeof globalThis.PointerEvent }
  let over: Element | null = null
  document.elementFromPoint = () => over
  const point = async (what: string, at: Element, clientX: number) => {
    at.dispatchEvent(new PointerEvent(what, { bubbles: true, cancelable: true, button: 0, buttons: what === 'pointerup' ? 0 : 1, clientX, clientY: 10 }))
    await settle()
  }
  const drag = async (key: string, onto: string, far = 40) => {
    const row = page.find(`[data-key=${key}]`)!
    await point('pointerdown', row, 0)
    over = row
    await point('pointermove', row, far)
    over = page.find(onto)
    await point('pointermove', row, far + 1)
  }
  /** The browser makes a press of it when it is let go. */
  const letGo = async (key: string) => {
    const row = page.find(`[data-key=${key}]`)!
    row.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }))
    row.click()
    await settle()
  }
  await drag('a', '[data-key=b]')
  assert.ok(page.shows('松手就放进“支付”') && page.shows('拖到这里，新建一个分组'), page.text())
  await page.press('Escape')
  assert.ok(!page.shows('松手'))
  await letGo('a')
  assert.deepEqual([page.count('shelves.put'), page.panel.store.get().open], [0, null], 'called off, it is let go over a row')
  await drag('a', '[data-shelf=pay]')
  await letGo('a')
  assert.deepEqual([page.last('shelves.put'), groupsOn()], [{ session: 'a', shelf: 'pay' }, ['支付2']])
  await drag('a', '[data-drop=rest]')
  await letGo('a')
  assert.deepEqual([page.last('shelves.put'), groupsOn()], [{ session: 'a', shelf: null }, ['支付1', '今天']])
  await drag('a', '[data-drop=new]')
  await letGo('a')
  await page.type('分组名字', '告警')
  await page.key('分组名字')
  assert.deepEqual([page.last('shelves.make'), groupsOn()], [{ name: '告警', session: 'a' }, ['告警1', '支付1']])
  assert.deepEqual([page.count('shelves.put'), page.panel.store.get().open], [2, null])
})

test('a group that somebody else made is named anew and taken away by them and by administrators: the menu says so', async () => {
  page = await open({ answers: withShelves([session({ id: 'a' })], [{ ...PAY, by: '小王', canChange: false }, { id: 'mine', name: '我建的', by: '小李', canChange: true }]) })
  const cannot = async (id: string) => {
    await rightClick(page, `[data-shelf=${id}]`)
    const all = [...page.root.querySelectorAll<HTMLButtonElement>('[role=menuitem]')].filter(({ disabled }) => disabled).map((one) => [one.textContent?.trim(), one.title])
    await page.press('Escape')
    return all
  }
  const why = '这个分组是 小王 建的，只有 小王 和管理员能改名、删除'
  assert.deepEqual([await cannot('pay'), await cannot('mine')], [[['重命名分组', why], ['删除分组…', why]], []])
})

test('the head of a group is dragged onto another one and takes its place, under it from above and over it from below; Escape, and letting go where no group is, leave it where it was, and none of it folds a group', async () => {
  const ALARM: Shelf = { id: 'alarm', name: '告警' }
  const REFUND: Shelf = { id: 'refund', name: '退款' }
  page = await open({ answers: withShelves([session({ id: 'a', title: '你好' }), session({ id: 'b', title: '回调丢了', shelf: 'pay' })], [PAY, ALARM, REFUND]) })
  const document = page.root.ownerDocument
  const { PointerEvent } = document.defaultView as unknown as { PointerEvent: typeof globalThis.PointerEvent }
  let over: Element | null = null
  document.elementFromPoint = () => over
  const head = (id: string) => page.find(`[data-shelf=${id}] .u-fold`)!
  const point = async (what: string, at: Element, clientX: number) => {
    at.dispatchEvent(new PointerEvent(what, { bubbles: true, cancelable: true, button: 0, buttons: what === 'pointerup' ? 0 : 1, clientX, clientY: 10 }))
    await settle()
  }
  const drag = async (id: string, onto: string) => {
    await point('pointerdown', head(id), 0)
    over = head(id)
    await point('pointermove', head(id), 40)
    over = page.find(onto)
    await point('pointermove', head(id), 41)
  }
  const letGo = async (id: string) => {
    const at = head(id)
    at.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, button: 0 }))
    at.click()
    await settle()
  }
  const shelvesOn = () => groupsOn().map((words) => words?.replace(/\d+$/, ''))

  await drag('pay', '[data-shelf=refund]')
  assert.ok(page.shows('松手就放到“退款”下面') && !page.shows('拖到这里'), page.text())
  assert.ok(page.find('[data-shelf=refund].shelf-under') && page.find('[data-key=b].shelf-gone'), 'a line under it, and what is dragged pales')
  await page.press('Escape')
  await letGo('pay')
  assert.deepEqual([page.count('shelves.order'), page.panel.store.get().foldedShelves], [0, []], 'called off, nothing is moved or folded')

  await drag('pay', '[data-key=a]')
  assert.ok(page.shows('松手就放回原处'), page.text())
  await letGo('pay')
  assert.equal(page.count('shelves.order'), 0)

  await drag('pay', '[data-shelf=refund]')
  await letGo('pay')
  assert.deepEqual([page.last('shelves.order'), shelvesOn(), page.panel.store.get().foldedShelves], [{ ids: ['alarm', 'refund', 'pay'] }, ['告警', '退款', '支付', '今天'], []])
  await drag('pay', '[data-shelf=alarm]')
  assert.ok(page.shows('松手就放到“告警”上面') && page.find('[data-shelf=alarm].shelf-over'), page.text())
  await letGo('pay')
  assert.deepEqual([page.last('shelves.order'), shelvesOn()], [{ ids: ['pay', 'alarm', 'refund'] }, ['支付', '告警', '退款', '今天']])
})

test('a server that keeps no groups has none here either: neither the button nor anything in the menu, and no row can be dragged', async () => {
  page = await open({ answers: sample() })
  await rightClick(page, '[data-key=s1]')
  assert.ok(entriesIn(page).length > 0 && !entriesIn(page).some((words) => /备注|分组/.test(words)), entriesIn(page).join())
  assert.equal(page.find('[aria-label=新建分组]'), null)
})

// Against: nobody could tell from a list which session is open in a terminal and which in a chat.
test('a session that is open in a terminal has a sign for that in both lists; one in a chat has none, nor has one that is closed', async () => {
  const mine = [own({ id: 'o1', state: 'idle', inChat: false }), own({ id: 'o2', state: 'idle', inChat: true }), own({ id: 'o3', state: 'closed' })]
  const theirs = [session({ id: 't1', state: 'idle' }), session({ id: 't2', state: 'idle', inChat: true }), session({ id: 't3', state: 'closed' })]
  page = await open({ answers: sample({ 'computers.sessions': mine, 'panel.open': opening(joined, teamView({ sessions: theirs })) }) })
  const marked = () => [...page.root.querySelectorAll('.left [data-key]')].filter((row) => row.querySelector('[aria-label=开在命令行里]')).map((row) => row.getAttribute('data-key'))
  await page.click('团队')
  assert.deepEqual(marked(), ['t1'])
  await page.click('我的')
  assert.deepEqual(marked(), ['ann/o1'])
})
