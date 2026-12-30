/** 有变化时，告诉谁 of an iteration: who is, setting that up, and trying it. */
import type { InIteration, SubEdit, SubKind, Told } from '../../../feishu/project/protocol'
import type { Answer } from '../../../protocol'
import { notSo } from '../../still-so'
import { unread, withLast } from '../../store'
import type { Asking, ProjectNeeds } from './asking'

/** One's own sessions are not asked for again within so long by a page that only comes on screen. */
const JUST_NOW = 30_000

export function createToldActs({ get, set, ask, askWithLast, tell, around, clock }: ProjectNeeds, { asking, read, doing, sameLogin }: Asking) {
  async function readTold({ space, iteration }: InIteration): Promise<void> {
    const isNewest = asking('told')
    const isSame = get().told?.iteration === iteration
    set(({ told }) => ({ told: { space, iteration, told: { ...(isSame && told ? told.told : unread<Told>()), reading: true } } }))
    const answer = await askWithLast('feishu.project.told', { space, iteration }, (last) => { if (isNewest()) set(({ told }) => (told ? { told: { ...told, told: withLast(told.told, last) } } : {})) })
    if (isNewest()) set(({ told }) => (told ? { told: { ...told, told: answer.ok ? { value: answer.value, reading: false, failure: null } : { ...told.told, reading: false, failure: answer } } } : {}))
  }
  /** What came of a change that was made on this iteration. Another one may be on screen by now: its lines are not these. */
  const takeTold = (iteration: string | undefined, value: Told) => set(({ told }) => (told?.iteration === iteration && told ? { told: { ...told, told: { value, reading: false, failure: null } } } : {}))

  let sessionsAt = 0
  /** `isAnew`: whenever they were read last. */
  async function readSessions(isAnew = false): Promise<void> {
    if (!isAnew && get().sessions.value && clock.now() - sessionsAt < JUST_NOW) return
    sessionsAt = clock.now()
    await read('sessions', (show) => askWithLast('feishu.project.sessions', undefined, show))
  }

  /** What stands there of who is told can be of the last time: then it is read first. */
  const notAsSeen = () => notSo(() => ({ isLast: get().told?.told.isLast, what: get().told?.told.value?.subs }), async () => {
    const { told } = get()
    if (told) await readTold(told)
  })

  /** `id`: null for one that is not there yet. */
  async function setSub({ space, iteration }: InIteration, name: string, id: string | null, kind: SubKind, edit: SubEdit): Promise<void> {
    if (!get().told?.told.isLast) asking('told')
    const told = await doing(`sub ${id ?? kind}`, async () => await notAsSeen() ?? ask('feishu.project.setSub', { space, iteration, name, id, kind, edit }))
    if (told) takeTold(iteration, told)
  }
  async function removeSub(id: string): Promise<void> {
    const on = get().told?.iteration
    if (!get().told?.told.isLast) asking('told')
    const told = await doing(`sub ${id}`, async () => await notAsSeen() ?? ask('feishu.project.removeSub', { id }))
    if (told) takeTold(on, told)
  }
  /** What became of it is said on top, and stands on its line as well. */
  async function pressing(what: string, question: () => Promise<Answer<null>>, said: string): Promise<void> {
    if (get().doing.includes(what)) return
    const isSame = sameLogin()
    set(({ doing: now }) => ({ doing: [...now, what] }))
    const answer = await question()
    set(({ doing: now }) => ({ doing: now.filter((one) => one !== what) }))
    if (!isSame()) return
    tell(answer.ok ? 'ok' : 'danger', answer.ok ? said : answer.text)
    const { told } = get()
    if (told) await readTold(told)
  }

  return {
    readTold, setSub, removeSub,
    readSessions,
    showIteration: ({ space, iteration }: InIteration) => around.openBeside({ page: 'feishu', kind: 'iteration', id: `${space}/${iteration}` }),
    /** What may be in the session, or did not get in: it goes there now, or is let go. */
    async settle(subId: string, number: string, again: boolean): Promise<void> {
      await doing(`settle ${number}`, () => ask('feishu.project.settle', { subId, number, again }))
      const { told } = get()
      if (told) await readTold(told)
    },
    trySub: (id: string, said: string) => pressing(`try ${id}`, () => ask('feishu.project.trySub', { id }), said),
    sendAgain: (id: string) => pressing(`again ${id}`, () => ask('feishu.project.sendAgain', { id }), '发过去了，漏掉的也补发了。')
  }
}
