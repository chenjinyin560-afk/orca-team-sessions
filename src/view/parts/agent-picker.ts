/**
 * Which agent, with which of its models and how hard that is to think, in one line; a press opens it to choose from, as
 * Orca's own window has it where a session is handed over: a search on top, the agents beside their models, and the levels
 * of the model that is chosen; one agent alone is not there to be chosen. Which models there are is read when that is looked at, and nothing waits for it.
 */
import type { Agent, Model, Named, Setup } from '../../protocol'
import { html, useLayoutEffect, useRef, useState } from '../lib/preact-htm.mjs'
import { BY_ITSELF, found, setupWords } from '../logic/agent-picker'
import type { Read } from '../store'
import { AgentMark } from './agent-marks'

type Props = {
  label: string
  agents: (Agent & { isOwn: boolean })[]
  chosen: Agent
  setup: Setup
  /** What is chosen for an agent that is only looked at. */
  setupOf: (agent: string) => Setup
  modelsOf: (agent: string) => Read<Model[]> | undefined
  read: (agent: string) => void
  pick: (agent: string, setup: Setup) => void
  /** Why there is no model to choose here; empty where there is. */
  fixed: string
}

export function AgentPicker(props: Props) {
  const { label, chosen, setup, fixed } = props
  const [isOpen, setOpen] = useState(false)
  const line = useRef<HTMLButtonElement | null>(null)
  const words = fixed ? [] : setupWords(setup)
  const close = () => {
    setOpen(false)
    line.current?.focus()
  }
  return html`
    <div class="lbl">${label}</div>
    <button class="input wide picks" ref=${line} aria-haspopup="dialog" aria-expanded=${isOpen} aria-label=${`${label}：${[chosen.name, ...words].join('，')}`} title=${[chosen.name, ...words].join(' · ')} onClick=${() => (isOpen ? close() : setOpen(true))}>
      <span class="am"><${AgentMark} agent=${chosen} /></span>
      <span class="grow cut">${chosen.name}${words.map((one) => html`<span class="muted"> · ${one}</span>`)}</span>
      <span class="muted" aria-hidden="true">${isOpen ? '▴' : '▾'}</span>
    </button>
    ${isOpen && html`<${Choices} ...${props} close=${close} />`}`
}

