/** The settings with the real worker and a real team server behind them: what a member does there, and what an administrator does about the team. */
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { ServerLink } from '../../../host/link.mjs'
import { invitationIn } from '../logic/invitation'
import { openFlow, until, type Flow } from './flow'
import { settle, wordsIn } from './kit'

let flow: Flow
beforeEach(async () => {
  flow = await openFlow()
})
afterEach(async () => {
  const { errors } = flow.page
  await flow.close()
  assert.deepEqual(errors, [])
})

const joinAs = async (name: string) => {
  const { page } = flow
  await page.click('分开填')
  await page.type('#join-server', flow.server)
  await page.type('#join-name', name)
  await page.type('#join-code', await flow.invite())
  await page.click('加入')
  await until(() => page.root.querySelector('[role=tab]'), page)
}
/** Who the server takes someone for who joins with the code that is on screen. */
async function joinedWith(shown: Element, as: string): Promise<{ name: string; isAdmin: boolean }> {
  const { server, code } = invitationIn(shown.textContent ?? '')!
  const { token } = await new ServerLink({ server, token: '' }).call('POST', '/api/join', { name: as, code })
  const { name, isAdmin } = await new ServerLink({ server, token }).call('GET', '/api/me')
  return { name, isAdmin }
}
const members = () => [...flow.page.root.querySelectorAll('.cols > :nth-child(2) > .item')].map(wordsIn)
const pick = async (title: string) => {
  [...flow.page.root.querySelectorAll<HTMLElement>('[role=dialog] [role=radio]')].find((one) => one.querySelector('b')?.textContent === title)!.click()
  await settle()
}

test('a member sees this computer connected, reads what the team stores by itself, signs in elsewhere with a code made here, and leaves', async () => {
  const { page } = flow
  await joinAs('安')
  await flow.boss.call('PUT', '/api/rules', { repositories: ['git.example.com/web'], visibility: 'private', keepDays: 30 })
  await page.click('设置')
  await until(() => /（这台） 改名 已连接/.test(page.text()), page)
  await until(() => page.shows('管理员开了。'), page)
  assert.ok(page.shows('这些仓库里的会话会自动存到服务器：git.example.com/web。内容只有你自己能看，管理员看得到标题。') && page.shows('服务器上的会话 30 天没用就删除，共享的也一样。'), page.text())
  assert.ok(!page.shows('操作记录') && page.shows(flow.server), page.text())

  await page.click('＋ 添加电脑')
  await page.click('那台也装了 Orca')
  const code = await until(() => page.root.querySelector('.code'), page)
  assert.deepEqual(await joinedWith(code, '随便'), { name: '安', isAdmin: false }, 'on another computer they are who they are here')

  await page.click('退出团队…')
  await page.click('退出')
  await until(() => page.find('#join-name'), page)
  assert.equal(page.find('退出团队…'), null)
  assert.deepEqual((await (flow.worker.request as (name: string) => Promise<{ value: { me: unknown } }>)('team.status')).value.me, null)
})

test('who is made an administrator gets the members without opening Orca anew, and there invites, promotes, removes and lets back, and changes what is stored', async () => {
  const { page } = flow
  await flow.colleague('博')
  await joinAs('安')
  const users: { id: string; name: string }[] = await flow.boss.call('GET', '/api/users')
  const idOf = (name: string) => users.find((one) => one.name === name)!.id
  await flow.boss.call('POST', `/api/users/${idOf('安')}/promote`)
  await until(() => page.find('设置和成员'), page)
  await page.click('设置和成员')
  await until(() => members().length === 3, page)
  assert.deepEqual(members().map((one) => one.split(' · ')[0]).sort(), ['博 博 不在线', '安 安（我） 管理员', '板 老板 管理员'].sort())

  await page.click('邀请同事')
  const invitation = await until(() => page.root.querySelector('.cols > :nth-child(2) .code'), page)
  assert.deepEqual(await joinedWith(invitation, '新来的'), { name: '新来的', isAdmin: false })

  await page.click('管理 博')
  await pick('设为管理员')
  await page.click('[role=dialog] .df .btn.pri')
  await until(() => page.shows('博 现在是管理员。') && members().some((one) => one.startsWith('博 博 管理员')), page)
  await until(() => page.shows('安把 博 设为管理员'), page)

  await page.click('管理 博')
  await pick('移除')
  await page.choose('#member-successor', idOf('老板'))
  await page.click('移除，会话交给老板')
  await until(() => page.shows('博 已不能登录，会话交给了 老板。') && members().some((one) => one.startsWith('博 博') && one.includes('已离开')), page)
  assert.equal(page.root.querySelector('.cols .code'), null, 'the code for a colleague that was on screen is void, and gone')

  await page.click('管理 博')
  await pick('让他回来')
  await page.click('生成邀请码')
  const back = await until(() => page.root.querySelector('[role=dialog] .code'), page)
  assert.deepEqual(await joinedWith(back, '别的名字'), { name: '博', isAdmin: false }, 'back as who they were, and no administrator any more')
  await page.click('好了')

  await page.type('#rules-repositories', 'git.example.com/web')
  await page.type('#rules-days', '30')
  await page.click('保存并删除')
  await until(() => page.shows('已保存，各台电脑马上按新的来。'), page)
  assert.deepEqual(await flow.boss.call('GET', '/api/rules'), { repositories: ['git.example.com/web'], visibility: 'private', keepDays: 30 })
  await until(() => page.shows('安改了自动集中'), page)
})
