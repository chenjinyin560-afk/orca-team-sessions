/**
 * The page where one joins, with whatever somebody was sent: when the server is asked whose a code is, whose login it is
 * said to be, and how somebody comes back who was here before. Reviews: Codex, accounts, 2 (a code alone went to the team
 * that somebody was in before, though nothing had been pressed), 3 (nobody was asked whether the login is theirs) and 12 (a
 * command that the shells of Windows do not take); Codex, accounts-fix, 2; the owner's report of 12-24 about two copies.
 */
import { afterEach, assert, test } from 'orca/testing'
import type { LastTeam, Status } from '../../protocol'
import type { OtherCopy } from '../../two-copies/protocol'
import { fail, held, joined, nobody, open, opening, sample, settle, type Answers, type Page } from './kit'

let page: Page
let isOpen = false
const close = () => {
  isOpen = false
  assert.deepEqual(page.errors, [])
  page.close()
}
afterEach(close)

const [SERVER, CODE] = ['https://team.example.com', 'a1B2-c3_d4']
const LINK = `${SERVER}/join#${CODE}`
/** Opens that page; one that is open already is closed. */
const joining = async (special: Answers = {}, status: Partial<Status> = {}) => {
  if (isOpen) close()
  const answers = sample({ 'panel.open': opening({ ...nobody, ...status }, null), 'team.checkCode': null, 'team.join': joined, ...special })
  page = await open({ answers })
  isOpen = true
  return answers
}
const paste = (text: string) => page.type('#join-link', text)
const button = () => page.find('.foot .pri') as HTMLButtonElement
const isThere = (what: string) => page.find(what) !== null

test('an invitation’s link is all that is needed besides a name: whose it is, is asked as soon as it is there', async () => {
  const answers = await joining()
  await paste(`点开这个链接：${LINK}`)
  assert.deepEqual(page.last('team.checkCode'), { server: SERVER, code: CODE })
  assert.ok(page.shows('认出来了：team.example.com') && page.shows('还没填：你的名字') && button().disabled, page.text())
  await page.type('#join-name', '丹')
  answers['panel.open'] = opening()
  await page.click('加入')
  assert.deepEqual(page.last('team.join'), { server: SERVER, name: '丹', code: CODE, connect: true }, 'and nobody is said to be somebody whom the team knows')
})

test('81 号：a login that the team knows is said to be that person’s before anything is pressed; the press says so, and the server is told whose it was', async () => {
  await joining({ 'team.checkCode': { id: 'bob', name: '博' } })
  await paste(LINK)
  assert.ok(page.shows('这是 博 的登录。') && page.shows('不是的话先别点'), page.text())
  assert.deepEqual([isThere('#join-name'), button().textContent, page.count('team.join')], [false, '我是 博，登录', 0])
  await page.click('我是 博，登录')
  assert.deepEqual(page.last('team.join'), { server: SERVER, name: '博', code: CODE, as: 'bob', connect: true })
})

test('the lines that older plugins copied are understood as well, also as one line', async () => {
  await joining()
  for (const text of [`在 Orca 右侧的“团队会话”里填下面两项，名字随便填，会沿用原来的。\n服务器地址：${SERVER}\n登录码：${CODE}`, `服务器地址：${SERVER} 重新登录码：${CODE}`, `team.example.com/join#${CODE}`]) {
    await paste('')
    await paste(text)
    assert.ok(page.shows('认出来了：team.example.com'), text)
    assert.equal((page.last('team.checkCode') as { code: string }).code, CODE)
  }
  await paste('把那个码发我')
  assert.ok(page.shows('认不出这一串') && button().disabled, page.text())
})

const before: LastTeam = { server: 'http://old.example.com:7420', name: '安', isAdmin: false, admins: ['博', '陈'], others: [] }

