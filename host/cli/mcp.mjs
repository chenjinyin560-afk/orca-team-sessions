/**
 * `team mcp`: the MCP servers of the team. What is done with them is in `host/mcp/` and
 * `src/skills/`.
 *
 * To add one is to have a program started, or an address gone to, with each new session: this person sees the whole line
 * first, always. A key goes through no command and into no draft, as an agent and a draft would keep it; where one is
 * needed, this person types it in on the page.
 */
import { cardOf, hasSecret } from '../mcp/card.mjs'
import { goneWords } from '../mcp/gone-words.mjs'
import { triedWords } from '../mcp/tried-words.mjs'
import { cardForTeam, saidForTeam } from './for-team.mjs'
import { ago, inLine } from './output.mjs'
import { TeamError } from './part.mjs'
import { allOf, asData, calledIn, checkedHow, commonDrafts, finding, FIND_OPTIONS, hereWords, historyOf, howOf, HOW_NOTE, HOW_OPTIONS, inQuotes, isInstalled, ownCalled, ownWords, pageOf, requireNoneLeft, requireNoSecret, sharedAt, sharedCalled, stopCommand, troubleCommand, withDoubts } from './team-things.mjs'
import { callOf } from './words.mjs'

const whatItIs = (type) => (type === 'command' ? '会启动' : '会连到')
const openValues = (card) => Object.entries(card.given).map(([name, value]) => `${name}=${value}`).join('，')
const find = finding('mcp', { line: ({ about, line }) => about || line, facts: ({ card }) => [card !== undefined && card.keys.length > 0 && `要填 ${card.keys.length} 个密钥`, Boolean(card?.login) && '要登录'] })
/** What `team` never does: said wherever a key is missing. */
const byHand = (one, keys, button) => new TeamError('person', `${calledIn(one)} 要填 ${keys.join('、')}，只能他自己填：不要向他要，也不要写在命令里。请他在${pageOf('mcp')}里点 ${one.title} 旁边的“${button}”。`)

const isInCode = ({ where }) => typeof where === 'object' && where.git === 'code'
/** Into what goes with the code of a project only their names are written, so that nobody has to fill in anything here. */
const missingKeys = ({ card }, how) => (isInCode(how) ? [] : card.keys.map(({ name }) => name))

// ----- one of them -----

async function show(given) {
  const { words: [typed], options } = given
  const all = await allOf(given, 'mcp')
  const isIt = ({ name, title = name }) => typed !== undefined && [name, title].includes(typed)
  const own = all.team.some(isIt) ? null : all.local.find((one) => isIt(one) && one.state !== 'taken')
  if (own) {
    return {
      text: [
        `${own.name}  ${[ownWords(own), own.where].filter(Boolean).join(' · ')}`, `${whatItIs(own.type)}：${inLine(own.line, 600)}`, ...(own.keys.length > 0 ? [`用到的密钥（只有名字）：${own.keys.join('、')}`] : []),
        ...(own.state === 'lacks' ? [`现在只有他能用：${own.why}。${own.advice}，就能给大家用了。`] : own.state === 'returned' ? [`管理员退回了：${inLine(own.why ?? '', 300)}`] : [])
      ].join('\n'),
      data: { name: own.name, state: own.state, line: own.line, keys: own.keys, where: own.where }, next: [`${callOf(['mcp', 'check', own.name])}   看它现在通不通`, ...(['none', 'returned'].includes(own.state) ? [callOf(['mcp', 'share', own.name, '为什么要放进团队'])] : [])]
    }
  }
  const one = sharedCalled(all, 'mcp', typed, 'show')
  if (options.history) {
    const { text, versions } = await historyOf(given, one)
    return { text: `${calledIn(one)} 的每一版，新的在前：\n${text}`, data: versions }
  }
  const { card, line, owner, note } = one
  return {
    text: [
      `${calledIn(one)}  ${[hereWords(one), one.needed && '人人都要有', `第 ${one.version} 版`, `${one.users.length} 人装着`].filter(Boolean).join(' · ')}`, inLine(one.about, 300), `${whatItIs(card.type)}：${inLine(line, 600)}`,
      ...(card.keys.length > 0 ? ['每个人自己填：', ...card.keys.map(({ name, how }) => `- ${name}：${owner} 写的是“${inLine(how, 200)}”`)] : []), ...(card.login ? ['要登录，各人用各人的账号。'] : []), ...(card.inside ? ['在公司网络里，或者连着 VPN 才通。'] : []),
      ...(card.toolNames.length > 0 ? [`能做 ${card.tools} 件事：${card.toolNames.slice(0, 30).map((name) => inLine(name, 40)).join('、')}`] : []), ...(note ? [`这一版改了什么：“${inLine(note, 300)}”`] : [])
    ].filter(Boolean).join('\n'),
    data: { ...asData(one), keys: card.keys, login: card.login, tools: card.toolNames }, next: one.here === 'no' ? [callOf(['mcp', 'install', one.name])] : one.here === 'update' ? [callOf(['mcp', 'update', one.name])] : []
  }
}

