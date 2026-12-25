/**
 * What a cleaner takes for a secret: by the borrowed rules, which know keys by their shape, and because it is in the
 * `.env` of a project the session has been in.
 */
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import files from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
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

test('a password with spaces in it, in quotes after `sshpass -p` or `docker login -p`, is left out whole', async () => {
  const cleaner = await cleanerFor(folder('web'))
  const commands = [
    "sshpass -p 'tulip marble 42 window' ssh deploy@build.example.com", 'sshpass -p "tulip marble 42 window" ssh deploy@build.example.com',
    "docker login -u ci -p 'tulip marble 42 window' registry.example.com", 'docker login -u ci -p "tulip marble 42 window" registry.example.com'
  ]
  /** The words of the password that can still be read. */
  const left = (command) => ['tulip', 'marble', '42', 'window'].filter((word) => shown(cleaner, command).includes(word))
  assert.deepEqual(commands.map(left), [[], [], [], []])
  for (const command of commands) assert.match(shown(cleaner, command), /example\.com$/, 'what follows the password stays')
})

const hidden = '[REDACTED:password]'
/** The rules that take a value, in quotes or not: what stands before it, and what after it. */
const BESIDE = {
  'sshpass -p': ['sshpass -p ', ' ssh deploy@build.example.com'],
  'docker login -p': ['docker login -u ci -p ', ' registry.example.com'],
  'mysql -p': ['mysql -u root -p', ' shop'],
  '--password': ['deploy --password ', ' --verbose'],
  '_PASS=': ['export DB_PASS=', ' && make'],
  '密码是': ['密码是 ', ' 记一下'],
  'curl -u name:': ['curl -u admin:', ' https://api.example.com/items']
}

test('every rule that takes a value takes all of one in quotes, single or double, blanks included; without quotes it ends at the first blank', async () => {
  const cleaner = await cleanerFor(folder('web'))
  for (const [rule, [before, after]] of Object.entries(BESIDE)) {
    for (const quote of ["'", '"']) assert.equal(shown(cleaner, `${before}${quote}tulip marble 42 window${quote}${after}`), `${before}${quote}${hidden}${quote}${after}`, `${rule} ${quote}`)
    assert.equal(shown(cleaner, `${before}tulip42x${after}`), `${before}${hidden}${after}`, `${rule} without quotes`)
  }
  for (const quote of ["'", '"']) {
    assert.equal(shown(cleaner, `curl -u ${quote}admin:tulip marble 42 window${quote} https://api.example.com/items`), `curl -u ${quote}admin:${hidden}${quote} https://api.example.com/items`, 'the name in the quotes, too')
    // The borrowed rule for this takes the quotes with the value.
    assert.equal(shown(cleaner, `password=${quote}tulip marble 42 window${quote} # 数据库`), `password=${hidden} # 数据库`)
  }
  assert.equal(shown(cleaner, 'password=tulip42x # 数据库'), `password=${hidden} # 数据库`)
  assert.equal(shown(cleaner, "sshpass -p 'tulip42x marble"), `sshpass -p '${hidden} marble`, 'a quote that is not closed in its line is no quote')
  assert.equal(shown(cleaner, 'deploy --password Abc12345 --note "two words"'), `deploy --password ${hidden} --note "two words"`, 'nor does a value without quotes go on to one that stands later')
  const harmless = ['sshpass -p "$DEPLOY PASS" ssh a@b', "deploy --password '<your password>'", 'docker login -p "{{ registry password }}"', '密码是 "string 类型"', "mysql -u root -p'3306:3306 是端口'"]
  for (const text of harmless) assert.equal(shown(cleaner, text), text)
})

