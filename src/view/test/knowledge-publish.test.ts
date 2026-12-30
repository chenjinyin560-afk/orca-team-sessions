/**
 * 要看的, on screen: an administrator sees on one page what is different, takes the tick off what is not to go out, and presses once; and
 * what was published before is under it, with the way back. The worker is a stand-in.
 *
 * Behind each test stands what it guards, of the four points that were settled with the prototype (`publish 1` to `publish 4`).
 */
import { afterEach, assert, test } from 'orca/testing'
import type { Deed } from '../../knowledge/protocol'
import { admin, bob, fail, joined, NOON, type Page } from './kit'
import { buttonOn, comes, deedsOn, FIELDS, found, known, night, opens, run, skill } from './knowledge-kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})
const deeds = () => deedsOn(page)
const button = (words: string) => buttonOn(page, words)
const ticks = () => [...page.root.querySelectorAll<HTMLInputElement>('.knowledge-card input[type=checkbox]')]
const review = (what: Parameters<typeof known>[0], special = {}) => opens(admin, known(what), special, '要看的')

test('an administrator: all of it is ticked, one press publishes it, and before that they read what to look for and what will be different', async () => {
  // Guards: publish 1 (一页看完差别，一个“发布 N 处”；“看一眼有没有人名、客户、地址”).
  page = await review({ proposals: [found(1), found(2, { what: 'out', entries: [17] })] }, { 'knowledge.do': { undo: 'u1', count: 2, version: 7 } })
  assert.ok(page.shows('新增 1 条，撤下 1 条') && page.shows('看一眼有没有人名、客户、地址') && page.shows('技能“团队知识”会换成第 7 版'), page.text())
  await page.click('看换了什么')
  assert.ok(page.shows('第 1 种报错的目录') && page.shows('第 2 种报错的目录'), page.text())
  await page.click('发布 2 处')
  assert.deepEqual(deeds(), [{ do: 'publish', seen: { 1: 'seal-1', 2: 'seal-2' }, skill: 'of 1,2' }])
  assert.ok(page.shows('已发布 2 处，技能“团队知识”换成第 7 版') && page.find('撤销'), page.text())
})

test('nothing of a night is wanted: that is one press, and there is one to take it back for as long as the server does', async () => {
  // Guards: publish 1 (“都不要”按了能撤销); function review of 知识 #12 (12 秒就没了).
  page = await review({ proposals: [found(1), found(2)] }, { 'knowledge.do': { undo: 'u2', count: 2 } })
  await page.click('都不要')
  await page.tick(9 * 60_000)
  assert.ok(page.shows('都不要了，还用现在这一版') && button('撤销'), page.text())
  await page.click('撤销')
  assert.deepEqual(deeds(), [{ do: 'leaveAll', seen: { 1: 'seal-1', 2: 'seal-2' }, draft: '' }, { do: 'undo', undo: 'u2' }])
})

test('after ten minutes the server does not take it back any more, and the page does not offer it', async () => {
  // Guards: no press that comes to nothing.
  page = await review({ proposals: [found(1), found(2)] }, { 'knowledge.do': { undo: 'u2', count: 2 } })
  await page.click('都不要')
  await page.tick(10 * 60_000 + 1)
  assert.ok(!page.shows('都不要了') && !button('撤销'), page.text())
})

test('what has no tick does not go out; without any there is nothing to press; and until when it waits stands on each', async () => {
  // Guards: publish 1 (不勾的不发); function review of 知识 #23 (没勾的一周后就没了，没有说).
  page = await review({ proposals: [found(1), found(2)] }, { 'knowledge.do': { count: 1 } })
  assert.equal([...page.root.querySelectorAll('.knowledge-card')].filter((one) => /没发的留到 \d+ 月 \d+ 日/.test(one.textContent!)).length, 2, page.text())
  await page.click('[aria-label="发布：第 1 种报错"]')
  await page.click('看换了什么')
  assert.ok(!page.shows('第 1 种报错的目录') && page.shows('第 2 种报错的目录'), page.text())
  await page.click('[aria-label="发布：第 2 种报错"]')
  assert.ok(button('发布')?.disabled && page.shows('一处也没勾'), page.text())
  await page.click('[aria-label="发布：第 2 种报错"]')
  await page.click('发布 1 处')
  assert.deepEqual(deeds(), [{ do: 'publish', seen: { 2: 'seal-2' }, skill: 'of 2' }])
})