/** Says what is known. To find out how it is now is to start it, and that is this person's to press for. */
async function check(given) {
  const one = checkedCalled(await allOf(given, 'mcp'), given.words[0])
  if (given.options.start) return given.draft({ kind: 'mcp.check', params: { key: one.key } })
  const { last } = one
  return {
    text: [`${one.name}  ${whatItIs(one.type)}：${inLine(one.line, 600)}`, last ? `${ago(last.at)}试过：${last.text}。` : '还没有在这台电脑上试过。', ...(one.keys.length > 0 ? [`用到的密钥（只有名字）：${one.keys.join('、')}`] : [])].join('\n'),
    data: { name: one.name, line: one.line, keys: one.keys, last: last ?? null }, next: [`${callOf(['mcp', 'check', one.name, '--start'])}   启动它试一下：先放成草稿，他点了才启动`, ...(last && !last.isGood && one.id ? [callOf(['mcp', 'trouble', one.name, '出了什么'])] : [])]
  }
}

function checkedCalled({ local }, typed) {
  const one = local.find(({ name, state, key }) => name === typed && state !== 'taken' && !key.startsWith('away '))
  if (!one) throw new TeamError(typed ? 'nothing' : 'usage', typed ? `Orca 所在的电脑上没有叫“${inLine(typed, 60)}”的 MCP。` : '没有写是哪个 MCP。', ['team mcp find --own'])
  return one
}

// ----- on this person's computers -----

async function install(given) {
  const all = await allOf(given, 'mcp')
  const one = sharedCalled(all, 'mcp', given.words[0], 'install')
  if (one.here === 'mine') return { text: `${calledIn(one)} 他自己就有，和团队里的一样。`, data: asData(one) }
  const { how, isSaid, said } = await howOf(given, 'mcp', one)
  if (isInstalled(one) && (!isSaid || one.needed)) return { text: `已经添加了：${all.local.find(({ id }) => id === one.id)?.where ?? ''}。`, data: asData(one), next: one.here === 'update' ? [callOf(['mcp', 'update', one.name])] : [] }
  const keys = missingKeys(one, how)
  if (keys.length > 0) throw byHand(one, keys, isInstalled(one) ? '⋯ → 改装法' : '添加')
  const put = await given.draft({ kind: 'mcp.install', params: { id: one.id, how, replaces: given.options.replace === true } })
  return { ...put, text: `${put.text}\n${said}` }
}

async function update(given) {
  const { ask, words: [typed] } = given
  const all = await allOf(given, 'mcp')
  const fresh = all.team.filter(({ here }) => here === 'update')
  if (!typed && fresh.length !== 1) return fresh.length === 0 ? { text: '添加过的 MCP 都是最新的。', data: [] } : { text: `有新版的：${fresh.map(calledIn).join('、')}。一个一个换。`, data: fresh.map(asData), next: fresh.slice(0, 4).map(({ name }) => callOf(['mcp', 'update', name])) }
  const one = typed ? sharedCalled(all, 'mcp', typed, 'update') : fresh[0]
  if (one.here !== 'update') return { text: one.here === 'no' ? `${calledIn(one)} 还没有添加。` : `${calledIn(one)} 已经是最新的。`, data: asData(one), next: one.here === 'no' ? [callOf(['mcp', 'install', one.name])] : [] }
  const { newKeys } = await ask('skills.serverChanges', { id: one.id })
  if (newKeys.length > 0) throw byHand(one, newKeys.map(({ name }) => name), '更新')
  return given.draft({ kind: 'mcp.update', params: { id: one.id } })
}

