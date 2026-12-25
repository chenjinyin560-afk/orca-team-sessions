/**
 * 备注 in the panel, where two people change it at once: nothing of either is lost, and nothing is saved that this person
 * has not seen.
 * Against: Codex 11 of the first review of 飞书项目 (what was added is not there any more), Gemini 12 (both have changed it),
 * Gemini 9 (what looks like a password), Codex 7 (whose half written text it is), and round two, 1 (what was to be added is kept).
 */
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import type { NoteSaved } from '../../../feishu/project/protocol'
import { NOON, fail, type Page } from '../../test/kit'
import { all, beside, defectPage, field, isNow, ONE, openDefect, openFeishu, openIteration, painted, signedIn, TWO, WANG, written } from './testing'

const NOTE = '第一行\n第二行\n第三行'
let page: Page
/** What somebody is in the middle of is known by who they are, as long as the page is there: here all tests have one page. */
let login = ''
let count = 0
beforeEach(() => { login = `login of test ${++count}` })
afterEach(() => {
  assert.deepEqual(page.errors, [])
  page.close()
})

async function onNote(special = {}): Promise<void> {
  page = await openFeishu({ 'feishu.project.account': signedIn(login), 'feishu.project.defect': ({ number }: { number: string }) => defectPage(number, { note: NOTE }), ...special })
  await openIteration(page)
  await openDefect(page)
}
const saves = () => all(page, 'saveNote').map(({ way, text, mark, asIs }) => [way, text, mark, asIs])
const raced = (note: string): NoteSaved => ({ outcome: 'raced', by: WANG, at: NOON - 60_000, note, mark: 'mark-2', added: '', gone: '' })
const isOff = (name: string) => (page.find(name) as HTMLButtonElement).disabled

test('somebody was faster, in another line: both are put together, and this person sees the whole of it before it is saved', async () => {
  const theirs = '第一行，小王改的\n第二行\n第三行'
  const both = '第一行，小王改的\n第二行\n第三行，小李改的'
  await onNote({ 'feishu.project.saveNote': ({ text, mark }: { text: string; mark: string }) => (mark === 'mark-1' ? raced(theirs) : { outcome: 'saved', note: text, mark: 'mark-3' }) })
  await page.click('改')
  assert.ok(isOff('存到飞书'), 'nothing was changed yet')
  await page.type('备注', '第一行\n第二行\n第三行，小李改的')
  await page.click('存到飞书')
  assert.equal(field(page, '备注')!.value, both)
  assert.ok(/没有存：小王.*刚改过.*下面就是要存的全文/.test(beside(page)))
  assert.equal(saves().length, 1, 'it waits for them')
  await page.click('存到飞书')
  assert.deepEqual(saves(), [['edit', '第一行\n第二行\n第三行，小李改的', 'mark-1', false], ['edit', both, 'mark-2', false]])
  assert.ok(!page.find('存到飞书') && page.shows('备注存好了。') && beside(page).includes('第三行，小李改的'))
})

test('both have changed the same line: this person settles it, and sees the whole of it then as well', async () => {
  await onNote({ 'feishu.project.saveNote': raced('第一行，小王改的\n第二行\n第三行') })
  await page.click('改')
  await page.type('备注', '第一行，小李改的\n第二行\n第三行')
  await page.click('存到飞书')
  assert.ok(beside(page).includes('有 1 处你们都改了') && isOff('看合好的全文'))
  await page.click('都留')
  await page.click('看合好的全文')
  assert.equal(field(page, '备注')!.value, '第一行，小李改的\n第一行，小王改的\n第二行\n第三行')
  assert.equal(saves().length, 1)
  await page.click('取消')
  assert.ok(beside(page).includes('第一行，小王改的'), 'what is there is what 小王 wrote')
})

test('what was added is gone, as somebody saved at the same moment: the words are still in the field, and one press adds them again', async () => {
  let isLost = true
  await onNote({ 'feishu.project.saveNote': () => (isLost ? { outcome: 'lost', by: WANG, at: NOON, note: NOTE, mark: 'mark-2' } : { outcome: 'saved', note: `${NOTE}\n补的`, mark: 'mark-3' }) })
  await page.click('补一段')
  await page.type('补一段备注', '补的')
  await page.click('补在最后')
  assert.ok(beside(page).includes('没有留住：小王 在同一刻也存了备注') && !page.shows('补在备注的最后了。'))
  assert.equal(field(page, '补一段备注')!.value, '补的')
  isLost = false
  await page.click('补在最后')
  assert.deepEqual(saves().map(([way, text]) => [way, text]), [['add', '补的'], ['add', '补的']])
  assert.ok(page.shows('补在备注的最后了。') && !field(page, '补一段备注'))
})

test('what looks like a password is not saved, unless this person says that it is none', async () => {
  await onNote({ 'feishu.project.saveNote': ({ asIs, text }: { asIs: boolean; text: string }) => (asIs ? { outcome: 'saved', note: text, mark: 'mark-2' } : fail('password', '里面像是有密码')) })
  await page.click('补一段')
  await page.type('补一段备注', '口令是 made-up-1')
  await page.click('补在最后')
  assert.ok(beside(page).includes('没有补上：里面像是有密码。'))
  await page.click('不是密码，照原样补')
  await page.click('改')
  await page.type('备注', '口令是 made-up-2')
  await page.click('存到飞书')
  assert.ok(beside(page).includes('没有存：新写的里面像是有密码。'))
  await page.click('不是密码，照原样存')
  assert.deepEqual(saves().map(([way, , , asIs]) => [way, asIs]), [['add', false], ['add', true], ['edit', false], ['edit', true]])
})

test('what is to be added is kept as a comment is, and stands there again when the panel is opened anew', async () => {
  await onNote({ 'feishu.project.unsent': written({ addition: '上次写到一半' }) })
  assert.equal(field(page, '补一段备注')!.value, '上次写到一半')
  await page.type('补一段备注', '上次写到一半，又一句')
  await page.tick(600)
  assert.deepEqual(all(page, 'keepUnsent').map(({ unsent }) => unsent.addition), ['上次写到一半，又一句'])
  await page.click('不补了')
  await page.tick(600)
  assert.equal(all(page, 'keepUnsent').at(-1).unsent.addition, '')
})

test('a text that is half changed is there again after a look at another defect, on its own only, and not for somebody else', async () => {
  await onNote()
  await page.click('改')
  await page.type('备注', '小李改到一半')
  await painted(page)
  await openDefect(page, TWO)
  assert.ok(!field(page, '备注'))
  await openDefect(page, ONE)
  assert.equal(field(page, '备注')!.value, '小李改到一半')
  await isNow(page, signedIn(`${login}, somebody else`, WANG))
  assert.ok(!field(page, '备注') && !page.shows('小李改到一半'))
})
