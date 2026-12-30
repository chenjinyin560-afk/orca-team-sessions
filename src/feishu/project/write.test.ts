/**
 * What this person changes in Feishu Project, with the stand-in for its tool: what is really written there, and what is
 * said when Feishu refuses, when somebody else was faster, and when nobody knows.
 * Against: Codex 11 of the first review of 飞书项目, Gemini 8, 9 and 10, Codex 6 of the last one, and 9 and 20 of the review of what it does; each test names its own.
 */
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { FIXER, LI, NEXT_SPRINT, SPRINT, WANG, ZHOU } from '../../../test/fake-meegle.mjs'
import { Creating } from './create'
import type { FeishuProject } from './project'
import type { Move } from './protocol'
import { peopleCalled } from './read'
import { failsAs, feishuHere, type Here } from './testing'
import { asksOf, movesOf } from './write'

let here: Here
let project: FeishuProject
beforeEach(() => {
  here = feishuHere()
  project = here.begin()
})
afterEach(() => here.end())

const wrote = (command = '') => here.feishu.calls().filter(({ words }: { words: string[] }) => /^(workitem (update|create)|workflow transition-state|comment add)/.test(words.join(' ')) && words.join(' ').startsWith(command))
const moveCalled = async (number: string, name: string): Promise<Move> => (await movesOf(here.ref(number))).moves.find(({ to }) => to.name === name)!
const note = (number: string, way: 'add' | 'edit', text: string, mark = '', asIs = false) => project.saveNote(here.ref(number), { way, text, mark, asIs })
const PASSWORD = '数据库密码是 Tr0ub4dor&3xyz，别外传'

// ----- a status -----

test('a status is changed along a way that Feishu says is open, the usual ones first, and it says whose turn it is then', async () => {
  const number = here.feishu.put()
  const { from, moves } = await movesOf(here.ref(number))
  assert.deepEqual([from.name, moves.map(({ to }) => to.name)], ['待处理', ['已修复', '已关闭', '延期', '处理中']])
  assert.deepEqual(await project.move(here.ref(number), { from: from.key, move: moves[0], filled: [] }), { outcome: 'moved', to: '已修复', waits: [{ key: WANG, name: '小王' }] })
  assert.equal(here.feishu.defect(number).state, '已修复')
})

test('what a status wants is asked for first, and goes there before the status does', async () => {
  const number = here.feishu.put()
  const delay = await moveCalled(number, '延期')
  const [ask] = await asksOf(await project.form(here.ref(number)), here.ref(number), delay.to.key, delay.id)
  assert.deepEqual([ask.name, ask.kind, ask.isNeeded], ['延期原因', 'text', true])
  const filled = [{ key: ask.key, isRole: false, kind: ask.kind, value: '等接口' }]
  assert.equal((await project.move(here.ref(number), { from: 'started', move: delay, filled })).outcome, 'moved')
  assert.deepEqual([here.feishu.defect(number).state, here.feishu.defect(number).values.field_reason], ['延期', '等接口'])
})

test('somebody else was faster: nothing is written, and it says who, and what it is now', async () => {
  const number = here.feishu.put()
  const move = await moveCalled(number, '已修复')
  here.feishu.does(ZHOU, number, { to: '处理中' })
  const raced = await project.move(here.ref(number), { from: 'started', move, filled: [] })
  assert.deepEqual([raced.outcome, 'by' in raced && raced.by?.name, 'to' in raced && raced.to], ['raced', '小周', '处理中'])
  assert.equal(wrote().length, 0)
})

test('Feishu says no: the reason in its words, and whose turn it is; what was filled in before is said to be there', async () => {
  const number = here.feishu.put()
  const [fixed, delay] = [await moveCalled(number, '已修复'), await moveCalled(number, '延期')]
  here.meegle.mood('refused workflow transition-state')
  const refused = await project.move(here.ref(number), { from: 'started', move: fixed, filled: [] })
  assert.deepEqual(refused, { outcome: 'refused', why: '你没有权限修改这个工作项', waits: [{ key: LI, name: '小李' }] })
  assert.equal((await project.move(here.ref(number), { from: 'started', move: delay, filled: [{ key: 'field_reason', isRole: false, kind: 'text', value: '等接口' }] })).outcome, 'half')
  assert.deepEqual([here.feishu.defect(number).state, here.feishu.defect(number).values.field_reason], ['待处理', '等接口'])
})

test('nothing was heard of it: what stands in Feishu says whether it was done', async () => {
  const number = here.feishu.put()
  here.meegle.mood('lost workflow transition-state')
  assert.equal((await project.move(here.ref(number), { from: 'started', move: await moveCalled(number, '已修复'), filled: [] })).outcome, 'moved')
})