async function remove(given) {
  const { local, team } = await allOf(given, 'mcp')
  const [typed] = given.words
  const one = typed && local.find(({ id, name, title = name, state }) => id && [name, title].includes(typed) && ['installed', 'update', 'stopped'].includes(state))
  if (!one) throw new TeamError(typed ? 'nothing' : 'usage', typed ? `没有从团队添加过叫“${inLine(typed, 60)}”的 MCP。他自己加的，不能用这条命令删。` : '没有写是哪个 MCP。', ['team mcp find --own'])
  if (team.find(({ id }) => id === one.id)?.needed) throw new TeamError('person', `${calledIn(one)} 是团队要大家都有的，不能移除。想改它，提给管理员。`)
  return given.draft({ kind: 'mcp.remove', params: { id: one.id } })
}

/** What came of it on each computer; when it is nowhere, that is an error, and the draft stays. */
function added(done, title) {
  const words = done.map(({ computer, put, tried, name, text }) => {
    const how = tried ? triedWords(tried).text : ''
    if (!put) return { isThere: false, text: `${computer}：${text ?? how}` }
    if (put.way === 'paste') return { isThere: false, text: `${computer}上的 Orca 还没有这样的列表，要自己粘贴：在${pageOf('mcp')}里点“添加”，那里有要粘贴的那一段` }
    return { isThere: true, text: `${computer}，叫 ${name}${how ? `，${how}` : ''}${tried?.kind === 'login' ? '，在“团队会话 → 技能 → MCP → 本机”里点开它登录' : ''}` }
  })
  const text = words.map((one) => one.text).join('；')
  if (!words.some(({ isThere }) => isThere)) throw new TeamError('failed', `没有加上。${text}`)
  return `${title} 能用了：${text}。新的会话里就有，开着的要重开`
}

