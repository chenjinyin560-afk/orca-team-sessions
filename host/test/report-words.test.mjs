/** What a report may say of what went wrong. One row for each way that somebody's own things stand in an error: add yours to the table. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeOk, idForReport, REPORT, stackForReport, wordsForReport } from '../report-words.mjs'

const SESSION = '0d1f3c52-6f0e-4b7a-9c1d-2f8e5a7b9c10'
const HASH = idForReport(SESSION)
const known = { names: ['小王', 'xiaowang', 'DESKTOP-9K2', '支付重构', 'payroll', 'feat/new login', 'main', 'li'], server: 'http://10.1.2.3:7420' }

/** What was said, and what of it is reported. */
const TABLE = [
  // Paths: nobody can tell where one ends, so the rest of its line goes. The reason in it stays.
  ['打不开 C:\\Users\\xiaowang\\我的 方案：终版（新）.md 不存在', '打不开 〈路径〉'],
  ['ENOENT: no such file or directory, open C:/Users/xiao wang/a b.ts', 'ENOENT: no such file or directory, open 〈路径〉'],
  ['读 /home/xiaowang/项目/a.ts：ENOENT', '读 〈路径〉（ENOENT）'],
  ['打不开/home/小王/x 了', '打不开〈路径〉'],
  ['在 \\\\server\\share\\财务 里', '在 〈路径〉'],
  ['\\\\wsl.localhost\\Ubuntu\\home\\xiaowang EPERM', '〈路径〉（EPERM）'],
  ['\\\\?\\C:\\很长\\的 路径', '〈路径〉'],
  ['{\\"cwd\\":\\"C:\\\\\\\\Users\\\\\\\\xiaowang\\"}', '{\\〈…〉:\\〈…〉}'],
  ['cwd C:\\\\Users\\\\xiaowang\\\\pay', 'cwd 〈路径〉'],
  ['~/notes/a.md 和 ~\\notes', '〈路径〉'],
  ['~xiaowang/a 不在', '〈路径〉'],
  ['file:///home/xiaowang/a%20b.mjs ERR_MODULE_NOT_FOUND', '〈路径〉（ERR_MODULE_NOT_FOUND）'],
  ['$HOME/.claude 和 %USERPROFILE%\\.codex', '〈路径〉'],
  ['写 %USERPROFILE%\\.codex 失败', '写 〈路径〉'],
  ['会话在 -home-xiaowang-payroll 里', '会话在 〈路径〉'],
  ['会话在 C--Users-xiaowang 里', '会话在 〈路径〉'],
  ['第一行 /mnt/c/x y\n第二行', '第一行 〈路径〉\n第二行'],
  ['spawn /weird/place/tool EACCES', 'spawn 〈路径〉（EACCES）'],
  // Branches, projects, files that people write.
  ['分支 feat/pay-v2 没有了', '分支 〈名字〉 没有了'],
  ['src/pay/index.ts 变了', '〈名字〉 变了'],
  ['src\\pay\\index.ts 变了', '〈名字〉 变了'],
  ['读不了 报价单.xlsx 和 plan.md', '读不了 〈名字〉 和 〈名字〉'],
  ['1/3、是/否、application/json、HTTP/1.1、/clear、README.md、main.mjs、own.items、1.4.320、0.2.0-beta.7', '1/3、是/否、application/json、HTTP/1.1、/clear、README.md、main.mjs、own.items、1.4.320、0.2.0-beta.7'],
  // Quotes, also those that nothing closes.
  ['没有找到「修登录」，也没有“改 “价格” 的”。', '没有找到〈…〉，也没有〈…〉。'],
  ['标题是「改价格 不许说', '标题是〈…〉'],
  ['【小王】《报价》『密』', '〈…〉〈…〉〈…〉'],
  [`Unexpected token 'a', "客户名单 a" is not valid JSON`, 'Unexpected token 〈…〉, 〈…〉 is not valid JSON'],
  [`can't read, don't know why: it's 'secret plan' and it isn't here`, `can't read, don't know why: it's 〈…〉 and it isn't here`],
  [`Cannot read properties of undefined (reading 'map')`, `Cannot read properties of undefined (reading 'map')`],
  [`Cannot read properties of undefined (reading '小李的项目')`, 'Cannot read properties of undefined (reading 〈…〉)'],
  [`Cannot set properties of null (setting 'payroll')`, 'Cannot set properties of null (setting 〈…〉)'],
  ['said "one\ntwo\nthree" and went on', 'said 〈…〉 and went on'],
  ['said "one and\n"two" is fine', 'said 〈…〉\n〈…〉 is fine'],
  ['"he said \\"hi\\" there" ok', '〈…〉 ok'],
  ['命令 `git push 客户` 失败', '命令 〈…〉 失败'],
  [`'''很多引号''' 好`, '〈…〉 好'],
  ['自己写的〈秘密〉和〈路径〉', '自己写的〈…〉和〈路径〉'],
  // Addresses.
  ['https://git.example.com/pay/web?token=abc#x 连不上', '〈地址〉 连不上'],
  ['https://xiaowang:pw@github.com/pay/web.git 连不上', 'github.com/… 连不上'],
  ['getaddrinfo ENOTFOUND pay.example.com', 'getaddrinfo ENOTFOUND 〈地址〉'],
  ['getaddrinfo ENOTFOUND some-company.feishu.cn', 'getaddrinfo ENOTFOUND 〈地址〉'],
  ['connect ECONNREFUSED 10.1.9.8:7420', 'connect ECONNREFUSED 〈地址〉'],
  ['connect ECONNREFUSED 127.0.0.1:7420', 'connect ECONNREFUSED 127.0.0.1:7420'],
  ['connect ECONNREFUSED 10.1.2.3:7420', 'connect ECONNREFUSED 〈团队服务器〉'],
  [`GET http://10.1.2.3:7420/api/sessions/${SESSION}/items?search=客户 500`, `GET 〈团队服务器〉/api/sessions/${HASH}/items?… 500`],
  ['GET /api/log?search=客户: Error: x', 'GET /api/log?…: Error: x'],
  ['GET http://localhost:7420/api/me 500', 'GET localhost:7420/api/me 500'],
  [`PUT /api/sessions/${SESSION}/items: 500`, `PUT /api/sessions/${HASH}/items: 500`],
  ['GET /api/skills/%E6%8A%A5%E4%BB%B7/files', 'GET /api/skills/〈名字〉/files'],
  ['wss://open.feishu.cn/x?key=1 和 registry.npmjs.org 断了', 'open.feishu.cn/… 和 registry.npmjs.org 断了'],
  ['写信给 xiaowang.li+pay@mail.example.com 没成', '写信给 〈邮箱〉 没成'],
  ['git@git.example.com:pay/web.git 拒绝', '〈邮箱〉:〈名字〉 拒绝'],
  ['connect fe80::1ff:fe23:4567:890a at 13:57:00', 'connect 〈地址〉 at 13:57:00'],
  // Ids and numbers.
  [`会话 ${SESSION} 没了`, `会话 ${HASH} 没了`],
  [`会话 ${SESSION.toUpperCase()} 没了`, `会话 ${HASH} 没了`],
  ['会话 ses_4f2a9c81bd77 没了', `会话 ${idForReport('ses_4f2a9c81bd77')} 没了`],
  ['电话 13812345678，138-1234-5678，+86 138 1234 5678', '电话 〈号〉，〈号〉，〈号〉'],
  ['单号 6930215577 退回', '单号 〈号〉 退回'],
  ['用了 5200 毫秒，退出码 137，0x80070005', '用了 5200 毫秒，退出码 137，0x80070005'],
  ['key a8Fk29dLq0ZxV7bN31 不对', 'key 〈…〉 不对'],
  // Passwords, as `clean.mjs` knows them.
  ['密码：hunter2secret 不对', '密码：[REDACTED:password] 不对'],
  ['Authorization: Bearer abcdefghijklmnopqrstuvwxyz', 'Authorization: Bearer [REDACTED:bearer]'],
  // Names that this computer knows, however they stand there.
  ['fatal: payroll is not a repository of xiaowang', 'fatal: 〈名字〉 is not a repository of 〈名字〉'],
  ['支付重构小王的电脑 desktop-9k2 离线', '〈名字〉的电脑 〈名字〉 离线'],
  ['switched to feat/new login from main', 'switched to 〈名字〉 from main'],
  ['payrolls and list are words', 'payrolls and list are words'],
  ['xiaowang@example.com', '〈邮箱〉'],
  ['', ''], ['   ', ''], [undefined, ''], [42, '42']
]

