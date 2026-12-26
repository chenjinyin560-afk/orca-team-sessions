/**
 * Who answers: a session of this person's, one of their Orca Bots, or a session that begins with the first question. It is
 * chosen once for a bot, and every group and private chat with it follows that; where another one is chosen for just one
 * place, that one answers there. Either holds at once, and can be taken back for a while.
 */
import type { BotBrief, Chat, Choice, Place, WorkspaceChoice } from '../../../feishu/bot/protocol'
import type { App } from '../../acts'
import { html, useEffect, type Child } from '../../lib/preact-htm.mjs'
import { ago } from '../../logic/time'
import { AgentMark } from '../../parts/agent-marks'
import { Check } from '../../parts/icons'
import { Picker, type Option, type Options } from '../../parts/picker'
import type { BotActs } from './acts'
import { AnswererMark, calledIn, ForTeam, isOutsider, nameOf, quoted, whoIs, whomItAnswers } from './parts'
import type { BotsState } from './state'

type Given = { app: App; state: BotsState; acts: BotActs }
const FOLLOWS = 'follows'

const optionOf = (one: Choice, clock: number, isForMe: boolean): Option => ({
  id: one.key, name: one.title, mark: html`<${AgentMark} agent=${one.agent} />`, words: one.agent.name,
  more: [one.agent.name, !isForMe && whomItAnswers(one), one.state === 'working' && '正在运行', one.at && ago(one.at, clock)].filter(Boolean).join(' · ')
})

/** All of this person's: their sessions by project, the last used first, and under those their Orca Bots. `isForMe`: nobody else asks there. */
function offeredIn({ app, state: { choices: { value } } }: Pick<Given, 'app' | 'state'>, isForMe = false): Options[] {
  if (!value) return []
  const byProject = [...Map.groupBy(value.sessions.filter(({ isMine }) => isMine), ({ project }) => project)]
  const bots = (value.bots ?? []).map(({ id, name }): Option => ({ id: `orca-bot:${id}`, name, more: `你的 Orca 开着它才答${isForMe ? '' : ` · ${whomItAnswers({ onlyAnswers: 'asked' })}`}` }))
  return [
    ...byProject.map(([project, those]) => ({ title: project || '没有项目的', options: those.map((one) => optionOf(one, app.state.now, isForMe)) })),
    ...(value.bots === null && value.whyNoBots ? [{ title: '我的 Orca Bot', options: [{ id: 'none', name: '现在选不了', why: value.whyNoBots }] }] : bots.length > 0 ? [{ title: '我的 Orca Bot', options: bots }] : [])
  ]
}

/** What stands there while there is nothing to choose from. */
const noneIn = ({ choices: { reading, failure } }: BotsState): string => (failure && !reading ? `没读到你有哪些会话：${failure.text}` : reading ? '正在看你有哪些会话……' : '你还没有会话。在 Orca 里开一个，再回来选')

function useChoices({ state, acts }: Given): void {
  useEffect(() => { if (!state.choices.reading) void acts.readChoices() }, [])
}
/** Who answers now, as the field says it, whether or not it is one of those that can be chosen. */
const nowOf = ({ answerer }: Pick<Place, 'answerer'>) => (answerer ? { name: answerer.isHidden ? `${answerer.owner} 自己的会话` : answerer.title, more: answerer.project, mark: html`<${AnswererMark} one=${answerer} />` } : undefined)

/** For the whole bot. */
export function PickForBot(given: Given & { bot: Pick<BotBrief, 'id' | 'bound'> }) {
  const { state, acts, bot } = given
  useChoices(given)
  const pick = (id: string) => {
    const chosen = whoIs(id, state.choices.value)
    if (chosen) void acts.bind(bot.id, chosen.who, `以后都由${quoted(chosen.one, 12)}来答${whomItAnswers(chosen.one) ? `，${whomItAnswers(chosen.one)}` : '：它在的群、谁私聊它，都是'}。单独选了会话的地方不变。`)
  }
  return html`<${Picker} label="由哪个会话回答" hint="选一个会话" find="搜会话的标题、项目" none=${noneIn(state)} groups=${offeredIn(given)} value=${bot.bound?.key ?? null} now=${nowOf({ answerer: bot.bound ?? null })} disabled=${state.doing.includes(`bind ${bot.id}`)} pick=${pick} />`
}