test('a code alone is for the team of before, and that is a guess: the address is said, and nobody is sent the code until 加入 is pressed', async () => {
  await joining({}, { before })
  assert.equal(page.shows('这个地址没有加密'), false, 'there is nothing to send yet')
  await paste(CODE)
  assert.ok(page.shows('会用在你以前在的 old.example.com:7420') && page.shows('点“加入”才发过去') && page.shows('这个地址没有加密'), page.text())
  assert.equal(page.count('team.checkCode'), 0)
  await page.click('加入')
  assert.deepEqual([page.last('team.join'), page.count('team.checkCode')], [{ server: before.server, name: '安', code: CODE, connect: true }, 0])
})

test('without encryption no server is asked whose it is: that would send the code', async () => {
  await joining()
  await paste(`http://team.example.com/join#${CODE}`)
  assert.deepEqual([page.count('team.checkCode'), page.shows('这个地址没有加密')], [0, true])
})

test('what the server says of a code that is not in the field any more is not said of the one that is', async () => {
  const [first, second] = [held<{ id: string; name: string } | null>(), held<{ id: string; name: string } | null>()]
  const answers = [first.answer, second.answer]
  await joining({ 'team.checkCode': () => answers.shift() })
  await paste(LINK)
  await paste(`${SERVER}/join#another-code`)
  second.release(null)
  first.release({ id: 'bob', name: '博' })
  await settle()
  assert.deepEqual([page.shows('这是 博 的登录'), isThere('#join-name')], [false, true])
  await paste('')
  await page.click('分开填')
  assert.deepEqual([isThere('#join-server'), page.shows('邀请码或登录码')], [true, true])
})

test('that a code could not be asked about is no trouble before joining, which says what is wrong', async () => {
  await joining({ 'team.checkCode': fail('unreachable', '连不上服务器'), 'team.join': fail('refused', '这个码不能用') })
  await paste(LINK)
  assert.equal(page.root.querySelector('[role=alert]'), null)
  await page.type('#join-name', '丹')
  await page.click('加入')
  assert.ok(page.shows('没有加入 这个码不能用') && page.shows('认出来了：team.example.com'), page.text())
})

test('a code that turns out to be somebody else’s is asked about on a page of its own, where nothing has been done yet', async () => {
  const unsure: Status = { ...nobody, unsure: { name: '博', server: SERVER, connect: true } }
  const answers = await joining({ 'team.join': unsure })
  await paste(LINK)
  await page.type('#join-name', '丹')
  await page.click('加入')
  assert.ok(page.shows('这是 博 的登录') && page.shows('现在还什么都没做：点“我是 博”以后，才连接这台电脑') && !isThere('#join-link'), page.text())

  answers['team.settle'] = fail('refused', '这个码不能用')
  await page.click('我是 博')
  assert.ok(page.shows('没有成功 这个码不能用') && isThere('不是我'), page.text())
  answers['team.settle'] = { ...nobody, problem: '没有登录成 博，那个码还能用。请告诉发码的人贴错了' }
  await page.click('不是我')
  assert.deepEqual(page.last('team.settle'), { isMine: false })
  assert.ok(isThere('#join-link') && page.shows('没有登录成 博，那个码还能用。'), page.text())
  assert.equal((page.find('#join-link') as HTMLInputElement).value, '', 'the code that is somebody else’s is not left there')
})

test('who joins without connecting this computer reads that on that page, too, and once it is theirs they are in', async () => {
  const answers = await joining({ 'team.settle': joined }, { unsure: { name: '博', server: SERVER, connect: false } })
  assert.ok(page.shows('才用这个身份打开团队的会话') && !page.shows('连接这台电脑、读'), page.text())
  answers['panel.open'] = opening()
  await page.click('我是 博')
  await page.click('团队')
  assert.ok(page.shows('修登录'), page.text())
})