test('a quote that is part of a password in quotes does not end it, in whatever way it is written there', async () => {
  const cleaner = await cleanerFor(folder('web'))
  assert.equal(shown(cleaner, 'sshpass -p "tulip \\"marble 42 window" ssh a@b'), `sshpass -p "${hidden}" ssh a@b`)
  const values = [
    '"tulip \\"marble 42 window"', "'tulip\\'s marble 42 window'", // as most programs write it
    "'tulip'\\''s marble 42 window'", `'tulip'"'"'s marble 42 window'`, `"tulip"'"'"marble 42 window"`, // for a shell: the quotes end, and begin again
    "'tulip''s marble 42 window'", '"tulip ""marble"" 42 window"' // SQL, YAML, PowerShell
  ]
  for (const value of values) {
    const [quote] = value
    for (const [rule, [before, after]] of Object.entries(BESIDE)) assert.equal(shown(cleaner, `${before}${value}${after}`), `${before}${quote}${hidden}${quote}${after}`, `${rule} ${value}`)
    assert.equal(shown(cleaner, `curl -u ${quote}admin:${value.slice(1)} https://api.example.com/items`), `curl -u ${quote}admin:${hidden}${quote} https://api.example.com/items`, value)
    assert.equal(shown(cleaner, `password=${value} # 数据库`), `password=${hidden} # 数据库`, value)
    assert.equal(shown(cleaner, `['secret' => ${value}, 'port' => 3306]`), `['secret' => ${quote}${hidden}${quote}, 'port' => 3306]`, value)
  }
  // Where a backslash is only a backslash, the quote after it does end the password.
  assert.equal(shown(cleaner, "sshpass -p 'tulip marble\\' ssh a@b"), `sshpass -p '${hidden}' ssh a@b`)
  assert.equal(shown(cleaner, '{\\"password\\":\\"tulip \\\\\\"marble 42\\\\n window\\",\\"user\\":\\"ann\\"}'), `{\\"password\\":\\"${hidden}\\",\\"user\\":\\"ann\\"}`, 'in JSON that is itself in a text')
  const harmless = ['password="", note="two words"', "password: '', user: ''", '{"password":"","note":"two words"}', 'token := newToken("two words")']
  for (const text of harmless) assert.equal(shown(cleaner, text), text)
})

test('where nothing but a blank says that a password follows, all of one in quotes is taken, too, if it begins like one', async () => {
  const cleaner = await cleanerFor(folder('web'))
  for (const [open, close] of [['"', '"'], ["'", "'"], ['“', '”'], ['「', '」']]) {
    for (const before of ['密码 ', 'user admin password ', 'the password is ']) assert.equal(shown(cleaner, `${before}${open}Tulip42abc marble 42 window${close} 记一下`), `${before}${hidden} 记一下`, before + open)
    assert.equal(shown(cleaner, `账号密码：admin ${open}tulip marble 42 window${close} 记一下`), `账号密码：${hidden} 记一下`, open)
  }
  assert.equal(shown(cleaner, '密码 "Tulip42abc \\"marble 42 window" 记一下'), `密码 ${hidden} 记一下`)
  assert.equal(shown(cleaner, "\"api_key\" => \"tulip's marble 42 window\","), `"api_key" => "${hidden}",`)
  for (const text of ['密码 "Abc123"', "密码 “Abc12345”", 'password "Abc12345xyz",', '密码 "Abc"12345xyz', '密码 "Abc12345 没有写完', "'password' => 'tulip marble 没有写完", "\"password\" => \"tulip's marble 42 window\""]) assert.doesNotMatch(shown(cleaner, text), /Abc|123|tulip|marble/, text)
  const harmless = ['密码 "至少 8 位" 才行', 'password "must be at least 8 characters"', '密码 “重置 流程 v2” 和 "登录 v3"', 'password "reset flow" v2']
  for (const text of harmless) assert.equal(shown(cleaner, text), text)
})

test('after 账号密码：, all of a password in quotes is taken, whatever stands between it and the name', async () => {
  const cleaner = await cleanerFor(folder('web'))
  for (const [open, close] of [['"', '"'], ["'", "'"], ['“', '”'], ['「', '」'], ['\\"', '\\"']]) {
    for (const name of ['admin/', 'admin,', 'admin，', 'admin / ', 'ann@example.com/', '"admin"/']) {
      assert.equal(shown(cleaner, `账号密码：${name}${open}tulip marble 42 window${close} 记一下`), `账号密码：${hidden} 记一下`, name + open)
    }
  }
  assert.equal(shown(cleaner, '账号密码：admin/"tulip" maple42x 记一下'), `账号密码：${hidden} 记一下`, 'nor is less taken where a word comes after it')
})