/** For one group or private chat. `quiet`: only these words with a small arrow, and no field around them. */
export function PickForPlace(given: Given & { bot: BotBrief; place: Chat | Place; quiet?: string }) {
  const { state, acts, bot, place, quiet } = given
  const { follows, answerer } = place
  useChoices(given)
  const isForMe = place.kind === 'own' && place.who?.isMe === true
  const ask = place.kind === 'group' ? `${nameOf(place)} 里 @ ${bot.name}` : isForMe ? '你私聊它' : `${nameOf(place)} 私聊它`
  const follow: Options[] = bot.bound === undefined ? [] : [{ title: '', options: [{ id: FOLLOWS, name: '跟着机器人', more: bot.bound ? bot.bound.title : '机器人还没选会话' }] }]
  const pick = (id: string) => {
    if (id === FOLLOWS) return void acts.untie(bot.id, place, `${calledIn(place)}又跟着机器人了。`)
    const chosen = whoIs(id, state.choices.value)
    if (chosen) void acts.tie(bot.id, place, chosen.who, `${ask}，现在由${quoted(chosen.one, 12)}来答${!isForMe && whomItAnswers(chosen.one) ? `，${whomItAnswers(chosen.one)}` : ''}。`)
  }
  const begin = () => void acts.tie(bot.id, place, { session: 'new' }, `${ask}，下一句会新开一个会话来答。`)
  const isFollowing = bot.bound !== undefined && (follows || (!answerer && !bot.bound))
  return html`<${Picker} label="由哪个会话回答" hint="选一个会话" quiet=${quiet} find="搜会话的标题、项目" none=${noneIn(state)} groups=${[...follow, ...offeredIn(given, isForMe)]} value=${isFollowing ? FOLLOWS : answerer?.key ?? null} now=${nowOf(place)}
    disabled=${state.doing.includes(`tie ${place.id}`)} pick=${pick} last=${isOutsider(place) ? undefined : { name: '新开一个会话…', Fill: ({ close }: { close: () => void }) => html`<${Workspaces} state=${state} acts=${acts} close=${close} begin=${begin} />` }} />`
}

const inWords = ({ project, name, here, computer }: WorkspaceChoice) => `${project === name ? name : `${project} / ${name}`}${here ? '' : `（${computer}）`}`
/** Where a session begins that a question from Feishu opens. It is asked wherever a new one is chosen, and kept, as in Feishu itself nobody is asked. */
function Workspaces({ state, acts, close, begin }: Omit<Given, 'app'> & { close: () => void; begin: () => void }) {
  useEffect(() => { void acts.readBeginIn() }, [])
  const { value, reading, failure } = state.beginIn
  if (!value) return html`<div class="pick-none small muted" role="status">${failure && !reading ? failure.text : '正在看你的 Orca 里有哪些工作区……'}</div>`
  if (value.workspaces.length === 0) return html`<div class="pick-none small muted">你的 Orca 里没有能用的工作区。先在 Orca 里打开一个文件夹，再来选。</div>`
  const isBusy = state.doing.includes('begin in')
  const take = async (id: string) => {
    if (!await acts.keepBeginIn(id)) return
    close()
    begin()
  }
  return html`
    <div class="pick-title tiny muted">开在哪个工作区</div>
    ${value.workspaces.map((one) => html`<button key=${one.id} class="pick-one" disabled=${isBusy} data-first=${one.id === value.workspaceId} onClick=${() => void take(one.id)}><span class="pick-tick">${one.id === value.workspaceId && html`<${Check} />`}</span><span class="grow lines2 anywhere">${inWords(one)}</span></button>`)}
    <div class="pick-none tiny muted">第一个问题就是它的第一句。以后从飞书里新开的，都开在选的这里。新开的会话能动手，所以在群里只答你和你点名的人。</div>`
}

/** What whoever chose this one has to know, and nothing where all is as one would think. `in`: where its answers go. */
export function AboutAnswerer({ app, state, acts, of, where }: Given & { of: Pick<Place, 'answerer'>; where: string }): Child {
  const one = of.answerer
  const canLook = one?.kind === 'session' && one.isMine && !one.isAway && one.onlyAnswers !== 'asked' ? one : null
  useEffect(() => { if (canLook) void acts.readReach(canLook.key, canLook.here ? { local: canLook.here } : { session: canLook.key }) }, [canLook?.key])
  if (!one || one.isHidden) return null
  return html`
    ${one.here && html`<div class="small muted">会话留在你电脑上，只有回答发到${where}。</div>`}
    ${one.onlyAnswers === 'asked' && html`<div class="small muted">${one.kind === 'new' ? '新开的会话能动手' : one.kind === 'bot' ? 'Orca Bot 能动手，这里拦不住' : '这种 AI 关不掉动手的能力'}，所以只答你和你点名的人。要谁都能问，换一个 Claude 或 Codex 的会话。</div>`}
    ${one.isAway && html`<div class="small warnfg">它在的电脑现在没连上，有人问会说没送进去。</div>`}
    ${canLook && state.reach?.key === one.key && state.reach.reads === false && html`<div class="small muted">在这台电脑上，它只照会话里说过的来答，不去翻文件。</div>`}
    <${ForTeam} app=${app} of=${one} />`
}
