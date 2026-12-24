import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { createCleaner } from '../clean.mjs'
import { buildSession, ConversationReader } from '../conversation.mjs'
import { beginsWith, inputOnScreen, isPartOf, pasteSignIn, standsBehind, standsInBox } from '../message.mjs'
import { isUnder, repositoryName } from '../repository.mjs'

const at = '2026-12-22T08:00:00.000Z'
const target = { sessionId: 'new', cwd: '/there', version: '2.1.354', branch: 'main', title: '标题', note: '交接说明' }

/** Writes records the way Claude Code does, each hanging under the one before it. */
function writer() {
  let last = null
  let next = 0
  const add = (fields, parentUuid = last) => {
    const uuid = `r${++next}`
    last = uuid
    return { uuid, parentUuid, timestamp: at, isSidechain: false, ...fields }
  }
  return {
    says: (content, parent) => add({ type: 'user', message: { role: 'user', content } }, parent),
    replies: (id, block, parent) => add({ type: 'assistant', message: { id, model: 'm', role: 'assistant', content: [block] } }, parent),
    raw: add
  }
}

/** Applies changes as the server does. */
function follow(records) {
  const reader = new ConversationReader()
  let items = []
  for (const record of records) {
    const change = reader.read(record)
    if (!change) continue
    items = change.reset ? [] : items.slice(0, items.findIndex(({ id }) => id === change.after) + 1)
    items.push(change.item)
  }
  return items
}

const textOf = (items) => items.map(({ blocks }) => blocks.map((block) => block.text ?? block.name).join('|'))

test('keeps what people and the agent said, and leaves out what belongs to the account', () => {
  const w = writer()
  const items = follow([
    { type: 'session-owner', accountUuid: 'x' },
    w.raw({ type: 'attachment', attachment: { type: 'session_context' } }),
    w.says('你好<system-reminder>内部内容</system-reminder>'),
    w.replies('m1', { type: 'thinking', thinking: '想一想', signature: 'sig' }),
    w.replies('m1', { type: 'text', text: '在的' }),
    w.raw({ type: 'user', isMeta: true, message: { role: 'user', content: '附加说明' } }),
    w.says('<command-name>/review</command-name><command-args>src</command-args>')
  ])
  assert.deepEqual(textOf(items), ['你好', '在的', '/review src'])
})

