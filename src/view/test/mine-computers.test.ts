/**
 * 我的 over several computers, one of which is slow, does not answer, or has a copy of a session that another one shares;
 * and one's own session on another computer, opened here. The numbers in brackets are those of the reviews of 我的: W the
 * first one, V the last.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { Computer, ListedSession, OlderList, Work } from '../../protocol'
import { ann, bob, cat, colleague, fail, held, joined, NOON, open, opening, own, ownList, sample, session, teamView, thisComputer, wordsIn, type Answers, type Page } from './kit'
import { messenger, pageOf, turn } from './talk'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const HOUR = 3_600_000
const box: Computer = { place: 'ssh:box', hostId: 'h2', name: '开发机', online: true }
const home: Computer = { place: 'other:h3', hostId: 'h3', name: '家里的', online: true }
/** One that only its computer has, as the worker lists it from there. */
const alone = (hostId: string, about: Partial<ListedSession> & { id: string }): ListedSession => own({
  hostId, onlyOn: hostId, ownId: hostId === 'h1' ? `here ${about.id}` : `at ${hostId} ${about.id}`, here: hostId !== 'h3', composer: { kind: 'own' }, ...about
})
/** Opens 我的 with these computers and what each has; `more` may have other answers. */
async function mine(computers: Computer[], lists: Record<string, ListedSession[]>, more: Answers = {}, storage: object = {}): Promise<void> {
  page = await open({
    answers: sample({
      'panel.open': opening(joined, teamView({ people: [colleague(ann), colleague(bob), colleague(cat)], sessions: [] })), 'computers.list': computers,
      'computers.allSessions': ({ hostId }: { hostId: string }) => ownList(lists[hostId] ?? [], hostId === 'h1' ? {} : { orca: { kind: 'elsewhere' } }), ...more
    }), storage: { panel: { tab: 'mine', ...storage } }
  })
}
const keys = () => [...page.root.querySelectorAll<HTMLElement>('.left [data-key]')].map((row) => row.dataset.key)
const titles = () => [...page.root.querySelectorAll('.left [data-key] .t')].map(wordsIn)
const head = () => wordsIn(page.root.querySelector('.right .head')!)

// ----- paging back, while one of them is slow -----

/** So many sessions on a computer, one each hour, and how that computer answers for the older ones; its list has the first ten. */
function history(hostId: string, count: number, from = NOON) {
  const all = Array.from({ length: count }, (_, nth) => alone(hostId, { id: `${hostId}-${nth}`, title: `${hostId} 第 ${nth + 1} 个`, updatedAt: from - nth * HOUR }))
  const older = ({ before, limit }: { before: number; limit: number }): OlderList => {
    const left = all.filter(({ updatedAt }) => updatedAt < before)
    return { sessions: left.slice(0, limit), more: left.length > limit }
  }
  return { list: ownList(all.slice(0, 10), { orca: { kind: 'elsewhere' }, ...(count > 10 && { allSince: all[9]!.updatedAt + 1 }) }), older }
}
type Asked = { place: string; before: number; limit: number }
const olderAsked = (place: string) => page.asked.filter(([name, input]) => name === 'computers.olderSessions' && (input as Asked).place === place).length

/** This computer, which answers at once, and a slow one: what it says about older sessions comes when `slow` is let go. */
async function withSlow(counts: [here: number, there: number]) {
  const [here, there] = [history('h1', counts[0]), history('h2', counts[1])]
  const waiting: (() => void)[] = []
  await mine([thisComputer, box], {}, {
    'computers.allSessions': ({ hostId }: { hostId: string }) => (hostId === 'h1' ? here.list : there.list),
    'computers.olderSessions': (asked: Asked) => (asked.place === 'local' ? here.older(asked) : new Promise((resolve) => { waiting.push(() => resolve(there.older(asked))) }))
  })
  return { answer: async () => { waiting.splice(0).forEach((go) => go()); await page.tick(0); await page.tick(500) } }
}

