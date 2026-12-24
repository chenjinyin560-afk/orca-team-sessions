/** 团队: the list, its groups and rows, searching and narrowing it down, and what it says when reading goes wrong. */
import { afterEach, assert, test } from 'orca/testing'
import type { Filter, Session, TeamView } from '../../protocol'
import { CODEX, NOON, admin, ann, bob, cat, colleague, fail, held, joined, open, opening, sample, session, settle, teamView, testClock, wordsIn, type Page } from './kit'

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

test('lists who waits for a person first, then what runs, then the rest by day, each group with how many', async () => {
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
  inOrder('等人确认', '等确认的', '想运行 rm -rf build', '正在运行', '正在跑的', '正在运行 npm test', '今天', '今天的', '昨天', '昨天的', '最近 7 天', '前几天的', '更早', '很久以前的')
  assert.deepEqual([...page.root.querySelectorAll('.group')].map((head) => head.textContent?.replace(/\s+/g, '')), ['等人确认1', '正在运行1', '今天1', '昨天1', '最近7天1', '更早1'])
  assert.equal(page.root.querySelectorAll('[data-key]').length, 6, 'each session is listed once')
})

test('a row has the owner’s last character in a circle, the title, what goes on or was said last, the project, how long ago, and how many messages', async () => {
  page = await open({ answers: sample() })
  const row = page.root.querySelector('[data-key="s1"]')!
  assert.equal(row.querySelector('.ava')?.textContent?.trim(), '博')
  assert.match(row.querySelector('.ava')!.getAttribute('style')!, /background: ?hsl\(\d+ 52% 45%\)/)
  assert.ok(page.shows('修登录') && page.shows('Claude：') && page.shows('通过了') && page.shows('博 · web · 1 小时前 · 12 条'), page.text())
  assert.equal(row.querySelector('img'), null, 'no picture is needed for it')
})

test('what an agent said last stands in its row without the signs of Markdown; what a person wrote, as it was written', async () => {
  const sessions = [
    session({ id: 'a', preview: { from: 'agent', text: '按三个项目整理好了： - **pay**：动了 `src/callback.ts` 一个文件' } }),
    session({ id: 'b', preview: { from: 'person', text: '把 **这个** 改成 `b`' } })
  ]
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions })) }) })
  assert.ok(page.shows('按三个项目整理好了： - pay：动了 src/callback.ts 一个文件') && page.shows('把 **这个** 改成 `b`'), page.text())
})

test('a long title, one with line breaks and angle brackets, and one of nothing but emoji are all there, each on its one line', async () => {
  const titles = [`${'很长的标题'.repeat(40)}`, '第一行\n第二行 <b>不是粗体</b>', '🎉🎉🎉']
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: titles.map((title, at) => session({ id: `t${at}`, title })) })) }) })
  const drawn = [...page.root.querySelectorAll('[data-key] .t')]
  assert.deepEqual(drawn.map((one) => one.textContent), titles)
  assert.deepEqual(drawn.map((one) => [one.classList.contains('cut'), one.getAttribute('title'), one.children.length]), titles.map((title) => [true, title, 0]))
})

test('of many running sessions the first six are listed, and the rest once asked for, none of them twice', async () => {
  const running = Array.from({ length: 8 }, (_, at) => session({ id: `r${at}`, title: `运行 ${at + 1}`, state: 'working' }))
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: running, active: running })) }) })
  assert.equal(page.root.querySelectorAll('[data-key]').length, 6)
  assert.ok(page.shows('正在运行 8') && page.shows('还有 2 个正在运行'), page.text())
  await page.click('还有 2 个正在运行')
  assert.deepEqual([...page.root.querySelectorAll('[data-key]')].map((row) => row.getAttribute('data-key')), running.map(({ id }) => id))
  assert.equal(page.shows('还有'), false)
})

