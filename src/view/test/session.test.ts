/** The page of one session: its head, the conversation with all that can be in it, older pages, staying at the newest words, and what goes on now. */
import { afterEach, assert, test } from 'orca/testing'
import { agentOf } from '../../agents'
import type { Agent, Job, ListedSession, Session, Step, Turn } from '../../protocol'
import { REPLACED } from '../logic/conversation'
import { cat, CODEX, fail, joined, NOON, open, opening, own, sample, session, settle, teamView, type Answers, type Page } from './kit'
import { menuIn, rightClick } from './pointing'
import { call, calls, messenger, pageOf, talk, text, turn } from './talk'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

/** Opens the panel and in it the one session of the sample. */
async function opened(special: Answers = {}, row = '[data-key="s1"]'): Promise<Page> {
  page = await open({ answers: sample({ 'session.page': talk(), ...special }) })
  await page.click(row)
  return page
}
const one = (about: Partial<Session>) => ({ 'panel.open': opening(joined, teamView({ sessions: [session(about)] })) })
const all = (selector: string) => [...page.root.querySelectorAll<HTMLElement>(selector)]
const wordsOf = (selector: string) => all(selector).map((element) => element.textContent)
const pagesAsked = () => page.asked.filter(([name]) => name === 'session.page').map(([, input]) => input)

/** Gives the conversation a size, as only a real page has one, and moves its reader to `top`. */
function scrollTo(top: number): HTMLElement {
  const body = page.root.querySelector<HTMLElement>('.talk .body')!
  Object.defineProperty(body, 'scrollHeight', { value: 1000, configurable: true })
  Object.defineProperty(body, 'clientHeight', { value: 400, configurable: true })
  body.scrollTop = top
  body.dispatchEvent(new (page.root.ownerDocument.defaultView as unknown as { Event: typeof Event }).Event('scroll'))
  return body
}

test('the head says whose session it is, of which project and which agent, and to whoever points at it the rest; one’s own says who can see it', async () => {
  await opened(one({ model: 'claude-opus-5-6', branch: 'fix-login' }))
  assert.equal(page.root.querySelector('.right .title')?.textContent, '修登录')
  const facts = () => page.root.querySelector<HTMLElement>('.right .u-meta > span:last-child')!
  assert.equal(facts().textContent, '博 的 · web · Claude')
  assert.equal(facts().title, '分支 fix-login\nopus-5-6\n12 条，命令和它的结果也各算一条\n最后更新：2026年12月23日 11:00（1 小时前）', 'the rest is there for whoever points at it')
  assert.ok(page.find('接管') && !page.find('共享设置'), 'a colleague’s session is not one’s own to share')
  page.close()

  await opened(one({ mine: true, owner: '安', ownerId: 'ann', hostId: 'h1', sourceId: 'own', branch: '', composer: { kind: 'own' } }), '[data-key="ann/own"]')
  assert.equal(facts().textContent, 'web · Claude · 全团队能看、能发话')
  assert.ok(page.find('共享设置'))
})

test('a colleague’s session with Codex names Codex and never Claude; it can be taken over like any other, and that it cannot be written into stands where the box would be', async () => {
  const about = { agent: CODEX, state: 'working' as const, doing: { name: 'exec', about: 'text(1)' }, composer: { kind: 'none' as const, why: 'terminal' as const } }
  await opened({ ...one(about), 'session.page': pageOf([turn('t1', '跑测试', { steps: [calls(call('shell', 'npm test', '1 failed', true), call('apply_patch', 'a.js', '+1')), text('有一个没过')] })]) })
  assert.ok(page.root.querySelector('.right .u-meta')?.textContent?.includes('Codex') && page.shows('Codex 运行 1 条命令、改了 1 个文件'), page.text())
  assert.equal(page.root.querySelector('.right')?.textContent?.includes('Claude'), false, page.text())
  assert.ok(page.find('接管'), page.text())
  assert.ok(page.shows('这个 Codex 会话正开在终端里，话送不进终端里的 Codex。请 博 关掉那个终端以后就能往里发话') && !page.find('发话'), page.text())
  assert.ok(page.shows('正在运行 text(1)') && page.shows('也可能停在等 博 批准，这里看不出来。'), page.text())
  await page.click('运行 1 条命令、改了 1 个文件')
  assert.ok(page.find('shell（出错）') && page.shows('a.js'), page.text())
})

