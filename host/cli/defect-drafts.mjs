/**
 * What an agent would like to have written on a defect. What is said on it and the status that it is to get stand on one
 * card, as this person presses once for both: a second call adds to what waits there from the first.
 */
import { short, names } from './defect-find.mjs'
import { inLine } from './output.mjs'
import { TeamError } from './part.mjs'

/** What the panel calls a defect in 待办, and the box in which it is handed to a session. */
const aboutDefect = ({ number }) => `defect ${number}`
const refFrom = ({ space, number }) => ({ space: String(space), number: String(number) })
const isUrgent = ({ severity }) => /致命|阻塞|blocker|critical/i.test(severity)
/** Whole: the ends of two numbers can be the same, and so can the beginnings of two titles. */
const placeOf = (page) => `飞书缺陷单 ${page.number}「${page.title}」`

/** The names that a text has behind an @. */
const calledIn = (text) => [...new Set([...text.matchAll(/@([^\s@，。、；：！？,.;:!?()（）]+)/g)].map(([, name]) => name))].slice(0, 10)
/** Whom a text speaks to with an @, as Feishu Project knows them: whoever has to do with the defect first. */
async function mentionsIn(look, page, text) {
  const wanted = calledIn(text)
  const near = [...page.waits, ...page.roles.flatMap(({ people }) => people)]
  const found = await Promise.all(wanted.map(async (typed) => {
    // No blank behind a name is nothing unusual: “@小周请看”.
    const known = near.find(({ name }) => name === typed) ?? near.find(({ name }) => typed.startsWith(name))
    if (known) return known
    const called = await look('feishu.project.people', { space: page.space, name: typed }) ?? []
    return called.find(({ name }) => name === typed) ?? null
  }))
  return { found: found.filter(Boolean), lost: wanted.filter((_, at) => !found[at]) }
}

const CLAIMS = /复测|可以测|能测了|已(?:经)?部署|已(?:经)?上线|https?:\/\//
/** What comes of a comment, for whoever is about to press. */
const effectsOf = (text, { found, lost }) => [
  ...(found.length > 0 ? [`飞书会通知 ${names(found)}`] : []), ...lost.map((name) => `没有找到“@${name}”，会当成普通的字`),
  ...(CLAIMS.test(text) ? ['是不是真的部署到能测的地方了，没有核对过'] : [])
]

/** Who hears of a comment, and of the status that goes with it: by the words as they are now. */
async function heardBy(look, page, { say, move }, text) {
  const mentions = say ? await mentionsIn(look, page, text) : { found: [], lost: [] }
  return { effects: [...effectsOf(say ? text : '', mentions), ...(move ? ['飞书会通知接下来处理它的人'] : [])], sends: { say: say && { ...say, text, mentions: mentions.found }, move } }
}

/** What is filled in for a defect, in words that people know: from what Feishu asks for, by the keys in it. */
async function filledInWords({ look }, space, asks, filled) {
  const iterations = filled.some(({ kind }) => kind === 'iteration') ? (await look('feishu.project.iterations', {}))?.iterations ?? [] : []
  return Promise.all(filled.map(async ({ key, kind, value }) => {
    const wanted = asks.find((one) => one.key === key)
    const shown = wanted?.choices?.find(({ id }) => id === value)?.name ?? iterations.find(({ id }) => id === value)?.name
      ?? (kind === 'person' ? (await look('feishu.project.people', { space, name: value }))?.find((one) => one.key === value)?.name : undefined)
    return { name: wanted?.name ?? key, value: shown ?? value }
  }))
}

/** The way that a status is to go, as Feishu has it now, and what is filled in for that. */
async function moveIn(needs, ref, { id, filled }) {
  const { from, moves } = await needs.ask('cli.defect.moves', { ref })
  const move = moves.find((one) => one.id === id)
  if (!move) throw new TeamError('failed', `它现在是 ${from.name}，不能这样改了。看一眼能改成什么，再放一份。`, [`team defect status ${ref.number}`])
  const asks = filled.length > 0 ? await needs.ask('cli.defect.asks', { ref, move }) : []
  return {
    written: { do: 'move', ref, from: from.key, move, filled: filled.map(({ key, isRole, kind, value }) => ({ key, isRole, kind, value })) },
    facts: [{ name: '状态', value: `${from.name} → ${move.to.name}` }, ...await filledInWords(needs, ref.space, asks, filled)]
  }
}

const target = ({ move: { move } }) => move.to.name

