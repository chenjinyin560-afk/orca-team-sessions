/** For 待办: people who ask this person's agent something through a bot and wait for a yes, answers that somebody says are wrong, and what is only told. */
import type { InBot } from '../../../feishu/bot/protocol'
import type { App } from '../../acts'
import type { Row, RowAct } from '../../shell/todo'
import { inShort } from '../project/words'
import type { BotActs } from './acts'
import { answerAbout, faceOf, letIn, ONCE } from './asked'
import { brief } from './parts'
import type { BotsState } from './state'

export function botRows({ todo, doing }: BotsState, acts: BotActs, app: App): Row[] {
  const isBusy = (one: InBot) => doing.includes(`ask ${one.id}`)
  const open = (one: InBot) => () => void acts.show(one.bot.id)
  const asking = todo.asking.map((one): Row => {
    const { id, at, words, isGroup, where, answerer, who } = one
    const own = answerer?.isMine ? answerer : null
    const yes: RowAct = own ? { name: isGroup ? '让他能发话' : `让「${brief(own.title, 6)}」答他`, isMain: true, isBusy: isBusy(one), act: () => void acts.decide(id, 'always', letIn(one, own.title)) }
      : { name: '新开一个答他', isMain: true, isBusy: isBusy(one), act: () => void acts.decide(id, 'always', letIn(one, ''), { session: 'new' }) }
    const second: RowAct = own ? { name: '只答这一次', isBusy: isBusy(one), act: () => void acts.decide(id, 'once', ONCE) } : { name: '不理', isBusy: isBusy(one), act: () => void acts.decide(id, 'no', `没理 ${who.name}。`) }
    return { id: `feishu bot ask ${id}`, urgency: 'colleague', who: faceOf(one), at, text: `${isGroup ? `在 ${where} @ 机器人` : '私聊机器人'}，想问你的 AI 一句`, quote: `“${inShort(words, 80)}”`, acts: [yes, second], open: open(one) }
  })
  const wrong = todo.wrong.flatMap((one): Row[] => {
    const { id, at, isGroup, where, answer, ticket, answerer, wrong: said } = one
    if (!said) return []
    const look = ticket?.link ? () => void acts.open(ticket.link!) : answerer?.isSession ? () => acts.openSession(answerer.key) : open(one)
    return [{
      id: `feishu bot wrong ${id}`, urgency: 'returned', who: { id: `feishu ${said.by}`, name: said.by }, at, text: `说机器人${isGroup ? `在 ${where} ` : ''}答错了${ticket ? `，${ticket.no}` : ''}`,
      quote: `“${inShort(said.words, 60)}”机器人答的是：“${inShort(answer ?? '', 40)}”`, open: open(one),
      acts: [{ name: '去看', isMain: true, act: look }, { name: '回他一句', act: () => acts.openDialog('botAnswer', answerAbout(one)), isBusy: isBusy(one) }]
    }]
  })
  const news = app.state.circle.inbox.filter(({ block, isNews, kind }) => block === 'feishu' && isNews && kind.startsWith('bot.')).map((item): Row => ({
    id: `feishu bot news ${item.id}`, urgency: 'result', isNews: true, at: item.at, text: item.text, acts: [], open: () => acts.showPage('feishu', item.kind === 'bot.ready' ? 'bots' : 'account'), known: () => app.acts.putAway([item])
  }))
  return [...asking, ...wrong, ...news]
}
