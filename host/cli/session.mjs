/** `team session`: what colleagues share, to be found and read. */
import { ago, inLine, listed } from './output.mjs'
import { TeamError } from './part.mjs'
import { nameOf, personCalled, sessionCalled } from './people.mjs'

const STATES = { working: '正在做', waiting: '停着等人', idle: '开着', starting: '正在打开', closed: '没打开', unknown: '' }
const [SHOWN, TURNS, MOST_TURNS] = [12, 6, 40]

const line = (one) => `${nameOf(one)}  ${one.owner}「${inLine(one.title, 60)}」${[one.project, STATES[one.state], ago(one.updatedAt)].filter(Boolean).map((fact) => ` · ${inLine(fact, 40)}`).join('')}${one.excerpt ? `\n          ${inLine(one.excerpt, 140)}` : ''}`

async function find(given) {
  const { ask, words, options } = given
  const search = words.join(' ').trim()
  const owner = typeof options.of === 'string' ? await personCalled(given, options.of) : null
  const found = (await ask('sessions.list', { limit: 40, ...(search && { search }), ...(owner && { ownerId: owner.id }), ...(options.project && { project: options.project }), ...(options.running && { running: true }) })).filter(({ canOpen }) => canOpen)
  if (found.length === 0) return { text: search ? `没有找到说过“${inLine(search, 40)}”的会话（只找得到共享给他的）。` : '还没有会话共享给他。', data: [], next: search ? [`team know find "${inLine(search, 40)}"   团队知识里找`] : [] }
  return { text: listed(found, SHOWN, line, '加几个词，或者 --of、--project 缩小范围'), data: found.map(({ id, owner: by, title, project, state, updatedAt, excerpt }) => ({ id, owner: by, title, project, state, updatedAt, excerpt })), next: [`team session read ${nameOf(found[0])}`] }
}

/** What was done in a turn, without what came of each step: a model that wants to know reads the session itself. */
function turnInWords(said, turn, owner, isFull) {
  const steps = turn.steps.flatMap((step) => (step.kind === 'text' ? [said('AI 说', step.text, isFull ? 3_000 : 700)] : [`（AI 做了 ${step.calls.length} 步：${step.calls.slice(0, 5).map(({ name, about, failed }) => inLine(`${name} ${about}${failed ? '，失败了' : ''}`, 90)).join('；')}${step.calls.length > 5 ? '…' : ''}）`]))
  return [...(turn.from === 'person' ? [said(`${turn.by?.name ?? owner}，${ago(turn.at)}`, turn.text, isFull ? 3_000 : 700)] : []), ...steps].join('\n')
}

async function read(given) {
  const { ask, said, words, options } = given
  if (words.length === 0) throw new TeamError('usage', '没有写是哪个会话。', ['team session find "要找的话"', 'team session read 1a2b3c4d'])
  const one = await sessionCalled(given, words.join(' '))
  const before = Number(options.before)
  const { turns, before: older } = await ask('session.page', { id: one.id, ...(before > 0 && { before }) })
  const shown = turns.slice(0, options.full ? MOST_TURNS : TURNS).reverse()
  const isMore = older !== null || shown.length < turns.length
  return {
    text: [`${one.owner}「${inLine(one.title, 100)}」${one.branch ? ` · 分支 ${inLine(one.branch, 60)}` : ''}${STATES[one.state] ? ` · ${STATES[one.state]}` : ''}`, `最近 ${shown.length} 轮，旧的在前：`, '', ...shown.map((turn) => turnInWords(said, turn, one.owner, options.full))].join('\n'),
    data: { id: one.id, owner: one.owner, title: one.title, branch: one.branch, state: one.state, turns: shown },
    next: isMore ? [shown.length < turns.length ? `team session read ${nameOf(one)} --full   这一页的全部` : `team session read ${nameOf(one)} --before ${older}   更早的`] : []
  }
}

const READS = ['sessions.list', 'session.page', 'team.people', 'session-circle.inbox']

/** @type {import('./part.mjs').Part} */
export const session = {
  name: 'session', also: ['sessions', 'chat', '会话'], about: '团队里共享的会话',
  asks: READS,
  // All of them are on the team server: see src/cli/far.ts.
  asksFar: READS,
  commands: [
    { name: 'find', also: ['search', 'list', 'ls', '找'], use: '找谁做过这个：对的是标题和对话里的话。', args: '"几个词"', options: { of: '<同事> 只找他的', project: '<项目>', running: '只看开着的' }, does: 'reads', run: find, examples: ['team session find "谷歌登录 500"', 'team session find --of 小王 --running'] },
    { name: 'read', also: ['show', 'view', '看'], use: '读一个会话最近几轮说了什么、做了什么。', args: '<编号或标题>', options: { full: '这一页的全部，不截短', before: '<位置> 更早的一页' }, does: 'reads', run: read, examples: ['team session read 1a2b3c4d'] }
  ],
  todo: async ({ look }) => (await look('session-circle.inbox') ?? []).filter(({ block, kind }) => block === 'session-circle' && kind === 'shared')
    .map(({ by, text, quote, at }) => ({ urgency: 'colleague', at, text: `${by ? `${by.name} ` : ''}${inLine(text, 120)}`, ...(quote && { quote: inLine(quote, 200) }) }))
}
