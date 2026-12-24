/**
 * What `team skill` and `team mcp` have in common: how one is called, for which agents and where it is put, and what goes
 * to others about it. Nothing is put on a computer, changed or taken off it by a command: that is a draft like whatever
 * goes out, as an agent that could do it by itself would have programs run here that its person never saw.
 */
import path from 'node:path'
import { lookThrough, withoutSecret } from '../mcp/card.mjs'
import { forAll } from '../skills/for-all.mjs'
import { inLine, listed } from './output.mjs'
import { TeamError } from './part.mjs'
import { callOf, nearest } from './words.mjs'

/** @typedef {'skill' | 'mcp'} Kind */
const KINDS = { skill: { word: '技能', list: 'skills.list', page: '技能 → 技能 → 团队' }, mcp: { word: 'MCP', list: 'skills.servers', page: '技能 → MCP → 团队' } }
const SHOWN = 15
const HERE = { mine: '他自己有', installed: '装了', update: '装了，有新版', edited: '装了，他自己改过', no: '还没装' }
const OWN = {
  none: '只在他电脑上', shared: '团队在用', changed: '团队在用，他改过，还没给大家', suggested: '提给管理员了，等他看', returned: '管理员退回了',
  installed: '从团队装的', update: '从团队装的，有新版', edited: '从团队装的，他自己改过', stopped: '团队下架了，还能用', lacks: '只有他能用'
}

export const wordFor = (kind) => KINDS[kind].word
/** In the middle of a sentence, with the words that follow: a Latin word stands apart from Chinese ones. */
const wordIn = (kind, after = '') => (kind === 'mcp' ? ` MCP${after && ' '}${after}` : `技能${after}`)
export const pageOf = (kind) => `“团队会话 → ${KINDS[kind].page}”`
/** As it stands in a sentence. */
export const inQuotes = (kind, { name, title = name }) => `${wordFor(kind)}「${title}」`
/** All there is, on this person's computer (`local`) and in the team (`team`), and whether they are an administrator. @param {Pick<import('./part.mjs').Given, 'ask'>} given @param {Kind} kind */
export const allOf = ({ ask }, kind) => ask(KINDS[kind].list)
export const isInstalled = ({ here }) => here !== 'no' && here !== 'mine'
export const hereWords = ({ here }) => HERE[here]
export const ownWords = ({ state }) => OWN[state] ?? ''
/** What this person reads is called by its title, what is typed by its name. */
export const calledIn = ({ name, title = name }) => (title === name ? name : `${name}（${title}）`)

// ----- which one is meant -----

/** One of the team. @param {{ team: any[] }} all @param {Kind} kind @param {string | undefined} typed its name or its title @param {string} command that it was typed for */
export function sharedCalled({ team }, kind, typed, command) {
  if (!typed) throw new TeamError('usage', `没有写是哪个${wordIn(kind)}。`, [`team ${kind} find`, `team ${kind} ${command} 名字`])
  const wanted = typed.trim().toLowerCase()
  const found = team.find(({ name, title }) => [name, title].some((one) => one.toLowerCase() === wanted))
  if (found) return found
  const near = team.filter(({ name, title }) => [name, title].some((one) => one.toLowerCase().includes(wanted))).map(({ name }) => name)
  const names = near.length > 0 ? near : nearest(typed, team.map(({ name }) => name))
  throw new TeamError('nothing', `团队里没有叫“${inLine(typed, 60)}”的${wordIn(kind)}。`, [...names.slice(0, 3).map((one) => callOf([kind, command, one])), `team ${kind} find   看有哪些`])
}

