/**
 * From question to question in a long conversation: a mark for each at its edge, as in Orca's chat, with the words for
 * whoever points at it. Where the panel is too narrow for them, by the same measure as there, one up and one down.
 */
import { html, useLayoutEffect, useRef, useState } from '../lib/preact-htm.mjs'
import { currentOf, marked, type Question } from '../logic/questions'
import { ago } from '../logic/time'
import type { Place } from '../opened'

/** So far below the upper edge a question is that was gone to. */
const BELOW = 8
const placeOf = ({ at }: Question): Place => ({ at, offset: -BELOW })

type Props = {
  box: { current: HTMLElement | null }
  /** Of what scrolls: see `useScrolling`. */
  timeAt: (below: number) => number | null
  nearest: (places: Place[], way: 'up' | 'down') => Place | undefined
  questions: Question[]
  /** The reader is at the end of the conversation: that is about its last question, wherever this stands. */
  isAtEnd: boolean
  now: number
  onGo: (place: Place) => void
  /** There is no other question that way: the page before is wanted, or the end. */
  onOlder: () => void
  onEnd: () => void
}

export function Questions({ box, timeAt, nearest, questions, isAtEnd, now, onGo, onOlder, onEnd }: Props) {
  const isAt = () => currentOf(questions, isAtEnd ? Infinity : timeAt(BELOW + 1) ?? Infinity)
  const [current, setCurrent] = useState(isAt)
  const [shown, setShown] = useState<string | null>(null)
  const marks = useRef<HTMLElement | null>(null)
  const latest = useRef(isAt)
  latest.current = isAt
  useLayoutEffect(() => setCurrent(latest.current()), [questions, isAtEnd])
  useLayoutEffect(() => {
    const body = box.current!
    const onScroll = () => setCurrent(latest.current())
    body.addEventListener('scroll', onScroll)
    return () => body.removeEventListener('scroll', onScroll)
  }, [])
  if (questions.length < 2) return null

  const go = (way: 'up' | 'down') => {
    const to = nearest(questions.map(placeOf), way)
    if (to) onGo(to)
    else if (way === 'up') onOlder()
    else onEnd()
  }
  const chosen = marked(questions, current)
  const reached = chosen.find(({ id }) => id === questions[current]?.id) ?? chosen[0]
  const preview = chosen.find(({ id }) => id === shown)
  const keepFocus = (event: Event) => event.preventDefault()
  /** The arrow keys go from mark to mark; Tab reaches the current one only. */
  const onKey = (event: KeyboardEvent) => {
    const all = [...marks.current!.querySelectorAll<HTMLElement>('button')]
    const from = all.indexOf(event.target as HTMLElement)
    const to = { ArrowUp: from - 1, ArrowDown: from + 1, Home: 0, End: all.length - 1 }[event.key]
    if (to === undefined || !all[to]) return
    event.preventDefault()
    all[to].focus()
  }
  return html`
    <div class="updown">
      <button class="icon" title="上一问" aria-label="上一问" onMouseDown=${keepFocus} onClick=${() => go('up')}>↑</button>
      <button class="icon" title="下一问" aria-label="下一问" disabled=${isAtEnd} onMouseDown=${keepFocus} onClick=${() => go('down')}>↓</button>
    </div>
    <div class="questions" role="toolbar" aria-label="说过的话" aria-orientation="vertical" ref=${marks} onKeyDown=${onKey} onMouseLeave=${() => setShown(null)}>
      ${chosen.map((question) => html`
        <button key=${question.id} aria-label=${`${question.who}：${question.text.slice(0, 80)}`} aria-current=${question === reached ? 'true' : undefined} tabindex=${question === reached ? 0 : -1}
          onMouseEnter=${() => setShown(question.id)} onFocus=${() => setShown(question.id)} onBlur=${() => setShown(null)} onMouseDown=${keepFocus} onClick=${() => onGo(placeOf(question))}><span class="mark"></span></button>`)}
      ${preview && html`
        <div class="preview" aria-hidden="true" style=${`top:${((chosen.indexOf(preview) + 0.5) / chosen.length) * 100}%`}>
          <div class="row gap6 tiny muted"><b class="who">${preview.who}</b>${ago(preview.at, now)}</div><div class="lines2 anywhere">${preview.text}</div>
        </div>`}
    </div>`
}