test('searches on Enter, says how many were found, and narrows down and widens again one filter at a time', async () => {
  page = await open({ answers: sample({ 'panel.open': opening(admin) }) })
  await page.type('搜索', '回调')
  assert.deepEqual(listed(), { limit: 40 }, 'what is being typed is not searched for yet')
  await page.key('搜索')
  assert.deepEqual(listed(), { search: '回调', limit: 40 })
  assert.ok(page.shows('找到 1 个'))
  await page.click('筛选')
  await page.choose('谁的会话', 'bob')
  await page.choose('哪些会话', 'running')
  await page.choose('哪个项目', 'web')
  assert.deepEqual(listed(), { search: '回调', ownerId: 'bob', running: true, project: 'web', limit: 40 })
  await page.click('收起筛选')
  await page.click('开着的 ×')
  assert.deepEqual(listed(), { search: '回调', ownerId: 'bob', project: 'web', limit: 40 })
  await page.click('web ×')
  assert.deepEqual(listed(), { search: '回调', ownerId: 'bob', limit: 40 })
  await page.click('筛选')
  await page.choose('哪些会话', 'everyones')
  await page.click('收起筛选')
  await page.click('清除筛选')
  assert.deepEqual(listed(), { search: '回调', limit: 40 })
  await page.click('× 不搜了')
  assert.deepEqual([listed(), (page.find('搜索') as HTMLInputElement).value, page.shows('找到')], [{ limit: 40 }, '', false])
})

test('who is no administrator is not offered the sessions that are not shared', async () => {
  page = await open({ answers: sample() })
  await page.click('筛选')
  assert.deepEqual([...page.find('哪些会话')!.querySelectorAll('option')].map((option) => option.textContent), ['所有状态', '开着的'])
})

test('more than fit are shown forty at first, and more of them are asked for with the words searched for', async () => {
  const many = (count: number) => Array.from({ length: count }, (_, at) => session({ id: `m${at}`, title: `第 ${at + 1} 个` }))
  page = await open({ answers: sample({ 'panel.open': ({ filter }: { filter: Filter }) => opening(joined, teamView({ sessions: many(Math.min(filter.limit ?? 0, 95)) })) }) })
  await page.type('搜索', '登录')
  await page.key('搜索')
  assert.ok(page.shows('先显示 40 个'))
  await page.click('更早的会话')
  assert.deepEqual([listed(), page.shows('先显示 80 个')], [{ search: '登录', limit: 80 }, true])
  await page.click('更早的会话')
  assert.deepEqual([listed(), page.shows('找到 95 个'), page.find('更早的会话')], [{ search: '登录', limit: 120 }, true, null])
})

test('when older sessions cannot be read, those on screen stay, it says why, and the next try asks for as many again', async () => {
  const forty = Array.from({ length: 40 }, (_, at) => session({ id: `m${at}`, title: `第 ${at + 1} 个` }))
  let isAway = false
  page = await open({ answers: sample({ 'panel.open': () => opening(joined, isAway ? fail('unreachable', '连不上服务器 https://team.example.com，请检查地址和网络（ECONNREFUSED）') : teamView({ sessions: forty })) }) })
  isAway = true
  await page.click('更早的会话')
  assert.deepEqual(listed(), { limit: 80 })
  assert.ok(page.shows('没读到更早的会话：连不上服务器') && page.shows('第 40 个') && page.find('更早的会话'), page.text())
  await page.click('更早的会话')
  assert.deepEqual(listed(), { limit: 80 }, 'not 120')
  isAway = false
  await page.click('更早的会话')
  assert.deepEqual([listed(), page.shows('没读到')], [{ limit: 80 }, false])
})

test('a row says of which agent its session is; that it can only be read, only where its owner wants it so, whichever agent it is of', async () => {
  const about = { state: 'closed' as const, preview: { from: 'agent' as const, text: '改好了' } }
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: [session(about), session({ ...about, id: 's2', agent: CODEX, title: '修支付' }), session({ ...about, id: 's3', agent: CODEX, title: '只给看', canEdit: false })] })) }) })
  const [claudes, codexs, forReading] = ['s1', 's2', 's3'].map((id) => page.root.querySelector<HTMLElement>(`[data-key="${id}"]`)!)
  assert.ok(wordsIn(claudes).includes('Claude： 改好了') && !wordsIn(claudes).includes('只能看'), wordsIn(claudes))
  assert.ok(wordsIn(codexs).includes('Codex： 改好了') && codexs.querySelector('.tool')?.textContent === 'Codex' && !wordsIn(codexs).includes('只能看'), wordsIn(codexs))
  assert.ok(wordsIn(forReading).endsWith('只能看'), wordsIn(forReading))
})

