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

/** Whom a text speaks to with an @, as Feishu Project knows them: whoever has to do with the defect first. */
async function mentionsIn(look, page, text) {
  const wanted = [...new Set([...text.matchAll(/@([^\s@，。、；：！？,.;:!?()（）]+)/g)].map(([, name]) => name))].slice(0, 10)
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
  if (!move) throw new TeamError('failed', `它现在是 ${from.name}，不能这样改了。看一眼能改成什么，再放一份。`, [`team defect status ${ref.number.slice(-4)}`])
  const asks = filled.length > 0 ? await needs.ask('cli.defect.asks', { ref, move }) : []
  return {
    written: { do: 'move', ref, from: from.key, move, filled: filled.map(({ key, isRole, kind, value }) => ({ key, isRole, kind, value })) },
    facts: [{ name: '状态', value: `${from.name} → ${move.to.name}` }, ...await filledInWords(needs, ref.space, asks, filled)]
  }
}

const target = ({ move: { move } }) => move.to.name

const PICTURE = /\.(png|jpe?g|gif|webp|bmp)$/i
/**
 * Pictures go into one comment, with the words; every other file brings one of its own.
 * @param {number[]} placed those of `files` that are on the defect already: they are not put there a second time
 * @param {(placed: number[]) => any} left what is still to be sent when it goes wrong in the middle
 */
async function bring(ask, { ref, files, text = '', placed = [] }, left) {
  const rest = files.map((file, nth) => ({ file, nth })).filter(({ nth }) => !placed.includes(nth))
  const [pictures, others] = [rest.filter(({ file }) => PICTURE.test(file.name)), rest.filter(({ file }) => !PICTURE.test(file.name))]
  const there = [...placed]
  let words = text
  for (const some of [...(text || pictures.length > 0 ? [pictures] : []), ...others.map((one) => [one])]) {
    await ask('cli.defect.attach', { ref, files: some.map(({ file }) => file), text: words }).catch((error) => {
      const done = there.length > 0 ? `${there.map((nth) => files[nth].name).join('、')} 已经在单子上了；` : ''
      throw new TeamError(error.kind === 'unsure' ? 'unsure' : 'failed', `${done}${error.message}`, [], { text: words, params: left(there) })
    })
    words = ''
    there.push(...some.map(({ nth }) => nth))
  }
}
/** Of files that are on it already, by their places among all. */
const factsOf = (files, placed) => (placed.length > 0 ? [{ name: '已经在单子上，不再传', value: placed.map((nth) => files[nth]?.name).filter(Boolean).join('、') }] : [])
/** @type {Record<string, import('./part.mjs').DraftKind>} */
export const defectDrafts = {
  'defect.write': {
    name: '写缺陷的评论',
    /** `params`: `{ ref, move?: { id, filled } }`. */
    async card({ text, params: { ref: given, move: wanted } }, needs) {
      const ref = refFrom(given)
      const [page, move] = await Promise.all([needs.ask('feishu.project.defect', ref), wanted ? moveIn(needs, ref, wanted) : null])
      const mentions = text ? await mentionsIn(needs.look, page, text) : { found: [], lost: [] }
      if (!text && !move) throw new TeamError('usage', '没有写要说的话，也没有写改成什么。')
      const say = text ? { do: 'say', ref, text, mentions: mentions.found } : null
      return {
        about: aboutDefect(ref), title: text ? `写给 ${short(ref.number)} 的话` : `把 ${short(ref.number)} 改成 ${target({ move: move.written })}`, to: placeOf(page), isUrgent: isUrgent(page), facts: move?.facts ?? [],
        effects: [...effectsOf(text, mentions), ...(move ? ['飞书会通知接下来处理它的人'] : [])],
        press: move ? `${text ? '写上去，并改成' : '改成'} ${target({ move: move.written })}` : '写上去', less: text && move ? '只写评论' : '',
        sends: { say, move: move?.written ?? null }
      }
    },
    /** A comment that waits goes together with the status that comes after it, and the other way round. */
    join: (before, now) => ({ text: now.text || before.text, params: { ...before.params, ...now.params } }),
    lessen: ({ say }) => ({ say, move: null }),
    async send({ text, sends: { say, move } }, { ask }) {
      const ref = (say ?? move).ref
      const did = []
      if (say) {
        const wrote = await ask('cli.defect.send', { ...say, text })
        if (wrote.outcome === 'cleaned') throw new TeamError('failed', '里面有像密码的字，先去掉了，没有写上去。再看一眼，没问题就再点一次', [], { text: wrote.text })
        did.push(wrote.told.length > 0 ? `评论写上去了，飞书会通知 ${wrote.told.join('、')}` : '评论写上去了')
      }
      if (!move) return did.join('，')
      const done = did.length > 0 ? `${did[0]}；` : ''
      // What is on Feishu already is not written a second time.
      const failed = (why, kind = 'failed') => new TeamError(kind, `${done}状态${kind === 'unsure' ? '不确定改了没有' : '没有改'}${why}`, [], { text: '', params: { ref, move: { id: move.move.id, filled: move.filled } } })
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
    /** `params`: what `defects().draft` has given, by its ids; or `made`, where the defect is there and only its pictures are not, or not all of them (`placed`). */
    async card({ text, params, files }, needs) {
      const { made, placed = [], about = '', title, space, iteration, severity, fixer, filled = [] } = params
      if (made) {
        const ref = refFrom(made)
        const page = await needs.ask('feishu.project.defect', ref)
        return { about: aboutDefect(ref), title: `给 ${short(ref.number)} 传 ${files.length - placed.length} 个附件`, to: placeOf(page), facts: factsOf(files, placed), press: '传上去', sends: { made: { ...ref, link: page.link, waits: page.waits }, placed } }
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
    async send({ text, files, sends }, { ask }) {
      const made = sends.made ?? await ask('cli.defect.send', { ...sends.create, note: text })
      const words = `开好了：${short(made.number)}${made.waits?.length > 0 ? `，等 ${names(made.waits)}` : ''}，${made.link}`
      if (files.length === 0) return words
      await bring(ask, { ref: refFrom(made), files, placed: sends.placed }, (placed) => ({ made: refFrom(made), placed })).catch(({ kind, message, left }) => {
        throw new TeamError(kind, `${words}。附件没有都传上去：${message}`, [], left)
      })
      return `${words}，${files.length} 个附件也在上面`
    }
  },
  'defect.attach': {
    name: '给缺陷传附件',
    async card({ params, files }, { ask }) {
      const [ref, { placed = [] }] = [refFrom(params.ref), params]
      const page = await ask('feishu.project.defect', ref)
      return { about: aboutDefect(ref), title: `给 ${short(ref.number)} 传 ${files.length - placed.length} 个附件`, to: placeOf(page), facts: factsOf(files, placed), effects: ['看得到这张单的人都能打开'], isUrgent: isUrgent(page), press: '传上去', sends: { ref, placed } }
    },
    async send({ text, files, sends: { ref, placed } }, { ask }) {
      await bring(ask, { ref, files, text, placed }, (there) => ({ ref, placed: there }))
      return `${files.length} 个附件都在单子上了`
    }
  }
}