function Choices({ agents, chosen, setup, setupOf, modelsOf, read, pick, fixed, close }: Props & { close: () => void }) {
  const [shown, show] = useState(chosen.kind)
  const [query, setQuery] = useState('')
  const box = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    box.current?.querySelector('input')?.focus()
    box.current?.scrollIntoView?.({ block: 'nearest' })
  }, [])
  useLayoutEffect(() => {
    // Once this drawing is done: reading changes the store, which draws anew.
    if (!fixed) void Promise.resolve().then(() => read(shown))
  }, [shown, fixed])
  useLayoutEffect(() => {
    if (query && !fixed) void Promise.resolve().then(() => agents.forEach(({ kind }) => read(kind)))
  }, [Boolean(query), fixed])

  const knownOf = (agent: string) => (fixed ? [] : modelsOf(agent)?.value ?? null)
  const matches = query.trim() ? found(query, agents, knownOf) : null
  const now = shown === chosen.kind ? setup : setupOf(shown)
  const model = knownOf(shown)?.find(({ id }) => id === now.model?.id)
  /** A model is taken at once, and its levels can be chosen then; there is nothing more to choose where it has none. */
  const take = (agent: string, one: Named | null, isLast: boolean) => {
    const kept = setupOf(agent)
    pick(agent, one ? { model: { id: one.id, name: one.name }, ...(kept.effort && (one as Model).efforts?.some(({ id }) => id === kept.effort!.id) && { effort: kept.effort }) } : {})
    show(agent)
    setQuery('')
    if (isLast) close()
  }
  const onKey = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement
    if (event.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault() // the dialog stays: only this goes
      return close()
    }
    const optionsOf = (list: Element) => [...list.querySelectorAll<HTMLElement>('[role=option]')]
    const lists = [...box.current!.querySelectorAll('[role=listbox]')].filter((list) => optionsOf(list).length > 0)
    const enter = (list: Element | undefined) => (list && (optionsOf(list).find((one) => one.getAttribute('aria-selected') === 'true') ?? optionsOf(list)[0]))?.focus()
    const list = target.closest('[role=listbox]')
    const goTo = (to: () => void) => {
      event.preventDefault()
      to()
    }
    if (!list) {
      if (event.key === 'ArrowDown') goTo(() => enter(lists.find((one) => one.classList.contains('models')) ?? lists[0]))
      if (event.key === 'Enter' && matches?.[0]) goTo(() => take(matches[0].agent.kind, matches[0].model, true))
      return
    }
    const [options, at] = [optionsOf(list), optionsOf(list).indexOf(target)]
    if (event.key === 'ArrowUp' && at === 0) return goTo(() => box.current!.querySelector('input')!.focus())
    const step = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: options.length - 1 }[event.key]
    if (step !== undefined) return goTo(() => options[Math.min(step, options.length - 1)]?.focus())
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') goTo(() => enter(lists[lists.indexOf(list) + (event.key === 'ArrowRight' ? 1 : -1)]))
  }

  return html`
    <div class="picker" role="dialog" aria-label="选 AI 工具和模型" ref=${box} onKeyDown=${onKey}>
      <input class="input wide" type="search" aria-label="搜索所有智能体和模型" placeholder="搜索所有智能体和模型…" value=${query} onInput=${(event: Event) => setQuery((event.target as HTMLInputElement).value)} />
      ${matches ? html`
        <div class="models" role="listbox" aria-label="找到的">
          ${matches.map(({ agent, model: one }, nth) => html`
            <${Option} key=${`${agent.kind} ${one?.id ?? ''}`} on=${agent.kind === chosen.kind && one?.id === setup.model?.id} isFirst=${nth === 0} onPick=${() => take(agent.kind, one, true)}>
              <span class="am"><${AgentMark} agent=${agent} /></span><span class="grow cut">${agent.name}${one && html`<span class="muted"> · ${one.name}</span>`}</span>
            <//>`)}
          ${matches.length === 0 && html`<div class="tiny muted" role="status">没有叫这个名字的智能体或模型</div>`}
        </div>` : html`
        <div class="cols">
          ${agents.length > 1 && html`<div class="rail" role="listbox" aria-label="AI 工具">
            ${agents.map((agent) => html`
              <button key=${agent.kind} class=${`mark ${agent.kind === shown ? 'on' : ''}`} role="option" aria-selected=${agent.kind === shown} aria-label=${`${agent.name}${agent.isOwn ? '（原来用的）' : ''}`} title=${`${agent.name}${agent.isOwn ? '（原来用的）' : ''}`} tabindex=${agent.kind === shown ? 0 : -1}
                onClick=${() => { show(agent.kind); pick(agent.kind, setupOf(agent.kind)) }}><span class="am"><${AgentMark} agent=${agent} /></span></button>`)}
          </div>`}
          <${Models} name=${agents.find(({ kind }) => kind === shown)?.name ?? ''} now=${now} list=${fixed ? undefined : modelsOf(shown)} fixed=${fixed} read=${() => read(shown)}
            take=${(one: Model | null) => take(shown, one, !one || one.efforts.length === 0)} />
          ${model && model.efforts.length > 0 && html`
            <div class="levels" role="listbox" aria-label="推理强度">
              <div class="tiny muted" aria-hidden="true">推理强度</div>
              ${[null, ...model.efforts].map((level) => html`
                <${Option} key=${level?.id ?? ''} on=${(level?.id ?? null) === (now.effort?.id ?? null)} onPick=${() => { pick(shown, { model: { id: model.id, name: model.name }, ...(level && { effort: level }) }); close() }}>${level?.name ?? BY_ITSELF}<//>`)}
            </div>`}
        </div>`}
    </div>`
}

/** The models of the agent that is looked at. That none is chosen is there at once, before anybody knows which there are. */
function Models({ name, now, list, fixed, read, take }: { name: string; now: Setup; list: Read<Model[]> | undefined; fixed: string; read: () => void; take: (model: Model | null) => void }) {
  const models = list?.value ?? []
  const own = models.find(({ isDefault }) => isDefault)
  // Chosen before, while it is not known yet whether it is there still.
  const before = !list?.value && !fixed ? now.model : undefined
  return html`
    <div class="models" role="listbox" aria-label=${`${name} 的模型`}>
      <div class="tiny muted" aria-hidden="true">${name}</div>
      <${Option} on=${!now.model || Boolean(fixed)} isFirst onPick=${() => take(null)}>${BY_ITSELF}${own && html`<span class="muted"> · 现在是 ${own.name}</span>`}<//>
      ${before && html`<${Option} on onPick=${() => {}}>${before.name}<//>`}
      ${models.map((one) => html`<${Option} key=${one.id} on=${one.id === now.model?.id} title=${one.id} onPick=${() => take(one)}>${one.name}<//>`)}
      ${fixed ? html`<div class="tiny muted">${fixed}</div>`
        : list?.failure ? html`<div class="tiny muted" role="status">没问到有哪些模型：${list.failure.text}。<button class="link" onClick=${read}>再问一次</button></div>`
          : !list?.value ? html`<div class="tiny muted" role="status">正在问有哪些模型……</div>`
            : models.length === 0 && html`<div class="tiny muted">只能用它默认的模型</div>`}
    </div>`
}

/** `isFirst`: Tab gets there where nothing is chosen. */
function Option({ on, isFirst = false, title, onPick, children }: { on: boolean; isFirst?: boolean; title?: string; onPick: () => void; children?: unknown }) {
  return html`<button class=${`one ${on ? 'on' : ''}`} role="option" aria-selected=${on} tabindex=${on || isFirst ? 0 : -1} title=${title} onClick=${onPick}><span class="grow cut row gap6">${children}</span>${on && html`<span aria-hidden="true">✓</span>`}</button>`
}