/** One of this person's own computer, by its name, or a skill also by the folder that it is in. */
export function ownCalled({ local }, kind, typed, { cwd, place }, command) {
  // On another computer something else can have the same name: that one is not here to be read.
  if (place !== 'local') throw new TeamError('failed', `现在只能送 Orca 所在那台电脑上的${wordIn(kind)}，这个会话在另一台电脑上。先把它放到那台电脑上，再在那里送。`)
  if (!typed) throw new TeamError('usage', `没有写是哪个${wordIn(kind)}。`, [`team ${kind} find --own`, `team ${kind} ${command} 名字`])
  const there = local.filter(({ state, key }) => state !== 'taken' && !key.startsWith('away '))
  const named = there.filter(({ name }) => name.toLowerCase() === typed.toLowerCase())
  const found = named.length > 0 ? named : there.filter(({ folders = [] }) => folders.some((folder) => path.relative(folder, path.resolve(cwd, typed)) === ''))
  if (found.length === 1) return found[0]
  if (found.length > 1) throw new TeamError('usage', `叫 ${inLine(typed, 60)} 的有 ${found.length} 个，写它的文件夹。`, found.flatMap(({ folders = [] }) => folders.slice(0, 1)).slice(0, 4).map((folder) => callOf([kind, command, folder])))
  throw new TeamError('nothing', `这台电脑上没有叫“${inLine(typed, 60)}”的${wordIn(kind)}。`, [...nearest(typed, there.map(({ name }) => name)).map((name) => callOf([kind, command, name])), `team ${kind} find --own   看有哪些`])
}

/** One of the team by its id, as the card of a draft is made from that. @param {{ ask: import('./part.mjs').Given['ask'] }} needs @param {Kind} kind */
export async function sharedAt(needs, kind, id) {
  const all = await allOf(needs, kind)
  const one = all.team.find((each) => each.id === id)
  if (!one) throw new TeamError('nothing', `这个${wordIn(kind, '已经不在团队里了')}。`)
  return { one, own: all.local.find((each) => each.id === id) ?? null, isAdmin: all.isAdmin }
}

// ----- what there is -----

export const FIND_OPTIONS = { own: '他电脑上自己有的，和在不在团队里' }

/** @param {Kind} kind @param {{ line: (one: any) => string, facts: (one: any) => (string | false)[] }} how */
export const finding = (kind, { line, facts }) => async (given) => {
  const { words, options } = given
  const all = await allOf(given, kind)
  const wanted = words.join(' ').toLowerCase().split(/\s+/).filter(Boolean)
  const fits = (one) => wanted.every((word) => [one.name, one.title ?? '', one.about, one.owner ?? one.by?.name ?? ''].some((text) => text.toLowerCase().includes(word)))
  const more = '加几个词缩小范围'
  if (options.own) {
    const found = all.local.filter(({ state }) => state !== 'taken').filter(fits)
    const row = (one) => `- ${calledIn(one)}  ${[ownWords(one), one.where, one.why && ['lacks', 'returned'].includes(one.state) && inLine(one.why, 100)].filter(Boolean).join(' · ')}\n    ${inLine(line(one), 140)}`
    const first = found.find(({ state }) => state === 'none')
    return { text: found.length > 0 ? listed(found, SHOWN, row, more) : `他电脑上没有${wanted.length > 0 ? '这样的' : ''}${wordFor(kind)}。`, data: found.map(({ key: _, ...one }) => one), next: first ? [callOf([kind, 'share', first.name, '为什么要放进团队'])] : [] }
  }
  const found = all.team.filter(fits)
  if (found.length === 0) return { text: all.team.length === 0 ? `团队里还没有${wordIn(kind)}。` : `没有找到。团队里一共有 ${all.team.length} 个${wordIn(kind)}。`, data: [], next: all.team.length > 0 ? [`team ${kind} find   看全部`] : [`team ${kind} find --own   他自己有哪些`] }
  const row = (one) => `- ${calledIn(one)}  ${[hereWords(one), one.needed && '人人都要有', `${one.owner} 的`, `第 ${one.version} 版`, one.users.length > 0 && `${one.users.length} 人装着`, ...facts(one)].filter(Boolean).join(' · ')}\n    ${inLine(line(one), 140)}`
  return { text: listed(found, SHOWN, row, more), data: found.map(asData), next: [callOf([kind, 'show', found[0].name])] }
}

/** What a program gets of one of the team. */
export const asData = ({ id, kind, name, title, owner, about, version, note, here, needed, users, scripts, line }) => ({ id, kind, name, title, owner, about, version, note, here, needed, users: users.map((one) => one.name), ...(scripts && { scripts }), ...(line && { line }) })

