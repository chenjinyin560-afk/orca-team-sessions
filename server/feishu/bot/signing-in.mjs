/** A member signs in to a bot's app in Feishu, from their own panel, so that the bot knows who they are: the link, and what became of it. */
import { now } from '../../clock.mjs'
import { Refusal } from '../../http.mjs'

/**
 * @param {{ clientOf: (botId: string) => any, isReady: (bot: object) => boolean, onAgreed: (botId: string, openId: string, userId: string) => Promise<void>, changed: () => void, log: (line: string) => void }} server
 */
export function createSigningIn({ clientOf, isReady, onAgreed, changed, log }) {
  /** Member -> the link behind which they are to agree, and what became of it. */
  const signingIn = new Map()
  return { begin, of, stop, isSettled, keep }

  /** @returns {Promise<void>} the link is in `of`. A person has one at a time */
  async function begin(userId, bot) {
    const client = clientOf(bot.id)
    if (!client || !isReady(bot)) throw new Refusal(409, 'not_ready', '这个机器人现在没有连着飞书，过一会儿再试')
    const { link, code, every, lasts } = await client.askToSignIn().catch(({ message }) => {
      log(`没能向飞书要到登录的链接：${message}`)
      throw new Refusal(502, 'feishu_away', '没能向飞书要到登录的链接，过一会儿再试')
    })
    signingIn.set(userId, { botId: bot.id, link, code, every, until: now() + lasts, next: now() + every, state: 'waits', isAsking: false })
    changed()
  }

  function of(userId) {
    const one = signingIn.get(userId)
    return one ? { bot: one.botId, link: one.link, until: one.until, state: one.state } : null
  }

  function stop(userId) {
    signingIn.delete(userId)
    changed()
  }

  /** A bot knows somebody already: nobody has to agree to that any more. */
  function isSettled(userId, botId) {
    if (signingIn.get(userId)?.botId === botId) signingIn.delete(userId)
  }

  /** From time to time. */
  function keep() {
    for (const [userId, one] of signingIn) {
      if (one.state !== 'waits' || one.isAsking || one.next > now()) continue
      if (one.until <= now()) {
        one.state = 'expired'
        changed()
        continue
      }
      one.isAsking = true
      void askWhether(userId, one).catch(({ message }) => log(`没能问到登录了没有：${message}`)).finally(() => { one.isAsking = false })
    }
  }

  async function askWhether(userId, one) {
    one.next = now() + one.every
    const said = await clientOf(one.botId)?.signedIn(one.code)
    if (!said || signingIn.get(userId) !== one || said.state === 'waits') return // called off, or begun anew, meanwhile
    if (said.state === 'slower') return void (one.every += 5_000)
    if (said.state !== 'agreed') {
      one.state = said.state
      return changed()
    }
    signingIn.delete(userId)
    changed()
    await onAgreed(one.botId, said.openId, userId)
  }
}