test('an administrator sees the titles of sessions that are not shared, and such a row does not open', async () => {
  const hidden = session({ id: 'h', title: '没给看的', canOpen: false, canEdit: false, preview: undefined, messages: undefined })
  page = await open({ answers: sample({ 'panel.open': opening(admin, teamView({ sessions: [session(), hidden] })) }) })
  const row = page.root.querySelector<HTMLElement>('[data-key="h"]')!
  assert.ok(row.textContent?.includes('没共享，只能看到标题'))
  assert.deepEqual([row.getAttribute('role'), row.getAttribute('tabindex'), row.getAttribute('aria-disabled')], [null, null, 'true'])
  row.click()
  assert.equal(page.panel.store.get().open, null)
})

test('a session whose computer is not connected says what it was at, is not called closed, and is not among the running ones', async () => {
  const lost = session({ id: 'lost', title: '断开的', state: 'closed', lastState: 'working', doing: null })
  page = await open({ answers: sample({ 'panel.open': ({ filter }: { filter: Filter }) => opening(joined, teamView({ sessions: [lost], active: [] })) }) })
  assert.ok(page.shows('电脑没连上') && page.shows('没连上，最后看到时在运行'), page.text())
  assert.equal(/没打开|正在运行/.test(page.text()), false)
  assert.equal(page.find('复制会话'), null, 'nobody knows whether it is closed')
  await page.type('搜索', '断开')
  await page.key('搜索')
  assert.ok(page.shows('找到 1 个') && page.shows('电脑没连上') && page.shows('没连上，最后看到时在运行'), 'among what a search finds, too')
})

test('says that nobody else is in the team yet, or that nobody has shared anything, with the next thing to press', async () => {
  page = await open({ answers: sample({ 'panel.open': opening(admin, teamView({ people: [colleague(ann)], sessions: [] })) }) })
  assert.ok(page.shows('团队里还只有你') && page.find('邀请同事') && page.find('共享我的会话'), page.text())
  page.close()
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: [] })) }) })
  assert.ok(page.shows('还没有人共享会话') && page.find('共享我的会话'))
  assert.equal(page.find('邀请同事'), null)
  await page.click('共享我的会话')
  assert.equal(page.panel.store.get().tab, 'mine')
})

test('a search that finds nothing says where it looked', async () => {
  page = await open({ answers: sample({ 'panel.open': ({ filter }: { filter: Filter }) => opening(joined, teamView({ sessions: filter.search ? [] : [session()] })) }) })
  await page.type('搜索', '没有的词')
  await page.key('搜索')
  assert.ok(page.shows('没有找到“没有的词”') && page.shows('同事共享给你的，和你自己存在服务器上的'), page.text())
  await page.click('清除搜索和筛选')
  assert.ok(page.shows('修登录'))
})

test('of a colleague who has nothing shared with this person the list says that, and what to do about it', async () => {
  page = await open({ answers: sample({ 'panel.open': ({ filter }: { filter: Filter }) => opening(joined, teamView({ sessions: filter.ownerId ? [] : [session()] })) }) })
  await page.click('筛选')
  await page.choose('谁的会话', 'cat')
  assert.ok(page.shows('陈 没有会话共享给你') && page.shows('想看他在做的，请他共享给你。'), page.text())
  await page.choose('谁的会话', 'ann')
  assert.ok(page.shows('你在服务器上还没有会话'), page.text())
})