test('one’s own session that Orca can open from here is opened there by a press on it; where that does not work, it opens in the panel with the reason, and can be tried again', async () => {
  const mine = { mine: true, owner: '安', ownerId: 'ann', hostId: 'h1', sourceId: 'own', state: 'closed' as const, composer: { kind: 'own' as const } }
  let answer: (how: unknown) => void = () => {}
  const show = () => new Promise((resolve) => { answer = resolve })
  await opened({ ...one({ ...mine, here: true }), 'session.show': show }, '[data-key="ann/own"]')
  const head = () => all('.right .u-head .btn') as HTMLButtonElement[]
  const buttons = () => head().map((button) => [button.textContent, button.classList.contains('pri')])
  const why = () => wordsOf('.right .note.danger')
  /** The same in the menu of its row. */
  const entry = async (row = '[data-key="ann/own"]') => {
    if (!menuIn(page)) await rightClick(page, row)
    return [...menuIn(page)!.querySelectorAll<HTMLButtonElement>('[role=menuitem]')].find((one) => one.textContent?.startsWith('在 Orca 里打开'))!
  }
  assert.deepEqual([page.last('session.show'), all('.right').length, (await entry()).title], [{ hostId: 'h1', sessionId: 'own' }, 0, '正在打开…'])
  answer(fail('failed', '它原来的文件夹 /web 不在了，可能删掉、改名或者挪走了'))
  await page.tick(0)
  assert.deepEqual(buttons(), [['在 Orca 里打开', true], ['共享设置', false]])
  assert.ok(why().length === 1 && why()[0]!.includes('/web 不在了'), page.text())
  assert.equal((await entry()).disabled, false, 'it can be asked for again')
  head()[0].click()
  await page.tick(0)
  assert.deepEqual([page.count('session.show'), page.last('session.show'), buttons()[0][0], why()], [2, { hostId: 'h1', sessionId: 'own' }, '正在打开…', []])
  answer({ ok: true, value: null })
  await page.tick(0)
  assert.deepEqual([all('.right').length, all('.toast').length, all('[role=dialog]').length], [0, 0, 0], 'Orca shows it; there is nothing to say')
  page.close()

  // Of one's own on another computer its page and the menu say where it can be opened; of a colleague's nothing.
  for (const [about, row, whyNot] of [[{ ...mine, hostId: 'one that is not listed', here: false }, '[data-key="ann/own"]', '它在你的另一台电脑上，到那边打开'], [{ state: 'closed' as const }, '[data-key="s1"]', undefined]] as const) {
    await opened(one(about), row)
    await rightClick(page, row)
    const shown = await entry(row)
    assert.deepEqual([shown?.title, shown?.disabled, Boolean(page.find('接管…'))], [whyNot, whyNot && true, true])
    assert.deepEqual([buttons(), head()[0].title, head()[0].disabled], whyNot ? [[['在 Orca 里打开', true], ['共享设置', false]], whyNot, true] : [[['接着聊', true], ['接管', false]], '直接给 博 的这个会话发消息，在他的电脑上做', false])
    page.close()
  }
  await opened()
})

test('a session in which nothing was said yet says so, and does not go on reading', async () => {
  await opened({ 'session.page': pageOf([]) })
  assert.ok(page.shows('这个会话还没有对话内容。') && !page.shows('正在读取') && !page.find('更早的对话'), page.text())
})

test('of a chat that its owner took back to its beginning a line says so in plain words, to a colleague and to the owner (item 7)', async () => {
  const anew = { 'session.page': pageOf([turn('x', '回到了开头，还没有接着说', { from: 'anew' })]) }
  await opened(anew)
  assert.ok(page.shows('博回到了开头，还没有接着说') && !page.find('自动消息'), page.text())
  page.close()
  await opened({ ...one({ mine: true, owner: '安', ownerId: 'ann', hostId: 'h1', sourceId: 'own', composer: { kind: 'own' } }), ...anew }, '[data-key="ann/own"]')
  assert.ok(page.shows('你回到了开头，还没有接着说'), page.text())
})

test('shows who said what under their picture, what the agent answered as it was laid out, and what a program sent, a summary and a picture as what they are', async () => {
  await opened()
  assert.deepEqual(wordsOf('.bubble .who'), ['博', '陈', '我'], 'the owner typed the first; the others came through the team, the last from this person')
  assert.deepEqual(wordsOf('.turn .ava'), ['博', '陈', '安'])
  assert.ok(page.shows('看这张图') && page.shows('图片不上传，这里看不到') && page.shows('就是这里'), page.text())
  assert.ok(page.find('自动消息') && page.find('摘要'), 'each is folded under what it is')
  assert.ok(!page.shows('之前的对话摘要：修了登录'))
  await page.click('摘要')
  assert.ok(page.shows('之前的对话摘要：修了登录'))

  const answer = all('.md').find((element) => element.textContent?.includes('好的'))!
  assert.deepEqual([answer.querySelector('b')?.textContent, answer.querySelector('p code')?.textContent, answer.querySelectorAll('li').length], ['好的', 'login.ts', 2])
  assert.deepEqual([answer.querySelector('th')?.textContent, answer.querySelector('td')?.textContent, answer.querySelector('pre')?.textContent], ['文件', 'login.ts', 'const a = 1'])
  assert.ok(!page.shows('**') && !page.shows('| ---'), 'none of the marks are left to read')
})

test('what the agent did to get to an answer is folded under what it was; opened, each step shows its command and what came of it, and says where it went wrong', async () => {
  await opened()
  assert.ok(page.shows('有一个没过') && page.shows('1 步出错'), page.text())
  assert.ok(!page.shows('我先看看') && !page.shows('src/login.ts'), 'closed until it is asked for')
  await page.click('运行 1 条命令、读了 1 个文件')
  assert.ok(page.shows('我先看看') && page.shows('src/login.ts') && page.find('Bash（出错）') && page.find('Read'), page.text())
  assert.ok(!page.shows('1 failed'))
  await page.click('Bash（出错）')
  assert.ok(page.shows('command: npm test') && page.shows('1 failed'), page.text())
  assert.ok(page.root.querySelector('.code.failed')?.textContent === '1 failed')
  await page.click('Bash（出错）')
  assert.ok(!page.shows('1 failed'), 'and it closes again')
  assert.ok(!page.shows('没有结果'), 'the step that still runs at the end is said under the conversation, not in it')
})