test('a slow computer holds the list up for three seconds and no longer: then the others go on, it is said which one is slow, and what it has comes in between (W12)', async () => {
  const slow = await withSlow([30, 40])
  await page.tick(2_000)
  assert.ok(page.shows('正在读取更早的会话…'), page.text())
  const before = titles().length
  await page.tick(1_500)
  assert.ok(titles().length > before, 'the ones of this computer go further back')
  assert.ok(page.shows('「开发机」回得慢，先列出别的电脑上的。它那里更早的会话，读到了会插进来。'), page.text())
  const shown = titles()
  await slow.answer()
  assert.equal(page.shows('回得慢'), false)
  assert.ok(shown.every((title) => titles().includes(title)), 'nothing that was there goes away')
  const times = titles().map((title) => Number(/第 (\d+) 个/.exec(title)![1]))
  assert.deepEqual(times, times.toSorted((a, b) => a - b), 'and all of it is in the order of time')
  assert.ok(titles().filter((title) => title.startsWith('h2')).length > 10)
})

test('while a slow one has not answered, the others are not read further than what is wanted (V8: they were read to their end)', async () => {
  await withSlow([600, 60])
  await page.tick(20_000)
  assert.ok(olderAsked('local') <= 2, `asked ${olderAsked('local')} times`)
  assert.equal(olderAsked('ssh:box'), 1, 'nor is the slow one asked twice')
})

test('one that was slow is asked beside the others the next time, and waited for by none (W12)', async () => {
  const slow = await withSlow([30, 200])
  await page.tick(3_500)
  await slow.answer() // which takes half a second here: it is behind, and asked for more
  assert.deepEqual([olderAsked('ssh:box'), page.shows('回得慢')], [2, true], 'at once, and not after three more seconds')
})

test('one that did not answer can be asked again though all is known of the others, and is then caught up with (W12: 重试 did nothing)', async () => {
  const [here, there] = [history('h1', 12), history('h2', 40)]
  await mine([thisComputer, box], {}, {
    'computers.allSessions': ({ hostId }: { hostId: string }) => (hostId === 'h1' ? here.list : there.list),
    'computers.olderSessions': (asked: Asked) => (asked.place === 'local' ? here.older(asked) : fail('failed', '那台电脑没有及时回应'))
  })
  await page.tick(1_000)
  assert.ok(page.shows('没读到「开发机」上更早的会话：那台电脑没有及时回应'), page.text())
  assert.ok(titles().includes('h1 第 12 个'), 'what the others have is there')
  page.answers['computers.olderSessions'] = (asked: Asked) => (asked.place === 'local' ? here.older(asked) : there.older(asked))
  await page.click('重试')
  await page.tick(1_000)
  assert.equal(page.shows('没读到'), false, page.text())
  assert.equal(titles().filter((title) => title.startsWith('h2')).length, 40)
  assert.ok(page.shows('没有更早的了'))
})

test('looking at one computer alone does not go by how far the list of all went (W12)', async () => {
  await withSlow([60, 60])
  await page.tick(3_500)
  await page.click('开发机')
  await page.tick(100)
  assert.deepEqual(titles().filter((title) => title.startsWith('h2')).length, 10)
  assert.ok(page.shows('正在读取更早的会话…') && !page.shows('没有更早的了'), page.text())
})

test('all computers are one list by when each was used, and a row says which one it is on, but for this one; one project on two of them is one group (我的 over all computers)', async () => {
  const at = (name: string) => ({ project: 'web', workspace: { name, project: 'web', branch: 'main' } })
  await mine([thisComputer, box, home], {
    h1: [alone('h1', { id: 'a', title: '这台的', updatedAt: NOON - 3 * HOUR, ...at('登录') })], h2: [alone('h2', { id: 'b', title: '开发机的', updatedAt: NOON - HOUR, ...at('登录') })],
    h3: [alone('h3', { id: 'c', title: '家里那个', updatedAt: NOON - 2 * HOUR, project: 'web', workspace: null }), alone('h3', { id: 'd', title: '别的项目', updatedAt: NOON - 4 * HOUR, project: 'shop', workspace: undefined })]
  })
  assert.deepEqual(titles(), ['开发机的', '家里那个', '这台的', '别的项目'])
  assert.deepEqual([...page.root.querySelectorAll('.left [data-key]')].map((row) => row.querySelector('.where')?.textContent), ['开发机', '家里的', undefined, '家里的'])
  const heads = () => [...page.root.querySelectorAll('.left .group')].map((head) => head.textContent)
  await page.click('筛选')
  await page.choose('怎么分组', 'project')
  assert.deepEqual(heads(), ['web › 登录2', 'web › 不在工作区1', 'shop1'])
  await page.choose('怎么分组', 'computer')
  assert.deepEqual(heads(), ['开发机1', '家里的2', '笔记本（这台）1'])
  await page.choose('怎么分组', 'time')
  await page.click('家里的')
  assert.deepEqual(titles(), ['家里那个', '别的项目'], 'or only one computer’s')
})

