/**
 * What a code is good for, asked without using it up, and used only by the one it is for; and the page behind an invitation.
 * Reviews: Codex, accounts, 1 (a code in an address goes into the log of whatever is in front of the server), 3 (joining as
 * somebody else by mistake), 13 (an invitation to a page that is turned off); Codex, accounts-fix, 2 (the other logins of a
 * colleague ended before anybody was asked).
 */
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createServer, request as forward } from 'node:http'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import { refused, startProgram, teamServer } from './team-server.mjs'

const run = promisify(execFile)
const team = teamServer()
const { join } = team
const turn = (how, name) => run(process.execPath, [fileURLToPath(new URL('../switch.mjs', import.meta.url)), how, name], { env: { DATA: team.folder } })
const invite = async (who, how) => (await who.call('POST', '/api/invites', how)).code
const relogin = async (admin, who) => (await admin.call('POST', `/api/users/${who.user.id}/relogin`)).code
const whose = (code, name) => team.guest().call('POST', '/api/join/whose', { code, name })
const use = (said) => team.guest().call('POST', '/api/join', said)
const isIn = (who) => who.call('GET', '/api/me').then(() => true, () => false)

test('whose a code is, is said for each kind of code, and however often it is asked, the code can still be used', async () => {
  const ann = await join('安', 'setup')
  const bob = await join('博', await invite(ann))
  const codes = { new: await invite(ann), self: await invite(bob, { self: true }), again: await relogin(ann, bob) }
  const bobs = { kind: 'known', id: bob.user.id, name: '博', isNamed: false }
  for (let times = 0; times < 3; times++) {
    assert.deepEqual([await whose(codes.new), await whose(codes.self), await whose(codes.again)], [{ kind: 'new' }, bobs, bobs])
  }
  assert.equal(await isIn(bob), true, 'nor does asking end anybody’s login')
  for (const code of ['nonsense', 'setup', `${codes.new}x`]) assert.deepEqual(await whose(code), { kind: null }, 'nothing is said of what is none')
  await assert.rejects(whose(''), refused('bad_input'))
  await use({ code: codes.self, as: bob.user.id })
  assert.deepEqual(await whose(codes.self), { kind: null }, 'one that was used is good for nothing')
})

test('a code that is over is good for nothing, and is not said to be anybody’s', async () => {
  const ann = await join('安', 'setup')
  const [code, again] = [await invite(ann), await relogin(ann, ann)]
  const database = new DatabaseSync(path.join(team.folder, 'team-sessions.db'))
  for (const table of ['codes', 'invitations']) database.exec(`UPDATE ${table} SET expires_at = 1`)
  database.close()
  assert.deepEqual([await whose(code), await whose(again)], [{ kind: null }, { kind: null }])
  for (const said of [{ code, name: '博' }, { code: again, as: ann.user.id }]) await assert.rejects(use(said), refused('bad_code', /已经用过、过期、作废了/))
  assert.equal(await isIn(ann), true)
})

test('a name is somebody’s by the rule that names have here: wide letters and what cannot be seen make no other one, a blank does', async () => {
  const ann = await join('安', 'setup')
  const lin = await join('林 安', await invite(ann))
  await join('林安', await invite(ann))
  const code = await relogin(ann, lin)
  const named = async (name) => (await whose(code, name)).isNamed
  assert.deepEqual([await named('林 安'), await named('  林　安 '), await named('林\u200b 安')], [true, true, true])
  assert.deepEqual([await named('林安'), await named('安'), await named(''), await named(undefined), await named(7)], [false, false, false, false, false])
})

test('a code is used only for whom it was confirmed: for anybody else it is refused, stays good, and nobody’s login ends', async () => {
  const ann = await join('安', 'setup')
  const [bob, cat] = [await join('博', await invite(ann)), await join('晨', await invite(ann))]
  const code = await relogin(ann, bob)
  for (const as of [cat.user.id, null, '']) await assert.rejects(use({ code, name: '晨', as }), refused('not_theirs', /^这是 博 的登录.*码也没有用掉/))
  assert.deepEqual([await isIn(bob), (await whose(code)).name], [true, '博'])
  await assert.rejects(use({ code: await invite(ann), name: '丹', as: bob.user.id }), refused('not_theirs', /^这个码是给新成员的，.*所以没有登录/))
  assert.equal((await ann.call('GET', '/api/users')).some(({ name }) => name === '丹'), false)
  const { token } = await use({ code, as: bob.user.id })
  assert.deepEqual([Boolean(token), await isIn(bob)], [true, false], 'used by himself, it ends what he had before')
})

test('a plugin from before says nothing of whom it was confirmed for, and joins as it always did', async () => {
  const ann = await join('安', 'setup')
  const bob = await join('博', await invite(ann))
  const { token } = await use({ code: await relogin(ann, bob), name: '随便' })
  assert.ok(token)
  assert.equal(await isIn(bob), false)
  assert.ok((await use({ code: await invite(ann), name: '丹' })).token)
})

