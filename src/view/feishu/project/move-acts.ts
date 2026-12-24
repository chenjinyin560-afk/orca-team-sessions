/** 改状态, step by step: where the defect can go, what that asks for, and what became of it. */
import type { DefectRef, Filled, Move } from '../../../feishu/project/protocol'
import type { Asking, ProjectNeeds } from './asking'
import type { DefectActs } from './defect-acts'

export function createMoveActs({ get, set, ask, tell }: ProjectNeeds, { asking, sameLogin }: Asking, { changed }: DefectActs) {
  async function askMoves(ref: DefectRef): Promise<void> {
    const isNewest = asking('moving')
    set({ moving: { ref, isAll: false, step: 'reading' } })
    const answer = await ask('feishu.project.moves', ref)
    if (!isNewest() || !get().moving) return
    set({ moving: answer.ok ? { ref, isAll: false, step: 'choose', moves: answer.value } : { ref, isAll: false, step: 'failed', failure: answer } })
  }
  function closeMoving(): void {
    asking('moving')
    set({ moving: null })
  }
  const showAllMoves = () => set(({ moving }) => (moving ? { moving: { ...moving, isAll: true } } : {}))
  const chooseAnother = () => set(({ moving }) => (moving && 'moves' in moving ? { moving: { ref: moving.ref, isAll: moving.isAll, step: 'choose', moves: moving.moves } } : {}))
  const fill = (key: string, value: string) => set(({ moving }) => (moving?.step === 'fill' ? { moving: { ...moving, filled: { ...moving.filled, [key]: value } } } : {}))

  /** A status is changed with one press, unless it wants something filled in. */
  async function chooseMove(move: Move): Promise<void> {
    const { moving } = get()
    if (moving?.step !== 'choose') return
    const { ref, isAll, moves } = moving
    const isNewest = asking('moving')
    set({ moving: { ref, isAll, step: 'doing', moves, move } })
    const asks = await ask('feishu.project.asks', { ...ref, to: move.to.key, moveId: move.id })
    if (!isNewest()) return
    if (!asks.ok) return set({ moving: { ref, isAll, step: 'failed', failure: asks } })
    if (asks.value.some(({ isNeeded }) => isNeeded)) return set({ moving: { ref, isAll, step: 'fill', moves, move, asks: asks.value, filled: {} } })
    await go(move, [])
  }
  const confirmMove = async (): Promise<void> => {
    const { moving } = get()
    if (moving?.step !== 'fill') return
    const { asks, filled, move } = moving
    await go(move, asks.map(({ key, isRole, kind }) => ({ key, isRole, kind, value: filled[key] ?? '' })))
  }
  async function go(move: Move, filled: Filled[]): Promise<void> {
    const { moving } = get()
    if (!moving || !('moves' in moving)) return
    const { ref, isAll, moves } = moving
    const isSame = sameLogin()
    set({ moving: { ref, isAll, step: 'doing', moves, move } })
    const answer = await ask('feishu.project.move', { ...ref, from: moves.from.key, move, filled })
    if (!isSame()) return
    const isStillThere = get().moving?.ref.number === ref.number
    if (!answer.ok) {
      if (isStillThere) set({ moving: { ref, isAll, step: 'failed', failure: answer } })
      else tell(answer.kind === 'unsure' ? 'warn' : 'danger', `状态没有改成 ${move.to.name}：${answer.text}`)
    } else if (answer.value.outcome === 'moved') {
      const { to, waits } = answer.value
      if (isStillThere) set({ moving: null })
      tell('ok', `改成了 ${to}${waits.length > 0 ? `，现在等 ${waits.map(({ name }) => name).join('、')}` : ''}。`)
    } else if (isStillThere) set({ moving: { ref, isAll, step: 'ended', moves, move, how: answer.value } })
    changed(ref)
  }

  return { askMoves, closeMoving, showAllMoves, chooseAnother, chooseMove, confirmMove, fill }
}