/** What became of it, version by version. */
export async function historyOf({ ask }, { id }) {
  const versions = await ask('skills.versions', { id })
  const line = ({ version, note, by, publisher, says, line: command }) => `- 第 ${version} 版${note ? `：“${inLine(note, 160)}”` : ''}  ${[by && by !== publisher && `${by} 提的`, publisher ? `${publisher} 发布的` : '随服务器来的', says].filter(Boolean).join(' · ')}${command ? `\n    ${inLine(command, 300)}` : ''}`
  return { text: listed(versions, SHOWN, line, '在面板的“历史”里看'), versions }
}

// ----- for which agents, and where -----

export const HOW_OPTIONS = {
  ai: '<哪种> 只给这种 AI，例如 claude、codex；不写就是装了的全部…',
  project: '<项目> 只在这个项目里用；写 . 就是现在这个文件夹所在的',
  code: '和 --project 一起写：跟着项目的代码走，拉了代码的同事都有',
  computer: '<电脑> 装到他的哪台电脑…'
}
export const HOW_NOTE = '不写装到哪，就照他上次选的；没选过就是：全部 AI、所有项目、这台电脑。回答里会写清楚是哪种。'

const isCalled = (typed) => ({ kind = '', name, place = '' }) => [kind, name, place].some((one) => one !== '' && one.toLowerCase() === typed.trim().toLowerCase())

/** Of the project's own workspaces the one that the command was called in, else the first that Orca has. */
function workspaceCalled({ workspaces }, typed, { place, cwd }) {
  const isIn = ({ folder, place: at }) => {
    const away = path.relative(folder, cwd)
    return at === place && !away.startsWith('..') && !path.isAbsolute(away)
  }
  const around = workspaces.filter(isIn).toSorted((one, other) => other.folder.length - one.folder.length)
  if (typed === '.') {
    if (around.length > 0) return around[0]
    throw new TeamError('nothing', '现在这个文件夹不在 Orca 的任何一个项目里。写项目的名字。', workspaces.slice(0, 3).map(({ project }) => `--project ${project}`))
  }
  const wanted = typed.trim().toLowerCase()
  const found = workspaces.filter(({ project, name }) => project.toLowerCase() === wanted || name.toLowerCase() === wanted)
  if (found.length > 0) return around.find((one) => found.includes(one)) ?? found[0]
  throw new TeamError('nothing', `Orca 里没有叫“${inLine(typed, 40)}”的项目。有：${[...new Set(workspaces.map(({ project }) => project))].slice(0, 12).join('、')}。`)
}

function computersCalled({ computers }, typed) {
  return typed.map((one) => {
    const found = computers.find(isCalled(one))
    if (!found) throw new TeamError('nothing', `他没有叫“${inLine(one, 40)}”的电脑。有：${computers.map(({ name }) => name).join('、')}。`)
    if (!found.isReady) throw new TeamError('person', `${found.name} 现在装不了：${found.why}。`)
    return found
  })
}

/**
 * What was typed about it, as the panel has it; what was not typed is as this person chose it last. Of one that everybody
 * is to have, only the computers are theirs to say.
 * @param {import('./part.mjs').Given} given @param {Kind} kind @param {{ needed: boolean }} one
 * @returns {Promise<{ how: any, isSaid: boolean, said: string }>} `said`: the sentence for the answer, also that nobody chose it
 */