/** The page as a browser has it: its script with just as much of a browser as it asks for. `hash`: what stands behind the address. */
async function opened(hash) {
  const response = await fetch(`${team.address}/join`)
  const html = await response.text()
  const [, script] = /<script nonce="[^"]+">([^]*?)<\/script>/.exec(html)
  const parts = { link: {}, copy: {} }
  const document = { body: { className: 'new' }, getElementById: (id) => parts[id], execCommand: () => true }
  const asked = []
  const answers = []
  const ask = (where, how) => {
    asked.push([where, how.body])
    const answer = fetch(`${team.address}/${where}`, how)
    answers.push(answer)
    return answer
  }
  const location = { hash, href: `${team.address}/join${hash}`, reload: () => {} }
  new Function('document', 'location', 'fetch', 'window', 'navigator', script)(document, location, ask, {}, {})
  await Promise.allSettled(answers)
  await new Promise((resolve) => setTimeout(resolve, 20))
  return { html, headers: response.headers, shown: document.body.className, field: parts.link.value, asked }
}

test('80 号、81 号：the page shows what the code is good for: to join, to sign in, or that it is good for nothing; and says nothing about the team', async () => {
  const ann = await join('安', 'setup')
  const [code, again] = [await invite(ann), await invite(ann, { self: true })]
  const [forNew, forKnown, gone, none] = [await opened(`#${code}`), await opened(`#${again}`), await opened('#0123456789'), await opened('')]
  assert.deepEqual([forNew, forKnown, gone, none].map(({ shown }) => shown), ['new', 'known', 'over', 'over'])
  assert.equal(forNew.field, `${team.address}/join#${code}`, 'what is to be pasted has the server and the code')
  assert.deepEqual(none.asked, [])
  assert.deepEqual([...new Set([forNew, forKnown, gone].map(({ html }) => html.replace(/nonce="[^"]+"/g, '')))].length, 1, 'the server gives the same page whatever the code is: it does not know it')
  assert.equal(/安/.test(forKnown.html.replace(/安装/g, '')), false)
  for (const [name, words] of [['content-security-policy', /connect-src 'self'/], ['referrer-policy', /no-referrer/], ['cache-control', /no-store/]]) assert.match(forNew.headers.get(name), words)
})

test('80 号：the page has one press to install the plugin: from the list of its own repository, or by the link that whoever runs the server gave; only the steps in Orca where they turned that off', async () => {
  const ROOT = fileURLToPath(new URL('../..', import.meta.url))
  const link = 'orca://plugins/team.team-sessions?catalog=git%40git.example.com%3Ateam%2Fplugin.git'
  const own = 'orca://plugins/chenjinyin560-afk.team-sessions?catalog=https%3A%2F%2Fgithub.com%2Fchenjinyin560-afk%2Forca-team-sessions'
  for (const [given, itsLink, hasSteps] of [[link, link, false], [undefined, own, true], ['off', '', true], ['javascript:alert(1)', own, true], [`${link}"><script>alert(1)</script>`, own, true]]) {
    const program = await startProgram(ROOT, path.join(team.folder, `own-${hasSteps}-${String(given).length}`), given ? { PLUGIN_LINK: given } : {})
    try {
      const html = await (await fetch(`${program.address}/join`)).text()
      assert.deepEqual([/<a class="button" href="([^"]*)"/.exec(html)?.[1] ?? '', html.includes('从 Git URL…'), html.includes('先点 Orca 左边的“工作区”'), html.includes('alert(1)')], [itsLink, hasSteps, true, false], String(given))
    } finally {
      await program.end()
    }
  }
})

test('no code is in any address that is asked for, from opening the page to having joined: whatever is in front of the server writes those down', async () => {
  const log = []
  const direct = team.address
  const front = createServer((request, response) => {
    log.push(`${request.method} ${request.url}`)
    const on = forward(direct + request.url, { method: request.method, headers: request.headers }, (answer) => {
      response.writeHead(answer.statusCode, answer.headers)
      answer.pipe(response)
    })
    request.pipe(on)
  })
  await new Promise((resolve) => front.listen(0, '127.0.0.1', resolve))
  try {
    const ann = await join('安', 'setup')
    const code = await invite(ann)
    team.address = `http://127.0.0.1:${front.address().port}`
    await opened(`#${code}`)
    await whose(code, '博')
    await use({ code, name: '博', as: null })
    assert.deepEqual(log, ['GET /join', 'POST /api/join/whose', 'POST /api/join/whose', 'POST /api/join'])
  } finally {
    team.address = direct
    front.close()
    front.closeAllConnections()
  }
})

test('an invitation says whether there is a page for it at that moment; with the page turned off, whose a code is can still be asked, and joining goes on', async () => {
  const ann = await join('安', 'setup')
  const made = () => ann.call('POST', '/api/invites', { self: false })
  assert.equal((await made()).hasPage, true)
  await turn('off', 'joining')
  const { code, hasPage } = await made()
  assert.deepEqual([hasPage, (await fetch(`${team.address}/join`)).status, await whose(code)], [false, 404, { kind: 'new' }])
  assert.ok((await use({ code, name: '博', as: null })).token)
  await turn('on', 'joining')
  assert.equal((await made()).hasPage, true)
  assert.deepEqual(Object.keys(await ann.call('POST', `/api/users/${ann.user.id}/relogin`)), ['code'], 'what lets somebody back in is never a page')
})
