/** The texts of a conversation: addresses that can be followed wherever they stand, long words of a person that are folded, and all of a text of which the page has only the beginning. */
import { afterEach, assert, test } from 'orca/testing'
import type { Cut } from '../../protocol'
import { ann, fail, open, sample, type Answers, type Page } from './kit'
import { call, calls, messenger, pageOf, text, turn } from './talk'

let page: Page
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

async function opened(special: Answers = {}): Promise<Page> {
  page = await open({ answers: sample(special) })
  await page.click('[data-key="s1"]')
  return page
}
const all = (selector: string) => [...page.root.querySelectorAll<HTMLElement>(selector)]
const cut = (seq: number, about: Partial<Cut> = {}): Cut => ({ left: 100, lost: 0, of: { seq, item: `i${seq}`, block: 0 }, ...about })
const wholes = () => page.asked.filter(([name]) => name === 'session.whole').map(([, input]) => input)

test('an address can be pressed in what a person wrote, in what a program sent, in a command and in its output, as in an answer; what is around it stays as it was typed', async () => {
  const worker = messenger()
  await opened({
    ...worker.answers,
    'session.page': pageOf([
      turn('b', '构建完了 https://ci.test/9', { from: 'program' }),
      turn('a', '看这个合并请求\n  https://git.test/1，**快看**', { steps: [calls(call('Bash', 'curl https://api.test/x', 'see https://docs.test/y.')), text('好')] })
    ])
  })
  await page.type('发话', '还有 https://sent.test/z')
  await page.key('发话', 'Enter', { ctrlKey: true })
  await page.click('运行 1 条命令')
  await page.click('Bash')
  await page.click('自动消息')
  const links = all('.talk a')
  assert.deepEqual(links.map((link) => link.getAttribute('href')), ['https://git.test/1', 'https://api.test/x', 'https://docs.test/y', 'https://ci.test/9', 'https://sent.test/z'])
  assert.equal(all('.bubble .words')[0].textContent, '看这个合并请求\n  https://git.test/1，**快看**')
  links[0].click()
  await page.tick(0)
  assert.deepEqual([page.links, all('.toast').length], [['https://git.test/1'], 0])
})

test('when an address was not opened it is said, unless this person did not want to open it', async () => {
  await opened({ 'session.page': pageOf([turn('a', '看 https://git.test/1')]), 'shell.openExternal': { opened: false, reason: 'cancelled' } })
  await press()
  assert.deepEqual(all('.toast').length, 0)
  page.answers['shell.openExternal'] = { opened: false, reason: 'consent-unavailable' }
  await press()
  assert.ok(page.shows('链接没有打开，过几秒再点一次。'), page.text())

  async function press(): Promise<void> {
    all('.talk a')[0].click()
    await page.tick(0)
  }
})

test('many words of a person show their beginning, with a way to all of them and back; a few are just there', async () => {
  await opened({ 'session.page': pageOf([turn('b', '短的'), turn('a', '日志\n'.repeat(200))]) })
  const [long, short] = all('.bubble')
  assert.ok(long.querySelector('.clipped') && !short.querySelector('.clipped, .unfold'))
  await page.click('展开全部')
  assert.equal(all('.clipped').length, 0)
  await page.click('收起')
  assert.equal(all('.clipped').length, 1)
})

test('of a text that the page has only the beginning of, all is asked for when it is wanted, once, and stays while the session is read anew', async () => {
  const output = { ...call('Bash', 'npm test', '开头'), outputCut: cut(3) }
  const said = pageOf([turn('a', '跑测试', { steps: [calls(output), text('很长的回答', { cut: cut(4, { left: 3_200 }) })] })])
  let answer: unknown = fail('unreachable', '连不上服务器')
  await opened({ 'session.page': said, 'session.whole': () => answer })
  await page.click('显示全部（还有 3200 个字）')
  assert.ok(page.find('回到最新'), 'its reader stays where it begins, and is not brought to its end')
  assert.ok(page.shows('没读到后面的：连不上服务器'), page.text())
  answer = { text: '很长的回答，到这里才**完**' }
  await page.click('重试')
  assert.deepEqual([page.shows('到这里才'), page.shows('还有 3200 个字')], [true, false], page.text())

  await page.click('运行 1 条命令')
  await page.click('Bash')
  answer = { text: '开头……结尾：1 failed' }
  await page.click('展开全部（还有 100 个字）')
  assert.ok(page.shows('1 failed') && page.root.querySelector('.code.all'), page.text())
  await page.click('收起')
  assert.equal(page.root.querySelector('.code.all'), null, 'it is a few lines high again')
  await page.post({ what: 'items', sessionId: 's1' })
  assert.ok(page.shows('1 failed'))
  assert.deepEqual(wholes(), [4, 4, 3].map((seq) => ({ id: 's1', of: { seq, item: `i${seq}`, block: 0 } })))
})

test('what a computer never brought is said to be missing, and is not offered', async () => {
  const output = { ...call('Bash', 'npm test', '开头'), outputCut: cut(3, { left: 0, lost: 28_000 }) }
  await opened({ 'session.page': pageOf([turn('a', '跑测试', { steps: [calls(output)] })]) })
  await page.click('运行 1 条命令')
  await page.click('Bash')
  assert.ok(page.shows('后面还有 28000 个字，它的电脑没有传上来') && !page.find('展开全部'), page.text())
})

test('of long words from the team, all is asked for with the same press that unfolds them', async () => {
  await opened({ 'session.page': pageOf([turn('a', '长'.repeat(5_000), { by: ann, cut: cut(1, { of: { seq: 1, item: 'i1', block: null } }) })]), 'session.whole': { text: `${'长'.repeat(5_000)}尾巴` } })
  await page.click('展开全部（还有 100 个字）')
  assert.ok(page.shows('尾巴'))
  assert.deepEqual(wholes(), [{ id: 's1', of: { seq: 1, item: 'i1', block: null } }])
})

test('the exact time stands behind how long ago something was said, and all of what is cut short behind the short of it', async () => {
  await opened({ 'session.page': pageOf([turn('a', '跑测试', { steps: [calls(call('Bash', 'npm test -- --watch', 'ok'))] })]) })
  assert.equal(all('.bubble .who ~ [title]')[0].title, '2026年12月23日 11:30')
  assert.equal(all('.fold .cut')[0].title, '运行 1 条命令')
  await page.click('运行 1 条命令')
  assert.equal(all('.fold .mono')[0].title, 'npm test -- --watch')
})