test('a step that never got a result says so in a session that is closed', async () => {
  await opened(one({ state: 'closed' }))
  assert.ok(page.shows('运行 1 条命令，没有结果'), page.text())
})

test('whoever wrote a message is named as its record says, also when they have left the team; the rest is the owner’s', async () => {
  const gone = { id: 'zhou', name: '周' }
  await opened({ ...one({}), 'session.page': pageOf([turn('b', '我走之前说的', { by: gone }), turn('a', '博自己打的')]) })
  assert.deepEqual(wordsOf('.bubble .who'), ['博', '周'])
  assert.ok(!page.shows('【'), page.text())
})

test('the page before is asked for from where this one begins, and stands above it; where the conversation begins nothing more is offered', async () => {
  let older: unknown = fail('unreachable', '连不上服务器')
  await opened({ 'session.page': ({ before }: { before?: number }) => (before ? older : pageOf([turn('n2', '第三句'), turn('n1', '第二句')], 7)) })
  await page.click('更早的对话')
  assert.deepEqual(pagesAsked().at(-1), { id: 's1', before: 7 })
  assert.ok(page.shows('没读到更早的对话：连不上服务器') && page.shows('第二句') && !page.find('更早的对话'), page.text())
  older = pageOf([turn('o1', '第一句')])
  await page.click('重试')
  assert.deepEqual(wordsOf('.words'), ['第一句', '第二句', '第三句'])
  assert.ok(!page.shows('没读到') && !page.find('更早的对话'), page.text())
})

test('when the server has the conversation anew, asking for an older page does not end in nothing: the newest one is read again, and it is said', async () => {
  let newest = pageOf([turn('n1', '重传之前')], 7)
  await opened({ 'session.page': ({ before }: { before?: number }) => (before ? pageOf([]) : newest) })
  newest = pageOf([turn('m1', '重传之后')], 90)
  await page.click('更早的对话')
  assert.deepEqual(pagesAsked().slice(-2), [{ id: 's1', before: 7 }, { id: 's1' }])
  assert.ok(page.shows(REPLACED) && page.shows('重传之后') && !page.shows('重传之前') && page.find('更早的对话'), page.text())
})

test('whoever is at the end of a conversation gets what is said next; whoever went back to read keeps their place, is told that there is more, and gets it by asking', async () => {
  let said = pageOf([turn('a', '第一句')])
  await opened({ 'session.page': () => said })
  const body = scrollTo(600)
  assert.equal(page.find('回到最新'), null)
  said = pageOf([turn('b', '第二句'), turn('a', '第一句')])
  await page.post({ what: 'items', sessionId: 's1' })
  assert.ok(page.shows('第二句'), 'at the end: it is read at once')
  assert.equal(body.scrollTop, 600, 'and the end stays in sight')

  scrollTo(100)
  await settle()
  assert.ok(page.find('回到最新') && !page.shows('有新内容'))
  const before = page.count('session.page')
  said = pageOf([turn('c', '第三句'), ...said.turns])
  await page.tick(1_000)
  await page.post({ what: 'items', sessionId: 's1' })
  assert.deepEqual([page.count('session.page'), page.shows('第三句'), body.scrollTop], [before, false, 100], 'nothing moves under whoever reads back')
  await page.click('有新内容，回到最新')
  assert.ok(page.shows('第三句') && !page.find('回到最新'), page.text())
  assert.equal(body.scrollTop, 600)

  // Another session's changes are not this one's.
  await page.tick(1_000)
  const then = page.count('session.page')
  await page.post({ what: 'items', sessionId: 'other' })
  assert.equal(page.count('session.page'), then)
})

test('opening something folded at the end is the reader’s own move: what comes in next does not take it out of sight', async () => {
  await opened()
  const body = scrollTo(600)
  Object.defineProperty(body, 'scrollHeight', { value: 1400, configurable: true }) // what was opened is this high
  await page.click('运行 1 条命令、读了 1 个文件')
  assert.ok(page.find('回到最新'), page.text())
  await page.post({ what: 'items', sessionId: 's1' })
  assert.equal(body.scrollTop, 600)
})

test('a session that changes many times a second is read once a second, and the last change is not lost', async () => {
  let said = pageOf([turn('a', '第一句')])
  await opened({ 'session.page': () => said, 'session.get': () => session() })
  const [pages, records] = [page.count('session.page'), page.count('session.get')]
  for (const words of ['二', '三', '四']) {
    said = pageOf([turn(words, `第${words}句`), ...said.turns])
    await page.post({ what: 'items', sessionId: 's1' })
    await page.tick(200)
  }
  assert.deepEqual([page.count('session.page') - pages, page.count('session.get') - records], [1, 1])
  await page.tick(1_000)
  assert.deepEqual([page.count('session.page') - pages, page.count('session.get') - records], [2, 2])
  assert.ok(page.shows('第四句'), page.text())
})

