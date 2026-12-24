/**
 * What a cleaner takes for a secret: by the borrowed rules, which know keys by their shape, and because it is in the
 * `.env` of a project the session has been in.
 */
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'
import { createCleaner, localize } from '../clean.mjs'

let home

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'team-clean-'))
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

/** A folder under the home folder; with `password`, that is in its `.env`. */
function folder(name, password) {
  const at = path.join(home, name)
  mkdirSync(at, { recursive: true })
  if (password) writeFileSync(path.join(at, '.env'), `DB_PASSWORD=${password}\n`)
  return at
}
const cleanerFor = (projectRoot, folders) => createCleaner({ projectRoot, folders, home, storeDir: path.join(home, 'store') })
const shown = (cleaner, text) => cleaner.clean({ id: 'a', kind: 'user', blocks: [{ t: 'text', text }] }).item.blocks[0].text
const HIDDEN = '[REDACTED:env:DB_PASSWORD]'

/** What a private key file holds between its first line and its last one. */
const KEY_LINES = ['b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAABlwAAAAdzc2gtcn', 'NhAAAAAwEAAQAAAYEAu5k2Jq0x7Vn3c9XfQk2m8H4pL6sT1yZ0aBcDeFgHiJkLmNoPqRsT', 'uVwXyZ0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ=='].join('\n')

test('removes each kind of key that the borrowed rules know by its shape, and leaves what only begins like one', async () => {
  const cleaner = await cleanerFor(folder('web'))
  const letters = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJ'
  /** Each rule: something it removes, what is left of that, and something like it that stays. */
  const rules = {
    'aws-key': ['id 是 AKIAIOSFODNN7EXAMPLE 的', 'id 是 [REDACTED:aws-key] 的', 'AKIA 开头，后面 16 位，例如 AKIA1234'],
    'aws-secret': ['aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', 'aws_secret_access_key = [REDACTED:aws-secret]', 'aws_secret_access_key = <在控制台里生成>'],
    'github-token': [`用 ghp_${letters.slice(0, 36)} 推送`, '用 [REDACTED:github-token] 推送', 'ghp_ 开头的是 GitHub 令牌'],
    'github-pat': [`github_pat_11ABCDEFG0${letters.slice(0, 30)}`, '[REDACTED:github-pat]', 'github_pat_ 开头的权限更细'],
    'openai-key': [`OPENAI=sk-proj-${letters.slice(0, 24)} 和 sk-${letters.slice(0, 32)}`, 'OPENAI=[REDACTED:openai-key] 和 [REDACTED:openai-key]', '任务 sk-12 和 sk-proj-demo 都不是'],
    'google-api-key': [`地图用 AIza${letters.slice(0, 35)} 调`, '地图用 [REDACTED:google-api-key] 调', `AIza${letters.slice(0, 20)}`],
    'slack-token': ['xoxb-123456789012-abcdefghijkl', '[REDACTED:slack-token]', 'xoxb- 开头的是机器人的'],
    'slack-webhook': [`发到 https://hooks.slack.com/services/${['T00000000', 'B00000000', 'abcdefghijklmnopqrstuvwx'].join('/')}`, '发到 https://hooks.slack.com/services/[REDACTED:slack-webhook]', '看 https://hooks.slack.com/docs 怎么配'],
    bearer: [`Authorization: Bearer ${letters.slice(0, 30)}`, 'Authorization: Bearer [REDACTED:bearer]', 'Bearer 后面跟着令牌'],
    password: ['password: hunter2\nDB_PASSWD=open-sesame', 'password: [REDACTED:password]\nDB_PASSWD=[REDACTED:password]', 'def login(user, password: str):\n  password = os.environ.get("DB_PASSWORD")'],
    'secret-assignment': ['client_secret: "abcd1234efgh5678ijkl"', 'client_secret: "[REDACTED:secret]"', 'token = parseAuthorizationHeader(request)'],
    'url-with-creds': ['git clone https://deploy:s3cretpw@git.example.com/team/web.git', 'git clone https://[REDACTED:credentials]@git.example.com/team/web.git', 'https://git.example.com:8443/team/web?mail=ann@example.org'],
    'url-password': ['postgres://app:s3cretpw@db.example.com:5432/shop', 'postgres://app:[REDACTED:credentials]@db.example.com:5432/shop', 'redis://cache.example.com:6379/0'],
    'private-key': [`开头\n-----BEGIN OPENSSH PRIVATE KEY-----\n${KEY_LINES}\n-----END OPENSSH PRIVATE KEY-----\n结尾`, '开头\n[REDACTED:private-key]\n结尾', `-----BEGIN PUBLIC KEY-----\n${KEY_LINES}\n-----END PUBLIC KEY-----`]
  }
  for (const [rule, [secret, cleaned, harmless]] of Object.entries(rules)) {
    assert.equal(shown(cleaner, secret), cleaned, rule)
    assert.equal(shown(cleaner, harmless), harmless, `not for ${rule}`)
  }
})

