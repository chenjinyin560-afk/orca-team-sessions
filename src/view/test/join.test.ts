/** Joining: what is asked of the worker, what the screen says before, and what it says when joining does not work. */
import { afterEach, assert, test } from 'orca/testing'
import { isUnencrypted } from '../logic/address'
import { fail, joined, nobody, open, opening, sample, wordsIn, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const fill = async (server = 'https://team.example.com') => {
  await page.type('#join-server', server)
  await page.type('#join-name', '安')
  await page.type('#join-code', 'abc')
}

test('joins with an address, a name and a code, then shows the team’s list; before, it says what will be read, sent and done', async () => {
  const answers = sample({ 'panel.open': opening(nobody, null), 'team.join': joined })
  page = await open({ answers })
  assert.ok(page.shows('会读') && page.shows('这台电脑上你的 Claude 会话') && page.shows('会传') && page.shows('你点了“共享”的会话') && page.shows('会做') && page.shows('会直接进你的 Claude'), page.text())
  assert.ok(page.shows('标题、分支、时间、条数，和它是在运行、在等你，还是只是开着；'), 'all that is shown of other agents’ sessions')
  assert.equal((page.find('加入') as HTMLButtonElement).disabled, true, 'not before all three are filled in')
  await fill()
  assert.equal(page.shows('没有加密'), false)
  answers['panel.open'] = opening()
  await page.click('加入')
  assert.deepEqual(page.last('team.join'), { server: 'https://team.example.com', name: '安', code: 'abc', connect: true })
  assert.ok(page.shows('修登录') && page.shows('这是同事共享给你的会话'), page.text())
  await page.tick(8_100)
  assert.equal(page.shows('这是同事共享给你的会话'), false, 'what went well goes away by itself')
})

test('the one field for a code says that it takes every kind, and where each comes from', async () => {
  page = await open({ answers: sample({ 'panel.open': opening(nobody, null) }) })
  assert.equal(page.root.querySelector('label[for="join-code"]')?.textContent, '邀请码或登录码')
  const about = page.find('#join-code')!.getAttribute('aria-describedby')
  assert.equal(wordsIn(page.find(`#${about}`)!), '第一次加入 向管理员要邀请码。 以前加入过 在你另一台登录着的电脑上生成登录码，或者向管理员要重新登录码。名字随便填，会沿用原来的。')
})

test('who chooses not to connect this computer joins that way, and is told where to connect it later', async () => {
  const answers = sample({ 'panel.open': opening(nobody, null), 'team.join': { ...joined, connects: false }, 'computers.list': [{ place: 'local', hostId: null, name: '笔记本（这台）', online: false }] })
  page = await open({ answers })
  await fill()
  await page.click('先不连电脑')
  assert.equal(page.shows('会读'), false, 'nothing is read then')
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
  assert.ok(page.shows('没有加入：邀请码不对或已过期'), page.text())
  assert.deepEqual(['#join-server', '#join-name', '#join-code'].map((field) => (page.find(field) as HTMLInputElement).value), ['https://team.example.com', '安', 'abc'])
  answers['team.join'] = joined
  answers['panel.open'] = opening()
  await page.key('#join-code')
  assert.ok(page.shows('修登录') && !page.shows('没有加入'))
})

test('who is removed from the team, or whose login ended, is back where one joins and reads why', async () => {
  const answers = sample()
  page = await open({ answers })
  await page.click('[data-key="s1"]')
  const removed = { ...nobody, problem: '你已经被移出这个团队。如果是误操作，请联系管理员' }
  answers['team.status'] = removed
  answers['panel.open'] = opening(removed, null)
  await page.post({ what: 'status' })
  assert.ok(page.shows('你已经被移出这个团队。如果是误操作，请联系管理员') && page.find('#join-server') && !page.shows('修登录'), page.text())
  assert.deepEqual([page.panel.store.get().open, page.panel.store.get().records], [null, {}], 'nothing of the team stays')
})
