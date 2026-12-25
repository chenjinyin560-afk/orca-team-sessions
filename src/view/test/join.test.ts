/** Joining: what is asked of the worker, what the screen says before, and what it says when joining does not work. */
import { afterEach, assert, test } from 'orca/testing'
import { isUnencrypted } from '../logic/address'
import { invitationIn } from '../logic/invitation'
import { fail, joined, nobody, open, opening, sample, settle, wordsIn, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const apart = async () => {
  if (!page.find('#join-server')) await page.click('分开填')
}
const fill = async (server = 'https://team.example.com') => {
  await apart()
  await page.type('#join-server', server)
  await page.type('#join-name', '安')
  await page.type('#join-code', 'abc')
}

test('joins with an address, a name and a code, then shows one’s own sessions; before, it says what will be read, sent and done', async () => {
  const answers = sample({ 'panel.open': opening(nobody, null), 'team.join': joined })
  page = await open({ answers })
  assert.ok(page.shows('加入团队') && page.shows('贴上收到的那一串') && !page.shows('会传'), page.text())
  await page.click('它会读什么、传什么、做什么')
  assert.ok(page.shows('会读') && page.shows('这台电脑上你和各种 AI 工具（Claude、Codex、Gemini 等，Orca 认得的都算）的会话') && page.shows('会传') && page.shows('你点了“共享”的会话') && page.shows('会做') && page.shows('会直接进那个会话，它的 AI 工具就在这台电脑上动手；是 Claude 或 Codex 的、又没开着，会先在这台电脑上打开它。'), page.text())
  assert.ok(page.shows('没共享的会话不会存到服务器：') && page.shows('记着的账号和密钥：只用来在上传前把它们从对话里去掉，本身不上传。'), page.text())
  assert.equal((page.find('加入') as HTMLButtonElement).disabled, true, 'not before all three are filled in')
  await fill()
  assert.equal(page.shows('没有加密'), false)
  answers['panel.open'] = opening()
  await page.click('加入')
  assert.deepEqual(page.last('team.join'), { server: 'https://team.example.com', name: '安', code: 'abc', connect: true })
  assert.ok(page.shows('我的会话') && page.shows('这是你自己的会话。同事共享的，和你共享出去的，在“团队”里。'), page.text())
  await page.tick(8_100)
  assert.equal(page.shows('这是你自己的会话'), false, 'what went well goes away by itself')
})

test('80 号：刚进来时的那句“这是你自己的会话”，切到“团队”就收起，切回来也不再出来', async () => {
  const answers = sample({ 'panel.open': opening(nobody, null), 'team.join': joined })
  page = await open({ answers })
  await fill()
  answers['panel.open'] = opening()
  await page.click('加入')
  assert.ok(page.shows('这是你自己的会话。'), page.text())
  await page.click('团队')
  assert.equal(page.shows('这是你自己的会话。'), false, page.text())
  await page.click('我的')
  assert.equal(page.shows('这是你自己的会话。'), false, page.text())
})

test('the one field for a code says that it takes every kind, and where each comes from', async () => {
  page = await open({ answers: sample({ 'panel.open': opening(nobody, null) }) })
  assert.equal(page.root.querySelector('label[for="join-link"]')?.textContent, '贴上收到的那一串')
  await apart()
  assert.equal(page.root.querySelector('label[for="join-code"]')?.textContent, '邀请码或登录码')
  const about = page.find('#join-code')!.getAttribute('aria-describedby')
  assert.equal(wordsIn(page.find(`#${about}`)!), '用登录码、重新登录码的，填你原来的名字。 只贴一串')
})

test('who chooses not to connect this computer joins that way, and is told where to connect it later', async () => {
  const answers = sample({ 'panel.open': opening(nobody, null), 'team.join': { ...joined, connects: false }, 'computers.list': [{ place: 'local', hostId: null, name: '笔记本（这台）', online: false }] })
  page = await open({ answers })
  await fill()
  await page.click('先不连电脑')
  assert.equal(page.shows('它会读什么'), false, 'nothing is read then')
  answers['panel.open'] = opening({ ...joined, connects: false })
  await page.click('加入')
  assert.deepEqual(page.last('team.join'), { server: 'https://team.example.com', name: '安', code: 'abc', connect: false })
  assert.ok(page.shows('修登录') && page.shows('可以先看同事共享的'), page.text())
  await page.click('我的')
  assert.ok(page.shows('这台电脑还没连接') && page.find('连接这台电脑'), page.text())
  assert.equal(page.count('computers.allSessions'), 0)
})

test('warns of an address that is not encrypted, but not of this computer’s own', async () => {
  page = await open({ answers: sample({ 'panel.open': opening(nobody, null) }) })
  await apart()
  await page.type('#join-server', 'http://sessions.example.com')
  assert.ok(page.shows('这个地址没有加密'))
  for (const address of ['http://localhost:7420', 'http://127.0.0.1:7420', 'HTTPS://sessions.example.com/', 'sessions.example.com']) {
    await page.type('#join-server', address)
    assert.equal(page.shows('没有加密'), false, address)
  }
  assert.deepEqual(['HTTP://Sessions.example.com', ' http://10.0.0.8:7420 ', 'http://[::1]:7420'].map(isUnencrypted), [true, true, false])
})

test('says why joining did not work where the button is, keeps what was typed, and joins on the next try', async () => {
  const answers = sample({ 'panel.open': opening(nobody, null), 'team.join': fail('refused', '邀请码不对或已过期') })
  page = await open({ answers })
  await fill()
  await page.click('加入')
  assert.ok(page.shows('没有加入 邀请码不对或已过期'), page.text())
  const button = page.find('加入')!
  assert.deepEqual([button, page.root.querySelector('[role=alert]')!].map((one) => [Boolean(one.closest('.body')), one.closest('.foot') === button.closest('.foot')]), [[false, true], [false, true]], 'neither is in what scrolls, so both are in sight in a window of any height')
  assert.deepEqual(['#join-server', '#join-name', '#join-code'].map((field) => (page.find(field) as HTMLInputElement).value), ['https://team.example.com', '安', 'abc'])
  answers['team.join'] = joined
  answers['panel.open'] = opening()
  await page.key('#join-code')
  assert.ok(page.shows('我的会话') && !page.shows('没有加入'), page.text())
})

test('who is removed from the team, or whose login ended, is back where one joins and reads why', async () => {
  const answers = sample()
  page = await open({ answers })
  await page.click('[data-key="s1"]')
  const removed = { ...nobody, problem: '你已经被移出这个团队。如果是误操作，请联系管理员' }
  answers['team.status'] = removed
  answers['panel.open'] = opening(removed, null)
  await page.post({ what: 'status' })
  assert.ok(page.shows('你已经被移出这个团队。如果是误操作，请联系管理员') && page.find('#join-link') && !page.shows('修登录'), page.text())
  assert.deepEqual([page.panel.store.get().open, page.panel.store.get().records], [null, {}], 'nothing of the team stays')
})

const paste = async (field: string, text: string) => {
  const { Event } = page.root.ownerDocument.defaultView as unknown as { Event: typeof globalThis.Event }
  page.find(field)!.dispatchEvent(Object.assign(new Event('paste', { bubbles: true, cancelable: true }), { clipboardData: { getData: () => text } }))
  await settle()
}
const filled = () => ['#join-server', '#join-name', '#join-code'].map((field) => (page.find(field) as HTMLInputElement).value)

test('all that was sent to join with, pasted into any of the fields, goes where it belongs, and only the name is left to write', async () => {
  for (const [field, name] of [['#join-code', '邀请码'], ['#join-server', '登录码'], ['#join-name', '重新登录码']]) {
    page = await open({ answers: sample({ 'panel.open': opening(nobody, null) }) })
    await apart()
    await paste(field, `打开 Orca 右侧的“团队会话”，把这一整段贴进第一格，点“加入”。\n服务器地址：https://team.example.com\n${name}：a1B2-c3`)
    assert.deepEqual([filled(), page.root.ownerDocument.activeElement?.id], [['https://team.example.com', '', 'a1B2-c3'], 'join-name'], field)
    page.close()
  }
  page = await open({ answers: sample({ 'panel.open': opening(nobody, null) }) })
  await apart()
  await paste('#join-code', 'a1B2-c3')
  assert.deepEqual(filled(), ['', '', ''], 'a code alone is for the field to take, as any text')
  assert.deepEqual(invitationIn('服务器地址：https://team.example.com邀请码：a1B2'), { server: 'https://team.example.com', code: 'a1B2' }, 'also when the lines have become one on the way')
})

test('it says what is still to be filled in, and Enter leads there, or joins from any of the fields', async () => {
  const answers = sample({ 'panel.open': opening(nobody, null), 'team.join': joined })
  page = await open({ answers })
  assert.ok(page.shows('还没填：收到的那一串、你的名字'), page.text())
  await apart()
  assert.ok(page.shows('还没填：服务器地址、邀请码或登录码、你的名字'), page.text())
  await page.type('#join-server', 'https://team.example.com')
  await page.key('#join-server')
  assert.deepEqual([page.shows('还没填：邀请码或登录码、你的名字'), page.root.ownerDocument.activeElement?.id], [true, 'join-code'])
  await fill()
  assert.equal(page.shows('还没填'), false)
  answers['panel.open'] = opening()
  await page.key('#join-name')
  assert.ok(page.count('team.join') === 1 && page.shows('我的会话'), page.text())
})