export async function howOf(given, kind, { needed }) {
  const { ask, options, place } = given
  const isSaid = Object.keys(HOW_OPTIONS).some((name) => options[name] !== undefined)
  if (options.code && options.project === undefined) throw new TeamError('usage', '--code 要和 --project 一起写。', [`team ${kind} install 名字 --project . --code`])
  if (options.project !== undefined && options.computer !== undefined) throw new TeamError('usage', '--project 和 --computer 只写一个：项目在哪台电脑上，就装在哪台。')
  const choices = await ask('skills.choices')
  const { last } = choices
  const workspace = options.project === undefined ? null : workspaceCalled(choices, options.project, given)
  if (workspace && kind === 'mcp' && workspace.place !== 'local') throw new TeamError('failed', 'MCP 现在只能装进 Orca 所在那台电脑上的项目。不写 --project，就能装到这台电脑上。')
  const here = choices.computers.find((one) => one.place === place && one.isReady)
  // Nobody has chosen anything yet, or what is recommended: both are the same.
  const isRecommended = last.agents === 'all' && last.computers.join() === 'local'
  const isLast = last.where === 'everywhere' && last.computers.length > 0 && (!here || last.computers.includes(place))
  const computers = workspace ? choices.computers.filter((one) => one.place === workspace.place)
    : options.computer ? computersCalled(choices, options.computer)
      : choices.computers.filter((one) => (isLast ? last.computers.includes(one.place) : one === (here ?? choices.computers[0])))
  const gone = computers.find(({ isReady }) => !isReady)
  if (gone) throw new TeamError('person', `${gone.name} 现在装不了：${gone.why}。${options.computer ? '' : '这是他上次选的那台。'}`, choices.computers.filter(({ isReady }) => isReady).slice(0, 3).map(({ name }) => `--computer ${name}`))
  const there = computers[0].agents.filter((one) => kind === 'skill' || computers[0].withServers.includes(one.kind))
  const agents = options.ai ? options.ai.map((typed) => {
    const found = there.find(isCalled(typed))
    if (!found) throw new TeamError('nothing', `${computers[0].name} 上没有装“${inLine(typed, 30)}”，或者它用不了${wordIn(kind)}。有：${there.map((one) => one.kind).join('、')}。`)
    return found
  }) : last.agents === 'all' ? [] : there.filter((one) => last.agents.includes(one.kind))
  const chosen = { agents: agents.length > 0 ? agents.map((one) => one.kind) : 'all', where: workspace ? { workspaceId: workspace.id, git: options.code ? 'code' : 'mine' } : 'everywhere', computers: computers.map((one) => one.place) }
  const how = needed ? forAll(chosen) : chosen
  return { how, isSaid, said: `装到：${howWords(how, choices)}。${needed ? '团队定的，人人都要有，能选的只有哪台电脑。' : isSaid ? '' : `（没有说装到哪，用的是${isLast && !isRecommended ? '他上次选的' : '推荐的'}装法；要换就加 --ai、--project 或 --computer 再放一次。）`}` }
}

const agentsOn = ({ computers }, places) => computers.filter(({ place }) => places.includes(place)).flatMap(({ agents }) => agents)

/** In few words, by the names that these have now. */
function howWords({ agents, where, computers }, choices) {
  const workspace = typeof where === 'object' ? choices.workspaces.find(({ id }) => id === where.workspaceId) : null
  const named = (kind) => agentsOn(choices, computers).find((one) => one.kind === kind)?.name ?? kind
  return [
    agents === 'all' ? '全部 AI' : agents.map(named).join('、'), workspace ? `只在 ${workspace.project}${where.git === 'code' ? '，跟代码走' : ''}` : '所有项目',
    choices.computers.filter(({ place }) => computers.includes(place)).map(({ name }) => name).join('、')
  ].join(' · ')
}

/** For the card of a draft: what an agent has said about where, only as far as there is such a thing, and its words. @param {any} said @param {{ needed: boolean }} one that it is about */
export async function checkedHow({ ask }, said, { needed }) {
  const how = needed && said ? forAll(said) : said
  const choices = await ask('skills.choices')
  const workspace = typeof how?.where === 'object' ? choices.workspaces.find(({ id }) => id === how.where?.workspaceId) : null
  if (how?.where !== 'everywhere' && !workspace) throw new TeamError('nothing', '没有找到要装进去的那个项目。')
  const places = workspace ? [workspace.place] : Array.isArray(how.computers) ? how.computers : []
  if (places.length === 0 || places.some((place) => !choices.computers.some((one) => one.place === place && one.isReady))) throw new TeamError('nothing', '要装到的那台电脑现在不在，或者没连上。')
  const agents = Array.isArray(how.agents) ? how.agents.filter((kind) => agentsOn(choices, places).some((one) => one.kind === kind)) : 'all'
  if (agents.length === 0) throw new TeamError('nothing', '那台电脑上没有这几种 AI。')
  const checked = { agents, where: workspace ? { workspaceId: workspace.id, git: how.where.git === 'code' ? 'code' : 'mine' } : 'everywhere', computers: places }
  return { how: checked, words: howWords(checked, choices) }
}

