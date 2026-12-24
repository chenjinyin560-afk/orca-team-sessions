/**
 * The folder in which agents go through the sessions: the team's standard, the present knowledge, the sessions, and an
 * empty place for what they find. It is made for one run and gone after it. Only sessions that the whole team may see are laid out,
 * as the server has them: cleaned, and without the folders of the computer that they are from.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setImmediate as soon } from 'node:timers/promises'
import { shortened } from '../../host/knowledge/text.mjs'
import { dayIn, fullText, saidByPeople, shortText, shown } from './session-text.mjs'
import { dayOf, entryText, skillText, taskText } from './task.mjs'

const OWN = { recursive: true, mode: 0o700 }
/** With `/` everywhere: agents are told of these paths, and take them on any system. */
export const written = (folder) => folder.replaceAll('\\', '/')

/**
 * @param {string} folder
 * @param {{ entries: object[], roots: object[], last: object[], skill: object, standards: { name: string, text: string, kinds: string[] }[], sessions: { name: string, title: string }[] }} materials
 * @param {{ piecesOf: (name: string) => Generator<object[]>, cutAt: (name: string) => number | null }} said what was said in one of the sessions, a piece at a time; and then whether there is more of it, and up to where this went
 * @param {{ onStep: (words: string) => void, mustStop: () => void }} told `mustStop`: throws once nobody wants it any more
 */
export async function layOut(folder, { entries, roots, last, skill, standards, sessions }, { piecesOf, cutAt }, { onStep, mustStop }) {
  for (const name of ['', 'knowledge', 'skill', 'sessions', 'result', 'result/notes']) mkdirSync(path.join(folder, name), OWN)
  const put = (name, text) => writeFileSync(path.join(folder, name), text.endsWith('\n') ? text : `${text}\n`, { mode: 0o600 })
  put('TASK.md', taskText())
  // One, but for a trial of two texts: then the agents go through all of it once by each.
  put('STANDARD.md', standards[0].text)
  put('LAST.md', last.length === 0 ? '没有。' : last.map(({ what, words, why, at }) => `- ${dayOf(at)} ${what}：${words}\n  ${why}`).join('\n'))
  put('knowledge/INDEX.md', entries.length === 0 ? '现在一条也没有。' : entries.map(({ id, when, do: act, repository, state }) => `#${id}（${repository || '全团队'}${state === 'weak' ? '，有人说不对' : ''}）${when} → ${shortened(act, 160)}`).join('\n'))
  for (const entry of entries) put(`knowledge/${entry.id}.md`, entryText(entry))
  put('knowledge/ROOTS.md', rootsText(roots))
  put('skill/NOW.md', skill.text || '还没有发布过。')
  put('skill/USE.md', skillText(skill))
  const index = []
  for (const session of sessions) {
    onStep(`取「${shortened(session.title, 20)}」`)
    const items = []
    for (const piece of piecesOf(session.name)) {
      items.push(...piece)
      await soon() // whoever else asks the server something gets their answer in between
      mustStop()
    }
    if (items.length > 0) index.push(...putSession({ ...session, cutAt: cutAt(session.name) }, items, folder, put)) // else it is a copy with nothing of its own
    await soon()
    mustStop()
  }
  put('sessions/INDEX.md', index.join('\n') || '这次没有会话。')
}

/** A file for each day of a session, and its line in the index. */
function putSession(session, items, folder, put) {
  mkdirSync(path.join(folder, 'sessions', session.name), OWN)
  const days = new Map()
  for (const item of items) {
    const day = dayIn(item) || 'unknown'
    if (!days.has(day)) days.set(day, [])
    days.get(day).push(item)
  }
  const about = `${session.owner}，仓库 ${session.repository || '没有'}`
  const more = [session.copyOf && `是 ${session.copyOf} 的复制品，一样的部分没有放`, session.cutAt && `太长，这次只放到 #${session.cutAt}，后面的下次接着读，没看到结果的先不要写`, session.from > 0 && `#${session.from} 以前的上次读过，放几句在前面是为了看得懂`].filter(Boolean).join('；')
  return [...days].map(([day, said]) => {
    const head = `# ${session.name} ${day}「${shown(session.title)}」\n${about}${more && `。${more}`}\n\n`
    const all = fullText(said)
    put(`sessions/${session.name}/${day}.md`, head + all)
    put(`sessions/${session.name}/${day}.short.md`, head + shortText(said))
    return `${session.name} ${day}「${shown(session.title)}」 ${about}；人说了 ${saidByPeople(said)} 句；全文 ${Math.ceil(all.length / 1_000)} 千字${more && `；${more}`}`
  })
}