// ----- the same name on two computers -----

/** The page of a session as its computer or the server gives it: what it was asked for by stands in it. */
const pages = { 'session.page': ({ id }: { id: string }) => pageOf([turn('t1', `读的是 ${id}`)]) }

test('a session that two computers have under one name is two rows, each with its own words, page and way in (W5)', async () => {
  const worker = messenger()
  await mine([thisComputer, box, home], { h2: [alone('h2', { id: 'x', title: '开发机上接着说的' })], h3: [alone('h3', { id: 'x', title: '家里接着说的' })] }, { ...pages, ...worker.answers })
  assert.deepEqual(titles().toSorted(), ['家里接着说的', '开发机上接着说的'].toSorted())
  await page.click('家里接着说的')
  await page.tick(0)
  assert.ok(page.shows('读的是 at h3 x'), page.text())
  await page.post({ what: 'computers' }) // both lists are read once more, in whatever order
  await page.tick(1_000)
  assert.ok(page.shows('读的是 at h3 x') && head().includes('家里接着说的'), head())
  await page.type('发话', '给家里的')
  await page.key('发话', 'Enter', { ctrlKey: true })
  const said = page.last('jobs.start') as Extract<Work, { kind: 'say' }>
  assert.deepEqual([said.id, said.text], ['at h3 x', '给家里的'])
})

test('when the copy on another computer is shared, the open one stays what it is, and says that the other one is shared (V1: the page moved to that one, and the next words went there)', async () => {
  const [at2, at3] = [alone('h2', { id: 'x', title: '开发机上的' }), alone('h3', { id: 'x', title: '家里的那份' })]
  const lists: Record<string, ListedSession[]> = { h2: [at2], h3: [at3] }
  await mine([thisComputer, box, home], lists, pages)
  await page.click('家里的那份')
  await page.tick(0)
  lists.h2 = [own({ id: 'x', title: '开发机上的', hostId: 'h2', here: true, sharedId: 's9', visibility: 'team', role: 'view', ownId: 'at h2 x' })]
  lists.h3 = [{ ...at3, hasTwin: true }]
  // The server's own list says it first, before any computer does.
  page.answers['session.get'] = session({ id: 's9', mine: true, owner: '安', ownerId: 'ann', hostId: 'h2', sourceId: 'x', title: '开发机上的' })
  await page.post({ what: 'computers' })
  await page.tick(1_000)
  assert.ok(head().includes('家里的那份') && page.shows('读的是 at h3 x') && !page.shows('读的是 s9'), page.text())
  assert.ok(page.shows('同一个会话在你的另一台电脑上共享着，这一份没有。在这一份里接着说，同事看到的就会变成这一份。'), head())
  assert.deepEqual(keys().toSorted(), ['ann/x', 'ann/x @h3'], 'a row for each')
})

test('when the open one itself is shared, its page goes on as that; when that is over, its row is that of its computer again (V1)', async () => {
  const lists: Record<string, ListedSession[]> = { h2: [alone('h2', { id: 'x', title: '开发机上的' })] }
  await mine([thisComputer, box], lists, pages)
  await page.click('开发机上的')
  await page.tick(0)
  assert.ok(page.shows('读的是 at h2 x'), page.text())
  const asShared = own({ id: 'x', title: '开发机上的', hostId: 'h2', here: true, sharedId: 's9', visibility: 'team', role: 'view', ownId: 'at h2 x' })
  lists.h2 = [asShared]
  await page.post({ what: 'computers' })
  await page.tick(1_000)
  assert.ok(page.shows('读的是 s9') && !page.shows('没有共享'), page.text())
  assert.deepEqual(keys(), ['ann/x'])
  lists.h2 = [alone('h2', { id: 'x', title: '开发机上的' })]
  page.answers['session.get'] = null
  await page.post({ what: 'computers' })
  await page.tick(1_000)
  assert.deepEqual(keys(), ['ann/x @h2'])
})

