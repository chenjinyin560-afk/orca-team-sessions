/** 有变化时，告诉谁 of an iteration: who is, setting that up, and trying it. */
import type { InIteration, SubEdit, SubKind, Told } from '../../../feishu/project/protocol'
import type { Answer } from '../../../protocol'
import { unread } from '../../store'
import type { Asking, ProjectNeeds } from './asking'

export function createToldActs({ get, set, ask, tell, around }: ProjectNeeds, { asking, doing, sameLogin }: Asking, readTodo: () => Promise<void>) {
  function showTold(where: InIteration): void {
    around.openBeside({ page: 'feishu', kind: 'told', id: `${where.space}/${where.iteration}` })
  }
  async function readTold({ space, iteration }: InIteration): Promise<void> {
    const isNewest = asking('told')
    const isSame = get().told?.iteration === iteration
    set(({ told }) => ({ told: { space, iteration, told: { ...(isSame && told ? told.told : unread<Told>()), reading: true } } }))
    const answer = await ask('feishu.project.told', { space, iteration })
    if (isNewest()) set(({ told }) => (told ? { told: { ...told, told: answer.ok ? { value: answer.value, reading: false, failure: null } : { ...told.told, reading: false, failure: answer } } } : {}))
  }
  const takeTold = (value: Told) => set(({ told }) => (told ? { told: { ...told, told: { value, reading: false, failure: null } } } : {}))

  /** `id`: null for one that is not there yet. */
  async function setSub({ space, iteration }: InIteration, name: string, id: string | null, kind: SubKind, edit: SubEdit): Promise<void> {
    asking('told')
    const told = await doing(`sub ${id ?? kind}`, () => ask('feishu.project.setSub', { space, iteration, name, id, kind, edit }))
    if (told) takeTold(told)
  }
  async function removeSub(id: string): Promise<void> {
    asking('told')
    const told = await doing(`sub ${id}`, () => ask('feishu.project.removeSub', { id }))
    if (told) takeTold(told)
  }
  /** What became of it is said on top, and stands on its line as well. */
  async function pressing(what: string, question: () => Promise<Answer<null>>, said: string): Promise<void> {
    const { told } = get()
    if (get().doing.includes(what)) return
    const isSame = sameLogin()
    set(({ doing: now }) => ({ doing: [...now, what] }))
    const answer = await question()
    set(({ doing: now }) => ({ doing: now.filter((one) => one !== what) }))
    if (!isSame()) return
    tell(answer.ok ? 'ok' : 'danger', answer.ok ? said : answer.text)
    if (told) await readTold(told)
    void readTodo()
  }

  return {
    showTold, readTold, setSub, removeSub,
    trySub: (id: string, said: string) => pressing(`try ${id}`, () => ask('feishu.project.trySub', { id }), said),
    sendAgain: (id: string) => pressing(`again ${id}`, () => ask('feishu.project.sendAgain', { id }), '发过去了，漏掉的也补发了。')
  }
}