test('of a picture or a file, only a note that there was one is kept, wherever it was', () => {
  const w = writer()
  const data = 'aVZCT1J3MEtHZ29BQUFBTlNVaEVVZ0FBQUFFQUFBQUJDQVlBQUFBZkZjU0pBQUFBRFVsRVFWUjQybU5r'
  const picture = { type: 'image', source: { type: 'base64', media_type: 'image/png', data } }
  const file = { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
  const items = follow([
    w.says([picture, file, { type: 'text', text: '按钮歪了' }]),
    w.replies('m1', { type: 'tool_use', id: 'a', name: 'Read', input: { file_path: 'shot.png' } }),
    w.says([{ type: 'tool_result', tool_use_id: 'a', content: [{ type: 'text', text: '截图' }, picture, file] }])
  ])
  assert.deepEqual(items.map(({ blocks }) => blocks.map((block) => block.text ?? block.name ?? block.t)),
    [['image', 'image', '按钮歪了'], ['Read'], ['截图\n[图片没有随会话共享]\n[图片没有随会话共享]']])
  assert.equal(JSON.stringify(items).includes(data.slice(0, 20)), false, 'nothing of what was in it')
})

test('the tools that a search for tools found are named, and nothing is called a picture that is none', () => {
  const w = writer()
  const found = ['mcp__notes__search', 'mcp__notes__read'].map((tool_name) => ({ type: 'tool_reference', tool_name }))
  const items = follow([
    w.says('查一下笔记'),
    w.replies('m1', { type: 'tool_use', id: 'a', name: 'ToolSearch', input: { query: 'notes' } }),
    w.says([{ type: 'tool_result', tool_use_id: 'a', content: [...found, { type: 'search_result', source: 'https://example.com', title: '笔记', content: [] }] }])
  ])
  assert.equal(items.at(-1).blocks[0].text, '找到工具 mcp__notes__search\n找到工具 mcp__notes__read\n[这部分内容没有随会话共享]')
})

test('leaves out replies that Claude Code made up, and what an editor adds to a message', () => {
  const w = writer()
  const text = (words) => ({ type: 'text', text: words })
  const madeUp = { type: 'assistant', message: { id: 'm2', model: '<synthetic>', role: 'assistant', content: [text('No response requested.')] } }
  const items = follow([
    w.says([text('<ide_opened_file>The user opened the file /home/me/a.ts in the IDE.</ide_opened_file>'), text('看看这个')]),
    w.replies('m1', text('好的')),
    w.raw(madeUp),
    w.says('<ide_selection>The user selected the lines 1 to 2 from /home/me/a.ts:\nlet a\n</ide_selection>\n改这里'),
    w.says([text('<ide_selection>只有选中的字</ide_selection>')])
  ])
  assert.deepEqual(textOf(items), ['看看这个', '好的', '改这里'])
})

test('an answer keeps every word, also where it is about what Claude Code adds to messages', () => {
  const w = writer()
  const answers = [
    '斜杠命令在文件里写成 <command-name>/review</command-name><command-args>src</command-args> 这样。',
    '提醒写成 <system-reminder>内部内容</system-reminder>，编辑器里选中的写成 <ide_selection>几行字</ide_selection>。',
    '<local-command-stdout>ok</local-command-stdout> 是命令的输出。'
  ]
  const items = follow([w.says('这些标记是什么？'), ...answers.map((text, at) => w.replies(`m${at}`, { type: 'text', text }))])
  assert.deepEqual(textOf(items), ['这些标记是什么？', ...answers])
})

test('keeps what was said while the agent worked, and marks what no person wrote', () => {
  const w = writer()
  const queued = (prompt, commandMode, kind) => w.raw({ type: 'attachment', attachment: { type: 'queued_command', prompt, commandMode, origin: kind && { kind } } })
  const items = follow([
    w.says('开始'),
    queued([{ type: 'text', text: '顺便看下日志' }], 'prompt'),
    queued('任务做完了', 'task-notification', 'task-notification'),
    w.raw({ type: 'user', isMeta: true, origin: { kind: 'peer' }, message: { role: 'user', content: '另一个会话说的' } }),
    w.raw({ type: 'user', isMeta: true, sourceToolUseID: 't', message: { role: 'user', content: [{ type: 'text', text: '技能说明' }] } })
  ])
  assert.deepEqual(items.map(({ blocks, auto }) => [blocks[0].text, auto ?? false]),
    [['开始', false], ['顺便看下日志', false], ['任务做完了', true], ['另一个会话说的', true], ['技能说明', true]])
})

test('a rewind drops what came after, parallel tool results do not', () => {
  const w = writer()
  const first = w.says('第一问')
  const callA = w.replies('m1', { type: 'tool_use', id: 'a', name: 'Read', input: {} })
  const callB = w.replies('m1', { type: 'tool_use', id: 'b', name: 'Grep', input: {} })
  const resultA = w.says([{ type: 'tool_result', tool_use_id: 'a', content: 'A' }], callA.uuid)
  const resultB = w.says([{ type: 'tool_result', tool_use_id: 'b', content: 'B' }], callB.uuid)
  const interrupted = w.says('停一下', resultA.uuid)
  const steps = [first, callA, callB, resultA, resultB, interrupted]
  assert.equal(follow(steps).length, 6)
  assert.deepEqual(textOf(follow([...steps, w.says('换个问法', first.uuid)])), ['第一问', '换个问法'])
})

test('a compaction starts again from the summary', () => {
  const w = writer()
  const boundary = w.raw({ type: 'system', subtype: 'compact_boundary' }, null)
  const summary = '之前：用户运行了 <command-name>/review</command-name><command-args>src</command-args>，改了登录，还剩测试没跑。'
  const items = follow([w.says('很早的问题'), boundary, w.raw({ type: 'user', isCompactSummary: true, message: { role: 'user', content: summary } }), w.says('接着问')])
  assert.deepEqual(items.map(({ kind }) => kind), ['summary', 'user'])
  assert.equal(items[0].blocks[0].text, summary, 'the agent wrote it: every word is kept, also for whoever goes on from a copy')
})

test('a rebuilt session is one chain in which every tool call is answered', () => {
  const w = writer()
  const callA = w.replies('m1', { type: 'tool_use', id: 'a', name: 'Read', input: { file: 'x' } })
  const picture = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'eA==' } }
  const records = [w.says([picture, { type: 'text', text: '看一下' }]), callA, w.says([{ type: 'tool_result', tool_use_id: 'a', content: [{ type: 'text', text: 'A' }, picture] }]),
    w.replies('m1', { type: 'tool_use', id: 'b', name: 'Bash', input: {} }), w.replies('m2', { type: 'text', text: '不会走到这' })]
  const built = buildSession(follow(records), target)
  const messages = built.filter(({ type }) => type === 'user' || type === 'assistant')
  assert.deepEqual(messages.map(({ parentUuid }) => parentUuid), [null, ...messages.slice(0, -1).map(({ uuid }) => uuid)])
  assert.deepEqual(messages[0].message.content, [{ type: 'text', text: '[图片没有随会话共享]' }, { type: 'text', text: '看一下' }])
  assert.deepEqual(messages[1].message.content.map(({ id }) => id), ['a', 'b'], 'blocks of one message stay together')
  assert.deepEqual(messages[2].message.content.map(({ tool_use_id, content, is_error }) => [tool_use_id, content, is_error ?? false]),
    [['a', 'A\n[图片没有随会话共享]', false], ['b', '（交接时这一步还没有结果）', true]])
  assert.equal(messages.at(-1).message.content[0].text, '交接说明')
  assert.deepEqual(built.at(-1), { type: 'custom-title', customTitle: '标题', sessionId: 'new' })
  assert.ok(messages.every(({ sessionId, cwd }) => sessionId === 'new' && cwd === '/there'))
})