const ROOT_STATES = { open: '还没有人去改', doing: '有人在改', done: '改好了，看看还有没有再出现' }
const rootsText = (roots) => (roots.length === 0 ? '没有。' : roots.map(({ id, name, how, state, doneAt }) => `- root ${id}：${name}。改法：${how}（${ROOT_STATES[state]}${doneAt ? `，${dayOf(doneAt)} 改的，只算那天以后的` : ''}）`).join('\n'))

/** Whether these words stand in what a run was given of the knowledge, or in what it has written; not in the sessions. @param {string} folder @param {(text: string) => string} clean takes the words out of a text */
export function holdsWords(folder, clean) {
  if (!existsSync(folder)) return false // nothing was laid out yet
  return readdirSync(folder, { withFileTypes: true, recursive: true }).some((one) => {
    const file = path.join(one.parentPath, one.name)
    if (!one.isFile() || path.relative(folder, file).startsWith(`sessions${path.sep}`)) return false
    const text = readFileSync(file, 'utf8')
    return clean(text) !== text
  })
}

/** How much one agent reads with care, in letters of the short texts: short sessions go together, a long one is read by itself. */
const READ_BY_ONE = 160_000

/** The sessions, in the parts that one agent each reads. @returns {string[][]} */
export function partsOf(folder) {
  const parts = []
  let size = Infinity
  for (const name of readdirSync(path.join(folder, 'sessions')).filter((one) => /^s\d+$/.test(one)).sort()) {
    const own = readdirSync(path.join(folder, 'sessions', name)).filter((file) => file.endsWith('.short.md')).reduce((sum, file) => sum + readFileSync(path.join(folder, 'sessions', name, file), 'utf8').length, 0)
    if (size + own > READ_BY_ONE) {
      parts.push([])
      size = 0
    }
    parts.at(-1).push(name)
    size += own
  }
  return parts
}

/** How much later than the note that was written from it a line may have been heard of here. */
const LAG = 2_000

/**
 * Up to where a session was read, line by line of its short files, and written down: by what the agent was shown, and not by what
 * it says. What it was shown after its last word on the session is in no note.
 * @param {string} folder @param {string} name
 * @param {Map<number, number>} seen the lines that it was shown, and when
 * @param {number} from up to where it was read before
 * @returns {number | null} null: to its end; 0: nothing of what is new; else the last number before the first line that is missing
 */
export function readUpTo(folder, name, seen, from) {
  const [own, note] = [path.join(folder, 'sessions', name), path.join(folder, 'result', 'notes', `${name}.md`)]
  if (!existsSync(note)) return 0
  const until = statSync(note).mtimeMs + LAG
  const lines = readdirSync(own).filter((file) => file.endsWith('.short.md')).flatMap((file) => [...readFileSync(path.join(own, file), 'utf8').matchAll(/^#(\d+) /gm)].map(([, seq]) => Number(seq)))
  const wanted = [...new Set(lines)].filter((seq) => seq > from).sort((one, other) => one - other)
  const at = wanted.findIndex((seq) => !((seen.get(seq) ?? Infinity) <= until))
  return at === -1 ? null : at === 0 ? 0 : wanted[at] - 1
}

/** What the agents have written so far. */
export function resultIn(folder) {
  const [file, done] = ['changes.json', 'DONE'].map((name) => path.join(folder, 'result', name))
  let result = null
  try {
    result = JSON.parse(readFileSync(file, 'utf8'))
  } catch { /* none yet, or none that can be read */ }
  return { exists: existsSync(file), result, note: existsSync(done) ? readFileSync(done, 'utf8').trim().slice(0, 1_500) : '' }
}

/** Puts away what came of one text, and lays out the next one, for a trial of two. @param {number} nth of the one that is done */
export function nextStandard(folder, nth, standards) {
  renameSync(path.join(folder, 'result'), path.join(folder, `before-${nth}`))
  mkdirSync(path.join(folder, 'result', 'notes'), OWN)
  if (standards[nth + 1]) writeFileSync(path.join(folder, 'STANDARD.md'), `${standards[nth + 1].text}\n`, { mode: 0o600 })
}
