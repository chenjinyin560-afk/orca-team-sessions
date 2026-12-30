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
/** The rows of the members; each has a mark with the beginning of the name before it. */
const members = () => [...flow.page.root.querySelectorAll<HTMLElement>('#settings-members .settings-row')]
const rowOf = (name: string) => members().find((one) => wordsIn(one).split(' ')[1]?.replace('（你）', '') === name)
const isInRow = (name: string, words: string) => wordsIn(rowOf(name)!).includes(words)
/** What stands behind the ⋯ of a member. */
const choose = async (name: string, entry: string) => {
  rowOf(name)!.querySelector<HTMLElement>('.more')!.click()
  await settle()
  const all = [...flow.page.root.querySelectorAll<HTMLElement>('[role=menu] [role=menuitem]')]
  const wanted = all.find((one) => wordsIn(one) === entry)
  assert.ok(wanted, `${entry} is not among ${all.map(wordsIn).join(', ')}`)
  wanted.click()
  await settle()
}

test('a member sees this computer there, signs in elsewhere with a string made here, is called otherwise once that is saved, and leaves', async () => {
  const { page } = flow
  await joinAs('安')
  await page.click('设置')
  await until(() => /这台 在线/.test(wordsIn(page.root.querySelector('#settings-computers')!)), page)
  assert.ok(!page.shows('操作记录') && !page.shows('邀请同事') && page.shows(flow.server.replace(/^https?:\/\//, '')), page.text())

  await page.click('#settings-computers .btn[aria-expanded]')
  await page.click('那台也装了 Orca')
  const code = await until(() => page.root.querySelector('.code'), page)
  assert.ok(page.shows('这一串等于你本人，别发给别人。'))
  assert.deepEqual(await joinedWith(code, '随便'), { name: '安', isAdmin: false }, 'on another computer they are who they are here')

  await until(() => page.root.querySelector('.settings-name'), page) // what the server can do is known a moment after joining
  await page.type('.settings-name', '安安')
  await page.click('保存')
  await until(() => page.shows('已保存'), page)
  assert.deepEqual((await flow.boss.call('GET', '/api/users')).map(({ name }: { name: string }) => name).sort(), ['安安', '老板'].sort())

  await page.click('退出团队…')
  await page.click('退出')
  await until(() => page.find('#join-name'), page)
  assert.equal(page.find('退出团队…'), null)
  assert.deepEqual((await (flow.worker.request as (name: string) => Promise<{ value: { me: unknown } }>)('team.status')).value.me, null)
})

test('who is made an administrator gets the members without opening Orca anew, and there invites, promotes and takes that back, removes and lets back, and turns a page off', async () => {
  const { page } = flow
  await flow.colleague('博')
  await joinAs('安')
  const users: { id: string; name: string }[] = await flow.boss.call('GET', '/api/users')
  const idOf = (name: string) => users.find((one) => one.name === name)!.id
  await flow.boss.call('POST', `/api/users/${idOf('安')}/promote`)
  await until(() => page.find('设置和成员'), page)
  await page.click('设置和成员')
  await until(() => members().length === 3, page)
  assert.deepEqual([isInRow('博', '管理员'), isInRow('安', '管理员'), isInRow('老板', '管理员')], [false, true, true])

  await page.click('邀请同事')
  const invitation = await until(() => page.root.querySelector('#settings-members .code'), page)
  assert.deepEqual(await joinedWith(invitation, '新来的'), { name: '新来的', isAdmin: false })
  assert.deepEqual(await joinedWith(invitation, '又一位'), { name: '又一位', isAdmin: false }, 'the same string is for all')
  await until(() => rowOf('新来的') && rowOf('又一位') && page.shows('进来了 2 人：新来的、又一位'), page)
  const used = invitation.cloneNode(true) as Element
  await page.click('作废')
  await until(() => !page.root.querySelector('#settings-members .code'), page)
  await assert.rejects(joinedWith(used, '来晚了的'), /作废了/)

  const sure = '[role=dialog] .df .btn.pri'
  await choose('博', '设为管理员…')
  await page.click(sure)
  await until(() => page.shows('博 现在是管理员。') && isInRow('博', '管理员'), page)
  await until(() => page.shows('安把 博 设为管理员'), page)
  await choose('博', '取消管理员…')
  await page.click(sure)
  await until(() => page.shows('博 不再是管理员。') && !isInRow('博', '管理员'), page)

  await choose('博', '移除…')
  await until(() => !(page.find(sure) as HTMLButtonElement).disabled, page)
  await page.click(sure)
  await until(() => page.shows('博 已不能登录。') && isInRow('博', '已离开'), page)

  await choose('博', '让他回来')
  const back = await until(() => rowOf('博')!.querySelector('.code'), page)
  assert.deepEqual(await joinedWith(back, '别的名字'), { name: '博', isAdmin: false }, 'back as who they were, and no administrator any more')

  await page.click('[role=switch][aria-label=技能]')
  await until(() => page.root.querySelector('[role=switch][aria-label=技能]')?.getAttribute('aria-checked') === 'false', page)
  assert.deepEqual((await flow.boss.call('GET', '/api/settings/pages')).filter(({ isOn }: { isOn: boolean }) => !isOn).map(({ label }: { label: string }) => label), ['技能'])
  await until(() => page.shows('安关掉了技能'), page)
})