test('removes a secret that goes over several lines: a private key, also one without its end, and the password in a command that goes on in the next line', async () => {
  const cleaner = await cleanerFor(folder('web'))
  const [first, second] = KEY_LINES.split('\n')
  const cases = {
    'a whole key': [`开头\n-----BEGIN RSA PRIVATE KEY-----\n${KEY_LINES}\n-----END RSA PRIVATE KEY-----\n结尾`, '开头\n[REDACTED:private-key]\n结尾'],
    'a key of which only the beginning was read': [`-----BEGIN OPENSSH PRIVATE KEY-----\n${first}\n${second}`, '[REDACTED:private-key]'],
    'the same with the number of each line, as a tool shows a file': [`     1\t-----BEGIN OPENSSH PRIVATE KEY-----\n     2\t${first}\n     3\t${second}\n\n这是前三行`, '     1\t[REDACTED:private-key]\n\n这是前三行'],
    'a key with a password on it': [`-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,0123456789ABCDEF\n\n${KEY_LINES}\n-----END RSA PRIVATE KEY-----`, '[REDACTED:private-key]'],
    'a PGP key': [`-----BEGIN PGP PRIVATE KEY BLOCK-----\nVersion: GnuPG v2\n\n${KEY_LINES}\n=AbCd\n-----END PGP PRIVATE KEY BLOCK-----\n结尾`, '[REDACTED:private-key]\n结尾'],
    'curl -u': ['curl https://api.example.com/items \\\n  -u admin:Abc12345 \\\n  -H "Accept: application/json"', 'curl https://api.example.com/items \\\n  -u admin:[REDACTED:password] \\\n  -H "Accept: application/json"'],
    'mysql -p': ['mysqldump -h db.example.com \\\n  -u root \\\n  -pS3cretPw9 shop > shop.sql', 'mysqldump -h db.example.com \\\n  -u root \\\n  -p[REDACTED:password] shop > shop.sql'],
    '--password': ['deploy --host db.example.com \\\n  --password Abc12345 \\\n  --verbose', 'deploy --host db.example.com \\\n  --password [REDACTED:password] \\\n  --verbose']
  }
  for (const [what, [text, cleaned]] of Object.entries(cases)) assert.equal(shown(cleaner, text), cleaned, what)
  const harmless = [
    '第一行是 -----BEGIN RSA PRIVATE KEY----- 的文件就是私钥', `-----BEGIN RSA PRIVATE KEY-----\n（下面省略）\n${first}`, `-----BEGIN PUBLIC KEY-----\n${first}`,
    'curl https://api.example.com/items\nid -u admin:staff', 'mysql -h db.example.com shop\nrg -pattern src'
  ]
  for (const text of harmless) assert.equal(shown(cleaner, text), text)
})

test('a result of 20 MB is cleaned of dozens of passwords in seconds, and one with hundreds of thousands of passwords in it is cleaned, too', async () => {
  const values = Array.from({ length: 40 }, (_, at) => `value-${at}-pass-${at * 7919}`)
  const web = folder('web')
  writeFileSync(path.join(web, '.env'), values.map((value, at) => `PASSWORD_${at}=${value}`).join('\n'))
  const cleaner = await cleanerFor(web)
  const lines = []
  for (let [at, size] = [0, 0]; size < 20 * 1024 * 1024; size += lines[at++].length + 1) {
    lines.push(at % 5_000 === 0 ? `用 ${values[at / 5_000 % 40]} 连上了` : `2026-12-22T08:00:${String(at % 60).padStart(2, '0')}Z INFO 请求 ${at} GET /api/items?page=${at} 200 12ms ann@example.org ${web}/src/a.ts`)
  }
  const started = Date.now()
  const text = cleaner.cleanText(lines.join('\n'))
  // On an idle computer it takes a second or two. Rules that go through the text once for every place in it would need hours.
  assert.ok(Date.now() - started < 30_000, `took ${Date.now() - started} ms`)
  assert.deepEqual([values.filter((value) => text.includes(value)), text.includes(web)], [[], false])
  assert.equal(text.split('[REDACTED:env:PASSWORD_').length - 1, Math.ceil(lines.length / 5_000))

  const many = Array.from({ length: 300_000 }, (_, at) => `user${at} password: pw${at}`)
  const { item, removed } = cleaner.clean({ id: 'a', kind: 'user', blocks: [{ t: 'result', id: 't', text: many.join('\n') }] })
  assert.deepEqual([removed, item.blocks[0].text.split('\n')[1]], [300_000, 'user1 password: [REDACTED:password]'])
})