test('when the server goes away during a search it says why and stops saying that it searches; the words and the list stay, and the next try finds', async () => {
  let isAway = false
  const found = session({ id: 'f', title: '找到的' })
  page = await open({ answers: sample({ 'panel.open': ({ filter }: { filter: Filter }) => opening(joined, isAway ? fail('unreachable', '连不上服务器，请检查地址和网络') : teamView({ sessions: [filter.search ? found : session()] })) }) })
  isAway = true
  await page.type('搜索', '登录')
  await page.key('搜索')
  assert.equal(page.shows('正在搜索'), false)
  assert.ok(page.shows('会话列表 没更新到，点这里重试') || page.shows('会话列表没更新到，点这里重试'), page.text())
  assert.deepEqual([(page.find('搜索') as HTMLInputElement).value, page.shows('修登录')], ['登录', true])
  assert.equal(page.find('[title^="连不上服务器"]')?.textContent, '会话列表没更新到，点这里重试', 'why is there for whoever points at it')
  isAway = false
  await page.key('搜索')
  assert.ok(page.shows('找到 1 个') && page.shows('找到的') && !page.shows('没更新到'), page.text())
})

test('of two searches right after each other the second one counts, also when the first one’s answer comes later', async () => {
  const first = held<TeamView>()
  const answers = sample({ 'panel.open': ({ filter }: { filter: Filter }) => (filter.search === '第一个' ? first.answer.then((team) => opening(joined, team)) : opening(joined, teamView({ sessions: [session({ id: filter.search ?? 'all', title: filter.search ? `找“${filter.search}”找到的` : '修登录' })] }))) })
  page = await open({ answers })
  await page.type('搜索', '第一个')
  await page.key('搜索')
  assert.ok(page.shows('正在搜索'))
  await page.type('搜索', '第二个')
  await page.key('搜索')
  assert.ok(page.shows('找“第二个”找到的') && !page.shows('正在搜索'))
  first.release(teamView({ sessions: [session({ id: 'late', title: '来晚的' })] }))
  await page.tick(0)
  assert.ok(page.shows('找“第二个”找到的') && page.shows('找到 1 个') && !page.shows('来晚的') && !page.shows('正在搜索'), page.text())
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
  assert.ok(page.shows('等人确认') && page.shows('等确认的') && page.shows('修登录') && !page.shows('来晚的') && !page.shows('找到'), page.text())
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

test('a press on a member lists that person’s sessions only, another one everybody’s again; beside each is how many of theirs run', async () => {
  const people = [colleague(ann, { online: true }), colleague(bob, { online: true, sessions: 3, running: 2 }), colleague(cat, { online: false })]
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ people })) }) })
  const strip = page.root.querySelector('.people')!
  assert.deepEqual([...strip.querySelectorAll('.person')].map((one) => [one.querySelector('.ava')?.textContent?.trim(), one.querySelector('.dot')?.className, one.querySelector('.runs')?.textContent ?? '']), [['安', 'dot', ''], ['博', 'dot', '2 个在运行'], ['陈', 'dot off', '']])
  assert.ok(page.find('全部 3 人'))
  await page.click('[title="只看 博 的会话"]')
  assert.deepEqual([listed(), page.root.querySelector('.person.on .name')?.textContent], [{ ownerId: 'bob', limit: 40 }, '博'])
  await page.click('[title="再点一次，看所有人的会话"]')
  assert.deepEqual([listed(), page.root.querySelector('.person.on')], [{ limit: 40 }, null])
})

