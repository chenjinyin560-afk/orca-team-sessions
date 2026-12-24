/** `team defect`: the defects in Feishu Project, as this person sees them with their own login, and what an agent writes down for them there. */
import { defectDrafts } from './defect-drafts.mjs'
import { defectFirst, iterationCalled, openDefects, refOf, row, running } from './defect-find.mjs'
import { defectInFull } from './defect-text.mjs'
import { inLine, listed } from './output.mjs'
import { TeamError } from './part.mjs'

const FILE = '<路径> 要写的话在这个 UTF-8 文件里'
const FILL = '<栏目=值> 飞书要求先填的…'
const [SHOWN, MOST] = [12, 40]

/** How people say it: each of these is what the space calls a status. */
const SAYINGS = [[/^(改好了?|修好了?|修复了?|已修复|已解决|解决了?|fixed|resolved)$/i, /fixed|resolved|已修复|已解决/i], [/^(关(掉|闭|单)?|通过|close[d]?|done)$/i, /closed?|已关闭|关闭/i], [/^(退回|重开|重新打开|没修好|re-?open(ed)?)$/i, /re-?open|重新打开|退回/i], [/^(延期|推迟|以后再说|delay(ed)?)$/i, /delay|延期|推迟/i]]

const moveLines = (number, moves) => moves.map(({ to }) => `team defect status ${number.slice(-4)} "${to.name}"`)

/** Which of the ways that Feishu offers now leads there. */
function moveTo(typed, { from, moves }, number) {
  const wanted = typed.trim().toLowerCase()
  const called = ({ to }) => to.name.toLowerCase()
  const saying = SAYINGS.find(([said]) => said.test(wanted))?.[1]
  const found = [moves.filter((one) => called(one) === wanted), moves.filter((one) => called(one).startsWith(wanted)), moves.filter((one) => called(one).includes(wanted)), saying ? moves.filter((one) => saying.test(called(one))) : []].find(({ length }) => length > 0) ?? []
  if (found.length === 1 || (found.length > 1 && saying)) return found[0]
  if (from.name.toLowerCase() === wanted || (saying?.test(from.name) && found.length === 0)) throw new TeamError('usage', `它现在就是 ${from.name}，不用改。`)
  throw new TeamError('usage', moves.length === 0 ? `它现在是 ${from.name}，飞书没有给出能改成的状态。` : `它现在是 ${from.name}，不能改成“${inLine(typed)}”。能改成的是：${moves.map(({ to }) => to.name).join('、')}。`, moveLines(number, moves).slice(0, 4))
}

/** What the space wants to know first, from what was typed as `名字=值`, by its keys. */
async function filledIn({ ask, look }, space, asks, typed, again) {
  const given = Object.fromEntries((typed ?? []).map((one) => {
    const at = one.indexOf('=')
    return at > 0 ? [one.slice(0, at).trim(), one.slice(at + 1).trim()] : [one.trim(), '']
  }))
  const strange = Object.keys(given).filter((name) => !asks.some((one) => one.name === name))
  if (strange.length > 0) throw new TeamError('usage', `没有“${inLine(strange[0])}”这一栏。${asks.length > 0 ? `能填的是：${asks.map(({ name }) => name).join('、')}。` : '这里什么都不用填。'}`)
  const lacking = []
  const filled = []
  for (const { key, name, isRole, isNeeded, kind, choices = [], value = '' } of asks) {
    const said = given[name]
    if (said === undefined) {
      if (value) filled.push({ key, isRole, kind, value })
      else if (isNeeded) lacking.push({ name, kind, choices })
      continue
    }
    if (kind === 'other') throw new TeamError('person', `“${name}”这一栏只能在飞书里填。请他在飞书里打开这张单填好，再回来。`)
    const found = kind === 'choice' ? choices.find((one) => one.name === said) : kind === 'person' ? (await look('feishu.project.people', { space, name: said }))?.find((one) => one.name === said)
      : kind === 'iteration' ? (await ask('feishu.project.iterations', {})).iterations.find((one) => one.name === said) : { id: said }
    if (!found) throw new TeamError('usage', `“${name}”里没有“${inLine(said)}”。${choices.length > 0 ? `能选的是：${choices.map((one) => one.name).join('、')}。` : ''}`)
    filled.push({ key, isRole, kind, value: found.key ?? found.id })
  }
  const stuck = lacking.find(({ kind }) => kind === 'other')
  if (stuck) throw new TeamError('person', `飞书要先填“${stuck.name}”，这一栏只能在飞书里填。请他在飞书里打开这张单填好，再回来。`)
  if (lacking.length > 0) {
    throw new TeamError('usage', ['飞书要先填这几栏：', ...lacking.map(({ name, choices }) => `  ${name}${choices.length > 0 ? `：${choices.map((one) => one.name).join('、')}` : ''}`), '不知道填什么就问他，不要猜。'].join('\n'), [`${again} ${lacking.map(({ name, choices }) => `--fill "${name}=${choices[0]?.name ?? '…'}"`).join(' ')}`])
  }
  return filled
}