// ----- one on another computer, opened here -----

test('the page of one that is not shared and on another computer says which way its words come; in the list, that titles do; nothing is asked for before it is opened (W, V4)', async () => {
  await mine([thisComputer, home], { h1: [alone('h1', { id: 'near', title: '这台上的', preview: { from: 'agent', text: '这台的最后一句' } })], h3: [alone('h3', { id: 'far', title: '家里的那个' })] }, pages)
  assert.ok(page.shows('你别的电脑上没共享的会话，标题、文件夹、分支会经过团队服务器转一下，不保存；内容点开才转。'), page.text())
  assert.ok(page.shows('这台的最后一句'), 'what is here has its last words in the list')
  await page.tick(60_000)
  for (const name of ['session.page', 'computers.aboutSession']) assert.equal(page.count(name), 0, `${name} was asked for by nobody`)
  await page.click('家里的那个')
  await page.tick(0)
  assert.deepEqual(page.last('session.page'), { id: 'at h3 far' })
  assert.ok(head().includes('这个会话没有共享，内容经过团队服务器转一下，不保存。') && head().includes('它在你的另一台电脑「家里的」上，到那边打开'), head())
  await page.click('这台上的')
  await page.tick(0)
  assert.equal(head().includes('经过团队服务器'), false, 'of one on this computer nothing does')
  assert.ok(page.shows('这个会话没有共享，只有你自己看得到。'), page.text())
})

test('one’s own that is shared from another computer says on its page which one that is, also for whoever comes from 同事的 and has not been at 我的 (cell 开41: it named none)', async () => {
  const theirs = session({ id: 's9', title: '家里共享的', mine: true, owner: '安', ownerId: 'ann', hostId: 'h3', sourceId: 'x', here: false, state: 'closed', composer: { kind: 'own' } })
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView({ sessions: [theirs] })), 'session.get': { ...theirs, grants: [], visits: [], collected: false }, 'computers.list': [thisComputer, home] }) })
  assert.equal(page.count('computers.list'), 0)
  await page.click('家里共享的')
  await page.tick(0)
  assert.ok(wordsIn(page.root.querySelector('.right')!).includes('它在你的另一台电脑「家里的」上，到那边打开'), wordsIn(page.root.querySelector('.right')!))
  await page.tick(5_000)
  assert.equal(page.count('computers.list'), 1, 'asked once')
})

test('with this computer alone, nothing is said about the server (V4)', async () => {
  await mine([thisComputer], { h1: [alone('h1', { id: 'near' })] })
  assert.equal(page.shows('经过团队服务器'), false)
})

test('what a program ran by itself opens to be read: it has no box, and is not shared (W15)', async () => {
  const ran = own({ id: 'ran', title: '列出要改的文件', hostId: null, byProgram: true, onlyOn: 'h1', ownId: 'here ran', composer: { kind: 'none', why: 'program' } })
  await mine([thisComputer], { h1: [alone('h1', { id: 'near', title: '我聊的' }), ran] }, pages)
  await page.click('程序自动跑的')
  await page.click('列出要改的文件')
  await page.tick(0)
  assert.ok(page.shows('读的是 here ran') && page.shows('这个会话是程序自己跑的，只能看，不能往里发话。'), page.text())
  assert.equal(page.find('发话'), null)
  assert.equal([...page.root.querySelectorAll('.right .head .btn')].some((button) => wordsIn(button).includes('共享')), false)
})

// ----- words that were for nobody else -----

/** One's own session here, open, with its box; `lists` can be changed. */
async function writing(): Promise<{ lists: Record<string, ListedSession[]>; worker: ReturnType<typeof messenger> }> {
  const worker = messenger()
  const lists = { h1: [alone('h1', { id: 'x', title: '私下的' })] }
  await mine([thisComputer], lists, { ...pages, ...worker.answers })
  await page.click('私下的')
  await page.tick(0)
  return { lists, worker }
}
const shared = (about: Partial<ListedSession> = {}) => own({ id: 'x', title: '私下的', sharedId: 's9', visibility: 'team', role: 'view', ownId: 'here x', here: true, ...about })
const isShared = async (lists: Record<string, ListedSession[]>, about?: Partial<ListedSession>) => {
  lists.h1 = [shared(about)]
  await page.post({ what: 'sessions', mine: true })
  await page.tick(1_000)
}
const send = () => page.key('发话', 'Enter', { ctrlKey: true })
const box_ = () => page.find('发话') as HTMLTextAreaElement
const starts = () => page.asked.filter(([name]) => name === 'jobs.start').map(([, input]) => input as Extract<Work, { kind: 'say' }>)

