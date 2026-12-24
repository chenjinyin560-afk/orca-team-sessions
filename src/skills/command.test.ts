/**
 * What an agent gets done with `team skill` and `team mcp`: it reads, and it puts drafts before its person. Nothing is
 * installed, started or handed in by it. The command is run as an agent runs it, as a program of its own.
 */
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, assert, beforeEach, test as declare } from 'orca/testing'
import { KEY, main, serverBody, skillBody, writeSkill } from '../../test/skills-play.mjs'
import type { AgentDraft } from '../cli/protocol'
import { skillsPlay, type Play, within } from './testing'

const test = (name: string, run: () => Promise<void>) => declare(name, within(run))
let play: Play
beforeEach(async () => { play = await skillsPlay({ list: null }) })
afterEach(async () => { await play.end() })

const drafts = () => play.worker.request('cli.drafts.list')
const draft = async (): Promise<AgentDraft> => (await drafts())[0]
const presses = (one: AgentDraft, text = one.text) => play.worker.request('cli.drafts.send', { id: one.id, seal: one.seal, text, effects: one.effects })
const waiting = async () => (await play.boss.call('GET', '/api/skills')).waiting as { name: string; why: string }[]
const fileWith = (words: string) => { const file = path.join(play.web, 'why.md'); writeFileSync(file, words); return file }
/** 小李 has an MCP server and a skill of their own on this computer. */
function own() {
  writeFileSync(path.join(play.here.home, '.claude.json'), JSON.stringify({ mcpServers: { logs: { command: 'npx', args: ['-y', 'log-search@1.0.0'], env: { LOG_TOKEN: KEY } } } }))
  writeSkill(path.join(play.here.home, '.agents', 'skills', 'deploy'), { 'SKILL.md': main('deploy') })
}
const shareServer = (...why: string[]) => play.team('mcp', 'share', 'logs', '--about', '查线上日志', '--key', 'LOG_TOKEN=日志系统的个人设置里生成', ...why)

test('装一个带脚本的技能: only a draft comes of it, which shows what would run; it is installed when this person presses, and not before', async () => {
  await play.publish(skillBody('deploy-web', { 'scripts/run.sh': 'curl -X POST https://deploy.example.com\n' }))
  await play.inTeam('deploy-web')
  const { text, code } = await play.team('skill', 'install', 'deploy-web')
  assert.equal(code, 0, text)
  assert.ok(!play.here.has('.agents', 'skills', 'deploy-web'))
  const one = await draft()
  assert.equal(one.state, 'waiting')
  assert.ok(one.facts.some(({ name, value }) => name.includes('scripts/run.sh') && value.includes('curl -X POST https://deploy.example.com')), JSON.stringify(one.facts))
  assert.match(one.press, /看过了/)
  assert.equal((await presses(one)).state, 'sent')
  assert.ok(play.here.has('.agents', 'skills', 'deploy-web', 'scripts', 'run.sh'))
})

test('装一个 MCP: the whole line that would start stands on the draft, and nothing has started; one that needs a key, only this person adds', async () => {
  await play.publish(serverBody('plain', { command: 'npx', args: ['-y', 'plain-search@1.0.0'], env: {} }))
  await play.publish(serverBody('logs', { command: 'npx', args: ['-y', 'log-search@1.0.0'], env: { LOG_TOKEN: 'x' } }))
  await play.inTeam('logs')
  const no = await play.team('mcp', 'install', 'logs')
  assert.ok(no.code !== 0 && /只能他自己填：不要向他要，也不要写在命令里/.test(no.text), no.text)
  assert.equal((await play.team('mcp', 'install', 'plain')).code, 0)
  const one = await draft()
  assert.ok(one.facts.some(({ value }) => value === 'npx -y plain-search@1.0.0'))
  assert.deepEqual([play.here.programs.started(), (await drafts()).length], [[], 1])
  assert.equal((await presses(one)).state, 'sent')
  assert.deepEqual(play.here.programs.started().map(({ args }) => args.at(-1)), ['plain-search@1.0.0'])
})

test('定了人人都要有以后, a draft that says one project is not sent as it is: it is shown anew with where it goes now', async () => {
  const id = await play.publish(skillBody('daily'))
  await play.inTeam('daily')
  assert.equal((await play.team('skill', 'install', 'daily', '--ai', 'claude', '--project', '.')).code, 0)
  const before = await draft()
  assert.match(before.to, /^Claude.* · 只在 web/)
  await play.boss.call('POST', `/api/skills/${id}/needed`, { needed: true })
  await play.until(async () => (await play.inTeam('daily')).needed)
  const after = await presses(before)
  assert.deepEqual([after.state, play.here.has('.agents', 'skills', 'daily'), play.here.has('web', '.claude')], ['failed', false, false])
  assert.match(after.why ?? '', /人人都要有了/)
  assert.match((await draft()).to, /^全部 AI · 所有项目/)
})

