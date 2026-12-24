/** The stand-in for `meegle` answers in the form that the real one was seen to answer in. What was not seen, the head of fake-meegle.mjs lists: that is to be tried with a real space. */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { promisify } from 'node:util'
import { fakeFeishu, FIXER, LI, NEXT_SPRINT, SPACE, SPRINT, WANG, ZHOU } from './fake-meegle.mjs'

const run = promisify(execFile)
let root, feishu, meegle, number
beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'fake-meegle-'))
  feishu = fakeFeishu(path.join(root))
  meegle = feishu.install(path.join(root, 'li'), LI)
  number = feishu.put({ title: '登录报 500', note: '第一行', comments: [{ id: '1', by: WANG, at: Date.parse('2026-12-23T14:05:06+08:00'), text: '看这里', file: '', notified: [] }] })
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const says = async (...words) => JSON.parse((await run(meegle.program, words)).stdout)
const refuses = (...words) => run(meegle.program, words).then(() => assert.fail('it did what it was asked'), ({ code, stderr }) => (assert.equal(code, 1), stderr))
const which = () => [`--project-key=${SPACE.key}`, `--work-item-id=${number}`]
/** As the plugin has something written: in a file. */
const writes = async (command, params) => {
  const file = path.join(root, 'params.json')
  writeFileSync(file, JSON.stringify({ project_key: SPACE.key, work_item_id: number, ...params }))
  return says(...command.split(' '), `--params=@${file}`)
}

test('a defect has its fields as the real one gives them, and numbers that are too long for one stand there without quotes', async () => {
  const { stdout } = await run(meegle.program, ['workitem', 'get', ...which(), '--fields=_all'])
  assert.match(stdout, new RegExp(`"id": ${SPRINT}[,\\s]`))
  const { work_item_attribute: about, work_item_fields: fields } = JSON.parse(stdout)
  assert.deepEqual([about.work_item_id, about.work_item_name, about.work_item_status], [number, '登录报 500', { key: 'started', name: '待处理' }])
  assert.deepEqual(about.role_members.map(({ name, members = [] }) => [name, members.map((one) => one.name)]), [['报告人', ['小王']], ['经办人', ['小李']], ['验证人', ['小王']]])
  const valueOf = (key) => fields.find((field) => field.key === key).value
  assert.deepEqual([valueOf('archiving_status'), valueOf('severity'), valueOf('field_note'), valueOf('current_status_operator')[0].key], ['false', { label: '一般', value: 'sev_c' }, '第一行', LI])
})

test('a query gives what it asks for, page by page, and knows only what the plugin writes', async () => {
  for (let count = 0; count < 60; count++) feishu.put({ iterations: [NEXT_SPRINT] })
  const mql = (where) => `--mql=SELECT \`work_item_id\`, \`updated_at\` FROM \`${SPACE.key}\`.\`${SPACE.defect}\` WHERE ${where} ORDER BY \`updated_at\` DESC LIMIT 50`
  const first = await says('workitem', 'query', `--project-key=${SPACE.key}`, mql(`\`field_within\` in ('<id:${NEXT_SPRINT}>')`))
  assert.deepEqual([first.list[0].count, first.data[1].length], [60, 50])
  assert.deepEqual(first.data[1][0].moql_field_list.map(({ key, value }) => [key, Object.keys(value)]), [['work_item_id', ['long_value']], ['updated_at', ['string_value']]])
  const second = await says('workitem', 'query', `--project-key=${SPACE.key}`, `--session-id=${first.session_id}`, '--group-pagination-list=[{"group_id":"1","page_num":2}]')
  assert.equal(second.data[1].length, 10)
  assert.match(await refuses('workitem', 'query', `--project-key=${SPACE.key}`, '--mql=SELECT everything'), /ErrMQLSyntax/)
})

test('what somebody may not see is not there, whatever they ask', async () => {
  feishu.does(WANG, number, { hiddenFrom: [LI] })
  assert.match(await refuses('workitem', 'get', ...which()), /WorkItemNotFound/)
  feishu.change(({ spaces: [space] }) => { space.members = [WANG] })
  assert.match(await refuses('workitem', 'meta-roles', `--project-key=${SPACE.key}`), /ErrProjectNoPermission/)
  assert.equal((await says('project', 'search')).projects.length, 0)
})

