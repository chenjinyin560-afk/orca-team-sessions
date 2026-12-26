/** The command `team` as an agent types it, with an Orca that answers as it is told to. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DRAFT_KINDS, NEEDED, runTeam } from '../cli/index.mjs'

/** What `skills.servers` gives to a computer behind SSH: src/cli/far.ts takes out where it lies here. */
const FAR = { isAdmin: false, team: [{ id: 'k1', name: 'log-search', title: '日志查询', about: '查线上日志', here: 'installed', version: 2, users: [], card: { type: 'address', keys: [], toolNames: [], tools: 0 }, line: '' }], waiting: [], own: [], rest: [], news: [],
  local: [{ id: 'k1', name: 'log-search', title: '日志查询', about: '查线上日志', state: 'installed', group: 'team', where: '', lines: [], scripts: [], keys: [] }] }

/** @param {string[]} can what this person's Orca says that it can do there */
const run = (words, can, answers = {}) => runTeam({ words, cwd: '/', from: { sessions: [] } }, {
  place: 'ssh:box', log: () => {},
  send: async ({ name }) => (name === 'cli.here' ? { ok: true, value: { me: { id: 'u', name: '小李' }, who: '小李的 Claude', isOrcaThere: true, defect: null, session: null, news: [], can } }
    : name in answers ? { ok: true, value: answers[name] } : { ok: false, kind: 'failed', text: 'nothing of that kind' })
})

test('on another computer one cannot ask how an MCP server is that is on the owner’s, and it is said so and not an error from inside', async () => {
  const { text, code } = await run(['mcp', 'check', 'log-search'], ['skills.servers', 'skills.choices', 'skills.serverChanges', 'skills.versions'], { 'skills.servers': FAR })
  assert.equal(code, 2, text)
  assert.match(text, /没有“check”这个词/)
  assert.match((await run(['mcp', '--help'], ['skills.servers', 'skills.choices', 'skills.serverChanges', 'skills.versions'])).text, /find/)
})

const GROUPS = [{ chat: 'c1', name: '发布群', people: 3, bot: { id: 'b', name: '小助手' } }]
/** What the drafts are about that one session puts, or two: those about the same take each other's place. */
async function aboutOf(...calls) {
  const abouts = []
  for (const { session, words } of calls) {
    let put = null
    const { text } = await runTeam({ words: ['say', '发布群', ...words], cwd: '/', from: { sessions: [] } }, { place: 'local', log: () => {}, send: async ({ name, input }) => {
      if (name === 'cli.draft') put = input
      return { ok: true, value: { 'cli.here': { me: { id: 'u', name: '小李' }, who: '小李的 Claude', isOrcaThere: true, defect: null, session, news: [], can: ['feishu.bot.groups', 'feishu.bot.tell'] }, 'feishu.bot.groups': GROUPS, 'cli.draft': { name: '1', title: '', effects: [], at: 'here' } }[name] ?? null }
    } })
    assert.ok(put, text)
    abouts.push((await DRAFT_KINDS['say.group'].card(put, { ask: async () => GROUPS })).about)
  }
  return abouts
}
const [ONE, OTHER] = [{ id: 's1' }, { id: 's2' }]

test('what two sessions want said in the same group waits side by side; only what one of them says of the same thing takes the place of what it said before', async () => {
  const [login, refund, again, matter, other, same] = await aboutOf({ session: ONE, words: ['登录可以测了'] }, { session: OTHER, words: ['退款暂停测试'] }, { session: ONE, words: ['登录可以测了，环境是二号'] },
    { session: ONE, words: ['二号环境好了', '--about', '环境'] }, { session: ONE, words: ['明天发布', '--about', '发布'] }, { session: OTHER, words: ['后天发布', '--about', '发布'] })
  assert.notEqual(login, refund)
  assert.equal(login, again)
  assert.equal(new Set([login, matter, other]).size, 3)
  assert.equal(other, same)
  const [nobody, stranger] = await aboutOf({ session: null, words: ['甲'] }, { session: null, words: ['乙'] })
  assert.notEqual(nobody, stranger, 'of a session that nobody knows, it is not known either whether it said something before')
})

test('what an agent is told to run next has the whole number of the defect: by its end it is not found any more once it is on no list', async () => {
  const one = { number: '5012340003', title: '登录报错', state: 'Open', severity: '一般', isBack: false, isDone: false, waits: ['li'], fixers: [], reporter: 'wang', updatedAt: 0 }
  const { text } = await runTeam({ words: ['defect', 'mine'], cwd: '/', from: { sessions: [] } }, { place: 'local', log: () => {}, send: async ({ name }) => ({ ok: true, value: {
    'cli.here': { me: { id: 'u', name: '小李' }, who: '小李的 Claude', isOrcaThere: true, defect: null, session: null, news: [], can: [] },
    'feishu.project.iterations': { iterations: [{ space: 'space', id: 'i1', name: '2.8', isDone: false }] }, 'feishu.project.defects': { defects: [one], people: { li: '小李', wang: '小王' }, me: { key: 'li' }, more: false }
  }[name] ?? null }) })
  assert.match(text, /team defect show 5012340003 /)
})

/** All that Orca could ever say that it can do. */
const ALL = [...NEEDED, 'block session-circle', 'block knowledge', 'block feishu', 'block skills']
test('of colleagues’ sessions and of what the team knows, an agent can look things up and nothing else: what is shared, its owner shares, and knowledge comes from the night alone', async () => {
  const of = async (part) => JSON.parse((await run([part, '--help', '--json'], ALL)).text).data
  const names = async (part) => (await of(part)).flatMap(({ commands }) => commands.map(({ call }) => call.split(' ')[2]))
  assert.deepEqual(await names('session'), ['find', 'read'])
  assert.deepEqual(await names('know'), ['find', 'show', 'list'])
  assert.deepEqual(Object.keys(DRAFT_KINDS).filter((kind) => /^(?:session|know)\./.test(kind)), [])
})