test('of an error, what went wrong is reported, and nothing of what somebody works on', () => {
  const wrong = TABLE.map(([said, reported]) => ({ said, is: wordsForReport(said, known), reported })).filter(({ is, reported }) => is !== reported)
  assert.deepEqual(wrong, [])
})

test('what was cleaned before stays as it is: the server does it once more, and knows none of the names', () => {
  const changed = TABLE.map(([, reported]) => ({ reported, is: wordsForReport(reported) })).filter(({ is, reported }) => is !== reported)
  assert.deepEqual(changed, [])
})

test('a name can have any sign in it', () => {
  const names = ['acme-shop', 'feat/quote-3', 'a.b (新)', 'x^$|[]{}+*?\\y', '-', '']
  assert.equal(wordsForReport('acme-shop: feat/quote-3 in a.b (新) or x^$|[]{}+*?\\y, not axb (新)', { names }), '〈名字〉: 〈名字〉 in 〈名字〉 or 〈名字〉, not axb (新)')
})

test('of a stack stay the functions, where they are in the plugin, and nothing of the computer', () => {
  const stack = [
    "TypeError: Cannot read properties of undefined (reading '客户')",
    '    at draw (/home/xiaowang/.orca/plugins/team-sessions/src/view/skills/page.tsx:12:34)',
    '    at async Reports.note [as bring] (C:\\Users\\xiao wang\\orca plugins\\host\\report.mjs:5:1)',
    '    at new Page (http://127.0.0.1:4000/assets/index-a1b2.js?v=客户:1:20481)',
    '    at Object.<anonymous> (/opt/Orca/resources/app.asar/out/main/index.js:3:4)',
    '    at async Promise.all (index 0)',
    '    at process.processTicksAndRejections (node:internal/process/task_queues:105:5)',
    '    at file:///srv/客户/server/app.mjs:7:8',
    '    at Object.客户名单 (/srv/客户/没有后缀:1:2)',
    '    at eval (eval at go (/srv/客户/a.js:1:1), <anonymous>:1:1)',
    '  code: 客户'
  ].join('\n')
  const kept = [
    'at draw (src/view/skills/page.tsx:12:34)', 'at async Reports.note [as bring] (host/report.mjs:5:1)', 'at new Page (index-a1b2.js:1:20481)', 'at Object.<anonymous> (index.js:3:4)',
    'at async Promise.all (index 0)', 'at process.processTicksAndRejections (node:internal/process/task_queues:105:5)', 'at server/app.mjs:7:8', 'at 〈…〉 (〈…〉:1:2)', 'at eval (〈…〉:1:1)'
  ].join('\n')
  assert.equal(stackForReport(stack), kept)
  assert.equal(stackForReport(kept), kept, 'also where it was done before')
  const long = stackForReport(Array(1_000).fill('    at draw (/a/src/view/page.ts:1:1)').join('\n'))
  assert.ok(long.length <= REPORT.stack && long.endsWith('(src/view/page.ts:1:1)'), 'a long one ends after a whole line')
  assert.deepEqual([stackForReport(undefined), stackForReport({}), stackForReport('一句话')], ['', '', ''])
})

