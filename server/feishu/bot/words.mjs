/**
 * What the bots say in Feishu, all of it in one place, as the prototype has it. Whoever reads it need not have the plugin:
 * there is no word here of 会话 where it is said to people who may not know what that is, but of somebody's AI.
 */

const two = (number) => String(number).padStart(2, '0')
/** The time of day, and the day where that is not today, by the clock of the server. */
export function clockWords(at, now) {
  const [then, today] = [new Date(at), new Date(now)]
  const time = `${two(then.getHours())}:${two(then.getMinutes())}`
  if (then.toDateString() === today.toDateString()) return time
  if (new Date(now - 86_400_000).toDateString() === then.toDateString()) return `昨天 ${time}`
  return `${then.getMonth() + 1} 月 ${then.getDate()} 日 ${time}`
}

/** The first so many signs, with a … where something is left out. */
export function short(text, most) {
  const signs = [...text.replace(/\s+/g, ' ').trim()]
  return signs.length > most ? `${signs.slice(0, most).join('')}…` : signs.join('')
}
/** A session's name in a sentence: what stands before the first colon, as that is mostly what it is about. */
export const nameOf = (title, most = 14) => short(title.split(/[：:]/)[0] || title, most)
export const quoted = (title, most) => `「${nameOf(title, most)}」`
/** What its owner reads of a session that this server has not, and so not its title either. */
export const HERE_WORDS = '你电脑上的一个会话'

/** In a heading, for what the session is called. */
export const TITLE = '{会话名}'
const AGENT_WORDS = { [TITLE]: 'title', '{项目}': 'project', '{AI}': 'agent' }
/**
 * What stands over an answer. Whose agent it is always stands there: several sessions use one bot, and by its name and
 * picture alone nobody can tell them apart, nor from a person.
 * @param {string} head as somebody wrote it, with the words above for what is put in
 * @param {{ owner: string, title: string, project: string, agent: string }} about
 */
export function headWords(head, about) {
  const known = { ...about, title: nameOf(about.title, 16) }
  const rest = Object.entries(AGENT_WORDS).reduce((words, [token, name]) => words.replaceAll(token, () => known[name]), head).replace(/^[\s·]+|[\s·]+$/g, '')
  return short(`${about.owner} 的 AI${rest && ` · ${rest}`}`, 60)
}

