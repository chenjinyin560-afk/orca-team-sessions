/**
 * From the first press to the first answer in a group, one thing after the other. Each goes on to the next by itself, as the
 * server sees that it is done; whoever closes the panel finds the one where they stopped.
 */
import type { Bot, Setup as Steps } from '../../../feishu/bot/protocol'
import type { App } from '../../acts'
import { html, useEffect, type Child } from '../../lib/preact-htm.mjs'
import { copy } from '../../parts/code'
import { Check, Spin } from '../project/parts'
import { ScanToAgree } from '../scan'
import type { BotActs } from './acts'
import { Fold, isInUse, isReady, nameOf, quoted, whoIsAskedAbout } from './parts'
import type { BotsState } from './state'

type Here = { app: App; state: BotsState; acts: BotActs; bot: Bot }

/** What somebody agrees to on Feishu's page, and what each of it is for. The same as `SCOPES` in server/feishu/api.mjs. */
const AGREED = [
  ['看别人私聊它的话', '不然不知道你在跟它说什么'], ['看群里 @ 它的话', '群里别的话它看不到'], ['以它自己的名字发消息', '答你的时候用，不会冒充你'], ['看被引用的那一句', '你私聊它时引用一句，它才知道是哪一句。群里引用别人的话它看不到'],
  ['贴一个“收到”', '让你知道它看到了'], ['看自己在哪些群里、几个人', '接上之前告诉你多少人看得到'], ['看群里说话的人叫什么', '告诉主人是谁在问'], ['被拉进群、移出群时知道', '面板上那一行才对得上'],
  ['按邮箱查一个人在不在公司里', '登录过飞书的人，它按邮箱认得出是谁。你的邮箱对不上的，建好以后问一句是不是你'], ['改自己发的卡片', '“流式卡片”一段一段长出来，要用它']
]

type Is = 'done' | 'now' | 'later'
/** One thing to be done. */
function Step({ is, words, more, children }: { is: Is; words: Child; more?: Child; children?: Child }) {
  const mark = is === 'done' ? html`<span class="okfg"><${Check} /></span>` : html`<span class=${is === 'now' ? 'feishu-next' : 'feishu-await'}></span>`
  return html`<div class="feishu-step">${mark}<div class="col grow"><span class=${is === 'later' ? 'muted' : ''}>${words}</span>${more && html`<span class="small muted">${more}</span>`}</div>${children}</div>`
}

/** Why nobody hears from it, where that is known. */
const whyNot = ({ state: { is, why } }: Bot): string => (is === 'online' ? why : is === 'connecting' ? '正在连飞书……' : `现在连不上飞书${why && `：${why}`}`)

export function SetUp(here: Here) {
  const { bot } = here
  const { setup } = bot
  if (!setup?.step) return null
  if (isInUse(bot)) return bot.state.is === 'stopped' ? null : html`<${InUse} ...${here} byHand=${setup.byHand} />`
  const isChosen = !['confirm', 'refused', 'expired'].includes(setup.step)
  return bot.isOwnApp && isChosen ? html`<${OwnApp} ...${here} setup=${setup} />` : html`<${NewApp} ...${here} setup=${setup} />`
}

