/**
 * `team skill`: the skills of the team. What is done with them is in `host/skills/` and `src/skills/`. A command reads, and
 * looks through what is to go out; whatever it would change waits for this person as a draft, with all on it that would
 * run on a computer and that they have not seen. Whether it goes into the team or to the administrators, the server says.
 */
import { cardForTeam, saidForTeam } from './for-team.mjs'
import { inLine, listed, plain, shortened } from './output.mjs'
import { TeamError } from './part.mjs'
import {
  allOf, asData, calledIn, checkedHow, commonDrafts, finding, FIND_OPTIONS, hereWords, historyOf, howOf, HOW_NOTE, HOW_OPTIONS, inQuotes, isInstalled, notEverywhere, ownCalled, ownWords, pageOf, requireNoneLeft, requireNoSecret, SEEN, sharedAt, sharedCalled, stopCommand,
  todoOf, troubleCommand, withDoubts
} from './team-things.mjs'
import { callOf } from './words.mjs'

const MAIN = 'SKILL.md'
/** Of what somebody has to look at before they press: so many files, and so much of each. The page has all of it. */
const [MOST_FILES, MOST_OF_ONE] = [4, 1_500]
const FROM_TEAM = ['installed', 'update', 'edited', 'stopped']

const find = finding('skill', { line: ({ about }) => about, facts: ({ scripts, runsAtOnce }) => [scripts.length > 0 && `会运行 ${scripts.length} 个脚本`, runsAtOnce && '一打开就运行命令'] })

// ----- one of them -----

/** One of the team, or one that this person has on their computer alone. */
function calledEither(all, typed) {
  const isIt = ({ name, title = name }) => typed !== undefined && [name, title].includes(typed)
  const own = all.team.some(isIt) ? null : all.local.find((one) => isIt(one) && one.state !== 'taken')
  return own ? { own, one: null } : { own: null, one: sharedCalled(all, 'skill', typed, 'show') }
}