const PICTURE = /\.(png|jpe?g|gif|webp|bmp)$/i
const nameThem = (files, some) => some.map((nth) => files[nth]?.name).filter(Boolean).join('、')
/**
 * Pictures go into one comment, with the words; every other file brings one of its own. Each of these is a step: of one it
 * can be sure that it is there, or that it is not, or nobody has heard, and what comes after it was not tried.
 * @param {{ ref: any, files: { name: string, path: string }[], text?: string, placed?: number[] }} what `placed`: those of `files` that are on the defect already: they are not put there a second time
 * @param {(steps: { placed: number[], doubtful?: { files: number[], hasWords: boolean } }) => any} left `params` for what is still to be sent. `doubtful`: the step of which nobody heard how it ended
 */
async function bring({ ask, note }, { ref, files, text = '', placed = [] }, left) {
  const rest = files.map((file, nth) => ({ file, nth })).filter(({ nth }) => !placed.includes(nth))
  const [pictures, others] = [rest.filter(({ file }) => PICTURE.test(file.name)), rest.filter(({ file }) => !PICTURE.test(file.name))]
  const there = [...placed]
  let words = text
  for (const some of [...(text || pictures.length > 0 ? [pictures] : []), ...others.map((one) => [one])]) {
    const step = some.map(({ nth }) => nth)
    const inDoubt = left({ placed: [...there], doubtful: { files: step, hasWords: words !== '' } })
    await note({ text: words, params: inDoubt }).catch((error) => {
      const rest = files.map((_, nth) => nth).filter((nth) => !there.includes(nth))
      throw new TeamError(error.kind ?? 'failed', `${there.length > 0 ? `${nameThem(files, there)} 已经在单子上了；` : ''}${nameThem(files, rest) || '那句话'} 没有传：${error.message}`, [], { text: words, params: left({ placed: [...there] }) })
    })
    await ask('cli.defect.attach', { ref, files: some.map(({ file }) => file), text: words }).catch((error) => {
      const isUnsure = error.kind === 'unsure'
      const done = there.length > 0 ? `${nameThem(files, there)} 已经在单子上了；` : ''
      const doubt = isUnsure && files.length > 1 ? `${nameThem(files, step) || '那句话'} 传上去没有，不知道；` : ''
      throw new TeamError(isUnsure ? 'unsure' : 'failed', `${done}${doubt}${error.message}`, [], { text: words, params: isUnsure ? inDoubt : left({ placed: there }) })
    })
    words = ''
    there.push(...step)
  }
}
/** This person has looked for what `bring` heard nothing of. */
function settledFiles({ text, params: { doubtful, placed = [], ...params }, files }, isThere) {
  if (!isThere) return { text, params: { ...params, placed } }
  if (!doubtful) return null
  const [there, words] = [[...placed, ...doubtful.files], doubtful.hasWords ? '' : text]
  return there.length >= files.length && !words ? null : { text: words, params: { ...params, placed: there } }
}
/** Of files that are on it already, or may be, by their places among all. */
const factsOf = (files, { placed = [], doubtful }) => {
  const rest = files.map((_, nth) => nth).filter((nth) => !placed.includes(nth) && !doubtful?.files.includes(nth))
  return [
    ...(placed.length > 0 ? [{ name: '已经在单子上，不再传', value: nameThem(files, placed) }] : []), ...(doubtful ? [{ name: '不知道传上去没有', value: nameThem(files, doubtful.files) || '那句话' }] : []),
    ...(doubtful && rest.length > 0 ? [{ name: '还没有传', value: nameThem(files, rest) }] : [])
  ]
}