test('in a rebuilt session, a result that was cut says at its end how much more there was', () => {
  const items = [
    { id: '1', kind: 'assistant', at, mid: 'm1', model: 'm', blocks: [{ t: 'use', id: 'a', name: 'Bash', input: {} }, { t: 'use', id: 'b', name: 'Bash', input: {} }] },
    { id: '2', kind: 'user', at, blocks: [{ t: 'result', id: 'a', text: '开头', more: 50_000 }, { t: 'result', id: 'b', text: '全部' }] }
  ]
  const results = buildSession(items, target).find(({ type }) => type === 'user').message.content
  assert.deepEqual(results.map(({ content }) => content), ['开头\n…（太长，后面 50000 个字没有共享）', '全部'])
})

test('removes what teams paste, and leaves what only looks like it', async () => {
  const cleaner = await createCleaner({ projectRoot: '/nowhere', home: '/home/me', storeDir: '/home/me/.claude/projects/x' })
  const clean = (text) => cleaner.clean({ id: '1', blocks: [{ t: 'text', text }] }).item.blocks[0].text
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N'
  for (const [text, secret] of [
    ['数据库密码：Tr0ub4dor&3', 'Tr0ub4dor'], ['密码是 correct-horse', 'correct-horse'], ['DB_PASS=hunter2hunter', 'hunter2'], ['mysql -h db -u root -pS3cretPw db', 'S3cretPw'],
    ['Authorization: Basic dXNlcjpwYXNzd29yZA==', 'dXNlcjpw'], ['glpat-abcdefghij1234567890', 'abcdefghij'], [jwt, 'dozjgNry'],
    ['密码是：Abc12345', 'Abc12345'], ['账号密码：admin Abc12345', 'Abc12345'], ['curl -u admin:Abc12345 https://x', 'Abc12345'], ['tool --password Abc12345', 'Abc12345'],
    ['db_pass=Abc12345', 'Abc12345'], ['export MYSQL_ROOT_PASS="Abc12345"', 'Abc12345'], ['  DB_PASS: Abc12345', 'Abc12345'], ["'password' => 'Abc12345'", 'Abc12345'], ['curl -d "{\\"password\\":\\"Abc12345\\"}"', 'Abc12345'],
    // Said without a colon or “是”, as people write in a chat.
    ['测试账号 test01 密码 Abc12345xyz', 'Abc12345'], ['密码改成 Abc12345xyz 了', 'Abc12345'], ['新口令设置为 horse-battery', 'horse'], ['the password is Abc12345xyz.', 'Abc12345'], ['user admin password Abc12345xyz', 'Abc12345'],
    ["sshpass -p 'Abc12345xyz' ssh deploy@192.0.2.193", 'Abc12345'], ['docker login -u ci -p Abc12345xyz registry.example.com', 'Abc12345'],
    [`临时密钥 ${'ASIA'}IOSFODNN7EXAMPLE`, 'IOSFODNN7'], [`sk-or-v1-${'0123456789abcdef'.repeat(4)}`, '0123456789'], [['sk', 'live', '4eC39HqLyjWDarjtT1zdp7dc'].join('_'), '4eC39HqL']
  ]) assert.ok(!clean(text).includes(secret), `${text} -> ${clean(text)}`)
  const call = { id: '1', blocks: [{ t: 'use', id: 'c', name: 'login', input: { username: 'admin', password: 'Abc12345', headers: [{ api_key: 'k3y-value' }], key: 'Enter', next_page: 'token' } }] }
  assert.deepEqual(cleaner.clean(call).item.blocks[0].input, { username: 'admin', password: '[REDACTED:password]', headers: [{ api_key: '[REDACTED:password]' }], key: 'Enter', next_page: 'token' })
  // Names as request headers and other programs write them, and a password that is a number.
  const named = { 'x-api-key': 'k3y-value', 'X-Auth-Token': 'abcd1234', 'access-token': 'abcd1234', secret_key: 'short1', secretKey: 'short1', login: { password: 12345678, pin_secret: 0 } }
  const plain = { 'cache-key': 'items', 'sort-key': 'name', 'page-token': 'next', password: true, passwords: 2, timeout: 30 }
  const { item, removed } = cleaner.clean({ id: '1', blocks: [{ t: 'use', id: 'c', name: 'call', input: { ...plain, ...named } }] })
  const hidden = '[REDACTED:password]'
  assert.deepEqual(item.blocks[0].input, { ...plain, 'x-api-key': hidden, 'X-Auth-Token': hidden, 'access-token': hidden, secret_key: hidden, secretKey: hidden, login: { password: hidden, pin_secret: hidden } })
  assert.equal(removed, 7)
  const harmless = ['pass=True score=0.92', 'suites=12 pass=1234 fail=0', 'docker build --secret id=npmrc,src=.npmrc .', '密码是 string 类型', '--- PASS: TestLogin (0.00s)', 'Basic authentication is enabled', 'global-error-boundary-component', 'docker run --name mysql -p 3306:3306', 'mysql -p3306:3306', 'BYPASS=always']
  const talk = ['密码 重置流程 v2', '密码错误 401，请重试', '密码用 bcrypt 加密，口令 至少 12 位', '密码改成功了', '密码 /etc/app/conf2.d 里有', 'the password is required', 'password reset flow v2', 'password hash 5f4dcc3b5aa765d61d8327deb882cf99']
  const commands = ['docker run -p 8080:80 nginx', 'docker login registry.example.com && docker run -p 8080:80 nginx', 'sshpass -f pass.txt ssh deploy@192.0.2.193', 'sshpass -p "$DEPLOY_PASS" ssh a@b', 'ASIA 和 AKIA 开头的都是', 'task_live_20261222', 'sk-or-v1- 开头的']
  for (const text of [...harmless, ...talk, ...commands, '密码错误，请重试', '密码是 ${DB_PASSWORD}', 'DB_PASS=$OTHER', '连 192.0.2.193，找 ann@example.org', 'mysql -h db -p']) assert.equal(clean(text), text)
  const long = clean(`${'长'.repeat(199_990)}sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789`)
  assert.ok(!long.includes('sk-ant'), 'cut only after it is clean')
})

