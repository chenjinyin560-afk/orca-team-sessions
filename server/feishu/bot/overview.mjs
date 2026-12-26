/**
 * What administrators read of all bots of the team, on their page in a browser: whose there are, whether each is connected, and how
 * often and why it did not answer lately. Of a bot of somebody else that is all: not which groups it is in, who asked there, nor when. What was
 * asked and answered stands here of none, also not of their own.
 */
import { now } from '../../clock.mjs'
import { NO_APP } from './connections.mjs'

const RECENTLY = 7 * 86_400_000
/** So many of one's own are listed one by one. */
const LISTED = 30

/** The first of these that fits says why. A name can stand in what was written down then, and in none of these. */
const REASONS = [
  [/发到飞书|没有发出去/, '答了，没能发到飞书'],
  [/重启了/, '团队服务器重启了，没有答完'],
  [/停在半路/, 'AI 停在半路，没有答完'],
  [/出错了|没能回答/, 'AI 出错了，没能回答'],
  [/接着说了别的/, '主人在电脑上接着说了别的，没有单独回答'],
  [/排了两个小时/, '前面的一直没有答完，等太久了'],
  [/不由它来答|不能往这个会话里发话/, '那里已经不由它来答了'],
  [/确认/, 'AI 在等主人确认一步操作'],
  [/./, '没有送进会话']
]
const [OFF, UNSURE, UNKNOWN] = ['主人的电脑没连上', '不确定送进会话没有', '不知道为什么']

const plainly = ({ how, why }) => (how === 'off' ? OFF : how === 'unsure' ? UNSURE : REASONS.find(([is]) => is.test(why))?.[1] ?? UNKNOWN)
/** For whoever made the bot, as their panel has it. */
const inFull = ({ how, why }) => (how === 'off' ? OFF : how === 'unsure' ? UNSURE : why || UNKNOWN)

/**
 * @param {{ store: import('../../store.mjs').Store, records: ReturnType<typeof import('./records.mjs').createRecords>, rules: ReturnType<typeof import('./rules.mjs').createRules>, bots: ReturnType<typeof import('./bots.mjs').createBots> }} server
 * @returns {(user: { id: string }) => object[]}
 */
export function createOverview({ store, records, rules, bots }) {
  return (user) => records.bots().map((bot) => {
    const { is, why } = bots.stateOf(bot)
    const failed = records.notAnswered(bot.id, now() - RECENTLY)
    const about = { id: bot.id, name: bot.name, by: { id: bot.madeBy, name: store.findUser(bot.madeBy)?.name ?? '' }, state: NO_APP.includes(bot.setup) ? 'unmade' : is, failed: failed.length }
    if (!rules.mayLookAfter(user, bot)) return { ...about, isMine: false, reasons: counted(failed.map(plainly)) }
    return { ...about, isMine: true, why, groups: records.placesOf(bot.id).filter(({ kind }) => kind === 'group').length, last: failed.slice(0, LISTED).map((ask) => ({ at: ask.at, why: inFull(ask) })) }
  })
}

/** Each once, what was there most often first. */
function counted(reasons) {
  return [...Map.groupBy(reasons, (why) => why)].map(([why, all]) => ({ why, times: all.length })).sort((one, other) => other.times - one.times)
}