async function show(given) {
  const { ask, said, words: [typed], options } = given
  const all = await allOf(given, 'skill')
  const { own, one } = calledEither(all, typed)
  if (one && options.history) {
    const { text, versions } = await historyOf(given, one)
    return { text: `${calledIn(one)} 的每一版，新的在前：\n${text}`, data: versions }
  }
  const files = await ask('skills.files', own ? { key: own.key } : { id: one.id })
  const [who, name] = own ? [own.by?.name ?? '他自己', own.name] : [one.owner, one.name]
  if (typeof options.file === 'string') {
    const file = files.find(({ path }) => path === options.file.replace(/^\.\//, ''))
    if (!file) throw new TeamError('nothing', `里面没有“${inLine(options.file, 80)}”。有：${files.map(({ path }) => path).slice(0, 20).join('、')}。`)
    return { text: file.text === null ? `${file.path} 不是文字，看不了。` : said(`${name} 里的 ${file.path}，${who} 写的`, file.text, options.full ? 60_000 : undefined), data: file }
  }
  const lines = own ? own.lines : all.local.find(({ id }) => id === one.id)?.lines ?? []
  const facts = own ? [ownWords(own), own.where] : [hereWords(one), one.needed && '人人都要有', `第 ${one.version} 版`, `${one.users.length} 人装着`]
  const more = [
    own?.state === 'returned' && `管理员退回了：${inLine(own.why ?? '', 300)}`, one?.runsAtOnce && `一打开 ${MAIN} 就会执行里面的命令。`, one?.asksNothingFor && `用这些工具时不再问人：${inLine(one.asksNothingFor, 200)}。`, one?.needs && `要先有：${inLine(one.needs, 200)}。`,
    one?.source && `来源：${inLine(one.source, 200)}。`, one?.note && `这一版改了什么：“${inLine(one.note, 300)}”`, lines.length > 0 && `装在：${lines.map(({ computer, words }) => `${computer}（${words}）`).join('；')}。`
  ].filter(Boolean)
  const main = files.find(({ path }) => path === MAIN)?.text ?? ''
  const script = files.find((file) => file.runs)
  return {
    text: [
      `${calledIn(own ?? one)}  ${facts.filter(Boolean).join(' · ')}`, ...more, `里面有 ${files.length} 个文件：${files.slice(0, 20).map(({ path, runs }) => `${path}${runs ? '（会运行）' : ''}`).join('、')}${files.length > 20 ? ' ……' : ''}`, '',
      said(`${MAIN}，${who} 写的`, main, options.full ? 60_000 : undefined)
    ].join('\n'),
    data: { ...(own ? { name, about: own.about, state: own.state, where: own.where, folders: own.folders } : asData(one)), files: files.map(({ path, runs, size }) => ({ path, runs, size })), text: main },
    next: [
      ...(script ? [`${callOf(['skill', 'show', name, '--file', script.path])}   看它会运行什么`] : []),
      ...(own ? (['none', 'returned'].includes(own.state) ? [callOf(['skill', 'share', name, '为什么要放进团队'])] : []) : one.here === 'no' ? [callOf(['skill', 'install', name])] : one.here === 'update' ? [callOf(['skill', 'update', name])] : [])
    ]
  }
}

// ----- on this person's computers -----

const inFull = (text) => `${shortened(plain(text), MOST_OF_ONE)}${[...text].length > MOST_OF_ONE ? '\n（没有全部显示）' : ''}`

/** What would run, as it is written. @param {{ files: any[], changes: any[] }} look `changes`: of one that is here already only what is different */
function whatRuns({ files, changes, runs: why }, isUpdate) {
  const all = isUpdate ? changes.filter(({ runs, path }) => runs || path === MAIN).map(({ path, how, lines }) => ({ name: `${path}（${how}）`, value: inFull(lines.join('\n') || how) }))
    : files.filter(({ runs, path }) => runs || (why && path === MAIN)).map(({ path, runs, text }) => ({ name: `${path}${runs ? ' 会运行' : ''}`, value: inFull(text ?? '不是文字，看不了') }))
  return [...all.slice(0, MOST_FILES), ...(all.length > MOST_FILES ? [{ name: '另外', value: `还有 ${all.length - MOST_FILES} 个，在${pageOf('skill')}里点开它看` }] : [])]
}

async function install(given) {
  const all = await allOf(given, 'skill')
  const one = sharedCalled(all, 'skill', given.words[0], 'install')
  if (one.here === 'mine') return { text: `${calledIn(one)} 他自己就有，和团队里的一样。`, data: asData(one) }
  const { how, isSaid, said } = await howOf(given, 'skill', one)
  if (isInstalled(one) && (!isSaid || one.needed)) {
    const { lines = [] } = all.local.find(({ id }) => id === one.id) ?? {}
    return { text: `已经装着了：${lines.map(({ computer, words: at }) => `${computer}（${at}）`).join('；')}。${useIt(one.name)}`, data: asData(one), next: one.here === 'update' ? [callOf(['skill', 'update', one.name])] : [] }
  }
  const put = await given.draft({ kind: 'skill.install', params: { id: one.id, how } })
  return { ...put, text: `${put.text}\n${said}`, next: [...(put.next ?? []), `${callOf(['skill', 'show', one.name])}   只用这一次的话，看了照着做就行，不用装`] }
}

const useIt = (name) => `Claude 里叫 /${name}，Codex 里叫 $${name}。`

async function update(given) {
  const { words: [typed] } = given
  const all = await allOf(given, 'skill')
  const wanted = typed ? [sharedCalled(all, 'skill', typed, 'update')] : all.team.filter(({ here }) => here === 'update')
  if (wanted.length === 0) return { text: '装着的技能都是最新的。', data: [] }
  const [only] = wanted
  if (typed && only.here !== 'update') return { text: only.here === 'no' ? `${calledIn(only)} 还没有装。` : `${calledIn(only)} 已经是最新的，第 ${only.version} 版${only.here === 'edited' ? '，他自己改过' : ''}。`, data: asData(only), next: only.here === 'no' ? [callOf(['skill', 'install', only.name])] : [] }
  const answers = []
  for (const { id } of wanted) answers.push(await given.draft({ kind: 'skill.update', params: { id } }))
  return answers.length === 1 ? answers[0] : { text: answers.map(({ text }) => text.split('\n')[0]).join('\n'), data: answers.map(({ data }) => data), next: ['team draft   现在怎样了'] }
}

async function remove(given) {
  const [typed] = given.words
  const { local, team } = await allOf(given, 'skill')
  const one = typed && local.find(({ id, name, title = name, state }) => id && [name, title].includes(typed) && FROM_TEAM.includes(state))
  if (!one) throw new TeamError(typed ? 'nothing' : 'usage', typed ? `没有从团队装过叫“${inLine(typed, 60)}”的技能。他自己写的，不能用这条命令删。` : '没有写是哪个技能。', ['team skill find --own'])
  if (team.find(({ id }) => id === one.id)?.needed) throw new TeamError('person', `${calledIn(one)} 是团队要大家都有的，不能移除。想改它，提给管理员。`)
  return given.draft({ kind: 'skill.remove', params: { id: one.id } })
}

/** Of drafts that install something: how that went, or an error that leaves the draft where it is. */
function installed(done, title, what) {
  const bad = notEverywhere(done, `${title} ${what === '装好' ? '没有装上' : '没有更新'}`)
  return `${title} ${what}了${bad ? `。${bad}` : ''}`
}

/** @type {Record<string, import('./part.mjs').DraftKind>} */
const onComputers = {
  'skill.install': {
    name: '安装技能',
    async card({ params: { id, how: wanted } }, needs) {
      const { one } = await sharedAt(needs, 'skill', id)
      const { how, words } = await checkedHow(needs, wanted, one)
      const look = await needs.ask('skills.look', { id, how })
      const blocked = look.clashes.find(({ clash }) => clash.state === 'blocked')
      if (blocked) throw new TeamError('failed', `${blocked.name} 上装不了：${blocked.clash.why}。`)
      const isClash = !isInstalled(one) && look.clashes.some(({ clash }) => clash.state === 'other' || clash.state === 'changed')
      return {
        about: `skill ${id}`, title: `${isInstalled(one) ? '改一下装在哪' : '安装'}：${inQuotes('skill', one)}`, to: words, facts: [{ name: '做什么', value: inLine(one.about, 160) }, ...(look.toSee ? [{ name: '要看一眼', value: look.toSee }] : []), ...whatRuns(look, false)],
        effects: [...(look.runs ? ['装上以后，AI 会直接在你的电脑上运行它们，不再问'] : []), ...(isClash ? [`现在那份 ${one.name} 会换掉，旧的存到旁边，找得回来。想两个都留，在${pageOf('skill')}里装`] : [])], press: isInstalled(one) ? '就这样' : look.toSee ? '看过了，安装' : '安装',
        sends: { id, title: one.title, fingerprint: one.fingerprint, how, needed: one.needed, isHere: isInstalled(one), replaces: isClash, seen: Object.fromEntries(look.clashes.map(({ place, clash }) => [place, clash.mark])) }
      }
    },
    async send({ sends: { id, title, fingerprint, how, needed, isHere, replaces, seen } }, { ask }) {
      return installed(await (isHere ? ask('skills.rearrange', { id, how }) : ask('skills.install', { id, fingerprint, how, needed, seen, ...(replaces && { replaces }) })), title, '装好')
    }
  },
  'skill.update': {
    name: '更新技能',
    async card({ params: { id } }, needs) {
      const { one } = await sharedAt(needs, 'skill', id)
      if (one.here !== 'update') throw new TeamError('nothing', `${calledIn(one)} 没有要更新的。`)
      const look = await needs.ask('skills.look', { id, how: { agents: 'all', where: 'everywhere', computers: ['local'] } })
      const isEdited = look.toSee !== look.runs
      return {
        about: `skill ${id}`, title: `${inQuotes('skill', one)}换成新版`, to: `你的电脑，${look.from ? `第 ${look.from} 版 → ` : ''}第 ${one.version} 版`,
        facts: [...(look.toSee ? [{ name: '要看一眼', value: look.toSee }] : []), ...look.notes.filter(({ note }) => note).slice(0, 3).map(({ version, note }) => ({ name: `第 ${version} 版`, value: `“${inLine(note, 200)}”` })), ...(look.toSee ? whatRuns(look, look.changes.length > 0) : [])],
        effects: isEdited ? ['你自己改过的那份会换掉，旧的存到旁边，找得回来'] : [], press: look.toSee ? '看过了，更新' : '更新', sends: { id, title: one.title, version: one.version, fingerprint: one.fingerprint, replaces: isEdited }
      }
    },
    async send({ sends: { id, title, version, fingerprint, replaces } }, { ask }) {
      return installed(await ask('skills.update', { id, fingerprint, replaces }), title, `换成第 ${version} 版`)
    }
  },
  'skill.remove': {
    name: '移除技能',
    async card({ params: { id } }, needs) {
      const own = (await allOf(needs, 'skill')).local.find((one) => one.id === id && FROM_TEAM.includes(one.state))
      if (!own) throw new TeamError('nothing', '它已经不在他的电脑上了。')
      return { about: `skill ${id}`, title: `移除技能「${own.title ?? own.name}」`, to: own.where || '你的电脑', effects: ['移走不删，找得回来'], press: '移除', sends: { id, title: own.title ?? own.name } }
    },
    async send({ sends: { id, title } }, { ask }) {
      const bad = notEverywhere(await ask('skills.remove', { id }), `${title} 没有移除`)
      return `${title} 移除了${bad ? `。${bad}` : ''}`
    }
  }
}

// ----- into the team -----

const placeOf = ({ file, line }) => [file, line && `第 ${line} 行`].filter(Boolean).join(' ')

async function share(given) {
  const { words: [typed, ...rest], options } = given
  const all = await allOf(given, 'skill')
  const one = ownCalled(all, 'skill', typed, given, 'share')
  if (one.state === 'shared') return { text: `${calledIn(one)} 已经在团队里了，和他这份一样。`, data: { id: one.id, name: one.name } }
  if (one.state === 'suggested') return { text: `${one.name} 已经提给管理员了，他还没有看，提上去以后没有改过。`, data: { name: one.name } }
  if (one.state === 'installed' || one.state === 'update') throw new TeamError('nothing', `${calledIn(one)} 是从团队装的，他没有改过，不用再送。`)
  // Whoever decides needs to know why; an administrator decides themselves.
  const isTold = rest.length > 0 || typeof options.file === 'string'
  const why = isTold ? requireNoSecret(await given.text(rest.join(' ') || undefined)) : ''
  const { others } = await toShare(given, one)
  if (!isTold && !all.isAdmin) throw new TeamError('usage', '写一句为什么要放进团队，管理员看了才知道。', [callOf(['skill', 'share', typed, '每周都要做一次，现在每个人的做法不一样'])])
  const put = await given.draft({ kind: 'skill.share', text: why, params: { key: one.key } })
  return { ...put, next: [...(put.next ?? []), ...others.slice(0, 2).map((name) => `${callOf(['skill', 'share', name, `${one.name} 要用到它`])}   团队里还没有 ${name}`)] }
}

/** What there is to see before one goes to others. @throws a `TeamError` with each line that keeps it from that */
async function toShare({ ask }, one) {
  const [[{ findings, from }], files] = await Promise.all([ask('skills.check', { keys: [one.key] }), ask('skills.files', { key: one.key })])
  const by = (kind) => findings.filter((each) => each.kind === kind)
  if (by('stop').length > 0) throw new TeamError('failed', [`${one.name} 还不能送出去，先改掉：`, ...by('stop').slice(0, 8).map((each) => `- ${[placeOf(each), each.text].filter(Boolean).join('：')}${each.shown ? `（${inLine(each.shown, 100)}）` : ''}`)].join('\n'))
  const runs = files.filter((file) => file.runs)
  return {
    others: by('with').map(({ other }) => other), settled: by('ask').flatMap(({ mark }) => mark ?? []),
    facts: [
      { name: '做什么', value: inLine(one.about, 300) }, { name: '里面有', value: listed(files, 12, ({ path }) => path, '在技能页里看') }, ...(runs.length > 0 ? [{ name: '会运行', value: runs.map(({ path }) => path).join('、') }] : []), ...(from ? [{ name: '不是你写的', value: `会写明从哪来：${inLine(from, 160)}` }] : []),
      ...by('ask').map((each) => ({ name: `${placeOf(each)} 要看一眼`, value: `${each.text}${each.shown ? `：${each.shown}` : ''}` }))
    ],
    effects: by('note').map(({ text }) => text)
  }
}

/** @type {import('./part.mjs').DraftKind} */
const shareDraft = {
  name: '技能放进团队',
  async card({ text, params: { key } }, needs) {
    const one = (await allOf(needs, 'skill')).local.find((each) => each.key === key)
    if (!one) throw new TeamError('nothing', '没有找到这个技能，它可能刚刚被移走了。')
    const [{ settled, facts, effects: notes }, { title, to, press, effects }] = await Promise.all([toShare(needs, one), cardForTeam(needs, `技能「${one.name}」${one.state === 'changed' ? '的新版' : ''}`)])
    const words = withDoubts(text, `${settled.length > 0 ? SEEN : ''}${press}`)
    return { about: `share skill ${one.name}`, title, to, facts: [...words.facts, ...facts], effects: [...effects, ...notes], press: words.press, sends: { key, name: one.name, settled, changedAt: one.changedAt, doubts: words.doubts } }
  },
  async send({ text, sends: { key, name, settled, changedAt, doubts } }, { ask }) {
    requireNoneLeft(text, doubts)
    // What was looked at is what goes out, and not what somebody has written into it since.
    if ((await allOf({ ask }, 'skill')).local.find((one) => one.key === key)?.changedAt !== changedAt) throw new TeamError('failed', '放好以后它又改过了。再看一眼，没问题就再点一次')
    const { isPublished } = await ask('skills.share', { key, settled, note: text, why: text })
    return saidForTeam(isPublished, `技能「${name}」`)
  }
}

/** What the team wants everybody to have, for `team setup`: the two that come with it stand there also while there is none of them yet. */
async function setup({ look }) {
  const all = await look('skills.list')
  if (!all) return [{ name: '装上“团队助手”和“团队知识”', state: 'cannot', said: '这一版的服务器还没有技能这一块' }]
  const isFirst = all.wanted.some((one) => one.isFirst)
  const steps = all.team.filter(({ isTeams, needed }) => isTeams || needed).map((one) => {
    const name = `装上“${one.title}”`
    if (isInstalled(one)) return { name, state: 'done', said: `第 ${one.version} 版${one.here === 'update' ? '以前的，新版会自动换' : ''}` }
    const why = all.wanted.find(({ id }) => id === one.id)?.why
    return { name, state: 'missing', person: isFirst ? '打开“团队会话”的“待办”，在“团队有几个要大家都有的”那一行点“装上”' : `打开“团队会话”的“待办”，点它那一行的“看一眼”，看过再装${why ? `（${inLine(why, 100)}）` : ''}` }
  })
  return all.team.some(({ name }) => name === 'team-knowledge') ? steps : [...steps, { name: '装上“团队知识”', state: 'missing', isExtra: true, said: '管理员还没有发布第一版，发布以后自动装上' }]
}

/** @type {import('./part.mjs').Part} */
export const skill = {
  name: 'skill', also: ['skills', '技能'], about: '团队的技能',
  asks: ['skills.list', 'skills.files', 'skills.choices', 'skills.check', 'skills.versions'], needs: ['skills.list'],
  // Another computer sees what the team has: src/cli/far.ts takes out what is on this one alone.
  asksFar: ['skills.list', 'skills.files', 'skills.choices', 'skills.versions'],
  commands: [
    { name: 'find', also: ['search', 'list', 'ls', '找'], use: '团队里有哪些，装了没有。', args: '["几个词"]', options: FIND_OPTIONS, does: 'reads', run: find, examples: ['team skill find 周报', 'team skill find --own'] },
    { name: 'show', also: ['view', 'read', 'get', '看'], use: '一个技能的全部：怎么做、有哪些文件、会不会运行东西。', args: '<名字>', options: { file: '<文件> 只看里面的这一个', full: '不截短', history: '每一版改了什么、谁发布的' }, does: 'reads', run: show, examples: ['team skill show weekly-report', 'team skill show weekly-report --file scripts/collect.sh'], notes: ['只用一次的，看了照着做就行，不用装。'] },
    { name: 'install', also: ['add', '装'], use: '装上一个，或者改一下装在哪。', args: '<名字>', options: HOW_OPTIONS, does: 'drafts', run: install, examples: ['team skill install weekly-report', 'team skill install weekly-report --ai claude --project .'], notes: [HOW_NOTE, '会在他电脑上运行东西的，草稿里写着会运行什么，他看过才点。'] },
    { name: 'update', also: ['upgrade', '更新'], use: '换成新版；不写名字，就是全部有新版的。', args: '[名字]', does: 'drafts', run: update, examples: ['team skill update', 'team skill update weekly-report'], notes: ['团队要大家都有的，只有文字的会自动换，不用这条。'] },
    { name: 'share', also: ['publish', 'suggest', '共享', '发布'], use: '把他电脑上的一个放进团队，或者把改过的给大家：他是管理员就发布，不是就提给管理员。', args: '<名字或文件夹> "为什么要放进团队"', takesText: true, needs: ['skills.check'], options: { file: '<路径> 那句话在这个 UTF-8 文件里' }, does: 'drafts', run: share, examples: ['team skill share weekly-report --file 为什么.md', 'team skill share weekly-report -- "每周都要做一次，现在每个人的做法不一样"'], notes: ['先在这台电脑上查有没有密码、只有他电脑上才有的路径，查到就说在哪一行，不会替他改。', '新写的技能放在 ~/.claude/skills/<名字>/SKILL.md，给他看过、试过，再送。'] },
    { name: 'remove', also: ['uninstall', 'rm', '移除'], use: '把从团队装的一个从他电脑上移除。', args: '<名字>', does: 'drafts', run: remove, examples: ['team skill remove weekly-report'] },
    troubleCommand('skill'), stopCommand('skill')
  ],
  drafts: { ...onComputers, 'skill.share': shareDraft, ...commonDrafts('skill') },
  todo: todoOf('skill'), setup
}