/** @type {Record<string, import('./part.mjs').DraftKind>} */
const onComputers = {
  'mcp.check': {
    name: '启动一个 MCP 试一下',
    async card({ params: { key } }, needs) {
      const one = (await allOf(needs, 'mcp')).local.find((each) => each.key === key && each.state !== 'taken')
      if (!one) throw new TeamError('nothing', '没有找到这个 MCP，它可能刚刚被改过。')
      return { about: `check mcp ${key}`, title: `试一下 MCP「${one.name}」`, to: '你的电脑', facts: [{ name: whatItIs(one.type), value: one.line }], effects: [one.type === 'command' ? '启动一次，问完它能做什么就关掉' : '连一次，问它能做什么'], press: one.type === 'command' ? '启动，试一下' : '连一下', sends: { key, name: one.name, line: one.line } }
    },
    async send({ sends: { key, name, line } }, { ask }) {
      if ((await allOf({ ask }, 'mcp')).local.find((one) => one.key === key)?.line !== line) throw new TeamError('failed', '放好以后它又改过了。再看一眼，没问题就再点一次')
      const { text, isGood } = triedWords(await ask('skills.tryOwn', { key }))
      return isGood ? `${name} 能用：${text}` : `${name} 现在用不了：${text}`
    }
  },
  'mcp.install': {
    name: '添加 MCP',
    async card({ params: { id, how: wanted, replaces: isAsked } }, needs) {
      const { one } = await sharedAt(needs, 'mcp', id)
      const { how, words } = await checkedHow(needs, wanted, one)
      const { card } = one
      const missing = missingKeys(one, how)
      if (missing.length > 0) throw byHand(one, missing, '添加')
      const clash = isInstalled(one) ? null : await needs.ask('skills.serverName', { id, how })
      if (isAsked && clash && !clash.mayReplace) throw new TeamError('failed', `换不了他原来的 ${clash.taken}：${clash.why}。不写 --replace，就两个都留。`)
      const replaces = Boolean(isAsked && clash)
      const names = card.keys.map(({ name }) => name)
      return {
        about: `mcp ${id}`, title: `${isInstalled(one) ? '改一下装在哪' : '添加'}：${inQuotes('mcp', one)}`, to: words,
        facts: [{ name: '能做什么', value: inLine(one.about, 300) }, { name: whatItIs(card.type), value: one.line }, ...(openValues(card) ? [{ name: '带着', value: openValues(card) }] : []), ...(clash ? [{ name: '同名的', value: replaces ? `你已经有一个叫 ${clash.taken} 的，会换掉。你那个存在这台电脑上，在面板里点它的 ⋯ 能换回来${clash.lost.length > 0 ? `，只是 ${clash.lost.join('、')} 要重新填` : ''}` : `你已经有一个叫 ${clash.taken} 的，两个都留，这个叫 ${clash.free}` }] : [])],
        effects: [
          ...(card.type === 'command' ? ['以后每个新会话都会在你的电脑上启动它'] : []), ...(isInCode(how) ? [`会出现在项目的 Git 改动里${names.length > 0 ? `。密钥不写进去，写的是环境变量的名字：${names.join('、')}，每个人在自己电脑上设好才能用` : ''}`] : []),
          ...(card.login ? ['添加以后还要用自己的账号登录一次'] : []), '添加时会先试一下，不通就不加'
        ],
        press: '看过了，添加', sends: { id, title: one.title, fingerprint: one.fingerprint, how, needed: one.needed, as: replaces ? '' : clash?.free ?? '', replaces, isHere: isInstalled(one) }
      }
    },
    async send({ sends: { id, title, fingerprint, how, needed, as, replaces, isHere } }, { ask }) {
      return added(await ask('skills.installServer', { id, fingerprint, values: {}, how, needed, ...(as && { as }), ...(replaces && { replaces }), ...(isHere && { moves: true }) }), title)
    }
  },
  'mcp.update': {
    name: '更新 MCP',
    async card({ params: { id } }, needs) {
      const { one } = await sharedAt(needs, 'mcp', id)
      const { on, from, newKeys, notes } = await needs.ask('skills.serverChanges', { id })
      const before = [...new Set(on.map((each) => each.before))].filter((each) => each !== one.line)
      if (newKeys.length > 0) throw byHand(one, newKeys.map(({ name }) => name), '更新')
      return {
        about: `mcp ${id}`, title: `${inQuotes('mcp', one)}换成新版`, to: `你的电脑，第 ${from} 版 → 第 ${one.version} 版`,
        facts: [...notes.filter(({ note }) => note).slice(0, 3).map(({ version, note }) => ({ name: `第 ${version} 版`, value: `“${inLine(note, 200)}”` })), ...before.map((each) => ({ name: `原来${on.length > 1 ? `，${on.filter((other) => other.before === each).map(({ computer }) => computer).join('、')}` : ''}`, value: each || '（现在没有，或者被改过了）' })), { name: before.length === 0 ? '还是这样' : '换成', value: one.line }, ...(openValues(one.card) ? [{ name: '带着', value: openValues(one.card) }] : [])],
        effects: ['密钥不用重填', '换之前会先试一下，不通就不换'], press: '看过了，更新', sends: { id, title: one.title, fingerprint: one.fingerprint }
      }
    },
    async send({ sends: { id, title, fingerprint } }, { ask }) {
      return added(await ask('skills.updateServer', { id, fingerprint, values: {} }), title)
    }
  },
  'mcp.remove': {
    name: '移除 MCP',
    async card({ params: { id } }, needs) {
      const own = (await allOf(needs, 'mcp')).local.find((one) => one.id === id && one.group === 'team')
      if (!own) throw new TeamError('nothing', '它已经不在他的电脑上了。')
      return { about: `mcp ${id}`, title: `移除 MCP「${own.title ?? own.name}」`, to: own.where || '你的电脑', effects: own.keys.length > 0 ? ['填过的密钥从配置和插件的备份里删掉，再添加要重新填'] : [], press: '移除', sends: { id, title: own.title ?? own.name, hasKeys: own.keys.length > 0 } }
    },
    async send({ sends: { id, title, hasKeys } }, { ask }) {
      const done = await ask('skills.removeServer', { id })
      const bad = done.filter(({ text }) => text !== null).map(({ name, text }) => `${name}：${text}`).join('；')
      if (bad) throw new TeamError('failed', `没有全部移除：${bad}`)
      return goneWords(title, hasKeys === true, done).text
    }
  }
}

// ----- into the team -----