test('of an entry that is changed only what is different is there, with what it says now; and nothing of a skill that stays as it is', async () => {
  // Guards: publish 1 (看差别；只改内容、目录没变的，技能不出新版).
  page = await review({ proposals: [found(1, { what: 'change', entries: [17], when: FIELDS.when, do: '换一个端口', good: FIELDS.good })] }, { 'knowledge.coming': { ...comes({ ids: [1] }), version: null, lines: [] }, 'knowledge.do': { count: 1, version: 0 } })
  const [card] = page.root.querySelectorAll('.knowledge-card')
  assert.deepEqual([card!.querySelector('del')?.textContent, card!.querySelector('ins')?.textContent, card!.querySelectorAll('dt').length], [`原来：${FIELDS.do}`, '改成：换一个端口', 1])
  assert.ok(!page.shows('技能“团队知识”会'), page.text())
  await page.click('发布 1 处')
  assert.ok(page.shows('已发布 1 处。装了“团队知识”的 AI 下次就用新的'), page.text())
})

test('64 号：the first time, it is said before the press that everybody has to install the skill themselves, once; and not that it gets there by itself', async () => {
  page = await review({ proposals: [found(1)] }, { 'knowledge.coming': { ...comes({ ids: [1] }), version: 1 } })
  assert.ok(page.shows('技能“团队知识”会有第 1 版。每个人第一次要自己在“技能”里点一下“安装”，以后自动换新版。') && !page.shows('电脑上自己换'), page.text())
})

test('an administrator puts one right on its card: it is not published by that, and goes out with the others', async () => {
  // Guards: publish 1 (改好了，发布的时候一起).
  let isRight = false
  page = await review({}, {
    'knowledge.page': () => known({ proposals: [found(1, isRight ? { do: '先停掉，再起', editedBy: '安', seal: 'right' } : {})] }),
    'knowledge.do': () => { isRight = true; return {} }
  })
  await page.click('改字')
  await page.type('[aria-label="照这个做"]', '先停掉，再起')
  await page.click('保存')
  assert.deepEqual(deeds(), [{ do: 'putRight', id: 1, fields: { when: '第 1 种报错', do: '先停掉，再起', good: FIELDS.good }, seal: 'seal-1' }])
  assert.ok(page.shows('改好了，发布的时候一起') && page.shows('安 改过字') && ticks()[0]!.checked && button('发布 1 处'), page.text())
})

test('two administrators put the same one right: the second one chooses where both have written, and what they send then is about what they have seen', async () => {
  // Guards: review #6 (别人刚改的不被盖掉).
  let isTheirs = false
  page = await review({}, {
    'knowledge.page': () => known({ proposals: [found(1, isTheirs ? { do: '晨改的办法', seal: 'theirs' } : {})] }),
    'knowledge.do': (deed: Deed) => {
      if (deed.do === 'putRight' && deed.seal === 'theirs') return {}
      isTheirs = true
      return fail('refused', '刚有新的改动，再看一眼')
    }
  })
  await page.click('改字')
  await page.type('[aria-label="照这个做"]', '安改的办法')
  await page.click('保存')
  assert.ok(page.shows('晨改的办法') && button('保存')?.disabled, page.text())
  await page.click('用我的')
  await page.click('保存')
  assert.deepEqual(deeds().map((deed) => deed.do === 'putRight' && [deed.seal, deed.fields.do]), [['seal-1', '安改的办法'], ['theirs', '安改的办法']])
})

test('the agent would have the skill say something else, and found nothing besides: that alone is looked at and published', async () => {
  // Guards: publish 1 (技能新的说法也只在这里发布).
  page = await review({ skill: skill({ draft: 'as written' }) }, {
    'knowledge.coming': { ids: [], version: 7, hasWords: true, why: '三个会话报错以后没有来查', lines: [{ how: 'in', line: '什么时候来查：一条命令报错的时候' }], seal: 'the words' }, 'knowledge.do': { version: 7 }
  })
  await page.click('看换了什么')
  assert.ok(page.shows('为什么：三个会话报错以后没有来查') && page.shows('什么时候来查：一条命令报错的时候'), page.text())
  await page.click('发布')
  assert.deepEqual(deeds(), [{ do: 'publish', seen: {}, skill: 'the words' }])
})

