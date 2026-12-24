/**
 * What the official tool says when all is well, and yet otherwise than one expects, and what it says when it is not: only an
 * answer that nobody could read is one that is not understood. The errors are those of the real program (1.0.30, and 1.0.26
 * says the same), as it gave them with a made-up server beside it.
 * Against: “看不懂飞书项目的回答，可能是它的命令行工具更新了”, several at once, on a Windows computer: each time that there was no
 * way through to Feishu, that was said.
 */
import { afterEach, assert, beforeEach, test } from 'orca/testing'
import { FIXER, LI, WANG } from '../../../test/fake-meegle.mjs'
import { choicesOf } from './change'
import type { FeishuProject } from './project'
import { commentsOf, peopleCalled } from './read'
import { failsAs, feishuHere, type Here } from './testing'

let here: Here
let project: FeishuProject
beforeEach(() => {
  here = feishuHere()
  project = here.begin()
})
afterEach(() => here.end())

const failure = (code: string, message: string) => `${JSON.stringify({ data: null, error: { code, message, retryable: false }, meta: {} }, null, 2)}\n`
const POST = 'http request: Post "https://project.feishu.cn/mcp_server/v1":'
/** What it says once above whatever goes wrong first, and when the words of that were changed. */
const NOTICE = 'Meegle CLI reports failed-command diagnostics by default for troubleshooting; diagnostics can be linked to your account, tenant, and existing request logs.\nDisable reporting and clear pending local diagnostics: meegle telemetry disable (does not delete uploaded data).\n'

test('no way through to Feishu is said to be that, whatever is in the way, and not that its answer cannot be understood', async () => {
  const number = here.feishu.put()
  await project.iterations()
  const wrong = {
    'no network': failure('UNKNOWN', `${POST} dial tcp: lookup project.feishu.cn: no such host`),
    'nobody answers': failure('UNKNOWN', `${POST} dial tcp 127.0.0.1:443: connect: connection refused`),
    'cut off in the middle': failure('UNKNOWN', `${POST} EOF`),
    'a proxy that is not there': failure('UNKNOWN', `${POST} proxyconnect tcp: dial tcp 127.0.0.1:9: connect: connection refused`),
    'a company that looks into what is sent': failure('UNKNOWN', `${POST} tls: failed to verify certificate: x509: certificate signed by unknown authority`),
    'a page in the place of an answer': failure('UNKNOWN', 'decode response: invalid character \'<\' looking for beginning of value'),
    'nothing in the place of an answer': failure('UNKNOWN', 'decode response: unexpected end of JSON input'),
    'too much was asked at once': failure('SERVER_HTTP_ERROR', 'server returned error (429)'),
    'trouble at Feishu': failure('SERVER_HTTP_ERROR', 'server returned error (502)'),
    'its commands could not be read': failure('TOOL_DISCOVERY_FAILED', `tool discovery failed; dynamic Meegle command "workitem get" is unavailable: tool discovery failed: ${POST} EOF`),
    'with the notice above it': `${NOTICE}${failure('UNKNOWN', `${POST} EOF`)}`,
    'on Windows': failure('UNKNOWN', `${POST} dial tcp: lookup project.feishu.cn: getaddrinfow: No such host is known.`).replaceAll('\n', '\r\n')
  }
  for (const [what, err] of Object.entries(wrong)) {
    here.meegle.says('workitem get', { err, exit: 1 })
    await assert.rejects(project.defect(here.ref(number)), (error: unknown) => failsAs('no_feishu')(error) || assert.fail(`${what}: ${(error as Error).message}`))
  }
})

test('that a login is over, and that Feishu says no, are said as such, also with the notice above them', async () => {
  const number = here.feishu.put()
  await project.iterations()
  for (const [err, code] of [
    [failure('SERVER_HTTP_ERROR', 'server returned error (401)'), 'tool_signed_out'], [failure('AUTH_EXPIRED', 'token expired'), 'tool_signed_out'], ['unknown command "workitem" for "meegle"\n', 'tool_signed_out'],
    [failure('SERVER_CALL_FAILED', 'error=ErrNoPermission,message=你没有权限,retriable=false'), 'refused'], [failure('SERVER_CALL_FAILED', 'error=WorkItemNotFound,message=not found,retriable=false'), 'no_defect']
  ] as const) {
    here.meegle.says('comment list', { err: `${NOTICE}${err}`, exit: 1 })
    await assert.rejects(commentsOf(here.ref(number)), failsAs(code))
  }
})