test('a password in quotes that stand in a text in quotes themselves is left out whole: in a command for another shell, and in JSON', async () => {
  const cleaner = await cleanerFor(folder('web'))
  // With a backslash, as in `bash -c "…"` and in JSON; with three, in JSON in JSON. In `bash -c '…'`, the outer quotes end and open again; JSON writes that with two.
  for (const quote of ['\\"', "\\'", '\\\\\\"', "'\\''", "'\\\\''", `'"'"'`]) {
    for (const value of ['tulip marble 42 window', 'tulip42x']) for (const [rule, [before, after]] of Object.entries(BESIDE)) {
      const text = shown(cleaner, `${before}${quote}${value}${quote}${after}`)
      assert.doesNotMatch(text, /tulip|marble|42|window/, `${rule} ${quote}`)
      assert.ok(text.startsWith(before) && text.endsWith(after), `${rule} ${quote}`) // of the quotes, some rules take a part
    }
    assert.equal(shown(cleaner, `curl -u ${quote}admin:tulip marble 42${quote} https://api.example.com`), `curl -u ${quote}admin:${hidden}${quote} https://api.example.com`, quote)
    assert.equal(shown(cleaner, `PGPASSWORD=${quote}tulip marble 42${quote} psql`), `PGPASSWORD=${hidden} psql`, quote)
    assert.equal(shown(cleaner, `密码 ${quote}Tulip42abc marble 42${quote} 记一下`), `密码 ${hidden} 记一下`, quote)
  }
  const commands = [
    ['bash -c "mysql -u root -p\\"Tulip42abc\\" shop"', `bash -c "mysql -u root -p\\"${hidden}\\" shop"`],
    ["ssh a@b 'mysql -u root -p'\\''tulip marble'\\'' shop'", `ssh a@b 'mysql -u root -p'\\''${hidden}'\\'' shop'`],
    ['{"command":"sshpass -p \\"tulip \\\\\\"marble\\\\\\" 42\\" ssh a@b"}', `{"command":"sshpass -p \\"${hidden}\\" ssh a@b"}`],
    ['{\\"DB_PASS\\": \\"tulip marble\\", \\"user\\": \\"ann\\"}', `{\\"DB_PASS\\": \\"${hidden}\\", \\"user\\": \\"ann\\"}`],
    ["\\\"password\\\" => \\\"tulip's marble\\\", \\\"port\\\" => 3306", `\\"password\\" => \\"${hidden}\\", \\"port\\" => 3306`],
    ['bash -c "sshpass -p \\"Tulip42abc', `bash -c "sshpass -p \\"${hidden}`]
  ]
  for (const [command, cleaned] of commands) assert.equal(shown(cleaner, command), cleaned)
  const list = JSON.stringify([{ command: 'mysql -u root -p' }, { command: 'docker login -p ' }, { command: 'sshpass -p "$DB_PASS" ssh a@b' }])
  const harmless = [
    JSON.stringify({ text: list }), JSON.stringify({ text: `${list}\n${list}` }), 'bash -c "echo \\"mysql -u root -p\\" first, then \\"show tables\\""',
    "bash -c 'echo '\\''mysql -u root -p'\\'' first, then '\\''show tables'\\'''", 'bash -c "mysql -u root -p\\"$DB_PASS\\" shop"'
  ]
  for (const text of harmless) assert.equal(shown(cleaner, text), text)
})

test('a command that stands in quotes itself keeps the words after it: the quote after it opens no password', async () => {
  const cleaner = await cleanerFor(folder('web'))
  const harmless = [
    "先跑 'mysql -u root -p' 再跑 'show tables' 看", '先跑 "mysql -u root -p" 再跑 "show tables" 看', "执行 'mysql -u root -p'，然后输入密码。", "用 'curl -u admin:' 或者 'wget'",
    'run("deploy --password " + pw + " --verbose")', "搜 'DB_PASS=' 和 'PAY_PASS='", "搜 'secret => ' 和 'token => '"
  ]
  for (const text of harmless) assert.equal(shown(cleaner, text), text)
  // Wherever that is not certain, or something between the two could be a password, all of it goes, as in quotes.
  const doubtful = [
    "bash -c 'mysql -u root -p'Tulip42abc' shop'", "'mysql -u root -p' 输入 tulip 再跑 'show tables'", "'mysql -u root -p'，输入 tulip 再跑 'show tables'", "don't: mysql -u root -p' tulip '",
    "先 'cd web' 再 mysql -u root -p' 花 瓣 ' shop", "mysql -u root -p' 花 瓣 ' shop"
  ]
  for (const text of doubtful) assert.doesNotMatch(shown(cleaner, text), /[Tt]ulip|花|瓣/, text)
})