test('repositories have one name, however they were cloned and written', () => {
  for (const address of ['git@Git.example.com:team/web.git', 'https://me:pw@Git.example.com/team/web/', 'ssh://git@Git.example.com:2222/team/web.git']) {
    assert.equal(repositoryName(address), 'Git.example.com/team/web')
    assert.ok(isUnder(repositoryName(address), ['git.example.com/Team']))
  }
  assert.deepEqual([isUnder('git.example.com/teams/web', ['git.example.com/team']), isUnder('', ['git.example.com'])], [false, false])
})

test('knows Claude Code’s input box from anything else on screen', () => {
  const rule = '─'.repeat(30)
  for (const [screen, input] of [
    [['● 好了', rule, '❯ ', rule, '  ? for shortcuts'], ''], [[rule, '❯ 写到一半', '  第二行', rule], '写到一半\n  第二行'],
    [[rule, '! ', rule], null], [['➜  web git:(main)'], null], [[rule, 'Do you want to proceed?', '❯ 1. Yes'], null], [[], null]
  ]) assert.equal(inputOnScreen({ tail: screen }), input)
  assert.equal(inputOnScreen({ tail: [rule, '❯', rule], draft: '写到一半' }), '写到一半')
})

test('knows whether a message is all that stands in the box, however its lines are broken, and whether it stands behind a prompt', () => {
  const words = '【博】先别跑，把 T-1042 那一单的回调日志贴出来看看，再决定要不要重启服务'
  for (const box of [words, words.replace('回调', '回\n  调'), words.slice(-30)]) assert.ok(standsInBox(words, box), box)
  for (const box of [null, '', '把 users 表', `${words}把 users 表`, `把 users 表${words}`, words.slice(0, -4), words.slice(-9), '看一下 [Pasted text #1]', '[Pasted text #1]']) assert.ok(!standsInBox(words, box), String(box))
  // What stands for a long paste says nothing of its words: whoever saw it come knows it by its number.
  for (const [box, sign] of [['[Pasted text #1]', '[Pasted text #1]'], [' [Pasted text #12]\n', '[Pasted text #12]'], ['[Pasted text #12 +3 lines]', null], ['看一下 [Pasted text #1]', null], ['', null], [null, null]]) assert.equal(pasteSignIn(box), sign, String(box))
  // What is left of them once their last rows were taken out, and what its owner typed behind that.
  for (const [box, isPart, begins] of [['【博】先别跑，把 T-1042\n  那一单', true, true], [words.slice(8, 40), true, false], ['【博】先别跑，把 users 表', false, true], ['把 users 表', false, false], ['', false, false], [null, false, false]]) assert.deepEqual([isPartOf(words, box), beginsWith(words, box)], [isPart, begins], String(box))
  for (const line of [`PS C:\\web> ${words}`, `me@box:~/web$ ${words}`, words.slice(-30)]) assert.ok(standsBehind(words, line), line)
  for (const line of ['', '  ? for shortcuts', 'me@box:~/web$ git st', `${words}; ls`]) assert.ok(!standsBehind(words, line), line)
})

test('removes what .env holds, also what is written there later, but not an ordinary word', async () => {
  const projectRoot = mkdtempSync(path.join(tmpdir(), 'clean-'))
  const env = (text) => writeFileSync(path.join(projectRoot, '.env'), text)
  env('POSTGRES_PASSWORD=postgres\n')
  const cleaner = await createCleaner({ projectRoot, home: '/home/me', storeDir: '/home/me/.claude/projects/x' })
  const clean = (text) => cleaner.clean({ id: '1', blocks: [{ t: 'text', text }] }).item.blocks[0].text
  assert.equal(clean('db/postgres/schema.sql'), 'db/postgres/schema.sql')
  env('POSTGRES_PASSWORD=correct-horse-battery\n')
  await cleaner.refresh()
  assert.ok(!clean('连上了 correct-horse-battery 这个值').includes('horse'))
  rmSync(projectRoot, { recursive: true })
})
