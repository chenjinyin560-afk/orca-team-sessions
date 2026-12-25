/**
 * What somebody writes on a defect, in the panel: it stays theirs, it goes to the defect that it was written on, and
 * nothing is lost while it is on its way.
 * Against, in the first review of 飞书项目: Codex 7 (whose drafts they are); Gemini 9 (what looks like a password); in the
 * last one: Codex 3 (an answer for whoever was signed in before) and 7 (what was written meanwhile); and a comment on the wrong defect.
 */
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { fail, held, open, type Page } from '../../test/kit'
import { all, answers, beside, comment, defectPage, field, isNow, ONE, openDefect, openFeishu, openIteration, signedIn, TWO, WANG, written } from './testing'

/** Node has none; it reads what `picture` makes. */
class Reader {
  result = ''
  onload = () => {}
  readAsDataURL({ type }: { type: string }): void {
    this.result = `data:${type};base64,YWJj`
    setTimeout(() => this.onload())
  }
}
const picture = (name: string, type = 'image/png', size = 3) => ({ name, type, size })

let page: Page
const before = globalThis.FileReader
beforeEach(() => { globalThis.FileReader = Reader as never })
afterEach(() => {
  globalThis.FileReader = before
  assert.deepEqual(page.errors, [])
  page.close()
})

async function onDefect(special = {}, number = ONE): Promise<void> {
  page = await openFeishu(special)
  await openIteration(page)
  await openDefect(page, number)
}
const box = () => field(page, '写评论')!
const kept = () => all(page, 'keepUnsent').map(({ number, login, unsent }) => [number, login, unsent.text])
const sent = () => all(page, 'say').map(({ number, login, text }) => [number, login, text])
const names = () => [...page.root.querySelectorAll('.feishu-own')].map((one) => one.getAttribute('title'))
/** As when a file is chosen in the window that the system shows. */
async function choose(files: object[]): Promise<void> {
  const chooser = page.root.querySelector<HTMLInputElement>('.right input[type=file]')!
  Object.defineProperty(chooser, 'files', { value: files, configurable: true })
  chooser.dispatchEvent(new (page.root.ownerDocument.defaultView as unknown as { Event: typeof Event }).Event('change', { bubbles: true }))
  for (let turn = 0; turn < files.length; turn++) await page.tick(0)
}

// ----- how often it is asked for -----

test('a defect that is opened is read once, with what was said and written on it, whatever changes on the page meanwhile; so is the next one', async () => {
  const asked = () => ['defect', 'comments', 'unsent'].map((what) => all(page, what).length)
  await onDefect()
  assert.deepEqual(asked(), [1, 1, 1])
  await page.type('写评论', '写到一半')
  await page.tick(5_000)
  assert.deepEqual(asked(), [1, 1, 1])
  await openDefect(page, TWO)
  assert.deepEqual(asked(), [2, 2, 2])
})

test('a defect that was open when the panel was closed is read once when it is opened again, and only once it is known who is signed in', async () => {
  const account = held<unknown>()
  page = await open({ answers: answers({ 'feishu.project.account': () => account.answer }), storage: { panel: { page: 'feishu', beside: [{ page: 'feishu', kind: 'defect', id: `space/${ONE}` }] } } })
  const asked = () => ['defect', 'comments', 'unsent'].map((what) => all(page, what).length)
  assert.deepEqual(asked(), [0, 0, 0])
  account.release(signedIn())
  await page.tick(0)
  assert.deepEqual(asked(), [1, 1, 1])
  assert.ok(beside(page).includes('第三方登录报错'))
})

// ----- whose it is -----

test('what is written is kept a moment after the last key, for the login that wrote it, and is there again when the defect is opened', async () => {
  await onDefect({ 'feishu.project.unsent': written({ text: '上次写到一半' }) })
  assert.equal(box().value, '上次写到一半')
  await page.type('写评论', '上次写到一半，又一句')
  await page.tick(500)
  assert.deepEqual(kept(), [])
  await page.tick(100)
  assert.deepEqual(kept(), [[ONE, 'login-1', '上次写到一半，又一句']])
})