/** The way to a status, with all that is to be filled in for it. */
async function changeTo(given, ref, typed) {
  const moves = await given.ask('cli.defect.moves', { ref })
  const move = moveTo(typed, moves, ref.number)
  const asks = await given.ask('cli.defect.asks', { ref, move })
  return { id: move.id, filled: await filledIn(given, ref.space, asks, given.options.fill, `team defect status ${ref.number.slice(-4)} "${move.to.name}"`) }
}

const asFiles = (given, paths) => Promise.all(paths.map(async (path) => {
  const { name, data } = await given.file(path)
  return { name, data: data.toString('base64') }
}))

async function mine({ ask }) {
  const all = await openDefects(ask)
  const [waiting, reported] = [all.filter(({ isMine }) => isMine), all.filter(({ isReported, isMine }) => isReported && !isMine)]
  const byHurry = (one, other) => Number(other.isBack) - Number(one.isBack) || other.updatedAt - one.updatedAt
  const block = (title, some, more) => (some.length === 0 ? [] : [`${title}（${some.length} 张）：`, listed(some.toSorted(byHurry), SHOWN, row, more), ''])
  if (waiting.length + reported.length === 0) return { text: '进行中的迭代里，没有等他处理的缺陷，也没有他提的还没关的。', data: { waiting: [], reported: [] }, next: ['team defect list   看有哪些迭代'] }
  return {
    text: [...block('等他处理的', waiting, 'team defect list "迭代的名字"'), ...block('他提的、还没关的', reported, 'team defect list "迭代的名字"')].join('\n'),
    data: { waiting, reported }, next: [`team defect show ${(waiting[0] ?? reported[0]).number.slice(-4)}   看一张`]
  }
}

async function list({ ask, words: [typed], options }) {
  const some = typed === undefined ? await running(ask) : null
  if (some && some.length !== 1) {
    if (some.length === 0) throw new TeamError('nothing', '没有进行中的迭代。', ['team setup   看飞书项目连好没有'])
    return { text: ['进行中的迭代：', ...some.map(({ name, open, mine: own, doneOn }) => `- ${inLine(name, 60)}：没关的 ${open} 张，等他的 ${own} 张${doneOn ? `，到 ${doneOn}` : ''}`)].join('\n'), data: some, next: [`team defect list "${inLine(some[0].name, 60)}"`] }
  }
  const { iteration, defects, more } = await iterationCalled(ask, typed ?? some[0].name)
  const wanted = defects.filter((one) => (options.all || !one.isDone) && (options.state === undefined || one.state.toLowerCase().includes(options.state.toLowerCase())) && (options.of === undefined || [one.waitsFor, one.fixedBy, one.reportedBy].some((who) => who.includes(options.of))))
  if (wanted.length === 0) return { text: `「${inLine(iteration.name, 60)}」里没有${options.all || options.state || options.of ? '这样的' : '还没关的'}缺陷。`, data: [] }
  return { text: [`「${inLine(iteration.name, 60)}」${options.all ? '全部' : '还没关的'}（${wanted.length} 张${more ? '，单子太多，没有读全' : ''}）：`, listed(wanted, MOST, row, '加 --state 或 --of 缩小范围')].join('\n'), data: wanted, next: [`team defect show ${wanted[0].number.slice(-4)}`] }
}

async function show(given) {
  const { text, data, page } = await defectInFull(given, await refOf(given, given.words[0]))
  const number = page.number.slice(-4)
  return { text, data, next: page.isDone ? [] : [`team defect done ${number} --file 说明.md   改好了：怎么改的、怎么测，评论和状态一起放成草稿`, `team defect comment ${number} --file 说明.md`] }
}

async function comment(given) {
  const { ref, rest } = await defectFirst(given)
  return given.draft({ kind: 'defect.write', text: await given.text(rest.join(' ') || undefined), params: { ref } })
}

async function changeStatus(given) {
  const { ref, rest } = await defectFirst(given)
  if (rest.length === 0) {
    const { from, moves } = await given.ask('cli.defect.moves', { ref })
    return { text: `它现在是 ${from.name}。能改成：${moves.map(({ to }) => to.name).join('、') || '（飞书没有给出）'}。`, data: { from, moves }, next: moveLines(ref.number, moves).slice(0, 4) }
  }
  return given.draft({ kind: 'defect.write', params: { ref, move: await changeTo(given, ref, rest.join(' ')) } })
}

async function done(given) {
  const { ref, rest } = await defectFirst(given)
  const [text, move] = await Promise.all([given.text(rest.join(' ') || undefined), changeTo(given, ref, given.options.status ?? 'fixed')])
  return given.draft({ kind: 'defect.write', text, params: { ref, move } })
}