test('a status is changed along the ways that there are, and one that wants something is refused without it', async () => {
  const { transition } = await says('workflow', 'list-state-transitions', ...which())
  assert.deepEqual(transition.map(({ state_name: name }) => name), ['处理中', '已修复', '延期', '已关闭'])
  const delay = transition.find(({ state_name: name }) => name === '延期')
  assert.deepEqual([await says('workflow', 'list-state-required', ...which(), '--state-key=fixed'), (await says('workflow', 'list-state-required', ...which(), '--state-key=delay')).form_items[0].field_key], [{}, 'field_reason'])
  await assert.rejects(writes('workflow transition-state', { transition_id: String(delay.id) }), /ErrRequiredField/)
  await writes('workitem update', { fields: [{ field_key: 'field_reason', field_value: '等接口' }] })
  await writes('workflow transition-state', { transition_id: String(delay.id) })
  assert.equal(feishu.defect(number).state, '延期')
  const { op_records: records } = await says('workitem', 'list-op-records', ...which())
  assert.deepEqual(records.filter(({ op_record_module: module }) => module === 'work_item_mod').map(({ operation_type: how, operator, record_contents: [{ old, new: now }] }) => [how, operator, old[0], now[0]]), [['create', WANG, undefined, undefined], ['modify', LI, 'started', 'delay']])
})

test('people change through roles, a comment is written word for word, and a file goes up before it can be in one', async () => {
  await writes('workitem update', { role_operate: [{ op: 'add', role_key: FIXER, user_keys: [ZHOU] }, { op: 'remove', role_key: FIXER, user_keys: [LI] }] })
  assert.deepEqual(feishu.defect(number).roles[FIXER], [ZHOU])
  const picture = path.join(root, 'a b.png')
  writeFileSync(picture, 'png')
  const { file_token: token, file_url: address, size, mime_type: type } = await says('attachment', '+upload', picture, ...which(), '--resource-type=14')
  assert.deepEqual([size, type], [3, 'image/png'])
  const words = '-- "双" \'单\' `反` $(echo no)\r\n第二行 😀'
  await writes('comment add', { content: `${words}\n\n![图](${address})<!-- ${token} -->`, notify_user_list: [WANG], notify_user_type: 'user_key' })
  const { comments } = await says('comment', 'list', ...which())
  assert.equal(comments[1].content, `${words}\n\n![图](${address})<!-- image:{"token":"${token}"} -->`)
  await assert.rejects(writes('comment add', { content: '![图](https://files.example.com/14-none)<!-- 14-none -->' }), /ErrFileToken/)
  await says('attachment', '+download', address, ...which(), `--output=${path.join(root, 'back')}`)
  assert.equal(readFileSync(path.join(root, 'back'), 'utf8'), 'png')
})

test('somebody signs in in two steps, and what is wrong it says in the words of the real one', async () => {
  meegle.signedInAs(null)
  assert.equal(await refuses('user', 'me'), 'unknown command "user" for "meegle"\n')
  const poll = () => says('auth', 'login', '--device-code', '--phase=poll', '--once', '--format=json', '--host=project.feishu.cn', '--device-code-value=device-1', '--client-id=client-1')
  assert.match((await says('auth', 'login', '--device-code', '--phase=init', '--format=json', '--host=project.feishu.cn')).verification_uri, /^https:/)
  assert.equal((await poll()).status, 'authorization_pending')
  meegle.agrees(LI)
  assert.equal((await poll()).status, 'ok')
  assert.equal((await says('user', 'me')).name_cn, '小李')
  for (const [mood, code] of Object.entries({ signed_out: 'AUTH_REQUIRED', login_over: 'SERVER_HTTP_ERROR', offline: 'SERVER_TIMEOUT', refused: 'SERVER_CALL_FAILED' })) {
    meegle.mood(`${mood} comment`)
    assert.equal(JSON.parse(await refuses('comment', 'list', ...which())).error.code, code)
    await says('user', 'me') // the mood is for comments alone
  }
})

test('somebody else can be faster: what they do meanwhile is done right before a command, or right after it, once', async () => {
  feishu.meanwhile('workitem update', { by: WANG, number, note: '别人写的' })
  await writes('workitem update', { fields: [{ field_key: 'field_note', field_value: '我写的' }] })
  assert.equal(feishu.defect(number).note, '别人写的')
  await writes('workitem update', { fields: [{ field_key: 'field_note', field_value: '我写的' }] })
  assert.equal(feishu.defect(number).note, '我写的')
})