test('somebody else signs in on this computer: nothing that was written or read before is there, and nothing of it is kept as theirs (Codex 7)', async () => {
  await onDefect()
  await page.type('写评论', '小李写到一半')
  page.answers['feishu.project.defect'] = defectPage(ONE, { title: '小王看得到的', note: '小王看得到的备注', me: WANG })
  await isNow(page, signedIn('login-2', WANG))
  assert.equal(box().value, '')
  assert.ok(beside(page).includes('小王看得到的') && !beside(page).includes('第三方登录报错'))
  assert.equal(all(page, 'unsent').at(-1).login, 'login-2')
  await page.tick(5_000)
  assert.deepEqual(kept(), [], 'the words of the one are not kept for the other')
  assert.ok(!page.find('全部的迭代'), 'the list was read by the one before')
})

test('nobody is signed in any more: what was on screen goes, and what was asked for before does not come back with a late answer (Codex 3 of the last review)', async () => {
  const late = held<unknown>()
  await onDefect()
  page.answers['feishu.project.defect'] = () => late.answer
  await page.post({ what: 'page', page: 'feishu', about: 'defects' })
  page.answers['feishu.project.defect'] = fail('tool_signed_out', '没有登录')
  await isNow(page, { is: 'out' })
  late.release(defectPage(ONE, { title: '来晚了的单子' }))
  await page.tick(0)
  assert.ok(!page.shows('来晚了的单子') && !page.shows('第三方登录报错') && page.find('登录飞书'), page.text())
  page.answers['feishu.project.defect'] = defectPage(ONE, { title: '小王看得到的', me: WANG })
  await isNow(page, signedIn('login-2', WANG))
  assert.ok(page.shows('小王看得到的'))
})

test('a login that has run out is still theirs: what they wrote is there while they sign in again', async () => {
  await onDefect()
  await page.type('写评论', '写到一半')
  await isNow(page, { is: 'over' })
  assert.ok(page.shows('没发出去的评论还在'))
  await isNow(page, signedIn('login-1'))
  assert.equal(box().value, '写到一半')
})

// ----- to the right defect -----

test('going quickly from one defect to the next: what was written is kept for its own, and the box of the next is empty', async () => {
  await onDefect()
  await page.type('写评论', '给第一张的')
  await openDefect(page, TWO)
  assert.deepEqual([kept(), box().value], [[[ONE, 'login-1', '给第一张的']], ''])
  await page.type('写评论', '给第二张的')
  await openDefect(page, ONE)
  assert.equal(box().value, '给第一张的')
  await page.key('写评论', 'Enter', { ctrlKey: true })
  assert.deepEqual(sent(), [[ONE, 'login-1', '给第一张的']])
})

test('a comment that is on its way when another defect is opened: that one keeps its words, and only the first is empty then', async () => {
  const saying = held<unknown>()
  await onDefect({ 'feishu.project.say': () => saying.answer })
  await page.type('写评论', '给第一张的')
  await page.click('写上去')
  assert.ok(box().disabled)
  await openDefect(page, TWO)
  assert.ok(!box().disabled)
  await page.type('写评论', '给第二张的')
  saying.release({ outcome: 'written', told: ['小王'] })
  await page.tick(0)
  assert.ok(page.shows('写上去了，飞书会通知 小王。'))
  assert.equal(box().value, '给第二张的')
  await openDefect(page, ONE)
  assert.deepEqual([box().value, sent().length], ['', 1])
})

// ----- nothing is lost -----

test('what is put into the box while the words before are on their way stays there (Codex 7 of the last review)', async () => {
  const saying = held<unknown>()
  await onDefect({ 'feishu.project.say': () => saying.answer, 'feishu.project.comments': { comments: [comment(WANG, '修好了吗')], more: false } })
  await page.type('写评论', '看过了')
  await page.click('写上去')
  await page.click('写上去').catch(() => {}) // a second press, before it is answered
  await page.click('回复')
  saying.release({ outcome: 'written', told: [] })
  await page.tick(0)
  assert.deepEqual(sent(), [[ONE, 'login-1', '看过了']])
  assert.equal(box().value.trim(), '回复 @小王：')
})