test('under the conversation stands the step the agent is at, that it thinks between two, and nothing once it has stopped; the list beside it says the same', async () => {
  let now = session({ state: 'working', doing: { name: 'Bash', about: 'npm test' }, updatedAt: NOON })
  const answers = { 'panel.open': () => opening(joined, teamView({ sessions: [now], active: now.state === 'working' ? [now] : [] })), 'session.get': () => now }
  await opened(answers)
  const foot = () => page.root.querySelector('.foot')!.textContent ?? ''
  assert.ok(foot().includes('正在运行 npm test') && page.root.querySelector('.foot .spin'), foot())

  now = { ...now, doing: null }
  await page.post({ what: 'items', sessionId: 's1' })
  assert.ok(foot().includes('Claude 正在想') && !page.shows('npm test'), page.text())

  now = { ...now, state: 'idle', title: '修好了登录', messages: 14, updatedAt: page.clock.now() }
  await page.tick(1_000)
  await page.post({ what: 'sessions', mine: false })
  assert.ok(!page.root.querySelector('.foot .spin') && !foot().includes('正在'), foot())
  assert.equal(page.root.querySelector('.right .title')?.textContent, '修好了登录')
  assert.ok(page.root.querySelector<HTMLElement>('.right .u-meta > span:last-child')?.title.includes('14 条'))
  await page.tick(3_000)
  assert.deepEqual(wordsOf('.left .item .t'), ['修好了登录'], 'one record: the row and the open session never differ')
  assert.ok(!page.shows('修登录'))
})

// Against: three sentences, no answer to any, and “Claude 正在想” under them for a day.
test('that the agent could not answer is told in its place: why, what helps, and folded what it said itself; nothing says that it thinks, neither there nor in the list', async () => {
  const its = 'API Error: Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)'
  const failed = (words: string, why: string | null, resetsAt: number | null = null): Step => ({ kind: 'text', at: NOON, text: words, failed: { why, resetsAt } })
  const show = async (step: Step, about: Partial<Session> = {}) => {
    const now = session({ state: 'working', doing: null, mine: true, preview: { from: 'agent', text: its, failed: true }, ...about })
    await opened({ 'panel.open': opening(joined, teamView({ sessions: [now], active: [now] })), 'session.get': now, 'session.page': pageOf([turn('a', '在吗', { steps: [step] })]) })
    return page.root.querySelector('.turn .note.danger')?.textContent
  }
  assert.equal(await show(failed(its, 'refused')), 'Claude 没能回答：连不上它的服务器，连接被拒绝。多半是代理软件没开，或者代理的端口变了。开好以后再发一次。再发一次▸它的原话')
  assert.ok(!page.root.querySelector('.foot .spin') && !page.shows('正在想'), page.text())
  assert.ok(!page.shows(its))
  await page.click('它的原话')
  assert.ok(page.shows(its), page.text())
  assert.ok(!page.root.querySelector('.left .item :is(.spin, .u-goes-on)'), page.text())
  page.close()

  assert.equal(await show(failed(its, 'refused'), { mine: false }), 'Claude 没能回答：连不上它的服务器，连接被拒绝。要等 博 在自己的电脑上弄好，再发一次。▸它的原话')
  page.close()
  assert.ok((await show(failed("You've hit your session limit", 'limit', NOON + 4 * 3_600_000)))?.startsWith('Claude 没能回答：额度用完了，今天 16:00 恢复。等恢复了再发一次'))
  page.close()
  assert.ok((await show(failed("You've hit your weekly limit", 'limit', NOON + 16 * 3_600_000)))?.includes('12月24日 4:00 恢复'))
  page.close()
  assert.ok((await show(failed("You've hit your session limit", 'limit', NOON - 3_600_000)))?.startsWith('Claude 没能回答：额度用完了，今天 11:00 已经恢复。现在再发一次就行。'))
  page.close()
  assert.equal(await show(failed('It rains.', null)), 'Claude 没能回答：It rains.再发一次')
})

// Against: the real Claude Code notes from the first second on that it does not get through, and “Claude 正在想” stood there for three minutes (91, item 11).
test('11 号：while it tries again by itself, that and why is said under the conversation, and nothing says that it gave no answer; where nothing comes at all, for how long is counted by the second from half a minute on', async () => {
  const its = 'Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)'
  const foot = () => page.root.querySelector('.foot [role=status]')?.textContent ?? ''
  const trying = session({ state: 'working', doing: null, updatedAt: NOON, preview: { from: 'agent', text: its, failed: true, retry: { nth: 2, most: 10, until: NOON + 1_000 } } })
  const show = (now: Session) => opened({ 'panel.open': opening(joined, teamView({ sessions: [now], active: [now] })), 'session.get': now, 'session.page': pageOf([turn('a', '在吗')]) })
  await show(trying)
  assert.equal(foot(), 'Claude 连不上它的服务器，连接被拒绝正在自己重试，第 2 次，最多 10 次。要等 博 在自己的电脑上弄好，它自己接着答，不用再发。')
  assert.ok(page.root.querySelector('.foot .spin') && !page.shows('没能回答') && !page.shows(its), page.text())
  page.close()

  await show(session({ state: 'working', doing: null, updatedAt: NOON }))
  await page.tick(29_000)
  assert.equal(foot(), 'Claude 正在想')
  await page.tick(1_000)
  assert.equal(foot(), '已经 30 秒没有动静可能连不上模型，也可能在想。到 博 的电脑上看一眼。')
  await page.tick(10_000)
  assert.ok(foot().startsWith('已经 40 秒没有动静'), foot())
  assert.equal(page.root.querySelector('.foot [role=status] [aria-hidden=true]:not(.spin)')?.textContent, '已经 40 秒', 'read out every second, nobody would hear anything else')
})

