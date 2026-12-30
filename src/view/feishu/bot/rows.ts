/** For 待办: what is only told of the bots. */
import type { App } from '../../acts'
import type { Row } from '../../shell/todo'
import type { BotActs } from './acts'

/** Those that are about a bot itself; of all others, the page says it that has the login. */
const OF_A_BOT = ['bot.ready', 'bot.parted']

export const botRows = (acts: BotActs, app: App): Row[] => app.state.circle.inbox.filter(({ block, isNews, kind }) => block === 'feishu' && isNews && kind.startsWith('bot.')).map((item): Row => ({
  id: `feishu bot news ${item.id}`, urgency: 'result', isNews: true, at: item.at, text: item.text, acts: [], open: () => acts.showPage('feishu', OF_A_BOT.includes(item.kind) ? 'bots' : 'account'), known: () => app.acts.putAway([item])
}))