test('it did not get there, or nobody knows: the words are still in the box, and the one is not said for the other', async () => {
  await onDefect({ 'feishu.project.say': fail('refused', '飞书没有让你写') })
  await page.type('写评论', '看过了')
  await page.click('写上去')
  assert.ok(beside(page).includes('没有写上去。飞书没有让你写') && !beside(page).includes('不知道写上去没有'))
  page.answers['feishu.project.say'] = fail('unsure', '飞书没有回话')
  await page.click('写上去')
  assert.ok(beside(page).includes('不知道写上去没有。') && beside(page).includes('先看一眼上面的评论'))
  assert.equal(box().value, '看过了')
})

test('what looks like a password does not go, unless this person says that it is none; or it is taken out, and they read it once more (Gemini 9)', async () => {
  await onDefect({ 'feishu.project.say': ({ asIs }: { asIs: boolean }) => (asIs ? { outcome: 'written', told: [] } : { outcome: 'cleaned', text: '口令是 [REDACTED]', removed: 1 }) })
  await page.type('写评论', '口令是 made-up-1')
  await page.click('写上去')
  assert.ok(beside(page).includes('还没有写上去：里面像是有 1 处密码'))
  await page.click('去掉它们，我再看一眼')
  assert.deepEqual([box().value, all(page, 'say').length], ['口令是 [REDACTED]', 1])
  await page.type('写评论', '口令是 made-up-1')
  await page.click('写上去')
  await page.click('不是密码，照原样写上去')
  assert.deepEqual(all(page, 'say').map(({ text, asIs }) => [text, asIs]), [['口令是 made-up-1', false], ['口令是 made-up-1', false], ['口令是 made-up-1', true]])
  assert.equal(box().value, '')
})

// ----- its pictures -----

test('a picture that is chosen stands under the words, can be taken out again, and goes with them', async () => {
  await onDefect({ 'feishu.project.putPicture': null, 'feishu.project.say': { outcome: 'written', told: [] } })
  await choose([picture('一.png'), picture('二.png')])
  assert.deepEqual(names(), ['一.png', '二.png'])
  assert.deepEqual(all(page, 'putPicture').map(({ login, type, bytes, from, data }) => [login, type, bytes, from, data]), Array(2).fill(['login-1', 'image/png', 3, 0, 'YWJj']))
  await page.click('不放 一.png')
  await page.click('写上去')
  const [{ text, pictures }] = all(page, 'say')
  assert.deepEqual([text, pictures.map(({ name }: { name: string }) => name), names()], ['', ['二.png'], []])
})

test('what is no picture, or too large, is not put in, and that is said', async () => {
  await onDefect({ 'feishu.project.putPicture': null })
  await choose([picture('说明.txt', 'text/plain'), picture('大图.png', 'image/png', 11 * 1024 * 1024), picture('小图.png')])
  assert.deepEqual([names(), all(page, 'putPicture').length], [['小图.png'], 1])
  assert.ok(page.shows('说明.txt 不是图片') && page.shows('大图.png 超过 10 MB'))
})

test('a picture that is pasted goes in; words that were copied together with a picture of them are words', async () => {
  await onDefect({ 'feishu.project.putPicture': null })
  const paste = async (words: string) => {
    const event = new (page.root.ownerDocument.defaultView as unknown as { Event: typeof Event }).Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: { files: [picture('贴的.png')], getData: () => words } })
    box().dispatchEvent(event)
    await page.tick(0)
    return event.defaultPrevented
  }
  assert.deepEqual([await paste('表格里的字'), names()], [false, []])
  assert.deepEqual([await paste(''), names()], [true, ['贴的.png']])
})