// Against: right after its owner had pressed 允许, a colleague read for a second or two that nothing had come for more than thirty seconds (2026-12-25).
test('11 号：the time for which an agent waited for its owner is not one in which nothing came: that is counted from when they had it go on, of a question as well as of a step', async () => {
  const foot = () => page.root.querySelector('.foot [role=status]')?.textContent ?? ''
  for (const doing of [{ name: 'Bash', about: 'npm test' }, { name: 'AskUserQuestion', about: '', asks: [{ text: '用哪个？', options: ['一', '二'] }] }]) {
    const at = (now: Partial<Session>) => {
      const its = session({ updatedAt: NOON, ...now })
      return { 'panel.open': opening(joined, teamView({ sessions: [its], active: [its] })), 'sessions.list': [its], 'session.get': its }
    }
    await opened({ ...at({ state: 'waiting', doing, composer: { kind: 'none', why: 'waiting' } }), 'session.page': pageOf([turn('a', '跑测试')]) })
    await page.tick(40_000)
    assert.match(foot(), /^(?:等博本人确认|AI 在问博)/)
    Object.assign(page.answers, at({ state: 'working', doing: null }))
    await page.post({ what: 'sessions', mine: false })
    await page.tick(2_000)
    assert.equal(foot(), 'Claude 正在想', doing.name)
    await page.tick(26_000)
    assert.equal(foot(), 'Claude 正在想')
    await page.tick(4_000)
    assert.match(foot(), /^已经 3\d 秒没有动静/)
    if (doing.name === 'Bash') page.close()
  }
})

// Against: right after its owner had said something, for three seconds, “已经 1 小时 30 分没有动静，可能连不上模型”: that it is at work was heard at once, and what was said a little later (2026-12-25).
const SAID: Record<string, { agent: Agent; mine: boolean }> = {
  'its owner says something to Codex': { agent: agentOf('codex'), mine: true }, 'its owner says something to Claude': { agent: agentOf('claude'), mine: true },
  'a colleague says something to Claude': { agent: agentOf('claude'), mine: false }, 'a colleague says something to Gemini': { agent: agentOf('gemini'), mine: false }
}
for (const [what, { agent, mine }] of Object.entries(SAID)) {
  test(`11 号：${what} after an hour and a half: that nothing comes is counted from then on, whichever is heard of first, and is said half a minute after it was said, not later, also where that computer’s clock is ahead`, async () => {
    const foot = () => page.root.querySelector('.foot [role=status]')?.textContent ?? ''
    const LONG_AGO = NOON - 90 * 60_000
    for (const [isStateFirst, isAhead] of [[true, 0], [false, 0], [true, 7_000]] as const) {
      const at = (now: Partial<Session>) => {
        const its = session({ agent, state: 'idle', doing: null, updatedAt: LONG_AGO, ...(mine && { mine, owner: '安', ownerId: 'ann', hostId: 'h1', sourceId: 'x', composer: { kind: 'own' } }), ...now })
        return { 'panel.open': opening(joined, teamView({ sessions: [its], active: [its] })), 'sessions.list': [its], 'session.get': its }
      }
      const hear = async (now: Partial<Session>) => {
        Object.assign(page.answers, at(now))
        await page.post({ what: 'sessions', mine })
      }
      await opened({ ...at({ updatedAt: LONG_AGO + isAhead }), 'session.page': pageOf([turn('a', '跑测试', { at: LONG_AGO + isAhead })]) }, mine ? '[data-key="ann/x"]' : undefined)
      await page.tick(10_000)
      assert.equal(foot(), '')
      const said = NOON + 10_000
      await hear(isStateFirst ? { state: 'working', updatedAt: LONG_AGO + isAhead } : { updatedAt: said })
      for (let second = 0; second < 3; second++) {
        assert.ok(!foot().includes('没有动静'), `${second} s: ${foot()}`)
        await page.tick(1_000)
      }
      await hear({ state: 'working', updatedAt: said + isAhead })
      await page.tick(1_000)
      assert.ok(foot().startsWith(`${agent.name} 正在想`), foot())
      await page.tick(25_000 + isAhead) // 29 seconds after it was said, by that computer's clock
      assert.ok(foot().startsWith(`${agent.name} 正在想`), foot())
      await page.tick(1_000)
      assert.ok(foot().startsWith('已经 30 秒没有动静'), foot())
      if (!isAhead) page.close()
    }
  })
}

test('11 号：the same of one’s own Codex session that nobody shared, of which only this computer tells: its list has first that it is at work, and three seconds later when that began', async () => {
  const foot = () => page.root.querySelector('.foot [role=status]')?.textContent ?? ''
  const LONG_AGO = NOON - 90 * 60_000
  const its = (now: Partial<ListedSession>) => [own({ id: 'x', title: '私下的', agent: agentOf('codex'), state: 'unknown', ownId: 'here x', onlyOn: 'h1', here: true, updatedAt: LONG_AGO, ...now })]
  page = await open({ storage: { panel: { tab: 'mine' } }, answers: sample({ 'computers.sessions': its({}), 'session.page': pageOf([turn('a', '跑测试', { at: LONG_AGO })]) }) })
  await page.click('.left [data-key]')
  await page.tick(10_000)
  assert.equal(foot(), '')
  page.answers['computers.sessions'] = its({ state: 'working' })
  await page.post({ what: 'agents' })
  for (let second = 0; second < 6; second++) {
    assert.ok(!foot().includes('没有动静'), `${second} s: ${foot()}`)
    if (second === 1) page.answers['computers.sessions'] = its({ state: 'working', updatedAt: NOON + 10_000 })
    if (second === 1) await page.post({ what: 'agents' })
    await page.tick(1_000)
  }
  assert.ok(foot().startsWith('Codex 正在想'), foot())
  await page.tick(23_000)
  assert.ok(foot().startsWith('Codex 正在想'), foot())
  await page.tick(1_000)
  assert.ok(foot().startsWith('已经 30 秒没有动静'), foot())
})