/** What one who was here before reads at once, and all of it. */
const waysOf = async (about: Partial<LastTeam>) => {
  await joining({}, { before: { ...before, ...about } })
  const said = page.text()
  if (isThere('还有别的办法')) await page.click('还有别的办法')
  else if (isThere('我自己就是管理员')) await page.click('我自己就是管理员')
  const all = { said, all: page.text(), command: page.root.querySelector('code')?.textContent ?? '' }
  assert.equal(/贴到上面/.test(all.all), false, 'the fields are under it')
  return all
}

test('who was here before reads how they come back, the easiest way first: another computer of theirs, or an administrator by name', async () => {
  const both = await waysOf({ others: ['办公室的电脑'] })
  assert.ok(both.said.includes('你以前在这台电脑上用过，名字是「安」，服务器是 old.example.com:7420。') && both.said.includes('在你另一台还登录着的电脑（办公室的电脑）上') && !both.said.includes('管理员 博'), both.said)
  assert.ok(both.all.includes('请管理员 博、陈给你“重新登录码”，把收到的贴到下面。'), both.all)
  const { all, command } = await waysOf({})
  assert.deepEqual([all.includes('请管理员 博、陈给你'), command], [true, ''], 'a member is not told what only an administrator can do')
})

test('the only administrator gets the command for the server at once, and so does, on a press, whoever may be one: nothing was noted of them, or there are others', async () => {
  const alone = await waysOf({ isAdmin: true, admins: [] })
  assert.ok(alone.said.includes('你是唯一的管理员') && !alone.said.includes('请管理员'), alone.said)
  assert.equal(alone.command, 'docker exec team-sessions node server/relogin.mjs 安')
  assert.ok(alone.said.includes('不用 Docker 的，在服务器程序的文件夹里运行 DATA=<数据文件夹> node server/relogin.mjs 安'), alone.said)
  const unknown = await waysOf({ name: '', admins: null })
  assert.ok(unknown.said.includes('你以前在这台电脑上用过，服务器是 old.example.com:7420。') && unknown.said.includes('我自己就是管理员') && !unknown.said.includes('docker'), unknown.said)
  assert.ok(unknown.all.includes('（最后两个字换成你的名字）') && unknown.command.endsWith('relogin.mjs 名字'), unknown.all)
  assert.equal((await waysOf({ isAdmin: true, admins: ['博'] })).command, 'docker exec team-sessions node server/relogin.mjs 安')
})

test('80 号：under the field stands where the string comes from: for a second computer of one’s own, for whoever is new, and for whoever was here without anybody knowing who', async () => {
  // Guards: the owner looked at this page on a second computer on 12-24, and asked how such a string is made and what others need.
  const from = () => [...page.root.querySelectorAll('.join-from dt')].map((one) => one.textContent)
  await joining()
  assert.deepEqual(from(), ['自己的另一台电脑', '第一次加入'])
  assert.ok(page.shows('在已经登录的那台上点 齿轮 → 我的电脑 → 添加电脑') && page.shows('让管理员点 齿轮 → 设置和成员 → 邀请同事，把那一串发给你。'), page.text())
  await joining({}, { before: { ...before, name: '', admins: null } })
  assert.deepEqual(from(), ['自己的另一台电脑', '第一次加入', '以前加入过'])
  await joining({}, { before })
  assert.deepEqual(from(), [], 'of whom something is known, the way back is said above')
})

test('once an invitation is there, it counts: where they were before is not spoken of, whichever server that was', async () => {
  await joining({}, { before })
  assert.ok(page.shows('old.example.com:7420'))
  await paste(LINK)
  assert.ok(page.shows('认出来了：team.example.com') && !page.shows('old.example.com'), page.text())
  await page.click('加入')
  assert.equal((page.last('team.join') as { server: string }).server, SERVER)
})

test('the command has the name as every shell takes it, and none that a shell would take for something else', async () => {
  for (const [name, word] of [['林 安', '"林 安"'], ['O’Neil', '"O’Neil"'], ["d'Arc", `"d'Arc"`], ['a$b', '名字'], ['a"b', '名字'], ['50%', '名字'], ['a&b', '名字']]) {
    assert.equal((await waysOf({ name, isAdmin: true, admins: [] })).command, `docker exec team-sessions node server/relogin.mjs ${word}`, name)
  }
})