async function share(given) {
  const { words: [typed, ...rest], options } = given
  const all = await allOf(given, 'mcp')
  const one = ownCalled(all, 'mcp', typed, given, 'share')
  const isTold = rest.length > 0 || typeof options.file === 'string'
  const why = isTold ? requireNoSecret(await given.text(rest.join(' ') || undefined)) : ''
  if (one.state === 'shared') return { text: `${one.name} 已经在团队里了，和他这份一样。`, data: { id: one.id, name: one.name } }
  if (one.state === 'suggested') return { text: `${one.name} 已经提给管理员了，他还没有看，提上去以后没有改过。`, data: { name: one.name } }
  if (one.group === 'team') throw new TeamError('nothing', `${calledIn(one)} 是从团队添加的，不用再送。`)
  if (one.state === 'lacks' && !(one.fix === 'address' && options.address)) throw new TeamError('failed', `${one.name} 现在只有他能用：${one.why}。${one.advice}，再送。`, one.fix === 'address' ? [callOf(['mcp', 'share', one.name, '为什么要放进团队', '--address', 'https://…'])] : [])
  const hows = Object.fromEntries((options.key ?? []).map((words) => [words.split('=')[0].trim(), words.split('=').slice(1).join('=').trim()]))
  const params = { key: one.key, version: options.version ?? '', address: options.address ?? '', about: options.about ?? '', hows, open: options.open ?? [] }
  const { lacking, version, about } = await cardToShare(given, params, one.name)
  if (lacking.length > 0) throw new TeamError('usage', `同事要自己填 ${lacking.join('、')}。每个写一句去哪里拿，不要写密钥本身。`, [callOf(['mcp', 'share', one.name, '为什么要放进团队', ...lacking.flatMap((name) => ['--key', `${name}=日志系统的“个人设置”里生成，只读就够`])])])
  if (!about) throw new TeamError('usage', '没有写它能做什么。', [callOf(['mcp', 'share', one.name, '为什么要放进团队', '--about', '查线上日志'])])
  if (!isTold && !all.isAdmin) throw new TeamError('usage', '写一句为什么要放进团队，管理员看了才知道。', [callOf(['mcp', 'share', one.name, '查线上问题的人都要用'])])
  // The version is looked up once: what is shown and what is shared is that one, whatever comes out meanwhile.
  return given.draft({ kind: 'mcp.share', text: why, params: { ...params, about, version: version?.version ?? params.version } })
}

