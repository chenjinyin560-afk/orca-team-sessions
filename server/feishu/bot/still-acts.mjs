/**
 * Whom a removal from the team does not keep from having a colleague's agent do something: whoever is in a group in Feishu still
 * where all who are in it can. That they were named goes with them, see `forgetMember` in records.mjs. Only that there is such a
 * group is told, and not which: its owner has not shared that.
 */
import { setTimeout as sleep } from 'node:timers/promises'

/** Whoever is about to remove somebody waits for it. */
const PATIENCE = 4_000

/** @param {{ records: ReturnType<typeof import('./records.mjs').createRecords>, people: ReturnType<typeof import('./people.mjs').createPeople>, clientOf: (botId: string) => ReturnType<ReturnType<typeof import('../api.mjs').createFeishuApi>['app']> | undefined }} server */
export function createStillActs({ records, people, clientOf }) {
  /** @param {string} userId somebody who is in the team as yet */
  return async function stillActs(userId) {
    const groups = records.allPlaces().filter(({ kind, canAct, actAll, botId }) => {
      const bot = records.bot(botId)
      return kind === 'group' && canAct && actAll && bot.isOn && bot.madeBy !== userId // their own go with them
    })
    return (await Promise.all(groups.map((place) => canIn(place, userId)))).includes(true)
  }

  async function canIn({ botId, chatId }, userId) {
    const openId = people.linkedOpenId(botId, userId)
    if (openId === undefined) return true // they can be anybody in it
    const there = await Promise.race([clientOf(botId)?.peopleIn(chatId).catch(() => null), sleep(PATIENCE, null, { ref: false })])
    return !there || there.some((one) => one.openId === openId)
  }
}