test('the whole team is listed for every member with what they may know; only an administrator gets from there to managing it', async () => {
  const people = [colleague(ann, { isAdmin: true, online: true, sessions: 2 }), colleague(bob, { isAdmin: false, online: true, sessions: 3, running: 2, waiting: 1 }), colleague(cat, { isAdmin: false, online: false })]
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ people })) }) })
  await page.click('全部 3 人')
  const dialog = page.root.querySelector('[role=dialog]')!
  assert.deepEqual([...dialog.querySelectorAll('.item')].map(wordsIn), ['安 安（我） 管理员 在线 · 2 个会话', '博 博 在线 · 3 个会话 · 2 个在运行 · 1 个在等人确认', '陈 陈 不在线 · 0 个会话'])
  assert.deepEqual([page.find('管理成员'), page.find('邀请同事')], [null, null])
  await page.click('关闭')
  assert.equal(page.root.querySelector('[role=dialog]'), null)
  page.close()

  page = await open({ answers: sample({ 'panel.open': opening(admin, teamView({ people })) }) })
  await page.click('全部 3 人')
  await page.click('邀请同事')
  assert.deepEqual([page.root.querySelector('[role=dialog]'), page.panel.store.get().inSettings, page.last('team.invite')], [null, true, { self: false }], 'who is missing is asked for from there')
  await page.click('设置和成员')
  await page.click('全部 3 人')
  await page.click('管理成员')
  assert.deepEqual([page.root.querySelector('[role=dialog]'), page.panel.store.get().inSettings], [null, true])
})

test('a press on somebody in the list of everyone lists only their sessions, with the keyboard as well', async () => {
  page = await open({ answers: sample() })
  await page.click('全部 3 人')
  const dialog = () => page.root.querySelector<HTMLElement>('[role=dialog]')
  dialog()!.querySelector<HTMLElement>('[title="只看 博 的会话"]')!.click()
  await settle()
  assert.deepEqual([dialog(), listed(), page.root.querySelector('.person.on .name')?.textContent], [null, { ownerId: 'bob', limit: 40 }, '博'])
  await page.click('全部 3 人')
  assert.equal(page.root.ownerDocument.activeElement, dialog()!.querySelector('.item'), 'the first of them has the focus')
  await page.press('Enter')
  assert.deepEqual([dialog(), listed()], [null, { ownerId: 'ann', limit: 40 }])
})

test('with an older server the members have their names and how many sessions one may see, and neither dots nor marks', async () => {
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ people: [colleague(ann), colleague(bob, { sessions: 1 })] })) }) })
  assert.equal(page.root.querySelector('.people .dot'), null)
  await page.click('全部 2 人')
  assert.deepEqual([...page.root.querySelectorAll('[role=dialog] .item')].map(wordsIn), ['安 安（我） 0 个会话', '博 博 1 个会话'])
})

test('the same session says the same in the list and where it is open, whatever is read later', async () => {
  let now: Session = session({ state: 'working', doing: { name: 'Bash', about: 'npm test' } })
  page = await open({ answers: sample({ 'panel.open': () => opening(joined, teamView({ sessions: [now], active: now.state === 'closed' ? [] : [now] })) }) })
  await page.click('[data-key="s1"]')
  const sides = () => [page.root.querySelector('.left [data-key="s1"] .t')?.textContent, page.root.querySelector('.right .strong')?.textContent, page.root.querySelectorAll('.left [data-key="s1"] .spin').length, page.root.querySelectorAll('.right .head .spin').length]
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
  const sides = () => [page.root.querySelector('.left [data-key] .t')?.textContent, page.root.querySelector('.right .strong')?.textContent]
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
  assert.equal(page.root.querySelector('.right .strong')?.textContent, '修登录')
  // Its owner stops sharing it: the server tells everyone who could see it, and has it for none of them any more.
  shared = null
  await page.post({ what: 'sessions', mine: false })
  await page.tick(1_000)
  assert.equal(page.panel.store.get().open, null, 'back at the list')
  assert.ok(page.shows('已经看不到了'), page.text())
  assert.equal(page.find('复制会话'), null, 'nothing is offered to be done with it')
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
  assert.deepEqual([page.refused, listed(), page.shows('找到 5 个')], [0, { search: '运行', limit: 40 }, true])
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
  await page.click('同事的') // the list is read anew, and that fails
  release(teamView({ sessions: forty }))
  await page.tick(0)
  assert.ok(page.shows('会话列表没更新到，点这里重试') && page.shows('第 40 个'))
  assert.equal(page.find('正在读取…'), null, 'the way to try again is the one above the list')
})