/** Nothing has to be done any more: it answers in the private chat at once, and in every group where somebody was chosen for that. Until it has done so once in a group, the way there stands here. */
function InUse({ byHand = [], ...here }: Here & { byHand?: Steps['byHand'] }) {
  const { acts, bot } = here
  const place = bot.groups.find(({ answerer }) => answerer) ?? null
  return html`
    <div class="card mt8">
      <b>${whyNot(bot) || '已经能用了'}</b>
      <div class="small muted">它认得你，随时可以私聊它。${place ? '' : '想在群里用，再做这一步：'}</div>
      <${Group} ...${here} isNow place=${place} />
      ${place?.link && html`<${Step} is="now" words="在群里 @ 它问一句"><button class="btn sm pri" onClick=${() => void acts.open(place.link!)}>去群里 @ 它</button><//>`}
      ${byHand.length > 0 && html`<${Fold} title="跟它说话没有回"><${ByHand} acts=${acts} byHand=${byHand} is="later" /><//>`}
    </div>`
}

/** What Feishu tells nobody of an app that somebody has set up by hand, each with a way to the very page. */
const ByHand = ({ acts, byHand, is, more }: { acts: BotActs; byHand: NonNullable<Steps['byHand']>; is: Is; more?: Child }) => byHand.map(({ what, link }) => html`<${Step} key=${link} is=${is} words=${what} more=${more}><button class="btn sm" onClick=${() => void acts.open(link)}>去看</button><//>`)

function NewApp({ setup, ...here }: Here & { setup: Steps }) {
  const { app, state, acts, bot } = here
  const { step, link, lacks = [] } = setup
  const isMade = step !== 'confirm' && step !== 'refused' && step !== 'expired'
  const isTried = step === 'group' || step === 'answer'
  const isAllowed = isMade && step !== 'check' && step !== 'admin'
  const place = bot.groups.find(({ answerer }) => answerer)
  const isAsking = state.doing.includes(`link ${bot.id}`)
  return html`
    <div class="card mt8">
      <b>${isMade ? '还差几步' : bot.isOwnApp ? '还没选好' : '还没建好'}</b>
      ${step === 'refused' && html`<div class="note warn mt8"><b>你在飞书里点了取消。</b>再来一次会换一个新的码。</div>`}
      ${step === 'expired' && html`<div class="note warn mt8"><b>过期了，没有等到你确认。</b>再来一次会换一个新的码。</div>`}
      <${Step} is=${isMade ? 'done' : 'now'} words=${isMade ? `建好了，${lacks.length > 0 ? `还少 ${lacks.length} 项权限` : '授权了'}${bot.knowsMe ? '，也认出了你' : ''}` : bot.isOwnApp ? '在飞书的页面里选一个你已有的应用' : '在飞书里确认一次'} more=${!isMade && (bot.isOwnApp ? '选好点确认，就接上了' : '点一次“确认创建”，就建好、授权')}>
        ${!isMade && !(step === 'confirm' && link) && html`<button class="btn sm pri" disabled=${isAsking} onClick=${() => void acts.askLink(bot.id)}>${isAsking ? '正在拿链接…' : '再来一次'}</button>`}
      <//>
      ${step === 'confirm' && link && html`<${ScanToAgree} app=${app} link=${link.link} until=${link.until} state=${link.until > app.state.now ? 'waits' : 'expired'} isBusy=${isAsking}
        openLink=${(address: string) => void acts.open(address)} copied=${acts.copied} onAgain=${() => void acts.askLink(bot.id)} onCancel=${() => void acts.remove(bot)} />`}
      ${!isMade && bot.isOwnApp && html`<div class="note warn mt8">它要是还接在别的程序上（包括 Orca），先在那边断开，不然消息会被分走。飞书会列出要给它的权限，确认前看一眼；我们不要求改它原来的设置，还缺的权限接上以后再补。</div>`}
      ${!isMade && !bot.isOwnApp && html`<${Fold} title="它会要哪几项权限"><div class="feishu-scopes">${AGREED.map(([what, why]) => html`<div key=${what}>${what}<div class="tiny muted">${why}</div></div>`)}</div><div class="tiny muted mt4">它不读群里别的话，不看你的日历和文档；公司的通讯录里，它只能按邮箱查一个人的编号，别的看不到。</div><//>`}
      ${step === 'check' && html`<div class="feishu-step"><${Spin} /><span class="grow muted">${whyNot(bot) || '正在看它能不能用……'}</span></div>`}
      ${isAllowed && !bot.knowsMe && setup.pressed === null && bot.by.id === app.state.status.value?.me?.id && html`<${KnowsMe} ...${here} words="让它认得你" />`}
      ${step === 'admin' && html`<${Step} is="now" words="等公司的飞书管理员批准，批了这里自己会变">${setup.adminLink && html`<button class="btn sm" onClick=${() => acts.copied(copy(forAdmin(bot, setup.adminLink!)), '审批链接，发给公司的飞书管理员')}>复制审批链接</button>`}<//>`}
      <${Step} is=${isTried ? 'done' : step === 'hello' ? 'now' : 'later'} words=${isTried ? '收得到，也发得出' : '在飞书里跟它说一句'} more=${step === 'hello' && (whyNot(bot) || '它马上会答。没有答的话，这里写为什么')}>
        ${step === 'hello' && bot.chatLink && html`<button class="btn sm pri" onClick=${() => void acts.open(bot.chatLink!)}>打开私聊</button>`}
      <//>
      ${bot.bound !== undefined && html`<${Step} is=${bot.bound ? 'done' : isTried ? 'now' : 'later'} words=${bot.bound ? `选好了，由${quoted(bot.bound, 10)}来答` : '选一个会话来答'} more=${!bot.bound && isAllowed && '在下面“由哪个会话回答”里选，群和私聊都跟着它'} />`}
      <${Group} bot=${bot} isNow=${isTried} place=${place ?? null} more=${isMade && !isAllowed ? '批了以后才能进群' : ''} />
      <${Step} is=${place && isTried ? 'now' : 'later'} words="群里第一次有人问，它答回去">
        ${place?.link && isTried && html`<button class="btn sm pri" onClick=${() => void acts.open(place.link!)}>去群里 @ 它</button>`}
      <//>
    </div>`
}

/** A group is only seen here once the bot is in it, and only people can put it there. */
function Group({ bot, isNow, place, more }: Pick<Here, 'bot'> & { isNow: boolean; place: Bot['groups'][number] | null; more?: string }) {
  if (place) return html`<${Step} is="done" words=${`进了 ${nameOf(place)}，由${quoted(place.answerer!, 10)}来答`} />`
  const isIn = bot.groups.length > 0
  return html`<${Step} is=${isNow ? 'now' : 'later'} words=${isIn ? '进群了，还没有会话在那里答' : '拉进一个群'} more=${isNow && !isIn ? `在飞书里打开那个群，点右上角“设置 → 群机器人 → 添加机器人”，搜「${bot.name}」加进去。加好以后，这里自己会变` : isNow ? '在“由哪个会话回答”里选一个，它就在群里答了' : more} />`
}

/** The bot learns who this person is in Feishu. `isReady`: false as long as it can ask nobody. */
function KnowsMe({ app, state, acts, bot, words, isReady = true }: Here & { words: string; isReady?: boolean }) {
  const asked = state.all.value?.signIn?.bot === bot.id ? state.all.value.signIn : null
  const isBusy = state.doing.includes('sign in')
  return html`
    <${Step} is=${isReady ? 'now' : 'later'} words=${words}>
      ${isReady && !asked && html`<button class="btn sm pri" disabled=${isBusy} onClick=${() => void acts.signIn(bot.id)}>${isBusy ? '正在拿二维码…' : '扫码'}</button>`}
    <//>
    ${asked && html`<${ScanToAgree} app=${app} link=${asked.link} until=${asked.until} state=${asked.state} isBusy=${isBusy} openLink=${(address: string) => void acts.open(address)} copied=${acts.copied} onAgain=${() => void acts.signIn(bot.id)} onCancel=${() => void acts.stopSignIn(bot.id)} />`}`
}

/**
 * Whoever was shown the square can have agreed in the place of the one who makes the bot, and is not called the same. What they say to it would be taken for this
 * person's: so nobody is taken for them before they say so. `isNamed`: with the name of the bot, where its page is not around it.
 */
export function WhoPressed({ state, acts, bot, isNamed = false }: { state: BotsState; acts: BotActs; bot: Pick<Bot, 'id' | 'name' | 'pressed'> & Partial<Pick<Bot, 'setup'>>; isNamed?: boolean }) {
  const pressed = whoIsAskedAbout(bot)
  if (!pressed) return null
  const isBusy = state.doing.includes(`maker ${bot.id}`)
  return html`
    <div class="note plain mt8"><b>${isNamed && `建机器人「${bot.name}」时，`}${pressed.name ? `在飞书里点同意的是 ${pressed.name}，是你吗？` : '在飞书里点同意的，是你自己吗？'}</b>
      <div>${!pressed.name && '我们不知道点的是谁。'}是你点的，点“是我”，不用再扫，以后这个人跟它说的都算你说的；没答以前不算。是别人帮你扫的，点“不是我”，这里会出一个新的码，用你自己的飞书再扫一次。</div>
      <div class="row gap6 mt4"><button class="btn sm pri" disabled=${isBusy} onClick=${() => void acts.sayWhoPressed(bot.id, true)}>是我</button><button class="btn sm" disabled=${isBusy} onClick=${() => void acts.sayWhoPressed(bot.id, false)}>不是我</button></div>
    </div>`
}

/** For whoever is to agree to it, to be sent by hand. */
const forAdmin = ({ name }: Bot, link: string): string => `我建了一个飞书机器人“${name}”，要你批一下：${link} 它只看 @ 它的话，不读群里别的。`
/** One more time on Feishu's page, which shows only what the app may not do yet. */
function AllowMore({ app, state, acts, bot }: Here) {
  const link = bot.setup?.link
  const isAsking = state.doing.includes(`link ${bot.id}`)
  if (!link?.isForMore) return html`<button class="btn sm pri" disabled=${isAsking} onClick=${() => void acts.askLink(bot.id)}>${isAsking ? '正在拿链接…' : '补一次授权'}</button>`
  return html`
    <${ScanToAgree} app=${app} link=${link.link} until=${link.until} state=${link.until > app.state.now ? 'waits' : 'expired'} isBusy=${isAsking} lead="用你自己的飞书扫，点“确认授权”"
      openLink=${(address: string) => void acts.open(address)} copied=${acts.copied} onAgain=${() => void acts.askLink(bot.id)} />`
}

/** An app that somebody had before: what it lacks, each with a way to the very page. Feishu says of some of it whether it is so, and of the rest nothing. */
function OwnApp({ setup: { step, lacks: said, byHand = [], scopesLink, pressed }, ...here }: Here & { setup: Steps }) {
  const { state, acts, bot } = here
  const asked = state.all.value?.signIn?.bot === bot.id ? state.all.value.signIn : null
  const isUsable = step !== 'check' && step !== 'admin'
  const lacks = said ?? []
  // Whoever has chosen the app in Feishu is known by that in a moment, or asked whether it was them; whoever has typed its two words has not been there yet.
  const isUnknown = isUsable && pressed === null && state.all.value !== null
  // Nothing else is left to be done, so the square is there without a press.
  useEffect(() => { if (isUnknown && !asked && !state.declined.includes(bot.id)) void acts.signIn(bot.id) }, [isUnknown])
  return html`
    <div class="card mt8">
      <b>${isUsable ? (lacks.length > 0 ? `能用了，还少 ${lacks.length} 项权限` : said ? '能查的都齐了' : '能用了。权限齐不齐，没有查到') : step === 'check' ? '正在看这个应用还缺什么' : lacks.length > 0 ? `这个应用还缺 ${lacks.length} 项权限` : '这个应用还不能用'}</b>
      ${whyNot(bot) && html`<div class="small warnfg mt4">${whyNot(bot)}</div>`}
      ${lacks.length > 0 ? html`
        <${Step} is="now" words="权限" more=${`现在${lacks.join('，')}`}>
          ${scopesLink && html`<button class="link small" onClick=${() => void acts.open(scopesLink)}>自己去“权限管理”加</button>`}
        <//><${AllowMore} ...${here} />` : said && isUsable && html`<${Step} is="done" words="权限" />`}
      <${ByHand} acts=${acts} byHand=${byHand} is=${isUsable ? 'later' : 'now'} more=${isUsable && '飞书查不出来。跟它说话没有回，就回来看这一样'} />
      ${!isUsable && html`<div class="tiny muted mt4">改好了，这里自己会变。没变就点右上角的“刷新”。</div>`}
      <${KnowsMe} ...${here} words="认出你是主人" isReady=${isUsable && pressed === null} />
    </div>`
}

/** It is in use, and may not do any more all that it is to: what does not work without it, and one press for all. */
export function Missing(here: Here) {
  const { bot } = here
  // Of an app that somebody had before, it stands among what is still to be done with it.
  const lacks = isReady(bot) && (isInUse(bot) || !bot.isOwnApp) ? bot.setup?.lacks ?? [] : []
  if (lacks.length === 0) return null
  return html`
    <div class="note warn mt8"><b>少了 ${lacks.length} 项权限。</b>现在${lacks.join('，')}。
      <div class="mt4"><${AllowMore} ...${here} /></div>
    </div>`
}