/** @type {Record<string, import('./part.mjs').DraftKind>} */
export const defectDrafts = {
  'defect.write': {
    name: '写缺陷的评论',
    /** `params`: `{ ref, move?: { id, filled } }`. */
    async card({ text, params: { ref: given, move: wanted } }, needs) {
      const ref = refFrom(given)
      const [page, move] = await Promise.all([needs.ask('feishu.project.defect', ref), wanted ? moveIn(needs, ref, wanted) : null])
      if (!text && !move) throw new TeamError('usage', '没有写要说的话，也没有写改成什么。')
      return {
        about: aboutDefect(ref), title: text ? `写给 ${short(ref.number)} 的话` : `把 ${short(ref.number)} 改成 ${target({ move: move.written })}`, to: placeOf(page), isUrgent: isUrgent(page), facts: move?.facts ?? [],
        ...await heardBy(needs.look, page, { say: text ? { do: 'say', ref } : null, move: move?.written ?? null }, text),
        press: move ? `${text ? '写上去，并改成' : '改成'} ${target({ move: move.written })}` : '写上去', less: text && move ? '只写评论' : ''
      }
    },
    counts: (text) => JSON.stringify([calledIn(text), CLAIMS.test(text)]),
    reworded: async ({ text, sends }, { ask, look }) => heardBy(look, await ask('feishu.project.defect', (sends.say ?? sends.move).ref), sends, text),
    /** A comment that waits goes together with the status that comes after it, and the other way round. */
    join: (before, now) => ({ text: now.text || before.text, params: { ...before.params, ...now.params } }),
    lessen: ({ say }) => ({ say, move: null }),
    /** `params.doubtful`: which of the two nobody has heard of. */
    settled({ text, params: { doubtful, ...params } }, isThere) {
      if (!isThere) return { text, params }
      return doubtful === 'words' && params.move ? { text: '', params } : null
    },
    async send({ text, sends: { say, move } }, { ask, note }) {
      const ref = (say ?? move).ref
      const did = []
      const rest = { ref, ...(move && { move: { id: move.move.id, filled: move.filled } }) }
      if (say) {
        const inDoubt = { text, params: { ...rest, doubtful: 'words' } }
        if (move) await note(inDoubt).catch((error) => { throw new TeamError(error.kind ?? 'failed', `评论没有写上去，状态也没有改：${error.message}`, [], { text, params: rest }) })
        const wrote = await ask('cli.defect.send', { ...say, text }).catch((error) => { throw move && error.kind === 'unsure' ? new TeamError('unsure', `评论写上去没有，不知道；状态还没有改：${error.message}`, [], inDoubt) : error })
        if (wrote.outcome === 'cleaned') throw new TeamError('failed', '里面有像密码的字，先去掉了，没有写上去。再看一眼，没问题就再点一次', [], { text: wrote.text })
        did.push(wrote.told.length > 0 ? `评论写上去了，飞书会通知 ${wrote.told.join('、')}` : '评论写上去了')
      }
      if (!move) return did.join('，')
      const done = did.length > 0 ? `${did[0]}；` : ''
      // What is on Feishu already is not written a second time.
      const inDoubt = { text: '', params: { ...rest, doubtful: 'move' } }
      const failed = (why, kind = 'failed') => new TeamError(kind, `${done}状态${kind === 'unsure' ? '不确定改了没有' : '没有改'}${why}`, [], kind === 'unsure' ? inDoubt : { text: '', params: rest })
      await note(inDoubt).catch((error) => { throw failed(`：${error.message}`) })
      const moved = await ask('cli.defect.send', move).catch((error) => { throw did.length > 0 ? failed(`：${error.message}`, error.kind === 'unsure' ? 'unsure' : 'failed') : error })
      if (moved.outcome === 'moved') return `${done}改成了 ${moved.to}${moved.waits.length > 0 ? `，现在等 ${names(moved.waits)}` : ''}`
      if (moved.outcome === 'raced' && moved.to === target({ move })) return `${done}${moved.by?.name ?? '有人'} 已经把它改成 ${moved.to} 了`
      if (moved.outcome === 'raced') throw failed(`：${moved.by ? `${moved.by.name} 刚` : '刚有人'}把它改成了 ${moved.to}。还要改的话，让 AI 重新放一份`)
      throw failed(`，飞书没答应：${moved.why}${moved.waits.length > 0 ? `。现在轮到 ${names(moved.waits)}` : ''}`)
    }
  },
  'defect.note': {
    name: '补缺陷的备注',
    async card({ text, params }, { ask }) {
      const ref = refFrom(params.ref)
      const page = await ask('feishu.project.defect', ref)
      return { about: aboutDefect(ref), title: `补在 ${short(ref.number)} 的备注里`, to: `${placeOf(page)}的备注，写在最后`, isUrgent: isUrgent(page), press: '补上去', sends: { do: 'note', ref, way: 'add', text, mark: page.noteMark } }
    },
    async send({ text, sends }, { ask }) {
      const saved = await ask('cli.defect.send', { ...sends, text })
      if (saved.outcome === 'saved') return '补在备注的最后了'
      // Somebody else has written there meanwhile. What is added goes under that as well, and nothing is lost.
      const again = await ask('cli.defect.send', { ...sends, text, mark: saved.mark })
      if (again.outcome !== 'saved') throw new TeamError('failed', `没有补上去：${again.by?.name ?? '有人'} 正好也在改备注。再点一次就行`)
      return '补在备注的最后了'
    }
  },
  'defect.new': {
    name: '开缺陷单',
    /** `params`: what `defects().draft` has given, by its ids; or `made`, where the defect is there and only its files are not, or not all of them: see `bring`. */
    async card({ text, params, files }, needs) {
      const { made, placed = [], doubtful, about = '', title, space, iteration, severity, fixer, filled = [] } = params
      if (made) {
        const ref = refFrom(made)
        const page = await needs.ask('feishu.project.defect', ref)
        return { about: aboutDefect(ref), title: `给 ${short(ref.number)} 传 ${files.length - placed.length} 个附件`, to: placeOf(page), facts: factsOf(files, { placed, doubtful }), press: '传上去', sends: { made: { ...ref, link: page.link, waits: page.waits }, placed } }
      }
      const [known, called, { chosen, others }] = await Promise.all([needs.ask('cli.defect.draft', { title, space, iteration }), fixer ? needs.look('feishu.project.people', { space, name: fixer }) : null, needs.ask('feishu.project.spaces')])
      const [who, place, project] = [called?.find(({ key }) => key === fixer), known.iterations.find(({ id }) => id === iteration), [...chosen, ...others].find(({ key }) => key === space)]
      if (!project) throw new TeamError('nothing', '没有找到要开在哪个飞书项目里。', ['team defect list'])
      if (iteration && !place) throw new TeamError('nothing', `飞书项目「${inLine(project.name, 40)}」里没有这个迭代，没有放。`, ['team defect list'])
      if (fixer && !who) throw new TeamError('nothing', '没有找到要指给的那个人。')
      return {
        about: `new defect ${about || title}`, title: `开一张缺陷单：${inLine(title, 60)}`, to: `飞书项目「${project.name}」，${place ? `迭代「${place.name}」` : '不在任何迭代里'}`,
        facts: [{ name: '标题', value: title }, ...(severity ? [{ name: '严重程度', value: known.severities.find(({ id }) => id === severity)?.name ?? severity }] : []), { name: '修复的人', value: who?.name ?? '没有指给谁' }, ...await filledInWords(needs, space, known.asks, filled)],
        effects: who ? [`飞书会通知 ${who.name}`] : [], press: '开单',
        sends: { create: { do: 'new', ...(about && { about }), space, title, note: text, iteration, severity, fixer: who ? { key: who.key, name: who.name } : null, filled } }
      }
    },
    asks: ({ params, files }) => (!params.made && files.length > 0 ? '单子开好了的话，把它的单号或者链接写在这里，图和文件接着传到那一张上' : null),
    /** It was made, and nobody heard its number: they say which one it is, and the files go there. */
    async settled(left, isThere, { ask, where }) {
      if (left.params.made) return settledFiles(left, isThere)
      if (!isThere || left.files.length === 0) return isThere ? null : left
      const [found, ...others] = (await ask('cli.defect.find', { typed: where })).filter(({ space }) => space === String(left.params.space))
      if (!found) throw new TeamError('nothing', `在这个飞书项目里没有找到“${inLine(where, 60)}”，看看单号对不对。`)
      if (others.length > 0) throw new TeamError('usage', '有好几张对得上，写全单号，或者贴链接。')
      return { text: '', params: { made: refFrom(found) } }
    },
    async send({ text, files, sends }, { ask, note }) {
      const made = sends.made ?? await ask('cli.defect.send', { ...sends.create, note: text })
      const words = `开好了：${short(made.number)}${made.waits?.length > 0 ? `，等 ${names(made.waits)}` : ''}，${made.link}`
      if (files.length === 0) return words
      await bring({ ask, note }, { ref: refFrom(made), files, placed: sends.placed }, (steps) => ({ made: refFrom(made), ...steps })).catch(({ kind, message, left }) => {
        throw new TeamError(kind, `${words}。附件没有都传上去：${message}`, [], left)
      })
      return `${words}，${files.length} 个附件也在上面`
    }
  },
  'defect.attach': {
    name: '给缺陷传附件',
    async card({ params, files }, { ask }) {
      const [ref, { placed = [], doubtful }] = [refFrom(params.ref), params]
      const page = await ask('feishu.project.defect', ref)
      return { about: aboutDefect(ref), title: `给 ${short(ref.number)} 传 ${files.length - placed.length} 个附件`, to: placeOf(page), facts: factsOf(files, { placed, doubtful }), effects: ['看得到这张单的人都能打开'], isUrgent: isUrgent(page), press: '传上去', sends: { ref, placed } }
    },
    settled: settledFiles,
    async send({ text, files, sends: { ref, placed } }, { ask, note }) {
      await bring({ ask, note }, { ref, files, text, placed }, (steps) => ({ ref, ...steps }))
      return `${files.length} 个附件都在单子上了`
    }
  }
}