const copy = (about: Partial<OtherCopy> = {}): OtherCopy => ({ version: '0.1.0', from: 'folder', isConnected: true, ...about })

test('where another copy of the plugin is connected, that is said before all else, and nobody is sent to an administrator', async () => {
  await joining({ 'copies.other': copy() }, { before: { ...before, name: '', admins: null } })
  assert.ok(page.text().startsWith('这台电脑上已经有一份团队会话连着（从压缩包装的那一份，0.1.0 版），两份只留一份。'), page.text())
  assert.ok(!page.shows('请管理员') && !page.shows('你以前在这台电脑上用过') && page.shows('贴上收到的那一串'), page.text())
})

test('going on with the one from before turns this one off; that nobody answers after that is no failure, and a refusal is one', async () => {
  const answers = await joining({ 'copies.other': copy(), 'copies.turnOff': fail('unsure', '插件的后台程序没有在运行。重新打开 Orca 再试') })
  await page.click('停用这一份')
  assert.deepEqual([page.last('copies.turnOff'), page.shows('没有做成')], [{ which: 'this' }, false])
  answers['copies.turnOff'] = fail('failed', '团队要求装着它')
  await page.click('停用这一份')
  assert.ok(page.shows('没有做成：团队要求装着它。也可以在 Orca 左边的“插件”里做'), page.text())
})

test('going on with this one is three steps, with the words that stand in the other one; once in, that is turned off from over the lists', async () => {
  const answers = await joining({ 'copies.other': copy(), 'copies.showOther': null, 'copies.turnOff': null, 'team.checkCode': { id: 'ann', name: '安' } })
  assert.equal(page.shows('生成登录码'), false)
  await page.click('换过来')
  assert.ok(page.shows('在“我的电脑”里点“生成登录码”') && page.shows('贴到下面“收到的那一串”里'), page.text())
  await page.click('打开原来的那份')
  assert.equal(page.count('copies.showOther'), 1)
  await paste(`在 Orca 右侧的“团队会话”里填下面两项，名字随便填，会沿用原来的。\n服务器地址：${SERVER}\n登录码：${CODE}`)
  answers['panel.open'] = opening()
  await page.click('我是 安，登录')
  assert.ok(page.shows('另一份团队会话（从压缩包装的那一份，0.1.0 版）也连着这台电脑，两份只留一份。'), page.text())
  answers['copies.other'] = null
  await page.click('停用那一份')
  assert.deepEqual([page.last('copies.turnOff'), page.shows('另一份团队会话')], [{ which: 'other' }, false])
})

test('a newer copy calls it otherwise, and one that is in no team is only told of, with a way to turn it off', async () => {
  const answers = await joining({ 'copies.other': copy({ version: '0.2.1', from: 'address' }) })
  await page.click('换过来')
  assert.ok(page.shows('从网址装的那一份，0.2.1 版') && page.shows('点“＋ 添加电脑”，选“那台也装了 Orca”') && !page.shows('生成登录码'), page.text())
  answers['copies.other'] = copy({ isConnected: false })
  await page.putAway(true)
  await page.putAway(false)
  assert.ok(page.text().startsWith('加入团队') && page.shows('它没有加入团队') && page.find('停用那一份') && !page.find('换过来'), page.text())
  // Guards: function review of 12-24, 待办和加入 15: that one is in a team, though it does not connect this computer.
  answers['copies.other'] = copy({ isConnected: false, onlyReads: true })
  await page.putAway(true)
  await page.putAway(false)
  assert.ok(page.text().startsWith('这台电脑上已经有一份团队会话加入了团队（从压缩包装的那一份，0.1.0 版），只看同事的，没有连这台电脑。两份只留一份。') && page.find('停用这一份') && page.shows('打开原来的那份') && !page.shows('它没有加入团队'), page.text())
})