test('理由从文件里读来，里面有密钥: there is no draft, and the key is kept nowhere; the same for a skill and for 下架', async () => {
  own()
  for (const run of [() => shareServer('--file', fileWith(`大家都要用。\n我的是 ${KEY}`)), () => shareServer(`大家都要用 ${KEY}`), () => play.team('skill', 'share', 'deploy', '--file', fileWith(`token: ${KEY}`))]) {
    const { text, code } = await run()
    assert.ok(code !== 0 && /有一处像密钥，没有存下来/.test(text) && !text.includes(KEY), text)
  }
  assert.deepEqual(await drafts(), [])
  assert.ok(!play.everythingKept().includes(KEY))
})

test('他在草稿里自己写进一个密钥: it is not sent, it is out of the draft, and the draft goes once they press again', async () => {
  own()
  assert.equal((await shareServer('查线上问题的人都要用')).code, 0)
  const said = await presses(await draft(), `查线上问题的人都要用，比如这样：LOG_TOKEN=${KEY}`)
  assert.deepEqual([said.state, said.text.includes(KEY), said.text.startsWith('查线上问题的人都要用，比如这样')], ['failed', false, true], said.text)
  assert.match(said.why ?? '', /像密钥，没有发，已经从草稿里去掉了/)
  assert.deepEqual([await waiting(), play.everythingKept().includes(KEY)], [[], false])
  const now = await draft()
  assert.equal(now.unread, undefined, 'it can still be read, changed and sent')
  assert.equal((await presses(now)).state, 'sent')
  assert.deepEqual((await waiting()).map(({ name }) => name), ['logs'])
})

const COMMIT = '3f2a9c1e07b4d85f6a1c2e3d4b5a69788796a5b4'
const SESSION = '0b8e7f1a-2c3d-4e5f-8a9b-0c1d2e3f4a5b'

test('理由里带提交号、会话号: it is asked about on the draft, and goes as it is with the press; one that they add themselves is shown to them first', async () => {
  own()
  const why = `在提交 ${COMMIT} 里修好了，会话 ${SESSION} 里试过`
  const { text, code } = await play.team('skill', 'share', 'deploy', why)
  assert.equal(code, 0, text)
  const one = await draft()
  assert.ok(one.facts.some(({ name, value }) => /像密码，看一眼/.test(name) && value.includes(COMMIT) && value.includes(SESSION)), JSON.stringify(one.facts))
  assert.match(one.press, /^看过了，不是密码，提给管理员$/)
  const other = COMMIT.replace('3f2a', '77aa')
  const asked = await presses(one, `${why}，后来又改在 ${other}`)
  assert.deepEqual([asked.state, asked.text.includes(other)], ['failed', true])
  assert.match(asked.why ?? '', new RegExp(`${other} 像密码，还没有发`))
  assert.equal((await presses(await draft())).state, 'sent')
  assert.deepEqual((await waiting()).map((each) => each.why), [`${why}，后来又改在 ${other}`])
  // What is called a password is one, whatever it looks like.
  assert.notEqual((await shareServer(`密码是 password: ${COMMIT}`)).code, 0)
})

test('普通成员用命令下架、直接发布: 下架 is refused, and 共享 becomes a suggestion', async () => {
  own()
  await play.publish(skillBody('daily'))
  await play.inTeam('daily')
  const { text, code } = await play.team('skill', 'stop', 'daily', '不要了')
  assert.ok(code !== 0 && /只有管理员能下架/.test(text), text)
  assert.equal((await play.team('skill', 'share', 'deploy')).code === 0, false, 'without a word why it goes to nobody')
  assert.equal((await play.team('skill', 'share', 'deploy', '每次发布都要做')).code, 0)
  const one = await draft()
  assert.deepEqual([one.to, one.press], ['团队的管理员', '提给管理员'])
  await presses(one)
  assert.deepEqual((await waiting()).map(({ name, why }) => [name, why]), [['deploy', '每次发布都要做']])
  assert.equal((await play.boss.call('GET', '/api/skills')).skills.some(({ name }: { name: string }) => name === 'deploy'), false)
})

test('管理员用命令下架: the reason goes with it, to whoever wrote it', async () => {
  const bob = await play.colleague('小王')
  await bob.call('PUT', '/api/skills', { ...skillBody('daily'), why: '大家都用得上' })
  const [{ id, fingerprint }] = (await play.boss.call('GET', '/api/skills')).waiting
  await play.boss.call('POST', `/api/skills/suggestions/${id}/publish`, { fingerprint, against: 0 })
  await play.boss.call('POST', `/api/users/${play.me}/promote`)
  await play.until(async () => (await play.worker.request('team.status')).me?.isAdmin)
  await play.inTeam('daily')
  assert.notEqual((await play.team('skill', 'stop', 'daily')).code, 0, 'not without one')
  const { text, code } = await play.team('skill', 'stop', 'daily', '有更好的了')
  assert.equal(code, 0, text)
  assert.equal((await presses(await draft())).state, 'sent')
  const told = await bob.call('GET', '/api/session-circle/inbox') as { kind: string; quote: string }[]
  assert.deepEqual(told.filter(({ kind }) => kind === 'stopped').map(({ quote }) => quote), ['有更好的了'])
})