/** What is typed here is kept with the draft, so that nothing may be in it that opens anything: that is seen to before it is kept, and again where it would be. */
function refuseSecrets({ address, words }) {
  if (address && (!/^https?:\/\//i.test(address) || cardOf({ url: address, headers: {} }).card.keys.length > 0)) throw new TeamError('usage', '地址里带着账号，或者有一段像密钥，没有存下来。只写地址本身，密钥用 --key 说明去哪里拿。')
  if (words.some((one) => one && hasSecret(one))) throw new TeamError('usage', '写的话里有一处像密钥，没有存下来。只写去哪里拿，不写密钥本身。')
}

/** The card as others get it, from what is on this computer now. `lacking`: the keys of which nobody has said where to get them. */
async function cardToShare({ ask }, { key, version: typed, address, about: said, hows, open: shown }, name) {
  refuseSecrets({ address, words: [said, ...Object.values(hows)] })
  const which = { key, ...(typed && { version: typed }), ...(address && { address }) }
  const { card, line, about, open, version, needsVersion } = await ask('skills.card', which)
  if (needsVersion) throw new TeamError('usage', `没有写死版本，也看不出他用的是哪一版。写上一个，大家装的才是同一个：${inLine(line, 200)}`, [callOf(['mcp', 'share', name, '为什么要放进团队', '--version', '1.4.2'])])
  const wrong = shown.find((one) => open[one] === undefined)
  if (wrong !== undefined) throw new TeamError('usage', `${inLine(wrong, 60)} 不能给大家看${Object.keys(open).length > 0 ? `。能写进 --open 的是：${Object.keys(open).join('、')}` : ''}。`)
  const keys = card.keys.filter((one) => !shown.includes(one.name)).map((one) => ({ name: one.name, how: hows[one.name] || one.how }))
  return { which: { ...which, ...(version && { version: version.version }) }, card, line, about: said || about, version, keys, given: shown.map((one) => ({ name: one, value: open[one] })), lacking: keys.filter(({ how }) => !how).map((one) => one.name) }
}

/** @type {import('./part.mjs').DraftKind} */
const shareDraft = {
  name: 'MCP 放进团队',
  async card({ text, params }, needs) {
    const one = (await allOf(needs, 'mcp')).local.find(({ key }) => key === params.key)
    if (!one) throw new TeamError('nothing', '没有找到这个 MCP，它可能刚刚被移走了。')
    const [{ which, card, line, about, keys, given, lacking }, { title, to, press, effects }] = await Promise.all([cardToShare(needs, params, one.name), cardForTeam(needs, `MCP「${one.name}」${one.state === 'changed' ? '的新版' : ''}`)])
    if (lacking.length > 0) throw new TeamError('usage', `没有写 ${lacking.join('、')} 去哪里拿。`)
    const { doubts, facts, press: button } = withDoubts(text, press)
    return {
      about: `share mcp ${one.name}`, title, to, press: button,
      facts: [...facts, { name: '能做什么', value: about }, { name: card.type === 'command' ? '同事那边会启动' : '同事会连到', value: line }, ...keys.map(({ name, how }) => ({ name: `${name}，同事自己填`, value: how })), ...given.map(({ name, value }) => ({ name: `${name}，值给大家看`, value }))],
      effects: [...effects, '密钥只有名字，值不离开这台电脑', ...(card.inside ? ['是内网地址，同事要在公司网络里或者连着 VPN'] : [])],
      sends: { which, line, name: one.name, about, hows: Object.fromEntries(keys.map(({ name, how }) => [name, how])), open: given.map(({ name }) => name), doubts }
    }
  },
  async send({ text, sends: { which, line, name, about, hows, open, doubts } }, { ask }) {
    requireNoneLeft(text, doubts)
    if ((await ask('skills.card', which)).line !== line) throw new TeamError('failed', '放好以后它又改过了。再看一眼，没问题就再点一次')
    // Nothing is started for this: what it can do is on its card when it was tried in the panel.
    const { isPublished } = await ask('skills.shareServer', { ...which, hows, open, about, tried: null, login: false, note: text, why: text })
    return saidForTeam(isPublished, `MCP「${name}」`)
  }
}

/** @type {import('./part.mjs').Part} */
export const mcp = {
  name: 'mcp', also: ['tool', 'tools', '工具'], about: '团队的 MCP',
  asks: ['skills.servers', 'skills.choices', 'skills.card', 'skills.serverChanges', 'skills.versions'], needs: ['skills.servers'],
  asksFar: ['skills.servers', 'skills.choices', 'skills.serverChanges', 'skills.versions'],
  commands: [
    { name: 'find', also: ['search', 'list', 'ls', '找'], use: '有哪些，要不要密钥，装了没有。', args: '["几个词"]', options: FIND_OPTIONS, does: 'reads', run: find, examples: ['team mcp find 日志', 'team mcp find --own'] },
    { name: 'show', also: ['view', 'get', '看'], use: '一个的全部：会启动什么、要填什么、能做什么。', args: '<名字>', options: { history: '每一版改了什么、谁发布的' }, does: 'reads', run: show, examples: ['team mcp show log-search'] },
    { name: 'install', also: ['add', '装'], use: '添加一个：草稿里写着会启动什么，他看过、点了才加。', args: '<名字>', options: { ...HOW_OPTIONS, replace: '他自己有一个同名的，就换掉；不写就两个都留' }, does: 'drafts', run: install, examples: ['team mcp install log-search', 'team mcp install log-search --project . --code'], notes: [HOW_NOTE, '要填密钥的，只能他自己在面板里添加。'] },
    { name: 'check', also: ['test', 'try', '检查'], use: '他电脑上的一个启动什么，上次试的时候通不通。', args: '<名字>', needs: ['skills.card'], options: { start: '现在启动它试一下：先放成草稿，他点了才启动' }, does: 'drafts', run: check, examples: ['team mcp check log-search', 'team mcp check log-search --start'] },
    { name: 'update', also: ['upgrade', '更新'], use: '换成新版。', args: '[名字]', does: 'drafts', run: update, examples: ['team mcp update log-search'] },
    { name: 'share', also: ['publish', 'suggest', '共享', '发布'], use: '把他电脑上的一个放进团队：他是管理员就发布，不是就提给管理员。', args: '<名字> "为什么要放进团队"', takesText: true, needs: ['skills.card'], does: 'drafts', run: share,
      options: { file: '<路径> 那句话在这个 UTF-8 文件里', about: '<一句话> 它能做什么', key: '<名字=去哪里拿> 同事自己填的密钥怎么来，不写密钥本身…', open: '<名字> 这个值不是密钥，给大家看…', version: '<版本> 固定在哪一版', address: '<网址> 别人也连得上的地址' },
      examples: ['team mcp share log-search --file 为什么.md --about "查线上日志" --key "LOG_TOKEN=日志系统的个人设置里生成，只读就够"'], notes: ['密钥的值不会带出去，也不要写进命令。'] },
    { name: 'remove', also: ['uninstall', 'rm', '移除'], use: '把从团队添加的一个移除。', args: '<名字>', does: 'drafts', run: remove, examples: ['team mcp remove log-search'] },
    troubleCommand('mcp'), stopCommand('mcp')
  ],
  drafts: { ...onComputers, 'mcp.share': shareDraft, ...commonDrafts('mcp') }
}