async function note(given) {
  const { ref, rest } = await defectFirst(given)
  const [page, text] = await Promise.all([given.ask('feishu.project.defect', ref), given.text(rest.join(' ') || undefined)])
  if (!page.canEdit) throw new TeamError('nothing', '这个空间的缺陷没有备注这一栏，写成评论吧。', [`team defect comment ${ref.number.slice(-4)} "…"`])
  return given.draft({ kind: 'defect.note', text, params: { ref } })
}

async function attach(given) {
  const { ref, rest } = await defectFirst(given)
  if (rest.length === 0) throw new TeamError('usage', '没有写要传哪个文件。', ['team defect attach 0003 ./截图.png'])
  return given.draft({ kind: 'defect.attach', ...(typeof given.options.say === 'string' && { text: given.options.say }), files: await asFiles(given, rest), params: { ref } })
}

async function create(given) {
  const { words: [title], options, ask, look, here } = given
  if (!title) throw new TeamError('usage', '没有写标题。标题一句话：在哪里、做什么、出了什么。', ['team defect new "用谷歌登录后点个人中心报 500" --file 步骤.md'])
  const text = await given.text(given.input !== undefined ? '-' : given.words[1])
  const iteration = typeof options.iteration === 'string' ? (await iterationCalled(ask, options.iteration)).iteration : null
  const about = typeof options.about === 'string' ? options.about : undefined
  const card = await ask('cli.defect.draft', { title, note: text, ...(about && { about }), ...(iteration && { iteration: iteration.id, space: iteration.space }), ...(options.fixer && { fixer: { name: options.fixer } }), ...(options.severity && { severity: options.severity }) })
  if (card.made) return { text: `这件事开过单了：${card.made.number}「${inLine(card.made.title)}」，现在是 ${card.made.state || '刚开的'}。${card.made.link}`, data: card.made, next: [`team defect show ${card.made.number.slice(-4)}`] }
  const severity = card.severities.find((one) => (options.severity ? one.name === options.severity : one.id === card.severity))
  if (options.severity && !severity) throw new TeamError('usage', `没有“${inLine(options.severity)}”这个严重程度。能选的是：${card.severities.map(({ name }) => name).join('、')}。`)
  if (options.fixer && !card.fixer) throw new TeamError('nothing', `没有找到叫“${inLine(options.fixer)}”的人。写全他在飞书里的名字，或者不写，让他在草稿里选。`, card.people.slice(0, 3).map(({ name }) => `--fixer ${name}`))
  const filled = await filledIn({ ask, look }, card.space, card.asks, options.fill, `team defect new "${inLine(title, 60)}" …`)
  return given.draft({
    kind: 'defect.new', text, files: await asFiles(given, options.picture ?? []),
    // Without anything that it is about, it is told from others by who asked and its title: said twice, it is one.
    params: { about: about ?? (here.session ? `${here.session.sourceId} ${title.trim()}`.slice(0, 200) : ''), space: card.space, title: title.trim(), iteration: card.iteration, severity: severity?.id ?? '', fixer: card.fixer?.key ?? null, filled }
  })
}

const READS = [...['account', 'iterations', 'defects', 'defect', 'people', 'todo'].map((name) => `feishu.project.${name}`), ...['find', 'read', 'moves', 'asks', 'draft'].map((name) => `cli.defect.${name}`)]