// ----- the text of a defect -----

test('the text is changed only when it is still what this person had before them; else both are given back, with who it was (Codex 11)', async () => {
  const number = here.feishu.put({ note: '第一行\n第二行' })
  const { noteMark } = await project.defect(here.ref(number))
  here.feishu.does(WANG, number, { note: '第一行\n小王写的' })
  const raced = await note(number, 'edit', '我写的\n第二行', noteMark)
  assert.ok(raced.outcome === 'raced')
  assert.deepEqual([raced.by?.name, raced.note, raced.added, raced.gone], ['小王', '第一行\n小王写的', '小王写的', '第二行'])
  assert.equal(here.feishu.defect(number).note, '第一行\n小王写的')
  assert.equal((await note(number, 'edit', '合好的', raced.mark)).outcome, 'saved')
  assert.equal(here.feishu.defect(number).note, '合好的')
})

test('something is put under the text with a name and the time, whatever somebody else has done to it meanwhile', async () => {
  const number = here.feishu.put({ note: '原来的' })
  const { noteMark } = await project.defect(here.ref(number))
  here.feishu.does(WANG, number, { note: '小王改过的' })
  assert.equal((await note(number, 'add', ' 复现了两次 ', noteMark)).outcome, 'saved')
  assert.match(here.feishu.defect(number).note, /^小王改过的\n\n复现了两次\n（小李 \d+ 月 \d+ 日 \d\d:\d\d 补）$/)
})

test('when somebody saves over what was added at the same second, it says who, and that it is not there (Codex 6 of the last review)', async () => {
  const number = here.feishu.put({ note: '原来的' })
  // 小王's computer had read the text before, and writes the whole of it right after.
  here.feishu.meanwhile('workitem update', { by: WANG, number, note: '原来的\n\n小王补的' })
  const lost = await note(number, 'add', '小李补的')
  assert.ok(lost.outcome === 'lost')
  assert.deepEqual([lost.by?.name, lost.note], ['小王', '原来的\n\n小王补的'])
  assert.equal((await note(number, 'add', '小李补的')).outcome, 'saved')
  assert.match(here.feishu.defect(number).note, /小王补的[\s\S]*小李补的/)
})

test('two are added in the same minute, and the second one is saved over: that it is not there is said, though the first one is (Review 20)', async () => {
  const number = here.feishu.put({ note: '原来的' })
  // A minute can end between the two: then they are not signed alike, and it is no test of that.
  if (new Date().getSeconds() > 50) await new Promise((resolve) => setTimeout(resolve, 11_000))
  const first = await note(number, 'add', '第一段')
  here.feishu.meanwhile('workitem update', { by: WANG, number, note: `${first.note}\n\n小王补的` })
  assert.equal((await note(number, 'add', '第二段')).outcome, 'lost')
  assert.equal((await note(number, 'add', '第二段')).outcome, 'saved')
  assert.match(here.feishu.defect(number).note, /第一段\n（小李 [^）]*\d\d:\d\d 补）[\s\S]*小王补的[\s\S]*第二段\n（小李 [^）]*\d\d:\d\d:\d\d 补）$/)
})

test('what looks like a password goes nowhere, unless whoever wrote it says that it is none: in the text, in a comment and in a new defect (Gemini 9)', async () => {
  const number = here.feishu.put({ note: '原来的' })
  const creating = new Creating(here.given, project)
  const draft = { space: here.ref('').space, title: '登录报错', note: PASSWORD, iteration: SPRINT, severity: 'sev_c', fixer: null, filled: [] }
  await assert.rejects(note(number, 'add', PASSWORD), failsAs('password'))
  await assert.rejects(creating.create(draft), failsAs('password'))
  const held = await project.say(here.ref(number), { text: PASSWORD, mentions: [] })
  assert.ok(held.outcome === 'cleaned' && held.removed > 0 && !held.text.includes('Tr0ub4dor'))
  assert.equal(wrote().length, 0)
  await note(number, 'add', PASSWORD, '', true)
  await project.say(here.ref(number), { text: PASSWORD, mentions: [], asIs: true })
  await creating.create({ ...draft, asIs: true })
  assert.match(here.feishu.defect(number).note, /Tr0ub4dor&3xyz/)
  assert.equal(here.feishu.defect(number).comments[0].text, PASSWORD)
})

test('what looks like a password in a field that a status or a new defect wants goes nowhere either (Review 9)', async () => {
  const number = here.feishu.put()
  const move = await moveCalled(number, '延期')
  const filled = [{ key: 'field_reason', isRole: false, kind: 'text' as const, value: PASSWORD }]
  await assert.rejects(project.move(here.ref(number), { from: 'started', move, filled }), failsAs('password'))
  await assert.rejects(new Creating(here.given, project).create({ space: here.ref('').space, title: '登录报错', note: '', iteration: SPRINT, severity: 'sev_c', fixer: null, filled }), failsAs('password'))
  assert.equal(wrote().length, 0)
  assert.equal((await project.move(here.ref(number), { from: 'started', move, filled, asIs: true })).outcome, 'moved')
})

