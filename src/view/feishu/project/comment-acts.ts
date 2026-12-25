/**
 * What this person writes on a defect, until it is in Feishu: a comment with its pictures, and what is to go under the
 * 备注. The worker keeps it a moment after they stop typing, so that it is there again when the panel or Orca was closed;
 * it goes away only when it was sent.
 */
import { newId } from '../../../new-id'
import { lessComment } from '../../../feishu/project/less'
import { LARGEST_PICTURE, type DefectRef, type InFeishu, type Pasted, type Unsent } from '../../../feishu/project/protocol'
import type { Failure } from '../../../protocol'
import { onceQuiet } from '../../clock'
import type { Asking, ProjectNeeds } from './asking'
import type { DefectActs } from './defect-acts'
import { shown } from './own-pictures'
import { unsentOn } from './state'

const KEPT_AFTER = 600
/** Orca takes 64 KiB at once from the panel. In base64, four signs are three bytes: every piece can be read by itself. */
const PIECE = 60_000
/** Orca lets the panel ask so often in ten seconds; a large picture leaves room for what else it asks. */
const [AT_ONCE, PAUSE] = [40, 120]

export function createCommentActs({ get, set, ask, clock, tell }: ProjectNeeds, { loginNow, sameLogin }: Asking, { isOpen, readComments }: Pick<DefectActs, 'isOpen' | 'readComments'>) {
  /** What was read from the worker for whoever is signed in, by number; and what it does not have yet as it is now. */
  const [read, waiting] = [new Map<string, () => boolean>(), new Map<string, { ref: DefectRef; isSame: () => boolean }>()]
  const without = <T>(all: Record<string, T>, name: string): Record<string, T> => Object.fromEntries(Object.entries(all).filter(([key]) => key !== name))

  function keepNow(): void {
    const login = loginNow()
    for (const [number, { ref, isSame }] of waiting) if (login && isSame()) void ask('feishu.project.keepUnsent', { ...ref, login, unsent: unsentOn(get(), number) })
    waiting.clear()
  }
  const quiet = onceQuiet(clock, KEPT_AFTER, keepNow)

  function change(ref: DefectRef, to: (now: Unsent) => Partial<Unsent>): void {
    const { number } = ref
    // What was wrong with the words before says nothing of these.
    set((state) => ({ unsent: { ...state.unsent, [number]: { ...unsentOn(state, number), ...to(unsentOn(state, number)) } }, notSaid: without(state.notSaid, number) }))
    waiting.set(number, { ref, isSame: sameLogin() })
    quiet.ask()
  }

  /** What they wrote before, once it is known who they are. What was typed since the page was opened goes under it. */
  async function readUnsent(ref: DefectRef): Promise<void> {
    const { number } = ref
    const login = loginNow()
    if (!login || read.get(number)?.()) return
    const isSame = sameLogin()
    read.set(number, isSame)
    const answer = await ask('feishu.project.unsent', { ...ref, login })
    if (!isSame()) return
    if (!answer.ok) return void read.delete(number)
    const before = answer.value
    if (!before) return
    set((state) => {
      const now = unsentOn(state, number)
      const mentions = [...before.mentions, ...now.mentions.filter(({ key }) => !before.mentions.some((one) => one.key === key))]
      return { unsent: { ...state.unsent, [number]: { text: [before.text, now.text].filter(Boolean).join('\n'), mentions, pictures: [...before.pictures, ...now.pictures], addition: now.addition || before.addition } } }
    })
  }

  const type = (ref: DefectRef, text: string) => change(ref, () => ({ text }))
  const typeAddition = (ref: DefectRef, addition: string) => change(ref, () => ({ addition }))
  const withPerson = (mentions: InFeishu[], person: InFeishu) => [...mentions.filter(({ key }) => key !== person.key), person]
  /** Puts somebody into the comment. `isReply`: it answers what they said, and begins with that. */
  const speakTo = (ref: DefectRef, person: InFeishu, isReply = false) => change(ref, ({ text, mentions }) => ({
    text: isReply ? `回复 @${person.name}：${text}` : `${text}${text && !/\s$/.test(text) ? ' ' : ''}@${person.name} `, mentions: withPerson(mentions, person)
  }))
  /** Words to somebody, for this person to read and send; what they were writing stays in front of it. */
  const draft = (ref: DefectRef, person: InFeishu, words: string) => change(ref, ({ text, mentions }) => ({
    text: [text.trimEnd(), `@${person.name} ${words}`].filter(Boolean).join('\n'), mentions: withPerson(mentions, person)
  }))

  // ----- pictures -----

  const isBringing = (number: string) => get().doing.includes(`picture ${number}`)
  /** Pasted or chosen: they are in the comment once the worker has them, and stand under its words. */
  async function addPictures(ref: DefectRef, files: File[]): Promise<void> {
    const { number } = ref
    const login = loginNow()
    if (!login || isBringing(number)) return
    const isSame = sameLogin()
    set(({ doing: now }) => ({ doing: [...now, `picture ${number}`] }))
    for (const file of files) {
      const why = !file.type.startsWith('image/') ? '不是图片，评论里只能放图' : file.size > LARGEST_PICTURE ? '超过 10 MB，放不了' : ''
      const picture: Pasted = { id: newId(), name: file.name || '图.png', type: file.type, bytes: file.size }
      const failure = why ? { text: `${picture.name} ${why}` } : await bring(login, picture, file)
      if (!isSame()) return
      if (failure) tell('warn', failure.text)
      else change(ref, ({ pictures }) => ({ pictures: [...pictures, picture] }))
    }
    set(({ doing: now }) => ({ doing: now.filter((one) => one !== `picture ${number}`) }))
  }
  async function bring(login: string, { id, type, bytes }: Pasted, file: File): Promise<Pick<Failure, 'text'> | null> {
    const url = await asAddress(file).catch(() => '')
    const data = url.slice(url.indexOf(',') + 1)
    if (!data) return { text: `${file.name} 读不出来，换一张` }
    for (let at = 0; at < data.length; at += PIECE) {
      const answer = await ask('feishu.project.putPicture', { login, id, type, bytes, from: at / 4 * 3, data: data.slice(at, at + PIECE) })
      if (!answer.ok) return answer
      if (at / PIECE > AT_ONCE) await clock.wait(PAUSE)
    }
    shown.set(id, url)
    return null
  }
  const removePicture = (ref: DefectRef, id: string) => change(ref, ({ pictures }) => ({ pictures: pictures.filter((one) => one.id !== id) }))

  // ----- into Feishu -----

  /** `asIs`: this person has read what looked like a password, and it is none. */
  async function say(ref: DefectRef, asIs = false): Promise<void> {
    const { number } = ref
    const { mentions, pictures, ...words } = unsentOn(get(), number)
    const text = words.text.trim()
    const login = loginNow()
    if (!login || (!text && pictures.length === 0) || get().doing.includes(`say ${number}`) || isBringing(number)) return
    const isSame = sameLogin()
    set(({ doing: now, notSaid }) => ({ doing: [...now, `say ${number}`], notSaid: without(notSaid, number) }))
    const answer = await ask('feishu.project.say', { ...ref, login, text, mentions, pictures, asIs })
    if (!isSame()) return
    set(({ doing: now }) => ({ doing: now.filter((one) => one !== `say ${number}`) }))
    if (!answer.ok) return set(({ notSaid }) => ({ notSaid: { ...notSaid, [number]: { failure: answer } } }))
    if (answer.value.outcome === 'cleaned') {
      const { text: clean, removed } = answer.value
      return set(({ notSaid }) => ({ notSaid: { ...notSaid, [number]: { removed, clean } } }))
    }
    const { told } = answer.value
    // What was written while it was on its way has not gone anywhere.
    change(ref, (now) => lessComment(now, { text, pictures }))
    tell('ok', told.length > 0 ? `评论发表了，飞书会通知 ${told.join('、')}。` : '评论发表了。')
    if (isOpen(ref)) await readComments(ref)
  }

  /** What looked like a password is taken out of the box, and they read it once more before it goes. */
  function takeOut(ref: DefectRef): void {
    const problem = get().notSaid[ref.number]
    if (problem && 'clean' in problem) type(ref, problem.clean)
  }

  return { keepNow, readUnsent, type, typeAddition, speakTo, draft, addPictures, removePicture, say, takeOut }
}

const asAddress = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result))
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(file)
})