/** @type {import('./part.mjs').Part} */
export const defect = {
  name: 'defect', also: ['defects', 'bug', 'bugs', 'issue', '缺陷', '单子'], about: '飞书里的缺陷单',
  asks: READS,
  // What stands in Feishu Project is read with this person's login on the computer of their Orca, and goes to the other one by the team server, which keeps nothing of it.
  asksFar: READS,
  commands: [
    { name: 'show', also: ['view', 'get', 'read', '看'], use: '一张单的全部：正文、评论、图、等谁、能改成什么。', args: '[单号]', options: { full: '正文和评论不截短' }, does: 'reads', run: show, examples: ['team defect show 0003', 'team defect show', 'team defect show https://project.feishu.cn/demo/issue/detail/5012340003'], notes: ['单号写最后四位就行。不写，就是这个会话接过的那张。', '图会取到这台电脑上，回答里有路径，先看图再动手。'] },
    { name: 'mine', also: ['me', 'my', '我的'], use: '等他处理的，和他提的还没关的。', does: 'reads', run: mine, examples: ['team defect mine'] },
    { name: 'list', also: ['ls', 'all', '列表'], use: '有哪些迭代，或者一个迭代里的单。', args: '[迭代]', options: { state: '<状态> 只看这个状态的', of: '<人> 只看和他有关的', all: '关掉的也列' }, does: 'reads', run: list, examples: ['team defect list', 'team defect list "2.8" --of 小周'] },
    { name: 'done', also: ['fixed', 'finish', '改好了'], use: '改好了：评论和状态一起放成一份草稿。', args: '[单号] "怎么改的、怎么测"', takesText: true, options: { file: FILE, status: '<状态> 不改成 Fixed，改成别的', fill: FILL }, does: 'drafts', run: done, examples: ['team defect done 0003 --file 说明.md', 'team defect done 0003 -- "回调里少了一次判空，已补上。测：用谷歌登录，点个人中心。"'], notes: ['没有部署，就不要写“可以复测”。没有验证过的，照实写没有验证。'] },
    { name: 'comment', also: ['say', 'reply', '评论'], use: '写一条评论。', args: '[单号] "要写的话"', takesText: true, options: { file: FILE }, does: 'drafts', run: comment, examples: ['team defect comment 0003 --file 说明.md', 'team defect comment 0003 -- "@小周 复现不出来，是哪个浏览器？"'], notes: ['写 @名字，飞书会通知他。'] },
    { name: 'status', also: ['state', 'move', '状态'], use: '改状态；不写状态，就看能改成哪些。', args: '[单号] [状态]', options: { fill: FILL }, does: 'drafts', run: changeStatus, examples: ['team defect status 0003', 'team defect status 0003 fixed'] },
    { name: 'note', also: ['备注'], use: '在正文（备注）最后补一段。', args: '[单号] "要补的话"', takesText: true, options: { file: FILE }, does: 'drafts', run: note, examples: ['team defect note 0003 --file 补充.md', 'team defect note 0003 -- "补充：只有第一次登录会这样。"'] },
    { name: 'new', also: ['create', 'add', '开单'], use: '开一张新的。', args: '"标题" --file <正文>', options: { file: `${FILE}：步骤、预期、实际`, picture: '<路径> 截图…', iteration: '<迭代> 不写就是他正在做的那个', severity: '<严重程度>', fixer: '<人> 指给谁修', about: '<一件事> 同一件事只开一张', fill: FILL }, does: 'drafts', run: create, examples: ['team defect new "谷歌登录后点个人中心报 500" --file 步骤.md --fixer 小李'], notes: ['正文分三段写：步骤、预期、实际。看图写得出来的自己写，看不出来的问他。'] },
    { name: 'attach', also: ['upload', '附件'], use: '传图或文件上去。', args: '[单号] <文件…>', options: { say: '<一句话> 说明是什么' }, does: 'drafts', run: attach, examples: ['team defect attach 0003 ./修好以后.png'] }
  ],
  drafts: defectDrafts,
  async todo({ look }) {
    const todo = await look('feishu.project.todo')
    if (!todo) return []
    return [
      ...todo.defects.map(({ number, title, severity, isBack, state, last, since }) => ({
        urgency: /致命|阻塞|blocker|critical/i.test(severity) ? 'fatal' : isBack ? 'returned' : 'other', at: since,
        text: `缺陷 ${number.slice(-4)}「${inLine(title, 60)}」${isBack ? '退回来了' : `等他处理（${state}）`}`, ...(last && { quote: `${last.by.name}：${inLine(last.text, 160)}` }), next: `team defect show ${number.slice(-4)}`
      })),
      ...todo.asked.map(({ change: { number, title, by, at } }) => ({ urgency: 'colleague', at, text: `${by?.name ?? '有人'} 在缺陷 ${number.slice(-4)}「${inLine(title, 60)}」里 @ 了他`, next: `team defect show ${number.slice(-4)}` })),
      ...(todo.rest > 0 ? [{ urgency: 'other', text: `另有 ${todo.rest} 张缺陷等他，不急`, next: 'team defect mine' }] : [])
    ]
  },
  async setup({ look }) {
    const account = await look('feishu.project.account', {})
    const name = '登录飞书项目（看缺陷、写评论）'
    if (!account) return [{ name, state: 'cannot', said: '这一版的插件还没有缺陷这一块' }]
    if (account.is === 'in') return [{ name, state: 'done', said: `登的是 ${account.me.name}` }]
    if (account.is === 'asked') return [{ name, state: 'waits', person: `用浏览器打开这个链接，点“同意”：${account.address}（上面的码是 ${account.code}）`, agent: 'team setup' }]
    if (account.is === 'getting') return [{ name, state: 'waits', said: '正在下载飞书项目的工具，一两分钟', agent: 'team setup' }]
    if (account.is === 'unreachable') return [{ name, state: 'cannot', said: account.why }]
    return [{ name, state: 'missing', said: account.is === 'over' ? '登录到期了' : '还没有登录', person: '在“团队会话”里点“飞书 → 账号 → 登录飞书”，用飞书扫出来的码，或者在浏览器里打开，点“同意”', agent: 'team setup feishu' }]
  }
}
