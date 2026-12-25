/** 改状态, step by step: where the defect can go, what that asks for, and what became of it. */
import { shortNumber } from '../../../feishu/project/links'
import type { DefectRef, Move, Moved } from '../../../feishu/project/protocol'
import type { Asking, ProjectNeeds } from './asking'
import type { DefectActs } from './defect-acts'

/** Why it is not what it was to be, for whoever has gone on to something else meanwhile. */
const whyNot = (how: Exclude<Moved, { outcome: 'moved' }>): string => (
  how.outcome === 'raced' ? `${how.by?.name ?? '有人'} 刚刚已经改成了 ${how.to}` : `${how.outcome === 'half' ? '填的写进去了，' : ''}飞书没让你改，它说：${how.why}`
)

export function createMoveActs({ get, set, ask, askWithLast, tell }: ProjectNeeds, { asking, sameLogin }: Asking, { changed }: DefectActs) {
  /** Where it could go the last time is there at once, unless it is at another status by now. What is chosen by that is changed only where it is so still: see `raced`. */
  async function askMoves(ref: DefectRef): Promise<void> {
    const isNewest = asking('moving')
    set({ moving: { ref, isAll: false, step: 'reading' } })
    const answer = await askWithLast('feishu.project.moves', ref, (moves) => {
      const { moving, open } = get()
      const now = open?.ref.number === ref.number ? open.page.value?.state.name : undefined
      if (isNewest() && moving && (now === undefined || now === moves.from.name)) set({ moving: { ref, isAll: false, step: 'choose', moves } })
    })
    const { moving } = get()
    if (!isNewest() || !moving) return
    set({ moving: answer.ok ? { ref, isAll: moving.isAll, step: 'choose', moves: answer.value } : { ref, isAll: false, step: 'failed', failure: answer } })
  }
  function closeMoving(): void {
    asking('moving')
    set({ moving: null })
  }
  const showAllMoves = () => set(({ moving }) => (moving ? { moving: { ...moving, isAll: true } } : {}))
  const chooseAnother = () => set(({ moving }) => (moving && 'moves' in moving ? { moving: { ref: moving.ref, isAll: moving.isAll, step: 'choose', moves: moving.moves } } : {}))
  const fill = (key: string, value: string) => set(({ moving }) => (moving?.step === 'fill' ? { moving: { ...moving, isHeld: false, filled: { ...moving.filled, [key]: value } } } : {}))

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
    await go(move)
  }
  /** `asIs`: this person has read what looked like a password, and it is none. */
  async function confirmMove(asIs = false): Promise<void> {
    const { moving } = get()
    if (moving?.step === 'fill') await go(moving.move, asIs)
  }
  async function go(move: Move, asIs = false): Promise<void> {
    const { moving } = get()
    if (!moving || !('moves' in moving)) return
    const { ref, isAll, moves } = moving
    const filled = moving.step === 'fill' ? moving.asks.map(({ key, isRole, kind }) => ({ key, isRole, kind, value: moving.filled[key] ?? '' })) : []
    const isSame = sameLogin()
    set({ moving: { ref, isAll, step: 'doing', moves, move } })
    const answer = await ask('feishu.project.move', { ...ref, from: moves.from.key, move, filled, asIs })
    if (!isSame()) return
    const isStillThere = get().moving?.ref.number === ref.number
    const said = (why: string) => `${shortNumber(ref.number)} 的状态没有改成 ${move.to.name}：${why}`
    if (!answer.ok) {
      if (isStillThere && answer.kind === 'password') set({ moving: { ...moving, isHeld: true } as typeof moving })
      else if (isStillThere) set({ moving: { ref, isAll, step: 'failed', failure: answer } })
      else if (answer.kind === 'unsure') tell('warn', `不知道 ${shortNumber(ref.number)} 的状态改成 ${move.to.name} 没有：${answer.text}`)
      else tell('danger', said(answer.text))
    } else if (answer.value.outcome === 'moved') {
      const { to, waits } = answer.value
      if (isStillThere) set({ moving: null })
      tell('ok', `改成了 ${to}${waits.length > 0 ? `，现在等 ${waits.map(({ name }) => name).join('、')}` : ''}。`)
    } else if (isStillThere) set({ moving: { ref, isAll, step: 'ended', moves, move, how: answer.value } })
    else tell(answer.value.outcome === 'half' ? 'warn' : 'danger', said(whyNot(answer.value)))
    changed(ref)
  }

  return { askMoves, closeMoving, showAllMoves, chooseAnother, chooseMove, confirmMove, fill }
}