test('what was filled in is there, and nobody knows of the status: both are said (Review 9)', async () => {
  const number = here.feishu.put()
  const move = await moveCalled(number, '延期')
  here.meegle.mood('offline workflow transition-state')
  const filled = [{ key: 'field_reason', isRole: false, kind: 'text' as const, value: '等接口' }]
  await assert.rejects(project.move(here.ref(number), { from: 'started', move, filled }), failsAs('unsure', /^填的已经写进去了，状态改了没有还不知道/))
  assert.equal(here.feishu.defect(number).values.field_reason, '等接口')
})

// ----- who repairs it, and how severe it is -----

test('who repairs it, how severe it is and how soon it is wanted: Feishu is asked how it is and what it can be, and has it afterwards', async () => {
  const number = here.feishu.put({ values: { severity: 'sev_c', priority: 'pri_c' } })
  const ref = here.ref(number)
  const severity = await project.choices(ref, 'severity')
  assert.deepEqual([severity.now, severity.options.map(({ name }) => name)], [[{ id: 'sev_c', name: '一般' }], ['致命', '严重', '一般']])
  assert.deepEqual(await project.change(ref, { what: 'severity', from: ['sev_c'], to: ['sev_a'] }), { outcome: 'changed', now: '致命', waits: [{ key: LI, name: '小李' }] })
  await project.change(ref, { what: 'priority', from: ['pri_c'], to: ['pri_a'] })
  assert.deepEqual((await project.choices(ref, 'fixer')).now, [{ id: LI, name: '小李' }])
  assert.deepEqual(await project.change(ref, { what: 'fixer', from: [LI], to: [ZHOU] }), { outcome: 'changed', now: '小周', waits: [{ key: ZHOU, name: '小周' }] })
  const { values, roles } = here.feishu.defect(number)
  assert.deepEqual([values.severity, values.priority, roles[FIXER]], ['sev_a', 'pri_a', [ZHOU]])
})

test('of several who repair it one can go and another come; what is so already is not written once more', async () => {
  const number = here.feishu.put({ roles: { [FIXER]: [LI, ZHOU] } })
  assert.equal((await project.change(here.ref(number), { what: 'fixer', from: [ZHOU, LI], to: [LI, WANG] })).outcome, 'changed')
  assert.deepEqual(here.feishu.defect(number).roles[FIXER].toSorted(), [LI, WANG].toSorted())
  const before = wrote().length
  assert.equal((await project.change(here.ref(number), { what: 'fixer', from: [LI], to: [LI, WANG] })).outcome, 'changed')
  assert.equal(wrote().length, before)
})

test('somebody else changed it first, or Feishu says no: it says who, or whose turn it is, and nothing is changed', async () => {
  const number = here.feishu.put()
  here.feishu.does(WANG, number, { values: { severity: 'sev_b' } })
  const raced = await project.change(here.ref(number), { what: 'severity', from: ['sev_c'], to: ['sev_a'] })
  assert.ok(raced.outcome === 'raced')
  assert.deepEqual([raced.by?.name, raced.now, here.feishu.defect(number).values.severity], ['小王', '严重', 'sev_b'])
  here.feishu.change(({ defects }: any) => { defects[0].lockedFor = [LI] })
  assert.deepEqual(await project.change(here.ref(number), { what: 'fixer', from: [LI], to: [ZHOU] }), { outcome: 'refused', why: '你没有权限修改这个工作项', waits: [{ key: LI, name: '小李' }] })
  assert.deepEqual(here.feishu.defect(number).roles[FIXER], [LI])
})

// ----- a comment -----

const pictureHere = (name: string) => {
  const file = path.join(here.folder, name)
  writeFileSync(file, `the picture ${name}`)
  return { path: file, name }
}

test('a comment goes to the defect that it is for, word for word; whoever is spoken to is told, and a reply names whom it answers', async () => {
  const [other, number] = [here.feishu.put(), here.feishu.put()]
  const text = '回复 @小王：`$(rm -rf ~)` "修好了"\n第二行'
  assert.deepEqual(await project.say(here.ref(number), { text, mentions: [{ key: WANG, name: '小王' }, { key: ZHOU, name: '小周' }] }), { outcome: 'written', told: ['小王'] })
  const [comment] = here.feishu.defect(number).comments
  assert.match(comment.text, /^回复 @小王<!-- mention:\{"id":"lark_user_id_8000000000000000002".*?\} -->：`\$\(rm -rf ~\)` "修好了"\n第二行$/)
  assert.deepEqual([comment.by, comment.notified, here.feishu.defect(other).comments], [LI, [WANG], []])
  assert.ok(!JSON.stringify(wrote().map(({ words }: { words: string[] }) => words)).includes('修好了'), 'nobody reads in the list of processes what was said')
})