test('something is another by the time that they press: it is not published, they read that, and see how it is now', async () => {
  // Guards: review #6, #10 (发出去的就是看过的那一版).
  let isNew = false
  page = await review({}, {
    'knowledge.page': () => known({ proposals: [found(1, isNew ? { do: '晨改的办法', seal: 'another' } : {}), found(2)], skill: skill({ draft: 'as written' }) }),
    'knowledge.do': () => { isNew = true; return fail('refused', '刚有新的改动，再看一眼') }
  })
  await page.click('发布 2 处')
  assert.ok(page.shows('刚有新的改动，再看一眼') && page.shows('晨改的办法'), page.text())
  await page.click('都不要')
  assert.deepEqual(deeds().at(-1), { do: 'leaveAll', seen: { 1: 'another', 2: 'seal-2' }, draft: 'as written' })
})

test('what comes of it cannot be read: nothing can be published before that, and it can be read again', async () => {
  // Guards: review #6.
  let isThere = false
  page = await review({ proposals: [found(1)] }, { 'knowledge.coming': (asked: { ids: number[] }) => (isThere ? comes(asked) : fail('unreachable', '连不上团队服务器')) })
  assert.equal(button('发布 1 处')?.disabled, true)
  isThere = true
  await page.click('重试')
  assert.equal(button('发布 1 处')?.disabled, false)
})

test('what has changed since goes out only once an administrator has ticked it; and that tick is for what stood there, not for other words', async () => {
  // Guards: publish 1; function #4 (提前勾过，内容变了还带着旧勾).
  let now = found(1, { isOutdated: true })
  page = await review({}, { 'knowledge.page': () => known({ proposals: [now, found(3)] }) })
  assert.deepEqual(ticks().map(({ checked }) => checked), [false, true])
  await page.click('[aria-label="发布：第 1 种报错"]')
  assert.ok(button('发布 2 处'))
  now = found(1, { isOutdated: true, do: '晨改的办法', seal: 'another' })
  await page.post({ what: 'page', page: 'knowledge' })
  await page.tick(5_000)
  assert.deepEqual([page.shows('晨改的办法'), ticks().map(({ checked }) => checked)], [true, [false, true]])
})

test('one lacks what the sessions did not say: it cannot go out before that is filled in, which is a press away, and the others go', async () => {
  // Guards: what was decided after the first real nights (“待管理员补”的单独拦下，别的照发), and on 2026-12-25 (按钮叫“改”；也能直接“不要这条”).
  let isFilled = false
  const do_ = () => (isFilled ? '找数据库管理员开权限' : '请人开权限（待管理员补：找谁）')
  page = await review({}, {
    'knowledge.page': () => known({ proposals: [found(1), found(2, { do: do_(), lacks: isFilled ? [] : ['找谁'], seal: isFilled ? 'filled' : 'open' })] }),
    'knowledge.do': (deed: Deed) => { if (deed.do === 'putRight') isFilled = true; return { count: 1 } }
  })
  assert.ok(page.shows('还差“找谁”，会话里没有说') && page.shows('新增 1 条；1 处还差内容，不发'), page.text())
  assert.deepEqual(ticks().map(({ checked, disabled }) => [checked, disabled]), [[true, false], [false, true]])
  const on = [...page.root.querySelectorAll('button')].map((one) => one.textContent?.trim())
  assert.deepEqual(['补上', '改', '不要这条', '改字', '不要'].map((words) => on.filter((one) => one === words).length), [0, 1, 1, 1, 1], 'the last two are on the other card')
  await page.click('发布 1 处')
  await page.click('改')
  await page.type('[aria-label="照这个做"]', '找数据库管理员开权限')
  await page.click('保存')
  assert.deepEqual(ticks().map(({ checked, disabled }) => [checked, disabled]), [[true, false], [true, false]])
  await page.click('发布 2 处')
  assert.deepEqual(deeds().map((deed) => (deed.do === 'publish' ? deed.seen : deed.do)), [{ 1: 'seal-1' }, 'putRight', { 1: 'seal-1', 2: 'filled' }])
})