test('what was begun while nobody else saw the session is held back once: it says how many see it by now, and the second press sends it (W3)', async () => {
  const { lists } = await writing()
  await page.type('发话', '私下写的一半')
  await isShared(lists)
  assert.equal(box_().value, '私下写的一半')
  await send()
  assert.deepEqual(starts(), [])
  assert.ok(page.shows('这个会话已经共享给全团队 2 个人，他们会看到这句。'), page.text())
  await page.type('发话', '改过以后的')
  await send()
  assert.deepEqual(starts().map(({ id, text }) => [id, text]), [['s9', '改过以后的']], 'who has read that is not asked again')
  await page.type('发话', '后来写的')
  await send()
  assert.equal(starts().length, 2, 'what is written since is written for them')
  assert.equal(page.shows('他们会看到这句'), false)
})

test('shared with chosen people, it says how many; on the server but seen by nobody else, nothing is held back (W3)', async () => {
  const { lists } = await writing()
  await page.type('发话', '给指定的人')
  await isShared(lists, { visibility: 'people', grants: [{ userId: 'bob', name: '博', role: 'view' }] })
  await send()
  assert.ok(page.shows('这个会话已经共享给 1 个人，他们会看到这句。'), page.text())
  page.close()
  const again = await writing()
  await page.type('发话', '只存上去的')
  await isShared(again.lists, { visibility: 'private' })
  await send()
  assert.deepEqual(starts().map(({ text }) => text), ['只存上去的'])
})

test('words that came back because it was shared just when they were sent are in the box again on 重试, with who sees them; the next press sends them (V2)', async () => {
  const { lists, worker } = await writing()
  const why = '这个会话已经共享给全团队 2 个人，他们会看到这句，所以没有送进去'
  await page.type('发话', '发出去的那一刻')
  await send()
  lists.h1 = [shared()]
  const read = page.count('computers.allSessions')
  await worker.end({ outcome: 'not_sent', why })
  await page.post({ what: 'jobs' })
  await page.tick(1_000)
  assert.ok(page.count('computers.allSessions') > read, 'who sees it is read again at once')
  assert.ok(page.shows(`没送到：${why}`), page.text())
  await page.click('重试')
  await page.tick(0)
  assert.equal(box_().value, '发出去的那一刻')
  assert.ok(page.shows('他们会看到这句。确定要发，再点一次'), page.text())
  await send()
  assert.deepEqual(starts().map(({ id }) => id), ['here x', 's9'])
})

test('one that waits in the chat of a session that is on no server stands under the conversation for as long as it does, and what did not go in comes back (W10)', async () => {
  const { worker } = await writing()
  await page.type('发话', '等批准时写的')
  await send()
  await worker.end({ outcome: 'queued', why: '' })
  await page.post({ what: 'jobs' })
  await page.tick(0)
  assert.ok(page.shows('排在它的聊天里，轮到它就送进去。没有送成的话，会连同原因回到这里。'), page.text())
  await page.tick(20 * 60_000)
  assert.ok(page.shows('排在它的聊天里'), 'not only for ten minutes')
})

test('an answer that comes after somebody has gone on to another computer’s list changes nothing there (W12)', async () => {
  const { answer, release } = held<unknown>()
  const [here, there] = [history('h1', 12), history('h2', 12)]
  await mine([thisComputer, box], {}, {
    'computers.allSessions': ({ hostId }: { hostId: string }) => (hostId === 'h1' ? here.list : there.list),
    'computers.olderSessions': (asked: Asked) => (asked.place === 'local' ? answer : there.older(asked))
  })
  await page.click('开发机')
  release(here.older({ place: 'local', before: NOON - 9 * HOUR, limit: 50 } as Asked))
  await page.tick(5_000)
  assert.ok(titles().every((title) => title.startsWith('h2')), titles().join())
})