test('hides the passwords of every project, and calls only the first one the project', async () => {
  const [web, pay] = [folder('web', 'web-pass-1'), folder('pay', 'pay-pass-2')]
  const cleaner = await cleanerFor(web, [pay])
  assert.equal(shown(cleaner, `web-pass-1 pay-pass-2 ${web}/a ${pay}/b`), `${HIDDEN} ${HIDDEN} {{PROJECT_ROOT}}/a {{HOME}}/pay/b`)
  assert.equal(cleaner.cleanTitle('用 pay-pass-2 连'), `用 ${HIDDEN} 连`)
})

test('a folder is a placeholder also right before Chinese punctuation, and the folder of another computer again in a copy', async () => {
  const web = folder('web')
  const cleaner = await cleanerFor(web)
  const said = (project, own) => `项目在 ${project}，家目录是 ${own}。（见 ${project}/a.ts）还有「${own}」、${project}：都算；${own}！${project}？`
  const cleaned = shown(cleaner, said(web, home))
  assert.equal(cleaned, said('{{PROJECT_ROOT}}', '{{HOME}}'))
  const [copy] = localize([{ id: 'a', blocks: [{ t: 'text', text: cleaned }] }], { projectRoot: '/there/web', home: '/there', storeDir: '/there/store' })
  assert.equal(copy.blocks[0].text, said('/there/web', '/there'))
  assert.equal(shown(cleaner, `${web}店/a 和 ${web}2`), '{{HOME}}/web店/a 和 {{HOME}}/web2', 'a longer name is another folder')
})

test('knows a project from the moment it is told about it, and says whether that is news', async () => {
  const [web, pay] = [folder('web', 'web-pass-1'), folder('pay', 'pay-pass-2')]
  const cleaner = await cleanerFor(web)
  assert.equal(shown(cleaner, 'pay-pass-2'), 'pay-pass-2')
  assert.equal(await cleaner.refresh([pay, web]), true)
  assert.equal(shown(cleaner, 'pay-pass-2'), HIDDEN)
  assert.equal(await cleaner.refresh([pay]), false)
  writeFileSync(path.join(pay, '.env'), 'DB_PASSWORD=pay-pass-3\n')
  assert.equal(await cleaner.refresh(), true)
  assert.equal(shown(cleaner, 'pay-pass-2 pay-pass-3'), `${HIDDEN} ${HIDDEN}`, 'the old one is still said in the conversation')
})

test('in a part of a repository, the passwords of all of it count; in any other folder, only what is right there', async () => {
  const [web, pay] = [folder('web'), folder('pay', 'pay-pass-2')]
  mkdirSync(path.join(pay, '.git'))
  folder('pay/api', 'api-pass-3')
  folder('scratch/one', 'one-pass-4')
  const deep = folder('pay/a/b/c/d/e', 'deep-pass-5')
  const cleaner = await cleanerFor(web, [folder('pay/server/src'), folder('scratch', 'scratch-pass-6'), deep])
  const words = 'pay-pass-2 api-pass-3 one-pass-4 deep-pass-5 scratch-pass-6'
  assert.equal(shown(cleaner, words), `${HIDDEN} ${HIDDEN} one-pass-4 ${HIDDEN} ${HIDDEN}`)
})