/** Its answers are written by a program in which a list with nothing in it is `null`. */
test('a list with nothing in it can be null, and what nobody filled in is not there: both are nothing, and no answer that cannot be understood', async () => {
  const number = here.feishu.put()
  const form = await project.form(here.ref(number))
  await project.iterations()
  const about = { work_item_name: '标题', work_item_status: { key: 'started', name: '待处理' }, update_time: null }
  here.meegle.says('workitem get', { out: JSON.stringify({ work_item_attribute: { ...about, role_members: null }, work_item_fields: null, pagination: null }) })
  const { roles, waits, note, severity, iteration, updatedAt } = await project.defect(here.ref(number))
  assert.deepEqual({ roles, waits, note, severity, iteration, updatedAt }, { roles: [{ name: '经办人', people: [], isFixer: true }], waits: [], note: '', severity: '', iteration: null, updatedAt: 0 })
  here.meegle.says('workitem get', { out: JSON.stringify({ work_item_attribute: { ...about, role_members: [{ key: FIXER, name: '经办人', members: null }] }, work_item_fields: [{ key: 'severity', name: '严重程度', value: null }] }) })
  assert.deepEqual((await choicesOf(form, here.ref(number), 'fixer')).now, [])
  assert.deepEqual((await choicesOf(form, here.ref(number), 'severity')).now, [])
  for (const nothing of [{ comments: null, pagination: null }, { comments: [], pagination: { total: 0, total_pages: 0 } }, {}]) {
    here.meegle.says('comment list', { out: JSON.stringify(nothing) })
    assert.deepEqual(await commentsOf(here.ref(number)), { comments: [], more: false })
  }
  here.meegle.says('user search', { out: 'null\n' })
  assert.deepEqual(await peopleCalled('space', ['没有这个人']), [])
  here.meegle.says('workitem list-op-records', { out: JSON.stringify({ has_more: false, op_records: null }) })
  assert.deepEqual(await project.history(here.ref(number)), [])
  here.meegle.says('workitem query', { out: JSON.stringify({ data: null, list: null, session_id: 's' }) })
  assert.deepEqual((await project.iterations(true)).iterations, [])
})

test('exactly one page, and one more than that: the last page is read, and nothing after it', async () => {
  const like = here.feishu.defect(here.feishu.put())
  await project.iterations()
  for (const count of [50, 51, 100]) {
    here.feishu.change((all: any) => { all.defects = Array.from({ length: count }, (_, at) => ({ ...like, number: String(1_000_000_001 + at), updatedAt: like.updatedAt - at * 1_000 })) })
    const before = here.feishu.calls('workitem query').length
    const { defects, more } = await project.defects({ space: like.space, iteration: like.iterations[0] }, true)
    const asked = here.feishu.calls('workitem query').length - before
    assert.deepEqual([defects.length, more, asked], [count, false, Math.ceil(count / 50)], String(count))
  }
})

test('lines that end as on Windows, and words that are not English, are read as they are', async () => {
  const number = here.feishu.put({ comments: [{ id: '1', by: WANG, at: Date.now(), text: '中文、emoji 🙂 和\r\n换行', file: '', notified: [] }] })
  await project.iterations()
  const answer = JSON.stringify({ comments: [{ comment_id: '1', content: '中文、emoji 🙂 和\r\n换行', created_at: '2026-12-24 10:00:00', creator: WANG, file_url: '' }], pagination: { total: 1, total_pages: 1 } }, null, 2)
  here.meegle.says('comment list', { out: `${answer}\n`.replaceAll('\n', '\r\n') })
  assert.equal((await commentsOf(here.ref(number))).comments[0].text, '中文、emoji 🙂 和\r\n换行')
})

test('what is no answer at all is not understood: nothing, words above it, and the help that the tool gives for a command that it was not given', async () => {
  const number = here.feishu.put()
  await project.iterations()
  const odd = { 'nothing': '', 'the word for nothing': 'null\n', 'words above it': `有新版本\n${JSON.stringify({ comments: [], pagination: null })}`, 'its help, where Feishu gives this person no such command': 'Comment domain\n\nUsage:\n  meegle comment [command]\n\nAvailable Commands:\n  add  Add\n' }
  for (const [what, out] of Object.entries(odd)) {
    here.meegle.says('comment list', { out })
    await assert.rejects(commentsOf(here.ref(number)), (error: unknown) => failsAs('odd_answer')(error) || assert.fail(what))
  }
  here.meegle.says('')
  assert.deepEqual((await commentsOf(here.ref(number))).comments, [])
  assert.equal((await project.signIn.me()).key, LI)
})