/** How it went on each computer. Nowhere is no answer but an error. @param {{ name: string, text: string | null }[]} done @returns {string} where it did not work, '' where it did everywhere */
export function notEverywhere(done, what) {
  const bad = done.filter(({ text }) => text !== null).map(({ name, text }) => `${name}：${inLine(text, 200)}`).join('；')
  if (done.length > 0 && done.every(({ text }) => text !== null)) throw new TeamError('failed', `${what}：${bad}。`)
  return bad && `有的电脑没有成：${bad}`
}

// ----- what goes to others about them -----

/**
 * Why something is to be in the team, or no longer: that stands in a draft on this computer first, and is read by others
 * after that. So it is looked through before there is a draft, wherever the words are from. @returns {string} the words
 */
export function requireNoSecret(text) {
  if (lookThrough(text).isSecret) throw new TeamError('usage', '写的话里有一处像密钥，没有存下来。只写去哪里拿，不写密钥本身。')
  return text
}

/** For the card of such a draft: what in the words may be a key, and most likely is the name of a commit or a session. With their press this person says that it is no key. @param {string} press what the button says */
export function withDoubts(text, press) {
  const { doubts } = lookThrough(requireNoSecret(text))
  return doubts.length === 0 ? { doubts, facts: [], press } : { doubts, facts: [{ name: '话里这一处像密码，看一眼', value: `${doubts.join('、')}。是提交号、会话号这类的，就照原样发` }], press: press.startsWith(SEEN) ? press : `${SEEN}${press}` }
}
export const SEEN = '看过了，不是密码，'

/**
 * The same before they go out, as this person may have changed them in the draft. A key is taken out of it as well, so that
 * they can go on from there; what may be one, and was not on the card, is shown on it first. @param {string} text @param {string[]} seen
 */
export function requireNoneLeft(text, seen) {
  const { isSecret, doubts } = lookThrough(text)
  if (isSecret) throw new TeamError('failed', '写的话里有一处像密钥，没有发，已经从草稿里去掉了。看一眼，没问题就再点一次', [], { text: withoutSecret(text) })
  const anew = doubts.find((one) => !seen.includes(one))
  if (anew) throw new TeamError('failed', `写的话里 ${anew} 像密码，还没有发。是提交号、会话号这类的，再点一次就照原样发`)
}

const FILE = '<路径> 要写的话在这个 UTF-8 文件里'
const exampleOf = (kind) => (kind === 'mcp' ? 'log-search' : 'weekly-report')

/** That one does not work, to the administrators and to whoever it is from. @param {Kind} kind @returns {import('./part.mjs').Command} */
export const troubleCommand = (kind) => ({
  name: 'trouble', also: ['bad', '不好用'], use: '不好用，告诉管理员和写它的人。', args: '<名字> "停在哪一步、出了什么"', takesText: true, options: { file: FILE }, does: 'drafts', examples: [`team ${kind} trouble ${exampleOf(kind)} --file 问题.md`, `team ${kind} trouble ${exampleOf(kind)} -- "第 2 步停了：在 Windows 上找不到命令"`],
  async run(given) {
    const { words: [typed, ...rest] } = given
    const one = sharedCalled(await allOf(given, kind), kind, typed, 'trouble')
    return given.draft({ kind: `${kind}.trouble`, text: await given.text(rest.join(' ') || undefined), params: { id: one.id } })
  }
})