test('quotes that are opened again and again in one line, and never closed, take no time', async () => {
  const cleaner = await cleanerFor(folder('web'))
  const units = ['sshpass -p \\"x', 'sshpass -p \\\\\\"x', "sshpass -p '\\''x", `A_PASS='"'"'x`, '\\"A_PASS\\":\\"x\\\\\\"', '密码 \\"Abc12345', '账号密码：a/"', '账号密码：a/\\"x', "a/'\\''", " 'mysql -p' 花", " 'mysql -p'，花", ' "A_PASS=" ', 'sshpass -p "x', 'sshpass -p "x\\"', `A_PASS="'`, `A_PASS="'\\''`, `pwd="'\\''`, `A_PASS='"'"'`, 'A_PASS="\\\\', 'password="x\\"', `password='x''`, '密码 "Abc12345\\"', '\\"password\\":\\"x\\\\\\"', '密码 “Abc12345', '密码是 “x', '账号密码：admin “x', `账号密码：admin "'"`, `x"'"`, "''", '\\']
  const slow = units.map((unit) => {
    const started = Date.now()
    cleaner.cleanText(`密码是 "${unit.repeat(20_000)}`)
    return [unit, Date.now() - started]
  }).filter(([, time]) => time > 3_000)
  assert.deepEqual(slow, [])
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

// Some tools take a list of files by their paths, or settings by whatever they are called.
test('what stands in the name of an argument of a tool is left out like everything else: where 小李 has the project, and a password', async () => {
  const web = folder('web', 'web-pass-1')
  const cleaner = await cleanerFor(web)
  const input = { files: { [`${web}/src/a.ts`]: '改好了', [`${home}/notes.md`]: { 'web-pass-1': true } } }
  const { item, removed } = cleaner.clean({ id: 'a', kind: 'assistant', blocks: [{ t: 'use', id: 'u', name: 'write_files', input }] })
  assert.deepEqual([item.blocks[0].input, removed], [{ files: { '{{PROJECT_ROOT}}/src/a.ts': '改好了', '{{HOME}}/notes.md': { [HIDDEN]: true } } }, 1])
})

test('a title is tidied only once it is clean: a password with blanks or angle brackets in it is known by how the .env spells it', async () => {
  const web = folder('web')
  writeFileSync(path.join(web, '.env'), ['A_PASSWORD="tulip  marble 42"', 'B_PASSWORD="maple\\t4 window"', 'C_PASSWORD="iris\\n77 stone"', 'D_PASSWORD=birch<9>willow'].join('\n'))
  const cleaner = await cleanerFor(web)
  const said = { A: 'tulip  marble 42', B: 'maple\t4 window', C: 'iris\n77 stone', D: 'birch<9>willow' }
  for (const [name, password] of Object.entries(said)) assert.equal(cleaner.cleanTitle(`用 ${password} 连`), `用 [REDACTED:env:${name}_PASSWORD] 连`, name)
  assert.equal(cleaner.cleanTitle('  第一行\n第二行 <b>粗</b>\t完  '), '第一行 第二行 粗 完', 'and in one line after that')
})

test('a title that a session was given stays as it is written, less what is left out; and no title is empty', async () => {
  const web = folder('web')
  writeFileSync(path.join(web, '.env'), 'DB_PASSWORD="tulip  marble>42"\nA_PASSWORD=" iris 77 stone "\n')
  const cleaner = await cleanerFor(web)
  const own = (title) => cleaner.cleanTitle(title, { isOwnTitle: true })
  for (const title of ['<Select>', '延迟 <100ms，吞吐 >5k', '修复 <Select> 组件', '两个  空格']) assert.equal(own(title), title)
  assert.equal(own('<b> 用 tulip  marble>42 连  <i>'), `<b> 用 ${HIDDEN} 连  <i>`)
  assert.equal(own(' iris 77 stone '), '[REDACTED:env:A_PASSWORD]')
  assert.deepEqual([own('长'.repeat(70)), own(`${' '.repeat(70)}登录`)], ['长'.repeat(60), '登录'])
  // Of these first words something is left once they are tidied, but not once they are clean and then tidied.
  assert.equal(cleaner.cleanTitle('<见 tulip  marble>42 这里>'), '没有标题')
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

// Claude Code calls that folder after the whole way to the project, and an agent that looks for its own notes says so.
test('小李’s Claude says where it keeps the sessions of the project: colleagues do not read from that where 小李 has it, neither in what was said nor in a title', async () => {
  const web = folder('work/web')
  const key = web.replace(/[^a-zA-Z0-9]/g, '-')
  const cleaner = await createCleaner({ projectRoot: web, home, storeDir: path.join(home, '.claude', 'projects', key) })
  const words = `记录在 ${home}/.claude/projects/${key}/a.jsonl，文件夹叫 ${key}`
  assert.equal(shown(cleaner, words), '记录在 {{CLAUDE_STORE}}/a.jsonl，文件夹叫 {{CLAUDE_STORE_KEY}}')
  assert.equal(cleaner.cleanTitle(words), '记录在 ~/.claude/projects/…/a.jsonl，文件夹叫 …')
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

// A folder that is looked through for `.env` files and cannot be opened counts like a `.env` that may not be read.
test('says so, too, while a folder is there that this program may not look into: one of the project, or another that the session has been in', { skip: process.getuid?.() === 0 }, async () => {
  const web = folder('web')
  const places = [folder('web/deploy', 'closed-pass-1'), folder('scratch', 'closed-pass-2')]
  const cleaner = () => cleanerFor(web, [places[1]])
  const unnoticed = []
  // 0: it cannot be listed. 600: it can, and the `.env` in it cannot be reached.
  for (const closed of places) for (const mode of [0o000, 0o600]) {
    chmodSync(closed, mode)
    try {
      if (!(await cleaner()).isEnvMissing) unnoticed.push(`${path.basename(closed)} ${mode.toString(8)}`)
    } finally {
      chmodSync(closed, 0o700)
    }
  }
  assert.deepEqual(unnoticed, [], 'with the folder closed like this, nobody is told that a password may be left in')
  const open = await cleaner()
  assert.deepEqual([open.isEnvMissing, shown(open, 'closed-pass-1 closed-pass-2')], [false, `${HIDDEN} ${HIDDEN}`], 'once it is open, there is nothing to tell')
  chmodSync(places[0], 0)
  try {
    assert.deepEqual([await open.refresh(), open.isEnvMissing, shown(open, 'closed-pass-1')], [false, true, HIDDEN], 'a folder that is closed later is told of, and what was read in it is still known')
  } finally {
    chmodSync(places[0], 0o700)
  }
  for (const passedBy of ['node_modules', 'dist']) chmodSync(folder(`web/${passedBy}`), 0)
  try {
    assert.equal((await cleaner()).isEnvMissing, false, 'a folder that is not looked into anyway need not be open')
  } finally {
    for (const passedBy of ['node_modules', 'dist']) chmodSync(path.join(web, passedBy), 0o700)
  }
})

/** Does `work` while one call to the file system fails with `code` for one place. That is made up here: which code it is depends on the system. */
async function whileFailing(call, place, code, work) {
  const real = files[call]
  files[call] = async (at, ...how) => {
    if (at === place) throw Object.assign(new Error(`${code}: ${call} '${place}'`), { code })
    return real(at, ...how)
  }
  syncBuiltinESMExports()
  try {
    return await work()
  } finally {
    files[call] = real
    syncBuiltinESMExports()
  }
}

test('says so whatever keeps this program from looking, on Windows and macOS as well, and not where there is nothing', async () => {
  const web = folder('web')
  const file = path.join(folder('web/deploy', 'closed-pass-1'), '.env')
  const places = { readdir: path.dirname(file), stat: file, readFile: file }
  /** For which of these errors its owner is told, by the call that ends in it. */
  const told = async (codes) => {
    const found = { readdir: [], stat: [], readFile: [] }
    for (const [call, place] of Object.entries(places)) for (const code of codes) {
      if (await whileFailing(call, place, code, async () => (await cleanerFor(web)).isEnvMissing)) found[call].push(code)
    }
    return found
  }
  // EPERM: closed on Windows, or protected by macOS. EBUSY: another program has it. EIO, UNKNOWN: the disk or the network does not answer.
  const closed = ['EACCES', 'EPERM', 'EBUSY', 'EIO', 'UNKNOWN']
  assert.deepEqual(await told(closed), { readdir: closed, stat: closed, readFile: closed })
  assert.deepEqual(await told(['ENOENT', 'ENOTDIR', 'ELOOP']), { readdir: [], stat: [], readFile: [] }, 'gone meanwhile, or a link that leads nowhere')
  symlinkSync('.env.local', path.join(web, '.env.local'))
  assert.equal((await cleanerFor(web)).isEnvMissing, false, 'a link to itself')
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
  // A result says in `more` that its end is not there.
  const result = (text, more) => ({ id: 'a', blocks: [{ t: 'result', id: 't', text, ...(more && { more }) }] })
  const cleaner = await cleanerFor(web)
  assert.equal(cleaner.recall(result(`用 ${one} 连 other-old-9 和更多`), result(`用 ${HIDDEN} 连 [REDACTED:env:TOKEN]`, 4)), true)
  assert.equal(shown(cleaner, `${one} other-old-9 和更多`), `${HIDDEN} other-old-9 和更多`, 'nor where the last one ends in a result that was cut there')
})

test('what is too long keeps its beginning: a result says in `more` how much more there was, any other text at its end', async () => {
  const cleaner = await cleanerFor(folder('web'))
  const long = '长'.repeat(200_007)
  const { item } = cleaner.clean({ id: 'a', kind: 'user', blocks: [{ t: 'result', id: 't', text: long }, { t: 'text', text: long }, { t: 'use', id: 'u', name: 'Write', input: { content: long } }] })
  const [cut, noted] = [long.slice(0, 200_000), `${long.slice(0, 200_000)}\n…（太长，后面 7 个字没有共享）`]
  assert.deepEqual(item.blocks, [{ t: 'result', id: 't', text: cut, more: 7 }, { t: 'text', text: noted }, { t: 'use', id: 'u', name: 'Write', input: { content: noted } }])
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
  // What an older program cut in the middle of a marker: something was left out there, too.
  const [before, half] = ['长'.repeat(2_000 - 13), `${'长'.repeat(2_000 - 13)}[REDACTED:env`]
  assert.deepEqual(kept(`${before}other-old-9 后面`, half), [half, 1, false], 'and nobody knows any more what it was')
  assert.deepEqual(kept(`${before}web-pass-1 后面`, half), [half, 1, true])
})

test('what was cut right after an ordinary “[” had no password there: this computer has the same in that place', async () => {
  const cleaner = await cleanerFor(folder('web', 'web-pass-1'))
  const item = (text) => ({ id: 'a', kind: 'user', blocks: [{ t: 'result', id: 't', text }] })
  const isRecalled = (text, before) => cleaner.keep(item(text), item(before)).isRecalled
  for (const end of ['[', '[R', '[REDACTED:env']) {
    const before = 'x'.repeat(2_000 - end.length)
    assert.equal(isRecalled(`${before}${end}, 1, 2 ]`, `${before}${end}`), true, `${end} is what was said`)
    assert.equal(isRecalled(`${before}other-old-9 后面`, `${before}${end}`), false, `${end} is left of the marker of a password that nobody knows any more`)
  }
  const [long, note] = ['x'.repeat(200_000 - 1), '\n…（太长，后面 9 个字没有共享）']
  assert.deepEqual([isRecalled(`${long}[, 1, 2 ]`, `${long}[${note}`), isRecalled(`${long}other-old-9`, `${long}[${note}`)], [true, false], 'the same where the cut wrote how much more there was')
  // What the server has gets shorter or longer when more is left out of it by now.
  const grown = `web-pass-1 ${'x'.repeat(2_000 - 12)}`
  assert.deepEqual([isRecalled(`${grown}[, 1, 2 ]`, `${grown}[`), isRecalled(`${grown}other-old-9`, `${grown}[`)], [true, false], 'whatever else is left out of it by now')
})

test('half a marker after a word that says that a password follows: nobody knows that password any more just because it is left out there again', async () => {
  const cleaner = await cleanerFor(folder('web', 'maple-9-tulip-31-window'))
  const item = (text) => ({ id: 'a', kind: 'user', blocks: [{ t: 'result', id: 't', text }] })
  const isRecalled = (text, before) => cleaner.keep(item(text), item(before)).isRecalled
  for (const label of ['API_TOKEN=', 'DB_PASS=', 'deploy --password ', 'redis://u:', '密码是 ']) for (const end of ['[', '[REDACTED:', '[REDACTED:env', '[REDACTED:env:DB_PASSWORD]']) {
    const before = `${'x'.repeat(1_900)}\n${label}`
    assert.equal(isRecalled(`${before}tulip-4-maple-77-window@cache 后面`, `${before}${end}`), false, `${label}${end}`)
    assert.equal(isRecalled(`${before}maple-9-tulip-31-window 后面`, `${before}${end}`), true, `${label}${end}, and it is in the .env`)
  }
})
