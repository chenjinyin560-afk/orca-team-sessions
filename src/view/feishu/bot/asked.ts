/** What people asked a bot: those that wait for a yes, and the last ones with what became of each. What is to be done about one is done on its line. */
import type { Asked, Bot, Waiting } from '../../../feishu/bot/protocol'
import type { App } from '../../acts'
import { html } from '../../lib/preact-htm.mjs'
import { atTime } from '../../logic/time'
import { Avatar } from '../../parts/avatar'
import { pressed } from '../../parts/rows'
import { Down, LINE, MenuButton, type MenuItem } from '../project/parts'
import type { BotActs, Choosing } from './acts'
import { brief, choiceItems, whoFrom } from './parts'
import type { BotsState } from './state'

type Given = { app: App; state: BotsState; acts: BotActs; bot: Bot }
export const faceOf = ({ who }: Asked): { id: string; name: string } => ({ id: who.id ?? `feishu ${who.name}`, name: who.name })

/** What comes of a yes, for whoever gave it. */
export const letIn = ({ who, isGroup }: Asked, title: string): string => (
  isGroup ? `以后 ${who.name} 能直接问。` : `${who.name} 的私聊以后接着${title ? `「${brief(title, 10)}」` : '新开的会话'}。他问的和答的，你和能看这个会话的人都看得到。`
)
export const ONCE = '答完这一句就完，下次还会先问你。'

/** Somebody whom the owner has not let in. In a private chat it is also chosen who answers them. */
export function WaitingRow({ app, state, acts, ask }: Given & { ask: Waiting }) {
  const { id, who, isGroup, where, words, may, whom, answerer } = ask
  const isBusy = state.doing.includes(`ask ${id}`)
  const own = answerer?.isMine ? answerer : null
  const pick = (choosing: Choosing) => {
    const chosen = whoFrom(choosing, state.choices.value)
    const title = 'session' in choosing ? state.choices.value?.sessions.find(({ key }) => key === choosing.session)?.title ?? '' : ''
    if (chosen) void acts.decide(id, 'always', letIn(ask, title), chosen)
  }
  const no: MenuItem = { label: '不理', danger: true, act: () => void acts.decide(id, 'no', `没理 ${who.name}。`) }
  const more = (): (MenuItem | false)[] => [
    own !== null && { label: '只答这一次', act: () => void acts.decide(id, 'once', ONCE) },
    ...(isGroup ? [] : choiceItems({ choices: state.choices.value, isReading: state.choices.reading, isGroup: true, now: null, pick })), LINE, no
  ]
  return html`
    <div class="item plain feishu-asking">
      <${Avatar} ...${faceOf(ask)} />
      <div class="col grow">
        <div class="row gap6"><span class="t grow">${where} · ${who.name}</span><span class="tiny warnfg noshrink">等${may ? '你' : ` ${whom} `}决定</span></div>
        <div class="small muted anywhere">“${words}”</div>
        <div class="tiny muted">${atTime(ask.at, app.state.now)}</div>
        ${may && html`
          <div class="row gap6 mt4 wrap">
            ${own && html`<button class="btn sm pri" disabled=${isBusy} onClick=${() => void acts.decide(id, 'always', letIn(ask, own.title))}>${isGroup ? '让他能发话' : `让「${brief(own.title, 6)}」答他`}</button>`}
            ${isGroup ? html`<button class="btn sm" disabled=${isBusy} onClick=${() => void acts.decide(id, 'once', ONCE)}>只答这一次</button>` : html`<button class="btn sm" disabled=${isBusy} onClick=${() => pick({ isNew: true })}>新开一个</button>`}
            <${MenuButton} label="别的" items=${more} disabled=${isBusy} />
          </div>`}
      </div>
    </div>`
}

const GOES_ON = ['sending', 'going']
const WRONG_WAY = ['off', 'stale', 'unsent', 'unsure', 'failed']

function whatBecame({ how, why, answer, answerer, isMine }: Asked): string {
  const whose = isMine ? '你' : ` ${answerer?.owner ?? '主人'} `
  if (GOES_ON.includes(how)) return '正在答……'
  if (how === 'off') return `${whose}的电脑没连上，没送进去`.trim()
  if (how === 'later') return `等${whose}上线就送`
  if (how === 'line') return '排着，前面还有别的在问'
  if (how === 'unsent') return '答了，正在发到飞书；连不上的话，连上就发'
  if (how === 'left') return why || '没理'
  return why || answer || '答了'
}

export function AskedRow({ app, state, acts, ask }: Given & { ask: Asked }) {
  const { id, at, who, words, how, ticket, wrong, answerer, isMine, where, mayBegin } = ask
  const isBusy = state.doing.includes(`ask ${id}`)
  const open = ticket?.link ? () => void acts.open(ticket.link!) : answerer?.isSession ? () => acts.openSession(answerer.key) : null
  const other = (): MenuItem[] => choiceItems({
    choices: state.choices.value, isReading: state.choices.reading, isGroup: true, now: null, mayBegin,
    pick(choosing) {
      const chosen = whoFrom(choosing, state.choices.value)
      if (chosen) void acts.again(id, chosen)
    }
  })
  return html`
    <div class=${`item feishu-asked ${open ? '' : 'plain'}`} ...${open ? pressed(open) : {}}>
      <span class="tiny muted feishu-at">${atTime(at, app.state.now).replace('今天 ', '')}</span>
      <div class="col grow">
        <div class="anywhere"><b>${who.name}</b> ${words}</div>
        ${wrong && html`<div class="small dangerfg anywhere">${wrong.by} 说不对：${wrong.words}</div>`}
        <div class=${`small anywhere ${WRONG_WAY.includes(how) ? 'warnfg' : 'muted'}`}>${whatBecame(ask)}</div>
        <div class="tiny muted">${[where, answerer?.title && `「${brief(answerer.title)}」`, ticket?.no].filter(Boolean).join(' · ')}</div>
        ${wrong?.isMine && html`
          <div class="row gap6 mt4 wrap">
            <button class="btn sm" disabled=${isBusy} onClick=${() => acts.openDialog('botAnswer', answerAbout(ask))}>回他一句</button>
            <button class="btn sm ghost" disabled=${isBusy} onClick=${() => void acts.wrongDone(id)}>知道了</button></div>`}
        ${isMine && ['off', 'stale', 'failed', 'later'].includes(how) && html`
          <div class="row gap6 mt4 wrap">
            ${how === 'off' && html`<button class="btn sm" disabled=${isBusy} onClick=${() => void acts.later(id)}>等电脑上线再送</button>`}
            ${(how === 'stale' || how === 'failed') && html`<button class="btn sm" disabled=${isBusy} onClick=${() => void acts.again(id)}>现在再送</button>`}
            ${how !== 'later' && html`<${MenuButton} label="换一个会话来答" look="btn sm" side="left" items=${other} disabled=${isBusy}>换一个会话来答 <${Down} /><//>`}
            <button class="btn sm ghost" disabled=${isBusy} onClick=${() => void acts.leave(id)}>${how === 'later' ? '不送了' : '不理'}</button></div>`}
      </div>
    </div>`
}

/** What the dialog 回他一句 is given. */
export const answerAbout = ({ id, words, wrong, who }: Asked) => ({ ask: id, who: wrong?.by ?? who.name, question: words, said: wrong?.words ?? '' })
