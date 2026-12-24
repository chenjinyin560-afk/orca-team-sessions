/** `team session`: what colleagues share, and what goes from one person to another about it. */
import { ago, inLine, listed } from './output.mjs'
import { TeamError } from './part.mjs'
import { nameOf, ownSession, personAt, personCalled, sessionCalled } from './people.mjs'

const STATES = { working: '正在做', waiting: '停着等人', idle: '开着', starting: '正在打开', closed: '没打开', unknown: '' }
const [SHOWN, TURNS, MOST_TURNS] = [12, 6, 40]
const FILE = '<路径> 要写的话在这个 UTF-8 文件里'

const line = (one) => `${nameOf(one)}  ${one.owner}「${inLine(one.title, 60)}」${[one.project, STATES[one.state], ago(one.updatedAt)].filter(Boolean).map((fact) => ` · ${inLine(fact, 40)}`).join('')}${one.excerpt ? `\n          ${inLine(one.excerpt, 140)}` : ''}`

async function find(given) {
  const { ask, words, options } = given
  const search = words.join(' ').trim()
  const owner = typeof options.of === 'string' ? await personCalled(given, options.of) : null
  const found = (await ask('sessions.list', { limit: 40, ...(search && { search }), ...(owner && { ownerId: owner.id }), ...(options.project && { project: options.project }), ...(options.running && { running: true }) })).filter(({ canOpen }) => canOpen)
  if (found.length === 0) return { text: search ? `没有找到说过“${inLine(search, 40)}”的会话（只找得到共享给他的）。` : '还没有会话共享给他。', data: [], next: search ? [`team know find "${inLine(search, 40)}"   团队知识里找`] : [] }
  return { text: listed(found, SHOWN, line, '加几个词，或者 --of、--project 缩小范围'), data: found.map(({ id, owner: by, title, project, state, updatedAt, excerpt }) => ({ id, owner: by, title, project, state, updatedAt, excerpt })), next: [`team session read ${nameOf(found[0])}`] }
}