test('a long text is cut, not in the middle of what stands for something; nothing of a key is left at its end', () => {
  assert.equal(wordsForReport('长'.repeat(2_000)).length, REPORT.text)
  assert.equal(wordsForReport(`${'长'.repeat(REPORT.text - 2)}「修登录」`), '长'.repeat(REPORT.text - 2))
  assert.equal(wordsForReport('一二三', { most: 2 }), '一二')
  const key = `sk-ant-${'x'.repeat(100)}`
  for (const inside of [1, 5, 20, 90]) assert.doesNotMatch(wordsForReport(`${'长'.repeat(8_000 - inside)}${key}`, { most: 10_000 }), /sk|x/)
})

test('whatever stands in 8000 letters, it takes moments', () => {
  const fill = (text) => text.repeat(Math.ceil(8_000 / text.length)).slice(0, 8_000)
  const nasty = ['\\', '"', "'", '`', ' ', '“', '”', '「', '/', 'a/', '/a', 'a.', '.', ':', '1', 'a', 'a1', '-', '@', 'a@', '~', '?', '[', '〈', '\n', '\\"', '" ', "'a\n", '“\n', '"\n', '$', '%a', '://', 'a://', '\\\\a', '1.', '::', '+1 ', '中', 'password ', '密码 ']
  const names = Array.from({ length: 500 }, (_, at) => `项目 ${at} 的名字`)
  wordsForReport(fill('warm up '), { names })
  const slow = nasty.map((text) => {
    const begun = performance.now()
    wordsForReport(fill(text), { names })
    stackForReport(fill(`at ${text}`))
    return [text, Math.round(performance.now() - begun)]
  }).filter(([, ms]) => ms > 50)
  assert.deepEqual(slow, [])
})

test('a kind of failure has a name of two short words', () => {
  assert.deepEqual(['panel.draw', 'log.line', 'feishu.tool-old', 'a1.b2'].filter((code) => !codeOk(code)), [])
  assert.deepEqual(['', 'panel', 'panel.', 'Panel.draw', 'panel.draw.now', 'panel.画', 'panel draw', `panel.${'x'.repeat(31)}`, null, 7, ['panel.draw']].filter(codeOk), [])
})
