/**
 * Why something of Feishu Project was not read, as whoever looks into it is told: what was asked for, how the tool ended and
 * what kind of thing it said, and never a word of what it was asked or what it answered.
 */
import { chmodSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { assert, test } from 'orca/testing'
import { lackIn, shapeOf, versionOf, whatIsRead } from './diagnosis'
import { commentsOf } from './read'
import { failsAs, feishuHere, type Here } from './testing'
import { ask, ToolError } from './tool'

/** What is known of it when this is asked, line by line. */
async function whyNot(work: () => Promise<unknown>): Promise<Record<string, string>> {
  const error = await work().then(() => assert.fail('it was read'), (one: unknown) => one)
  assert.ok(error instanceof ToolError && error.detail, String(error))
  assert.ok(Math.abs(Date.now() - error.detail.at) < 60_000)
  return Object.fromEntries(error.detail.lines)
}
async function withTool(work: (here: Here) => Promise<void>): Promise<void> {
  const here = feishuHere()
  try {
    await work(here)
  } finally {
    here.end()
  }
}
const readOne = () => ask(['workitem', 'get'], { 'work-item-id': '1000000001', fields: '秘密' }, ({ work_item_attribute: { work_item_name: name } }) => name)

test('each way in which it can go wrong is told from the others, and none has in it what was asked or answered', () => withTool(async (here) => {
  here.feishu.put({ title: '机密的标题' })
  const seen: Record<string, string>[] = []
  const under = async (mood: string) => {
    here.meegle.mood(mood)
    const lines = await whyNot(readOne)
    seen.push(lines)
    return lines
  }
  assert.deepEqual(await under('odd'), {
    在读: '一张单或一个迭代（workitem get）', 哪一类: '看不懂飞书项目的回答（odd_answer）', 命令行工具: 'meegle 1.0.26', 错误代号: '没有，它正常结束了',
    它的回答: `不是 JSON，开头像网页（共 ${Buffer.byteLength('<!doctype html><title>飞书项目</title>\n')} 个字节）`
  })
  here.meegle.says('workitem get', { out: '{}' })
  assert.equal((await under('ok')).它的回答, '是 JSON，里面没有 work_item_attribute')
  here.meegle.says('')
  const offline = await under('offline')
  assert.deepEqual([offline.哪一类, offline.错误代号, /^去飞书的路上/.test(offline.卡在哪), '它的回答' in offline], ['连不上飞书项目（no_feishu）', 'UNKNOWN', true, false])
  assert.equal((await under('refused')).错误代号, 'SERVER_CALL_FAILED ErrNoPermission')
  assert.equal((await under('login_over')).错误代号, 'SERVER_HTTP_ERROR 401')
  assert.ok(!/秘密|机密|1000000001|--/.test(JSON.stringify(seen)), JSON.stringify(seen))
}))

test('a tool that breaks off with words of its own gives no code: how it ended is told, and what kind of words they were', () => withTool(async (here) => {
  writeFileSync(here.meegle.program, '#!/bin/sh\necho "panic: 小李的单子" >&2\nexit 3\n')
  chmodSync(here.meegle.program, 0o755)
  const lines = await whyNot(readOne)
  assert.deepEqual([lines.错误代号, lines.它的回答], ['没有给，结束时是 3', `只有报错的话：不是 JSON，开头是文字（共 ${Buffer.byteLength('panic: 小李的单子\n')} 个字节）`])
}))

test('what is in the way to Feishu is told in a few words, without the address and whatever else the tool says of it', () => withTool(async (here) => {
  const failure = (code: string, message: string) => JSON.stringify({ data: null, error: { code, message } })
  const POST = 'http request: Post "https://project.feishu.cn/mcp_server/v1":'
  for (const [message, stuck] of [
    [`${POST} dial tcp: lookup project.feishu.cn: no such host`, '去飞书的路上（http request）：查不到飞书的地址'], [`${POST} proxyconnect tcp: dial tcp 10.1.2.3:9: connect: connection refused`, '去飞书的路上（http request）：代理连不上'],
    [`${POST} tls: failed to verify certificate: x509: certificate signed by unknown authority`, '去飞书的路上（http request）：这台电脑不认对方的证书'], [`${POST} something new`, '去飞书的路上（http request）'],
    ["decode response: invalid character '<' looking for beginning of value", '读飞书的回答（decode response）：回来的是一个网页，不是飞书的回答']
  ]) {
    here.meegle.says('workitem get', { err: failure('UNKNOWN', message), exit: 1 })
    const lines = await whyNot(readOne)
    assert.deepEqual([lines.哪一类, lines.错误代号, lines.卡在哪], ['连不上飞书项目（no_feishu）', 'UNKNOWN', stuck])
    assert.ok(!/feishu\.cn|10\.1/.test(JSON.stringify(lines)))
  }
}))

const HELP = 'Comment domain\n\nUsage:\n  meegle comment [command]\n\nFlags:\n  -h, --help\n'
test('Feishu did not give somebody a command: that is said, also of something that was to be written, and not that nobody understands it', () => withTool(async (here) => {
  const number = here.feishu.put()
  here.meegle.says('comment', { out: HELP })
  await assert.rejects(commentsOf(here.ref(number)), failsAs('not_open', /没有开放这个功能/))
  await assert.rejects(here.begin().say(here.ref(number), { text: '好了', mentions: [], pictures: [] }), failsAs('not_open'))
  here.meegle.says('workitem get', { out: JSON.stringify({ work_item_attribute: { work_item_name: 'Usage:\n' } }, null, 2) })
  assert.equal(await readOne(), 'Usage:\n', 'what somebody wrote is no help of the tool')
}))

test('what is not JSON: nothing at all, words in front of it, half of it, and a mark that nobody sees', () => {
  const shapes = ['', ' \n', 'a new version is there\nsee the site\n{"list":[]}', '{"list":[', '\uFEFF{"list":[]}', 'hello'].map((text) => shapeOf(text).replace(/（共 \d+ 个字节）/, ''))
  assert.deepEqual(shapes, ['空的', '空的', '前面多了 2 行别的文字，后面才像 JSON', '开头是 JSON，但是没有完，或者后面多了别的', '开头有一个看不见的记号（BOM）', '不是 JSON，开头是文字'])
})

test('what is JSON and not as it was: which field is missing and where, which is not a list, and a name that is no field is not told', () => {
  const people = ({ list }: any) => list.map(({ key, user_key: other }: any) => { if (!key && !other) throw new TypeError() })
  assert.deepEqual([
    lackIn(people, {}), lackIn(people, { list: [{ key: 'a' }, { name: '小李' }] }), lackIn(people, { list: { one: 1 } }), lackIn(people, { list: 'many' }), lackIn(people, null), lackIn(people, 'words'),
    lackIn((all: any) => all['小李'].name.first, { 小李: {} })
  ], [
    '是 JSON，里面没有 list', '是 JSON，list.每一项 里没有 key、user_key', '是 JSON，但 list 不是一串', '是 JSON，里面的 list 和原来的不一样', '是 JSON，但只是一个 null', '是 JSON，但只是一个 string',
    '是 JSON，… 里没有 name'
  ])
})

test('which version it is says its package, or the folder that the plugin put it in; a command that is not known goes by its first two words', () => {
  assert.deepEqual([versionOf(null), versionOf(path.join('/nowhere', 'meegle-1.0.30', 'meegle-linux-x64')), versionOf('/nowhere/bin/meegle')], ['没有找到', '1.0.30', '不知道是哪一版'])
  assert.deepEqual([whatIsRead(['comment', 'list']), whatIsRead(['attachment', '+upload', '/home/li/机密.png'])], ['评论（comment list）', 'attachment +upload'])
})