/** What the server takes of it: longer, it would be refused only once this person has pressed. */
function within(text, most) {
  if (text.length > most) throw new TeamError('usage', `太长了：${text.length} 个字，最多 ${most}。`)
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

async function handOver(given) {
  const { words: [who, ...rest], ask, here: { session: at } } = given
  if (!at) throw new TeamError('nothing', '不知道这是在哪个会话里：要在 Orca 里的会话中运行。')
  const to = await personCalled(given, who, 'team session handover 小王 --file 交接.md')
  const [text, one] = await Promise.all([given.text(rest.join(' ') || undefined), ownSession(given, at.sourceId, at.hostId)])
  const passed = one.sharedId && (await ask('session-circle.passes')).find(({ sessionId }) => sessionId === one.sharedId)
  if (passed) return { text: `这个会话已经交给 ${passed.to.name} 了，${ago(passed.at)}${passed.state === 'sent' ? '，他还没接手' : ''}。`, data: passed }
  return given.draft({ kind: 'session.handover', text, params: { to: to.id, sourceId: at.sourceId, hostId: at.hostId } })
}

async function askPerson(given) {
  const { words: [who, ...rest], options } = given
  const to = await personCalled(given, who, 'team session ask 小王 --file 问题.md')
  const [text, about] = await Promise.all([given.text(rest.join(' ') || undefined), typeof options.about === 'string' ? sessionCalled(given, options.about) : null])
  return given.draft({ kind: 'session.ask', text, params: { to: to.id, sessionId: about?.id ?? null } })
}

async function giveBack(given) {
  const { ask, words, options, here } = given
  const pass = (await ask('session-circle.passes')).find(({ sourceId, to, state }) => state === 'taken' && to.id === here.me?.id && sourceId && sourceId === here.session?.sourceId)
  if (!pass) throw new TeamError('nothing', '这个会话不是从同事那里接过来的，没有什么要交回。')
  return given.draft({ kind: 'session.back', text: await given.text(words.join(' ') || undefined), params: { pass: pass.id, branch: typeof options.branch === 'string' ? options.branch : '' } })
}

const READS = ['sessions.list', 'session.page', 'team.people', 'team.status', 'computers.allSessions', 'session-circle.passes', 'session-circle.inbox']
/** What people have to do with each other's sessions is a block of the server. */
const BETWEEN = ['block session-circle']

/** @type {import('./part.mjs').Part} */
export const session = {
  name: 'session', also: ['sessions', 'chat', '会话'], about: '同事共享的会话，和同事之间的事',
  asks: READS,
  // Of sessions, another computer gets to see those that are on the team server, and its own: see src/cli/far.ts.
  asksFar: READS,
  commands: [
    { name: 'find', also: ['search', 'list', 'ls', '找'], use: '找谁做过这个：对的是标题和对话里的话。', args: '"几个词"', options: { of: '<同事> 只找他的', project: '<项目>', running: '只看开着的' }, does: 'reads', run: find, examples: ['team session find "谷歌登录 500"', 'team session find --of 小王 --running'] },
    { name: 'read', also: ['show', 'view', '看'], use: '读一个会话最近几轮说了什么、做了什么。', args: '<编号或标题>', options: { full: '这一页的全部，不截短', before: '<位置> 更早的一页' }, does: 'reads', run: read, examples: ['team session read 1a2b3c4d'], notes: ['主人看得到有人来看过。'] },
    { name: 'handover', also: ['pass', '交给'], needs: BETWEEN, use: '把这个会话的活交给一位同事接着做。', args: '<同事> "做到哪了，还差什么"', takesText: true, options: { file: FILE }, does: 'drafts', run: handOver, examples: ['team session handover 小王 --file 交接.md', 'team session handover 小王 -- "接口改完了，还差两个测试。分支已经推上去。"'], notes: ['先把代码提交、推上去：交过去的只有对话。'] },
    { name: 'ask', also: ['tell', '问'], needs: BETWEEN, use: '以他的名义问一位同事一句，说给本人，不进会话。', args: '<同事> "要问的话"', takesText: true, options: { about: '<会话> 关于哪个会话', file: FILE }, does: 'drafts', run: askPerson, examples: ['team session ask 小王 --file 问题.md', 'team session ask 小王 -- "旧的导出接口还有人用吗？"'] },
    { name: 'back', also: ['giveback', '交回'], needs: BETWEEN, use: '从同事那里接过来的做完了，交回一句结论。', args: '"一句结论"', takesText: true, options: { branch: '<分支> 改动在哪', file: FILE }, does: 'drafts', run: giveBack, examples: ['team session back --file 结论.md --branch fix/export', 'team session back --branch fix/export -- "两个测试补好了，都过了"'] }
  ],
  drafts: {
    'session.handover': {
      name: '把会话交给同事',
      async card({ text, params: { to: id, sourceId, hostId } }, needs) {
        if (needs.computer !== null && hostId !== needs.computer) throw new TeamError('nothing', '从这里只能交这台电脑上的会话。')
        within(text, 4_000)
        const [to, one] = await Promise.all([personAt(needs, id), ownSession(needs, sourceId, hostId)])
        const mayRead = one.visibility === 'team' || one.grants.some(({ userId }) => userId === to.id)
        const goes = [`整段对话${one.messages ? `，${one.messages} 条` : ''}`, ...(one.branch ? [`分支 ${one.branch}`] : [])]
        return {
          about: `session ${one.sharedId ?? sourceId}`, title: `把「${inLine(one.title, 40)}」交给 ${to.name}`, to: `${to.name}，会话「${one.title}」`, facts: [{ name: '一起带过去', value: goes.join('、') }], press: `交给 ${to.name}`,
          effects: [...(mayRead ? [] : [`这个会话现在 ${to.name} 看不到，交出去以后，他看得到全部内容`]), '只带对话，不带代码：没提交、没推送的改动他拿不到'], sends: { to, goes, one }
        }
      },
      async send({ text, sends: { to, goes, one } }, { ask }) {
        within(text, 4_000)
        const pass = { userId: to.id, words: text, goes }
        if (one.sharedId) await ask('session-circle.pass', { id: one.sharedId, ...pass })
        else {
          // The server opens it to the colleague and gives them the work in one step, as from the panel (passing-acts.ts): or neither.
          const { id, passId } = await ask('session.share', { hostId: one.hostId, sessionId: one.sourceId, access: { visibility: 'people', role: 'view', grants: [{ userId: to.id, role: 'view' }], pass } })
          if (!id) throw new TeamError('failed', '还没有交出去，也没有给他看。到“会话 → 我的”里点“共享”，看一眼要先确认什么，弄好了再点一次')
          // Where the answer was lost, the server tells whether the work of it went to them as well.
          if (!passId && !(await ask('session-circle.passes')).some((one) => one.sessionId === id && one.to.id === to.id)) throw new TeamError('failed', `共享给 ${to.name} 了，但没有交出去：他还不知道要接着做。再点一次就行`)
        }
        return `交给 ${to.name} 了。他接手、做完，都会告诉你`
      }
    },
    'session.ask': {
      name: '问同事一句',
      async card({ text, params: { to: id, sessionId } }, needs) {
        within(text, 2_000)
        const [to, about] = await Promise.all([personAt(needs, id), sessionId ? needs.ask('session.get', { id: sessionId }) : null])
        return { about: `ask ${to.id}`, title: `问 ${to.name} 一句`, to: `${to.name} 本人${about ? `，关于会话「${about.title}」` : ''}`, effects: ['他的 Orca 会弹出来，不在线就等他打开时看到'], press: '发给他', sends: { to, sessionId: about?.id ?? null } }
      },
      async send({ text, sends: { to, sessionId } }, { ask }) {
        await ask('session-circle.write', { userId: to.id, text, ...(sessionId && { sessionId }) })
        return `发给 ${to.name} 了`
      }
    },
    'session.back': {
      name: '交回给同事',
      async card({ text, params: { pass: id, branch } }, { ask }) {
        within(text, 4_000)
        const pass = (await ask('session-circle.passes')).find((one) => one.id === id)
        if (!pass) throw new TeamError('nothing', '这件事已经不用交回了，可能对方收回了。')
        return { about: `pass ${id}`, title: `交回给 ${pass.from.name}：${inLine(pass.title, 40)}`, to: `${pass.from.name}，会话「${pass.title}」`, facts: branch ? [{ name: '改动在分支', value: branch }] : [], press: '交回', sends: { pass: id, from: pass.from.name, branch } }
      },
      async send({ text, sends: { pass, from, branch } }, { ask }) {
        await ask('session-circle.giveBack', { id: pass, line: text, branch })
        return `交回了，${from} 会收到`
      }
    }
  },
  async todo({ look, here }) {
    const [inbox, open] = await Promise.all([look('session-circle.inbox'), here.me && look('sessions.list', { ownerId: here.me.id, running: true, limit: 200 })])
    return [
      ...(open ?? []).filter(({ state }) => state === 'waiting').map(({ title, doing, updatedAt }) => ({ urgency: 'approve', at: updatedAt, text: `他的会话「${inLine(title, 60)}」停着等他${doing ? `：${inLine(doing.about || doing.name, 120)}` : ''}（只有他能在 Orca 里点）` })),
      ...(inbox ?? []).map(({ by, text, quote, isNews, at }) => ({ urgency: isNews ? 'result' : 'asked', at, text: `${by ? `${by.name} ` : ''}${inLine(text, 120)}`, ...(quote && { quote: inLine(quote, 200) }) }))
    ]
  }
}