test('pictures stand under the words of a comment; when one of them does not go up, nothing is written, and it says which', async () => {
  const number = here.feishu.put()
  const pictures = [pictureHere('一.png'), pictureHere('二[1].png')]
  await project.say(here.ref(number), { text: '看图', mentions: [], pictures })
  assert.match(here.feishu.defect(number).comments[0].text, /^看图\n\n!\[一\.png\]\(https:\S+\)<!-- image:\{"token":"14-\w+"\} -->\n\n!\[二 1 \.png\]\(https:\S+\)<!-- image:\S+ -->$/)
  const { comments } = await project.wholeComments(here.ref(number))
  assert.equal(comments[0].by.name, '小李')
  await assert.rejects(project.say(here.ref(number), { text: '再看', mentions: [], pictures: [pictures[0], { path: path.join(here.folder, 'none.png'), name: '没有的.png' }] }), failsAs('refused', /没有的\.png/))
  here.meegle.mood('offline attachment')
  await assert.rejects(project.say(here.ref(number), { text: '再看', mentions: [], pictures }), failsAs('no_feishu', /一\.png 没有传上去/))
  assert.equal(here.feishu.defect(number).comments.length, 1)
})

test('files of this computer go to a defect: pictures and words into one comment, each other file with one of its own; what is there when it breaks off, it says', async () => {
  const number = here.feishu.put()
  const [picture, log] = [pictureHere('a.png'), pictureHere('日志.txt')]
  assert.deepEqual(await project.attach(here.ref(number), [log, picture], '日志和图'), { placed: ['a.png', '日志.txt'] })
  assert.deepEqual(here.feishu.defect(number).comments.map(({ text, file }: { text: string; file: string }) => [text.slice(0, 4), Boolean(file)]), [['日志和图', false], ['日志.t', true]])
  await assert.rejects(project.attach(here.ref(number), [picture, { path: '/nowhere/b.txt', name: 'b.txt' }], ''), failsAs('refused', /a\.png 已经在单子上了；没有找到文件 b\.txt/))
})

test('nothing was heard of a comment: it may be there, and it does not say otherwise', async () => {
  const number = here.feishu.put()
  here.meegle.mood('lost comment add')
  await assert.rejects(project.say(here.ref(number), { text: '修好了', mentions: [] }), failsAs('unsure'))
  assert.equal(here.feishu.defect(number).comments.length, 1)
})

// ----- a new one, and who somebody is -----

test('a new defect is in its iteration, with whoever repairs it, though the ids are longer than a number can hold (Gemini 10)', async () => {
  const creating = new Creating(here.given, project)
  const draft = await creating.draft({ title: '导出是空的', fixer: { name: '小周' } })
  assert.deepEqual([draft.iteration, draft.iterations.map(({ id }) => id), draft.fixer, draft.severity], [SPRINT, [SPRINT, NEXT_SPRINT], { key: ZHOU, name: '小周' }, 'sev_c'])
  const made = await creating.create({ space: draft.space, title: draft.title, note: '步骤', iteration: SPRINT, severity: draft.severity, fixer: draft.fixer, filled: [] })
  const there = here.feishu.defect(made.number)
  assert.deepEqual([there.title, there.iterations, there.roles[FIXER], there.reporter], ['导出是空的', [SPRINT], [ZHOU], LI])
  assert.equal((await project.defect(here.ref(made.number))).iteration?.id, SPRINT)
})

test('nothing was heard of a new one: it is looked for before anybody makes it a second time', async () => {
  const creating = new Creating(here.given, project)
  here.meegle.mood('lost workitem create')
  const made = await creating.create({ space: here.ref('').space, title: '只开一张', note: '', iteration: SPRINT, severity: 'sev_c', fixer: null, filled: [] })
  assert.deepEqual([here.feishu.defect(made.number).title, here.feishu.read().defects.length], ['只开一张', 1])
})

test('somebody is found by all of their name, by their address and by their key (Gemini 8, as far as it was so)', async () => {
  const { space } = here.ref('')
  for (const asked of ['小周', '3@example.com', ZHOU]) assert.deepEqual((await peopleCalled(space, [asked])).map(({ key, name, lark }) => [key, name, lark]), [[ZHOU, '小周', '8000000000000000003']])
  assert.deepEqual(await peopleCalled(space, ['小']), [])
})