test('one of them is not wanted: it is one press on its card, which can be taken back, and no question comes after it', async () => {
  // Guards: what was decided (“不要”留着，按了能撤销，不问为什么).
  page = await review({ proposals: [found(1), found(2, { what: 'out', entries: [17] })] }, { 'knowledge.do': { undo: 'u1' } })
  await page.click('不要')
  assert.ok(page.shows('不要了') && button('撤销') && !page.shows('太琐碎'), page.text())
  await page.click('留着')
  assert.deepEqual(deeds(), [{ do: 'leave', id: 1 }, { do: 'leave', id: 2 }])
})

test('a night that did not come to its end: what was written by then stands where that of any other night does, with one line that says so', async () => {
  // Guards: what was decided (上次没整理完，已经写好 N 处；和正常那天进同一个页面).
  page = await review({ proposals: [found(1)], night: night({ last: run({ state: 'failed', why: '没有写出结果' }) }) })
  assert.ok(page.shows('上次没整理完，已经写好 1 处。') && button('发布 1 处'), page.text())
})

test('a member has no such page, and what waits there is in none of theirs', async () => {
  // Guards: what was decided (看差别和发布只给管理员).
  page = await opens(joined, known({ entries: [], proposals: [found(1), found(2)] }))
  assert.ok(!page.find('要看的') && page.shows('整理出 2 处，管理员发布以后就在这里') && !page.shows('第 1 种报错') && !button('看差别'), page.text())
})

test('61 号：待办 has one row for all that was found, for administrators alone; all of it is decided beside that, and then the row is gone', async () => {
  // Guards: what was decided (待办里知识只留“整理出新知识”这一行).
  let proposals = [found(1), found(2)]
  const now = () => known({ proposals, night: night({ last: run() }) })
  page = await opens(admin, now(), { 'knowledge.page': now, 'knowledge.do': () => { proposals = []; return { undo: 'u1', count: 2, version: 7 } } })
  await page.click('待办')
  assert.ok(page.shows('整理出 2 处新知识'), page.text())
  await page.click('看差别')
  const right = () => page.root.querySelector<HTMLElement>('.pane.right')
  assert.deepEqual([page.panel.store.get().page, right()?.querySelectorAll('.knowledge-card').length, page.root.querySelector('.left .u-stack')?.classList.contains('cur')], ['todo', 2, true], page.text())
  await page.click('发布 2 处')
  await page.tick(0)
  assert.deepEqual([deeds().map((one) => (one as { do: string }).do), page.panel.store.get().page, page.root.querySelectorAll('.left .u-stack').length], [['publish'], 'todo', 0], page.text())
  assert.ok(right()?.textContent?.includes('没有要看的') && button('撤销'), 'it stays open, with the way back')
  await page.click('关闭')
  assert.ok(right() === null && page.shows('现在没有等你的事'), page.text())
  page.close()
  page = await opens(joined, known({ proposals: [found(1)] }))
  await page.click('待办')
  assert.ok(!page.shows('整理出'), page.text())
})

test('what was published before: five at first, older ones by a press as far as they go, and at the end how it was before there was any', async () => {
  // Guards: function review of 知识 #29 (只能翻到最近一百版), #12 (没有第一版以前可回).
  const all = Array.from({ length: 130 }, (_, nth) => ({ id: 130 - nth, at: NOON - nth * 60_000, userId: bob.id, name: bob.name, words: `发布了 ${130 - nth} 处` }))
  const from = ({ before }: { before: number }) => {
    const rest = all.filter(({ id }) => before === 0 || id < before)
    return { versions: rest.slice(0, 100), hasMore: rest.length > 100 }
  }
  page = await review({ version: all[0]! }, { 'knowledge.versions': from, 'knowledge.do': {} })
  const rows = () => [...page.root.querySelectorAll('.knowledge-version')].map((one) => one.querySelector('.knowledge-nth')!.textContent)
  assert.deepEqual([rows().length, page.shows('还没有知识的时候')], [5, false])
  for (let presses = 0; button('更早的'); presses++) {
    assert.ok(presses < 20, 'it comes to an end')
    await page.click('更早的')
  }
  assert.deepEqual([rows().length, rows().at(-2), rows().at(-1)], [131, '第 1 版', '最早'])
  const back = [...page.root.querySelectorAll<HTMLElement>('.knowledge-version button')]
  back.at(-1)!.click()
  await page.tick(0)
  assert.deepEqual([deeds(), back.length], [[{ do: 'goBack', version: 0 }], 130])
})
