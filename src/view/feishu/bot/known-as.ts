/** Whom in Feishu a bot takes for this person, in one line: so that they see it when that is somebody else, as whoever helped them with a phone. */
import type { Bot } from '../../../feishu/bot/protocol'
import type { App } from '../../acts'
import { html } from '../../lib/preact-htm.mjs'
import { ScanToAgree } from '../scan'
import type { BotActs } from './acts'
import { whoIsAskedAbout } from './parts'
import type { BotsState } from './state'

type Given = { app: App; state: BotsState; acts: BotActs; bot: Pick<Bot, 'id' | 'knowsMe' | 'nameInFeishu' | 'setup' | 'pressed'> }

/** Nothing where Feishu does not say the name, or an older server does not. Whom it does not know, or not any more, as they have said that it is not them, shows it in the same place who they are. */
export function KnownAs({ app, state, acts, bot }: Given) {
  const { id, knowsMe, nameInFeishu, setup } = bot
  const asked = state.all.value?.signIn?.bot === id ? state.all.value.signIn : null
  const isBusy = state.doing.includes('sign in')
  if (!knowsMe) {
    if (setup?.step || whoIsAskedAbout(bot)) return null // that is shown with what is left to be done until it is in use
    if (!asked) return html`<div class="row gap6 wrap small"><span class="muted">它还认不出你，不知道你在飞书里跟它说话。</span><button class="link" disabled=${isBusy} onClick=${() => void acts.signIn(id)}>${isBusy ? '正在拿二维码…' : '用你自己的飞书扫一次'}</button></div>`
    return html`<${ScanToAgree} app=${app} link=${asked.link} until=${asked.until} state=${asked.state} isBusy=${isBusy} openLink=${(address: string) => void acts.open(address)} copied=${acts.copied} onAgain=${() => void acts.signIn(id)} onCancel=${() => void acts.stopSignIn(id)} />`
  }
  if (!nameInFeishu) return null
  const isParting = state.doing.includes(`not me ${id}`)
  return html`
    <div class="row gap6 small muted" title="你在飞书里跟它说的，都从这个号来"><span class="cut">飞书里的 ${nameInFeishu}</span>
      <button class="link noshrink" disabled=${isParting} title="断开以后，用你自己的飞书再扫一次" onClick=${() => void acts.notMe(id)}>${isParting ? '正在断开…' : '不是我'}</button></div>`
}