test('11 号：the page of a session is opened just after something was said to it, and its record is from before that: the conversation has it, and it counts from then on; one that has been still for long is said to be so at once', async () => {
  const foot = () => page.root.querySelector('.foot [role=status]')?.textContent ?? ''
  const its = session({ agent: agentOf('codex'), state: 'working', doing: null, updatedAt: NOON - 90 * 60_000 })
  const show = (at: number) => opened({ 'panel.open': opening(joined, teamView({ sessions: [its], active: [its] })), 'session.get': its, 'session.page': pageOf([turn('b', '再跑一遍', { at }), turn('a', '跑测试', { at: NOON - 91 * 60_000 })]) })
  await show(NOON - 2_000)
  assert.ok(foot().startsWith('Codex 正在想'), foot())
  page.close()
  await show(NOON - 90 * 60_000)
  assert.ok(foot().startsWith('已经 1 小时 30 分没有动静'), foot())
})

test('11 号：one’s own session that nobody shared is not said to be still while a command runs in it, however long that takes', async () => {
  const mine = own({ id: 'x', title: '私下的', state: 'working', ownId: 'here x', onlyOn: 'h1', here: true, updatedAt: NOON })
  const show = async (output: string) => {
    page = await open({ storage: { panel: { tab: 'mine' } }, answers: sample({ 'computers.sessions': [mine], 'session.page': pageOf([turn('a', '跑测试', { steps: [calls(call('Bash', 'npm test', output))] })]) }) })
    await page.click('.left [data-key]')
    await page.tick(90_000)
    return page.root.querySelector('.foot [role=status]')?.textContent ?? ''
  }
  assert.ok((await show('')).startsWith('正在运行 npm test'), page.text())
  page.close()
  assert.ok((await show('通过了')).startsWith('已经 1 分 30 秒没有动静'), page.text())
})

test('what got no answer goes once more at a press, as it was, and once; the box stays as it is. Nobody else’s words, no picture, nothing that is not the last, and not where nothing can be written', async () => {
  const failed: Step = { kind: 'text', at: NOON, text: 'It rains.', failed: { why: null, resetsAt: null } }
  const answered = text('好的')
  const WORDS = '登录按钮点了没反应\n看一下'
  const again = () => [...page.root.querySelectorAll<HTMLButtonElement>('.turn button')].find((button) => button.textContent === '再发一次')
  const show = async (turns: Turn[], about: Partial<Session> = {}) => {
    const now = session({ mine: true, composer: { kind: 'own' }, ...about })
    const sending = messenger()
    await opened({ ...sending.answers, 'panel.open': opening(joined, teamView({ sessions: [now] })), 'session.get': now, 'session.page': pageOf(turns) })
    return sending
  }
  const sending = await show([turn('b', WORDS, { steps: [failed] }), turn('a', '先前的', { steps: [failed] })])
  assert.equal([...page.root.querySelectorAll('.turn button')].filter((button) => button.textContent === '再发一次').length, 1)
  await page.type('发话', '写了一半')
  await page.click('再发一次')
  assert.deepEqual(sending.jobs().map(({ work }) => work.kind === 'say' && work.text), [WORDS])
  assert.equal(again(), undefined, 'it is on its way')
  assert.equal(page.root.querySelector<HTMLTextAreaElement>('.foot textarea')?.value, '写了一半')
  page.close()

  for (const [why, turns, about] of [
    ['a colleague wrote it', [turn('a', '在吗', { by: cat, steps: [failed] })], {}], ['it is a colleague’s', [turn('a', '在吗', { steps: [failed] })], { mine: false }],
    ['a picture went with it', [turn('a', '看这张图\n［图片］', { steps: [failed] })], {}], ['something came after it', [turn('a', '在吗', { steps: [failed, answered] })], {}],
    ['nothing can be written', [turn('a', '在吗', { steps: [failed] })], { composer: { kind: 'none', why: 'outside' } }]
  ] as [string, Turn[], Partial<Session>][]) {
    await show(turns, about)
    assert.equal(again(), undefined, why)
    page.close()
  }
  await show([turn('a', '在吗', { steps: [failed] })])
  assert.ok(again())
})

test('beside the step the agent is at stands how long it goes on, by the second; not for who reads back, and not for a step that nobody knows the beginning of', async () => {
  const step = { ...call('Bash', 'npm test', ''), at: NOON - 200_000 }
  const now = session({ state: 'working', doing: { name: 'Bash', about: 'npm test' } })
  await opened({ 'panel.open': opening(joined, teamView({ sessions: [now] })), 'session.get': now, 'session.page': pageOf([turn('a', '跑测试', { steps: [calls(step)] })]) })
  const takes = () => page.root.querySelector('.foot .lasting')?.textContent
  assert.equal(takes(), '3 分 20 秒')
  await page.tick(2_000)
  assert.equal(takes(), '3 分 22 秒')
  scrollTo(100)
  await page.tick(0)
  assert.equal(takes(), undefined)
  page.close()

  await opened({ 'panel.open': opening(joined, teamView({ sessions: [now] })), 'session.get': now, 'session.page': pageOf([turn('a', '跑测试')]) })
  assert.ok(page.root.querySelector('.foot')?.textContent?.includes('正在运行 npm test') && takes() === undefined)
})