/** Nobody new gets it; who has it keeps it. Taking it from everybody's computer is for the panel alone. @param {Kind} kind @returns {import('./part.mjs').Command} */
export const stopCommand = (kind) => ({
  name: 'stop', also: ['unshare', '下架'], use: '从团队里下架。只有管理员能，要写一句为什么。', args: '<名字> "为什么下架"', takesText: true, options: { file: FILE }, does: 'drafts', examples: [`team ${kind} stop ${exampleOf(kind)} --file 为什么.md`, `team ${kind} stop ${exampleOf(kind)} -- "第 2 版会清错库"`],
  notes: [`装着的人照样能用，不再更新。要从他们的电脑上拿走，他自己在${pageOf(kind)}里点它的 ⋯ → 下架。`],
  async run(given) {
    const { words: [typed, ...rest] } = given
    const one = sharedCalled(await allOf(given, kind), kind, typed, 'stop')
    return given.draft({ kind: `${kind}.stop`, text: requireNoSecret(await given.text(rest.join(' ') || undefined)), params: { id: one.id } })
  }
})

/** @param {Kind} kind @returns {Record<string, import('./part.mjs').DraftKind>} */
export const commonDrafts = (kind) => ({
  [`${kind}.trouble`]: {
    name: `说一个${wordIn(kind, '不好用')}`,
    async card({ params: { id } }, needs) {
      const { one } = await sharedAt(needs, kind, id)
      return { about: `trouble ${id}`, title: `说${inQuotes(kind, one)}不好用`, to: `团队的管理员${one.ownerId && !one.mine ? `，和写它的 ${one.owner}` : ''}`, press: '告诉他们', sends: { id } }
    },
    async send({ text, sends: { id } }, { ask }) {
      await ask('skills.trouble', { id, words: text })
      return '告诉管理员了'
    }
  },
  [`${kind}.stop`]: {
    name: `下架${wordIn(kind)}`,
    async card({ text, params: { id } }, needs) {
      const { doubts, facts, press } = withDoubts(text, '下架')
      const { one, isAdmin } = await sharedAt(needs, kind, id)
      if (!isAdmin) throw new TeamError('person', `只有管理员能下架。它不好用的话，用 ${callOf([kind, 'trouble', one.name, '出了什么'])} 告诉管理员。`)
      return { about: `stop ${id}`, title: `下架${inQuotes(kind, one)}`, to: '全团队', facts, effects: [one.users.length > 0 ? `${one.users.length} 个人装着，照样能用，不再更新` : '没有人装着'], press, sends: { id, title: one.title, doubts } }
    },
    async send({ text, sends: { id, title, doubts } }, { ask }) {
      requireNoneLeft(text, doubts)
      const { failed: [bad] } = await ask('skills.stop', { ids: [id], why: text, isAway: false })
      if (bad) throw new Error(bad.text)
      return `${title} 下架了`
    }
  }
})

/** What waits for this person about them, for `team todo`. @param {Kind} kind */
export const todoOf = (kind) => async ({ look }) => {
  const all = await look(KINDS[kind].list)
  if (!all) return []
  const [word, page] = [wordFor(kind), pageOf(kind)]
  return [
    ...(all.isAdmin ? all.waiting : []).map((one) => ({ urgency: 'asked', at: one.at, text: `${one.by ? `${one.by.name} 提了` : '整理会话的 AI 提了'}${word} ${one.title}${one.against > 0 ? ' 的新版' : ''}，等他在${page}里看`, quote: inLine(one.why, 200) })),
    ...all.own.filter(({ state }) => state === 'returned').map((one) => ({ urgency: 'returned', at: one.at, text: `${one.decider ?? '管理员'} 退回了他提的${word} ${one.title}`, quote: inLine(one.said, 200), next: callOf([kind, 'show', one.name]) })),
    ...(all.wanted ?? []).map((one) => ({ urgency: 'other', text: `团队要大家都有的 ${one.title}${one.isUpdate ? ' 有新版' : ' 还没装'}，等他在“待办”里点${one.why ? `（${inLine(one.why, 100)}）` : ''}` })),
    ...all.team.flatMap((one) => (one.troubles ?? []).map(({ by, at, text }) => ({ urgency: 'returned', at, text: `${by} 说${word} ${one.title} 不好用`, quote: inLine(text, 200), next: callOf([kind, 'show', one.name]) }))),
    ...all.local.filter(({ state }) => state === 'update').map((one) => ({ urgency: 'update', text: `${word} ${calledIn(one)} 有新版`, next: callOf([kind, 'update', one.name]) }))
  ]
}
