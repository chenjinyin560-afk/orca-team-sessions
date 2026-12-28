/** A press on a session: Orca opens it, and the panel only what Orca does not. */
import { afterEach, assert, test } from 'orca/testing'
import type { Job } from '../../protocol'
import { fail, held, joined, open, opening, sample, session, teamView, type Page } from './kit'

let page: Page
afterEach(() => page.close())

const TWO = opening(joined, teamView({ sessions: [session(), session({ id: 's2', title: '改报表' })] }))
const row = (id: string) => page.root.querySelector<HTMLElement>(`[data-key="${id}"]`)!
const right = () => page.root.querySelector('.panes > .right')

test('a colleague’s session opens in Orca, and nothing of it in the panel; while one is on its way another can be pressed; and one that Orca does not open is in the panel, with the reason', async () => {
  const [first, second] = [held<boolean>(), held<boolean>()]
  page = await open({ answers: sample({ 'panel.open': TWO, 'orca-side.open': ({ id }: { id: string }) => (id === 's1' ? first : second).answer }) })
  const before = row('s1').textContent
  await page.click('[data-key="s1"]')
  assert.deepEqual([page.last('orca-side.open'), right()], [{ id: 's1' }, null])
  assert.notEqual(row('s1').textContent, before, 'its row says that it is on its way')
  await page.click('[data-key="s2"]')
  first.release(false)
  second.release(true)
  await page.tick(0)
  assert.deepEqual([page.count('orca-side.open'), page.last('orca-side.open'), right(), page.count('session.page')], [2, { id: 's2' }, null, 0])
  assert.equal(row('s1').textContent, before)

  page.answers['orca-side.open'] = fail('failed', '说得出的原因')
  page.answers['session.page'] = { turns: [], before: null }
  await page.click('[data-key="s1"]')
  assert.ok(right()?.textContent?.includes('修登录') && right()?.textContent?.includes('说得出的原因'), page.text())
  page.answers['orca-side.open'] = true
  await page.click('[data-key="s2"]')
  assert.equal(right(), null, 'and it goes away once the next one is open in Orca')
})

test('what this person wrote into a session here and that did not arrive is found again in its row, though a press on that goes to Orca; and so is what they have not sent', async () => {
  const lost: Job = { id: 'j', about: 's1 m', work: { kind: 'say', title: '修登录', id: 's1', text: '先用分页', messageId: 'm' }, startedAt: 1, endedAt: 2, state: 'failed', read: true, failure: fail('failed', '没有做成') }
  const two = teamView({ sessions: [session(), session({ id: 's2', title: '改报表' })] })
  page = await open({ answers: sample({ 'panel.open': opening(joined, two, [lost]), 'orca-side.open': true }), storage: { 'draft s2': { text: '写了一半' } } })
  await page.click('[data-key="s1"]')
  assert.deepEqual([page.count('orca-side.open'), right()], [1, null])
  await page.click('[data-key="s1"] .u-draft')
  assert.ok(right()?.textContent?.includes('先用分页') && ['重试', '编辑', '删除'].every((name) => page.find(name)), page.text())
  await page.click('[data-key="s2"] .u-draft')
  assert.equal(page.root.querySelector<HTMLTextAreaElement>('.right textarea.msg')?.value, '写了一半')
  assert.equal(page.count('orca-side.open'), 1)
})
