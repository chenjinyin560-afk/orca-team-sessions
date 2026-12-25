/** What an agent wrote down for this person to send, where nobody knows whether it went out. */
import { afterEach, assert, test } from 'orca/testing'
import type { AgentDraft } from '../../cli/protocol'
import { joined, NOON, open, opening, sample, teamView, type Page } from './kit'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

const ASKS = '单子开好了的话，把它的单号或者链接写在这里，图和文件接着传到那一张上'
const draft = (about: Partial<AgentDraft> = {}): AgentDraft => ({
  id: 7, seal: 'seal-7', kind: 'defect.new', about: 'new defect 登录闪退', state: 'unsure', at: NOON - 60_000, title: '开一张单「登录闪退」', to: '飞书项目「登录」', text: '点登录就退出',
  why: '飞书没有回话', facts: [], effects: [], files: [{ name: 'a.log', bytes: 2_048 }], who: '安的 Claude', agent: null, sourceIds: [], session: null, isUrgent: false, press: '开单', less: '', ...about
})

async function look(one: AgentDraft): Promise<void> {
  page = await open({ answers: sample({ 'panel.open': opening(joined, teamView()), 'cli.drafts.list': [one], 'cli.drafts.settle': null }), storage: { panel: { page: 'todo' } } })
  await page.tick(0)
  const row = [...page.root.querySelectorAll<HTMLElement>('.item')].find((item) => item.textContent!.includes(one.title))!
  row.click()
  await page.tick(0)
}
const button = (says: string) => [...page.root.querySelectorAll<HTMLButtonElement>('button')].find((one) => one.textContent!.trim() === says)
async function press(says: string): Promise<void> {
  button(says)!.click()
  await page.tick(0)
}

test('of a defect that was made without a number, this person writes which it is, and what is left goes there', async () => {
  await look(draft({ asks: ASKS }))
  assert.ok(page.shows(ASKS))
  assert.equal(button('开好了，剩下的传到这一张')!.disabled, true, 'there is nowhere to send it yet')
  await page.type('[aria-label="单号或者链接"]', ' 5012345 ')
  await press('开好了，剩下的传到这一张')
  assert.deepEqual(page.last('cli.drafts.settle'), { id: 7, seal: 'seal-7', isSent: true, where: '5012345' })
  await press('开好了，剩下的不传了')
  assert.deepEqual(page.last('cli.drafts.settle'), { id: 7, seal: 'seal-7', isSent: true, isAll: true })
})

test('where nothing has to be written, it is one press', async () => {
  await look(draft({ files: [] }))
  assert.equal(page.find('[aria-label="单号或者链接"]'), null)
  await press('已经发出去了')
  assert.deepEqual(page.last('cli.drafts.settle'), { id: 7, seal: 'seal-7', isSent: true })
})