test('reads every kind of .env file of a repository down to three folders below it, and takes no value for a password that is short or a plain word', async () => {
  const web = folder('web')
  mkdirSync(path.join(web, '.git'))
  const file = (name, text) => {
    mkdirSync(path.dirname(path.join(web, name)), { recursive: true })
    writeFileSync(path.join(web, name), text)
  }
  file('.env', [
    'A_PASSWORD="double pass 1"', "B_PASSWORD='single pass 2'", 'C_PASSWORD=spaced pass-3 # 说明', 'export D_TOKEN=exported-4', 'E_PASSWORD=123456789012',
    'SHORT_PASSWORD=ab12cd', 'WORD_PASSWORD=correcthorsebattery', 'DIGITS_PASSWORD=12345678901', 'APP_NAME=shop-backend-2'
  ].join('\n'))
  file('.env.local', 'DB_PASSWORD=local-pass-5\n')
  file('.envrc', 'export DB_PASSWORD=envrc-pass-6\n')
  file('conf/prod.env', 'DB_PASSWORD=named-pass-7\n')
  file('a/b/c/.env', 'DB_PASSWORD=three-down-8\n')
  file('a/b/c/d/.env', 'DB_PASSWORD=four-down-9\n')
  for (const skipped of ['node_modules/x', 'build', 'dist']) file(`${skipped}/.env`, `DB_PASSWORD=${skipped.slice(0, 4)}-pass-10\n`)
  file('.env.example', 'DB_PASSWORD=example-pass-11\n')
  const cleaner = await cleanerFor(web)
  const hidden = ['double pass 1', 'single pass 2', 'spaced pass-3', 'exported-4', '123456789012', 'local-pass-5', 'envrc-pass-6', 'named-pass-7', 'three-down-8']
  const left = ['ab12cd', 'correcthorsebattery', '12345678901', 'shop-backend-2', 'four-down-9', 'node-pass-10', 'buil-pass-10', 'dist-pass-10', 'example-pass-11']
  assert.deepEqual(hidden.filter((value) => shown(cleaner, `用 ${value} 连`).includes(value)), [])
  assert.deepEqual(left.filter((value) => shown(cleaner, `用 ${value} 连`) !== `用 ${value} 连`), [])
  assert.equal(shown(cleaner, 'SHORT_PASSWORD=ab12cd 密码是 correcthorsebattery'), 'SHORT_PASSWORD=[REDACTED:password] 密码是 [REDACTED:password]', 'said as what they are, the rules know them')
})

test('says when a project was gone before its passwords could be read, and remembers those it did read', async () => {
  const [web, pay] = [folder('web', 'web-pass-1'), folder('pay', 'pay-pass-2')]
  mkdirSync(path.join(pay, '.git'))
  const cleaner = await cleanerFor(web, [path.join(pay, 'removed')])
  assert.equal(cleaner.isEnvMissing, false, 'a folder is gone, not the project')
  rmSync(web, { recursive: true })
  await cleaner.refresh()
  assert.deepEqual([shown(cleaner, 'web-pass-1'), cleaner.isEnvMissing], [HIDDEN, false])
  await cleaner.refresh([path.join(home, 'gone')])
  assert.equal(cleaner.isEnvMissing, true)
  assert.equal((await cleanerFor(web)).isEnvMissing, true, 'one that starts now cannot know')
})

test('says so, too, while a .env is there that this program may not read: in a repository, below it, or in another folder', { skip: process.getuid?.() === 0 }, async () => {
  const web = folder('web', 'web-pass-1')
  mkdirSync(path.join(web, '.git'))
  const scratch = folder('scratch', 'scratch-pass-3')
  const closed = [path.join(web, '.env'), path.join(folder('web/api', 'api-pass-2'), '.env'), path.join(scratch, '.env')]
  for (const file of closed) {
    chmodSync(file, 0)
    const cleaner = await cleanerFor(web, [scratch])
    assert.equal(cleaner.isEnvMissing, true, file)
    chmodSync(file, 0o600)
    assert.equal(await cleaner.refresh(), true, 'what is in it is news')
    assert.deepEqual([shown(cleaner, 'web-pass-1 api-pass-2 scratch-pass-3'), cleaner.isEnvMissing], [`${HIDDEN} ${HIDDEN} ${HIDDEN}`, false])
  }
  mkdirSync(path.join(scratch, 'python.env'))
  symlinkSync(path.join(home, 'nowhere'), path.join(scratch, '.env.local'))
  assert.equal((await cleanerFor(web, [scratch])).isEnvMissing, false, 'a folder of that name, or a link to nothing, is no file that could not be read')
})

test('a home folder that is kept in Git is not taken for a project', async () => {
  mkdirSync(path.join(home, '.git'))
  folder('elsewhere', 'other-pass-7')
  const cleaner = await cleanerFor(folder('web'), [home])
  assert.equal(shown(cleaner, 'other-pass-7'), 'other-pass-7')
  assert.equal((await cleanerFor(path.join(home, 'gone'))).isEnvMissing, true)
})