export const SAYS = {
  stopped: '我现在停着，答不了。',
  noText: '我现在只看得懂文字。把要问的写成一句话再 @ 我。',
  external: '这个群里有公司外面的人。要我的主人在 Orca 里点一下“仍然接”，我才在这里答。',
  endStopped: '我停下了，这一句不答了。',
  endChanged: '这里已经不由刚才那个会话来答了，这一句作废。还要问的话再说一遍。',
  endSignedOut: '你退出了登录，或者换了飞书号，这一句作废。登录以后再说一遍。',
  askAgain: '刚才那句跟别人的一起答了，请再问一次。',
  withdrawn: '主人撤回了这句。',
  notTaken: '出了点问题，这一句没有处理成。再说一遍。',
  newCanAct: '这个群只回答，不动代码，新开的会话保证不了这一点。先开好一个会话，再到面板里接上它；或者接的时候选“也能叫它动手”。',
  late: '这条晚到了，没有送进去。还要的话再说一遍。',
  onlyTeam: '我只答团队里的人，去群里问吧。',
  // Nothing outside of Orca opens the panel: Orca has a link only for where a plugin is installed. So the way is said.
  whoAreYou: '我还不认识你。先在 Orca 里登录一次飞书：打开“团队会话 → 飞书 → 账号”，点“登录飞书”。',
  ifInTeam: '你是团队里的人的话，先在 Orca 里登录一次飞书，我就认得你：打开“团队会话 → 飞书 → 账号”，点“登录飞书”。',
  connected: (name) => `已经连到 Orca 里的 ${name}。以后你在飞书里跟我说的，都算 ${name} 说的：私聊我，就是对 ${name} 选的会话说。`,
  /** In the place of `connected`, when that came to nothing while it was said. */
  notConnected: (name) => `没有连上：Orca 里的 ${name} 刚刚退出了登录，或者换了一个飞书号。你在这里说的话，不会算成 ${name} 说的。`,
  /** In the place of `connected`, and of what they could choose, once it turned out that this is somebody else. */
  parted: (name) => `已经断开，不把你当成 Orca 里的 ${name} 了。你在这里说的话，不会算成 ${name} 说的。`,
  alsoClaimed: (name, holder) => `Orca 里的 ${name} 说这是他的飞书号。你现在连着的是 ${holder}，我没有给他改。你不是 ${holder} 的话，按一下，我就断开。`,

  noSession: (by) => `这个群还没有谁的 AI 来答，请 ${by} 在面板里接一个。`,
  onlyLetIn: '我现在只答主人允许的人。',
  /** After its owner changed what it may do there. */
  canAct: (who) => `现在能叫我动手了：写代码、改代码、跑命令。能叫的：${who}。别人问，我只回答。`,
  answersOnly: '现在我只回答，不动代码。',
  /** The same of an agent that nothing keeps to answering: in a group, and to somebody in private. */
  answersThese: (who) => `现在能问我的：${who}。我会动手：写代码、改代码、跑命令。别人问，我不答。`,
  answersYou: '现在你可以问我了。我会动手：写代码、改代码、跑命令。',
  notConnectedYet: '我还没有接上会话，现在答不了。',

  off: (owner, seen) => `${owner} 的电脑没连上${seen ? `，最后看到是 ${seen}` : ''}。这条没有送进去。`,
  afterOthers: (owner) => `收到。${owner} 的 AI 正在做别的，做完就轮到这一句。`,
  waitsForGoOn: (owner) => `收到。${owner} 让他的 AI 停下了，他点“继续”以后才轮到这一句。`,
  ownerDecides: (owner) => `${owner} 的 AI 在等他本人确认一步操作，这条没有送进去。等他确认了再说一遍。`,
  notBrought: (why) => `没有送进去：${why}`,
  notAnswered: (why) => `没有答成：${why}`,
  /** @param {string | null} owner null where they read it themselves */
  ownerSeesWhy: (why, owner) => `没有答成：${why}。原因${owner === null ? '你' : ` ${owner} `}在 Orca 的“飞书 → 消息”里看得到。`,
  /** In the place of the agent's own words, for the owner of a session that is not shared. */
  inItsLog: 'AI 的原话没有传到服务器，记在那台电脑上：Orca 左边“插件 → 团队会话”的日志里。',
  folderAdded: (name) => `已把文件夹「${name}」加到 Orca。`,
  unsure: '不确定送到没有。再发一次的话，要是上一句其实进去了，AI 会听到两遍。',
  /** On the button under it. */
  onceMore: '再发一次',
  noAnswer: (owner) => `${owner} 的 AI 停在半路，没有答完。`,
  /** @param {string | null} reason null where only the agent's own words tell, which are not for whoever reads along */
  couldNot: (owner, reason) => (reason === null ? `${owner} 的 AI 出错了，没能回答。原因在他的会话里。` : `${owner} 的 AI 没能回答：${reason}。`),
  goesOnElsewhere: (owner) => `${owner} 在电脑上接着说了别的，这一句没有单独的回答。`,
  restarted: '团队服务器刚刚重启，这一句没有答完。还要的话再说一遍。',
  answered: '答完了',
  waitsForOwner: (owner) => `停下来了，等 ${owner} 在 Orca 里点一下，点完接着答。`,
  /** Asked in the same place. */
  withAnother: (name) => `和 ${name} 问的一起答了，在他那一句下面。`,
  forSeveral: (names) => `一起回答 ${names.join('、')}`,

  /** After a while without an answer: a copy looks at a session, or waits until its computer has done others; it is on its way into one, or worked on there. */
  slowCopy: '还没有答出来：可能这个会话比较长，也可能连不上模型。最多再等两分钟。',
  slowInLine: '前面还有别的问题在答，轮到了就看这一句。',
  slowOnItsWay: '正在送进去。会话关着的话，要先打开它，再等一下。',
  slowWork: '还在做，做完就在这里答。',
  /** It is in the session, which is at work, and nothing came of it since. */
  silent: (owner) => `半分钟没有动静了：可能连不上模型，也可能在想。有了回答就在这里答；一直没有的话，请 ${owner} 到电脑上看一眼。`,
  /** The agent gets no answer from its model and tries again by itself. @param {string} why '' where nobody knows */
  trying: (why, nth) => `${why || '模型那边还没有回答'}，正在自己重试，第 ${nth} 次。`,

  nowWith: (title) => (title ? `现在接着${quoted(title)}。` : '换好了，以后由它来答。'),
  notYet: '还没有接会话。选一个，以后私聊我就是对它说。',
  notYetHeld: '还没有接会话，这句先放着。选一个：',
  chooseOther: '换到哪一个？',
  noneToChoose: '没有找到你的会话。先在 Orca 里开一个，或者新开一个。',
  onlyShared: '你的 Orca 没有开着，这里只列得出你共享过的。',
  goneFor: (title) => `${title ? quoted(title) : '原来那个会话'}不在了，或者不再给你用了。换一个：`,
  ownerCutOff: (owner) => `${owner} 的会话不再在这里答了。`,

  anew: '好，下一句会新开一个会话。',
  onlyOwnerAnew: (owner) => `在这个群里换新会话，只有 ${owner} 能说：是他的 AI 在答。`,
  /** With the first answer, so that they know. */
  canAnew: '想换个话题，发“新会话”；“新会话”后面接着写要问的，就直接问新的（/new 也一样）。想接回以前的，发“换会话”。',
  canAnewInGroup: '想在这个群里换个新的来答，@我 说“新会话”（/new 也一样）。',
  inLine: (owner, count) => `收到。前面还有 ${count} 句在等 ${owner} 的 AI，轮到了就送进去。`,
  apart: '好，另开了一个会话来答这一句，前面的照旧排着。',
  notQuoted: '（他引用了飞书里的一句话，但原话读不到。要用到的话，请他复制过来，不要猜。）',
  inTopic: '（这是飞书群里一个话题中的一句。话题里没有 @ 机器人的话，这里看不到；他说的“上面”“刚才”要是指那些，请他复制过来，不要猜。）',

  whoSees: (owner) => `你问的和答的，${owner} 看得到。`,
  byAgent: (owner) => `AI 答的，不是 ${owner} 本人`,
  wholeInOrca: '（后面还有，全文在 Orca 的“团队会话”里看）',
  /** Of a copy, which is gone with its answer. */
  wholeNowhere: '（太长了，后面的发不下。问得细一点，再问一次）'
}

/** Said in a private chat, it gives the sessions to choose from. */
export const wantsOther = (words) => /^(?:我要)?(?:换|切换)(?:个|一个)?会话[。！!]?$/.test(words.trim())
/** Said by itself, the next question begins a new session; with words after it, these are the first. @returns {string | null} those words; null when it was not said */
export const wantsAnew = (words) => {
  const [is, rest = ''] = /^(?:\/new|开?新会话)(?:[\s，,：:。]+([^]*))?$/i.exec(words.trim()) ?? []
  return is === undefined ? null : rest.trim()
}
/** Why a message did not get in is said by the server and the computer without knowing who reads it: 主人 and 对方 are the session's owner. @param {string | null} owner their name; null where they read it themselves */
export const whyFor = (owner, why) => why.replace(/它的主人|会话的主人|主人|对方/g, owner === null ? '你' : () => ` ${owner} `).replace(/，?这条没有送进去$/, '').replace(/^ /, '')