test('the step the agent is at, where it is cut short, is there in full for whoever points at it', async () => {
  await opened(one({ state: 'working', doing: { name: 'Bash', about: 'npm test' } }))
  assert.equal(page.root.querySelector<HTMLElement>('.foot .note .cut')?.title, '正在运行 npm test')
})

test('a session whose computer is away says what it was at when last heard of, and one that waits says whom for and what for', async () => {
  await opened(one({ state: 'closed', lastState: 'working', composer: { kind: 'direct' } }))
  assert.ok(page.root.querySelector('.foot')?.textContent?.includes('没连上，最后看到时在运行'), page.text())
  page.close()
  await opened(one({ state: 'waiting', doing: { name: 'Bash', about: 'rm -rf build' }, composer: { kind: 'none', why: 'waiting' } }))
  assert.ok(page.root.querySelector('.foot .note.warn')?.textContent?.includes('等博本人确认：想运行 rm -rf build'), page.text())
  page.close()
  const doing = { name: 'AskUserQuestion', about: '', at: NOON - 3 * 3_600_000, asks: [{ text: '用方案一还是方案二？', options: ['方案一', '方案二'] }] }
  await opened(one({ state: 'waiting', doing, composer: { kind: 'none', why: 'waiting' } }))
  const foot = page.root.querySelector('.foot')?.textContent ?? ''
  assert.ok(foot.includes('AI 在问博：用方案一还是方案二？') && foot.includes('可以选：方案一 / 方案二。3 小时前开始等的') && foot.includes('只有 博 本人能回答'), foot)
  assert.ok(!page.shows('批准'), page.text())
})

test('beside the line that one’s own session waits for its owner, a press leads to its terminal; not where Orca cannot get there, nor in a colleague’s', async () => {
  const waiting = { state: 'waiting' as const, doing: { name: 'Bash', about: 'rm -rf build' }, composer: { kind: 'none' as const, why: 'waiting' as const } }
  const mine = { ...waiting, mine: true, owner: '安', ownerId: 'ann', hostId: 'h1', sourceId: 'own' }
  let answer: (how: unknown) => void = () => {}
  await opened({ ...one({ ...mine, here: true }), 'session.show': () => new Promise((resolve) => { answer = resolve }) }, '[data-key="ann/own"]')
  const button = () => page.root.querySelector<HTMLButtonElement>('.foot .note.warn button')
  assert.ok(page.shows('等你本人确认：想运行 rm -rf build'), page.text())
  await page.click('去批准')
  assert.deepEqual([page.last('session.show'), button()?.textContent, button()?.disabled], [{ hostId: 'h1', sessionId: 'own' }, '正在打开…', true])
  answer({ ok: true, value: null })
  await page.tick(0)
  assert.equal(button()?.textContent, '去批准')
  page.close()

  await opened(one({ ...mine, here: false }), '[data-key="ann/own"]')
  assert.deepEqual([page.shows('等你本人确认'), button()], [true, null])
  page.close()
  await opened(one(waiting))
  assert.equal(button(), null)
})

test('a conversation that cannot be read says why where it would be, and stays so until reading works, whatever else is put away; one that cannot be brought up to date stays on screen', async () => {
  const failed: Job = { id: 'j', about: 'ssh:x', work: { kind: 'connect', title: '开发机', place: 'ssh:x' }, startedAt: 1, endedAt: 2, state: 'failed', failure: fail('failed', '没有打开的工作区') }
  await opened({ 'panel.open': opening(joined, teamView(), [failed]), 'session.page': fail('unreachable', '连不上服务器') })
  assert.ok(page.shows('没读到对话：连不上服务器') && !page.shows('正在读取'), page.text())
  await page.click('知道了')
  assert.ok(!page.shows('没有打开的工作区') && page.shows('没读到对话：连不上服务器') && page.find('重试'), page.text())
  page.answers['session.page'] = talk()
  await page.click('重试')
  assert.ok(page.shows('先跑测试') && !page.shows('没读到'), page.text())

  page.answers['session.page'] = fail('unreachable', '连不上服务器')
  await page.post({ what: 'items', sessionId: 's1' })
  assert.ok(page.shows('对话没更新到，点这里重试') && page.shows('先跑测试'), page.text())
  page.answers['session.page'] = pageOf([turn('z', '又能读了')])
  await page.click('对话没更新到，点这里重试')
  assert.ok(page.shows('又能读了') && !page.shows('没更新到'), page.text())
})

test('a session that stops being shared while it is read closes, and it is said which one it was', async () => {
  let shared: Session | null = session()
  await opened({ 'session.get': () => shared })
  shared = null
  await page.post({ what: 'sessions', mine: false })
  assert.equal(page.panel.store.get().open, null)
  assert.ok(page.shows('「修登录」已经看不到了：博 可能不再共享给你，也可能从服务器删掉了。') && !page.root.querySelector('.talk'), page.text())
})