test('recognises again what was left out before, from what is there without it', async () => {
  const web = folder('web')
  /** What is hidden of `words` once a cleaner that knows nothing has seen `text` beside what it was `before`. */
  const recalled = async (text, before, words = text) => {
    const cleaner = await cleanerFor(web)
    const isNews = cleaner.recall({ id: 'a', blocks: [{ t: 'use', input: { list: [text] } }] }, { id: 'a', blocks: [{ t: 'use', input: { list: [before] } }] })
    return [isNews, shown(cleaner, words)]
  }
  const one = 'hunter2-old'
  assert.deepEqual(await recalled(`用 ${one} 连，在 ${web}/a`, `用 ${HIDDEN} 连，在 {{PROJECT_ROOT}}/a`, `又是 ${one}。`), [true, `又是 ${HIDDEN}。`])
  assert.deepEqual(await recalled(one, HIDDEN), [true, HIDDEN], 'nothing else was said')
  assert.deepEqual(await recalled(`${one} a other-old-9`, `${HIDDEN} a [REDACTED:env:TOKEN]`), [true, `${HIDDEN} a [REDACTED:env:TOKEN]`])
  assert.deepEqual(await recalled(`密码是：glpat-x ${one}!`, `密码是：[REDACTED:password] ${HIDDEN}!`, one), [true, HIDDEN], 'other markers are only passed by')
  assert.deepEqual(await recalled(`http://me:secret@x.com 和 ${one} 完`, `https://[REDACTED:credentials]@x.com 和 ${HIDDEN} 完`, one), [true, HIDDEN], 'this one changes what is beside it')
  assert.deepEqual(await recalled(`${one} 开头，后面很长很长`, `${HIDDEN} 开头，后面`, one), [true, HIDDEN], 'shortened later')
  assert.deepEqual(await recalled(`${one} 开头，后面很长`, `${HIDDEN} 开头\n…（太长，后面 5 个字没有共享）`, one), [true, HIDDEN])
  assert.deepEqual(await recalled(`看到 ${HIDDEN} 了`, `看到 ${HIDDEN} 了`), [false, `看到 ${HIDDEN} 了`], 'somebody wrote that')
  assert.deepEqual(await recalled('默认是 postgres 吧', `默认是 ${HIDDEN} 吧`), [false, '默认是 postgres 吧'], 'just a word')
  assert.deepEqual(await recalled('完全不同的话', `用 ${HIDDEN} 连`), [false, '完全不同的话'])
  assert.deepEqual(await recalled('one-pass-1:two-pass-2:three-pass-3', `${HIDDEN}:[REDACTED:env:TOKEN]`), [false, 'one-pass-1:two-pass-2:three-pass-3'], 'either could have the colon in it')
  const cut = (text) => `${text}\n…（太长，后面 5 个字没有共享）`
  assert.deepEqual(await recalled(`用 ${one} 连 other-old-9 和更多`, cut(`用 ${HIDDEN} 连 [REDACTED:env:TO`), one), [true, HIDDEN], 'the end is in the middle of a marker')
  assert.deepEqual(await recalled(`用 ${one} 连 other-old-9 和更多`, cut(`用 ${HIDDEN} 连 [REDACTED:env:TOKEN]`), 'other-old-9 和更多'), [true, 'other-old-9 和更多'], 'nobody knows where that one ends')
})

test('keeps an item as the server has it, less what is left out by now, and says whether what was left out is known again', async () => {
  const cleaner = await cleanerFor(folder('web', 'web-pass-1'))
  const item = (text) => ({ id: 'a', kind: 'user', blocks: [{ t: 'text', text }] })
  const kept = (text, before) => {
    const { item: { blocks }, removed, isRecalled } = cleaner.keep(item(text), item(before))
    return [blocks[0].text, removed, isRecalled]
  }
  assert.deepEqual(kept('/home/x/a other-old-9 web-pass-1', '{{HOME}}/a [REDACTED:env:TOKEN] web-pass-1'), [`{{HOME}}/a [REDACTED:env:TOKEN] ${HIDDEN}`, 2, false])
  assert.deepEqual(kept('a web-pass-1', `a ${HIDDEN}`), [`a ${HIDDEN}`, 1, true])
  const long = `${HIDDEN}${'长'.repeat(200_000 - HIDDEN.length)}\n…（太长，后面 5 个字没有共享）`
  assert.equal(kept('web-pass-1', long)[0], long, 'it is not shortened twice')
})