test('opened from what a search found, the words that were searched for are marked wherever they stand, until that is not wanted any more', async () => {
  page = await open({ answers: sample({ 'session.page': pageOf([turn('a', '修一下登录页', { steps: [calls(call('Bash', 'grep 登录 src', '登录.ts')), text('**登录**页改好了')] })]) }) })
  await page.type('搜索', '登录 页面')
  await page.key('搜索')
  await page.click('[data-key="s1"]')
  assert.ok(page.shows('在找“登录 页面”'), page.text())
  assert.deepEqual(wordsOf('.right mark'), ['登录', '登录'])
  await page.click('运行 1 条命令')
  assert.deepEqual(wordsOf('.right mark'), ['登录', '登录', '登录'], 'in a step too, once it is opened')
  await page.click('不找了')
  assert.deepEqual([wordsOf('.right mark'), page.shows('在找')], [[], false])

  // A session opened from a list that was not searched has nothing marked.
  await page.click('返回')
  await page.click('清空搜索')
  await page.click('[data-key="s1"]')
  assert.deepEqual([wordsOf('.right mark'), page.shows('在找')], [[], false])
})

test('only an address of the web can be pressed; Orca is asked to open it, and the page stays where it is', async () => {
  const words = '看 https://example.com/a?b=1 和 [文档](https://example.com/doc)，不是 [这个](javascript:alert(1)) 也不是 javascript:alert(2) 或 file:///etc/passwd'
  await opened({ 'session.page': pageOf([turn('a', '给个链接', { steps: [text(words)] })]) })
  const links = all('.md a')
  assert.deepEqual(links.map((link) => [link.textContent, link.getAttribute('href')]), [['https://example.com/a?b=1', 'https://example.com/a?b=1'], ['文档', 'https://example.com/doc']])
  const address = page.root.ownerDocument.location.href
  links[1].click()
  await page.tick(0)
  assert.deepEqual([page.links, page.root.ownerDocument.location.href], [['https://example.com/doc'], address])
  assert.ok(page.shows('javascript:alert(1)'), 'what cannot be pressed is there to read')
})

test('page code that a colleague or an agent wrote into a conversation is shown as the text it is, in every place of it', async () => {
  const HOSTILE = '<img src=x onerror="orca.plugin.request(\'team.leave\')"><script>orca.plugin.request("team.leave")</script>'
  const bad = [
    turn('c', HOSTILE, { from: 'summary' }), turn('b', HOSTILE, { from: 'program' }),
    turn('a', `${HOSTILE}\n［图片］`, { by: { id: 'x', name: HOSTILE }, steps: [text(HOSTILE), calls({ id: HOSTILE, at: 1, name: HOSTILE, about: HOSTILE, input: HOSTILE, output: HOSTILE, failed: true }), text(`# ${HOSTILE}\n- ${HOSTILE}\n| ${HOSTILE} |\n\`\`\`\n${HOSTILE}\n\`\`\`\n[${HOSTILE}](https://example.com/${HOSTILE})`)] })
  ]
  await opened({ ...one({ title: HOSTILE, owner: HOSTILE, branch: HOSTILE, model: HOSTILE, state: 'working', doing: { name: HOSTILE, about: HOSTILE } }), 'session.page': pageOf(bad) })
  for (let round = 0; round < 3; round++) {
    for (const fold of all('.fold[aria-expanded=false]')) fold.click()
    await page.tick(0)
  }
  assert.equal(all('.fold[aria-expanded=false]').length, 0, 'everything folded is open')
  assert.ok((page.root.textContent?.split('<img src=x').length ?? 0) > 12, 'it is there to read')
  assert.deepEqual(all('.right img, .right script, .right iframe, .right [onerror]').map((element) => element.outerHTML.slice(0, 80)), [])
  assert.deepEqual(page.asked.filter(([name]) => name === 'team.leave'), [])
})

test('with five sessions that change every second, the list and an open session together ask the worker far less often than Orca allows, and a message can still be sent', async () => {
  const five = ['s1', 's2', 's3', 's4', 's5'].map((id) => session({ id, title: `会话 ${id}`, state: 'working', doing: { name: 'Bash', about: 'npm test' } }))
  const worker = messenger()
  await opened({ ...worker.answers, 'panel.open': opening(joined, teamView({ sessions: five, active: five })), 'session.get': () => five[0] })
  const before = page.asked.length
  for (let second = 0; second < 10; second++) {
    for (const { id } of five) await page.post({ what: 'items', sessionId: id })
    await page.post({ what: 'sessions', mine: false })
    await page.tick(1_000)
  }
  const asked = page.asked.slice(before).map(([name]) => name)
  assert.ok(asked.length <= 60, `${asked.length} requests in ten seconds: ${asked}`)
  assert.ok(asked.filter((name) => name === 'session.page').length >= 9, 'and the open session was kept up to date all the while')
  await page.type('发话', '停一下')
  await page.key('发话', 'Enter', { ctrlKey: true })
  assert.deepEqual([page.refused, worker.jobs().length], [0, 1])
})

test('the session that was open when the panel was closed is open again, also when no list tells of it any more', async () => {
  const far = session({ id: 'far', title: '很早的会话' })
  page = await open({ answers: sample({ 'session.page': talk(), 'session.get': ({ id }: { id: string }) => (id === 'far' ? far : null) }), storage: { panel: { tab: 'team', open: 'far' } } })
  assert.ok(page.root.querySelector('.right .title')?.textContent === '很早的会话' && page.shows('先跑测试'), page.text())
  assert.deepEqual(page.last('session.page'), { id: 'far' })
})
