/**
 * What the agents found in a night, until it is published. An administrator goes through it on one page: takes the tick off what
 * is not to go out yet, puts words right, or does not want one at all. Anybody else says what is wrong with one, for the
 * administrators alone. One press publishes all that is ticked, and the skill that goes with the entries (`skill.mjs`) in the same step.
 *
 * Several people and the agents are at it at once. So whoever decides says what they had before them, by the `seal` of each and of the
 * skill: where something is another by then, nothing is done, and they look again.
 */
import { cleanTextAgain } from '../../host/clean.mjs'
import { now } from '../clock.mjs'
import { readable, Refusal } from '../http.mjs'
import { MOST_WHY } from './proposals.mjs'
import { markOf, requireSame } from './seen.mjs'

/** @typedef {{ [id: string]: string }} Seen the seal of each of those that it is about */

/**
 * @param {{ entries: ReturnType<typeof import('./entries.mjs').createEntries>, proposals: ReturnType<typeof import('./proposals.mjs').createProposals>, skill: ReturnType<typeof import('./skill.mjs').createSkill> }} parts
 */
export function createFound({ entries, proposals, skill }) {
  const waiting = (user) => proposals.list(user).filter(({ runId }) => runId !== null)

  /** What stands on a card, and how the entries are that it is about. @param {ReturnType<typeof entries.revs>} revs */
  const sealOf = ({ id, what, entries: about, when, do: act, good, repository, kind, why, doubts = [] }, revs = entries.revs()) => (
    markOf([id, what, when, act, good, repository, kind, why, doubts, about.map((one) => [one, revs.get(one)])])
  )

  function one(user, id) {
    const found = waiting(user).find((proposal) => proposal.id === id)
    if (!found) throw new Refusal(410, 'gone', '这一处已经有人处理过了')
    return found
  }

  /** Those that somebody has looked at, as they still are. @param {unknown} given a `Seen` */
  function asSeen(user, given) {
    const seen = new Map(Object.entries(given ?? {}))
    const revs = entries.revs()
    const all = waiting(user).filter(({ id }) => seen.has(String(id)))
    requireSame(all.length === seen.size && all.every((proposal) => seen.get(String(proposal.id)) === sealOf(proposal, revs)))
    return all
  }

  /** What would come of it, before it is pressed. @param {unknown} ids those that are ticked */
  function preview(user, ids) {
    const wanted = new Set(Array.isArray(ids) ? ids.map(Number) : [])
    const all = waiting(user).filter(({ id }) => wanted.has(id))
    return { ids: all.map(({ id }) => id), ...skill.coming(all) }
  }

  /** @param {{ seen: unknown, skill: unknown }} asked `seen`: those that are ticked; none, where only what the agent would have the skill say is published. `skill`: the seal of the preview */
  function publish(user, { seen, skill: looked }) {
    const all = asSeen(user, seen)
    const next = skill.draft()
    if (all.length === 0 && !next) throw new Refusal(410, 'gone', '已经都处理过了')
    requireSame(skill.coming(all).seal === looked)
    const before = skill.version()
    const ways = entries.change(user, { taken: all.length, words: all.length === 0 ? '发布了技能“团队知识”新的说法' : '', said: next?.note }, () => [
      ...all.map((proposal) => proposals.apply(user, proposal, {}).back), skill.takeDraft()
    ])
    const version = skill.version()
    return { count: all.length, version: version === before ? 0 : version, undo: entries.undoable(user, () => ways.toReversed().forEach((back) => back())) }
  }

  /** Neither what was found nor how the agent would have the skill. What came in since is another matter. @param {{ seen: unknown, draft: unknown, why?: unknown }} asked `draft`: the seal of what the agent has written */
  function leaveAll(user, { seen, draft, why }) {
    const all = asSeen(user, seen)
    requireSame(skill.draftSeal() === (draft ?? ''))
    for (const proposal of all) proposals.settle(proposal, 'left', user, String(why ?? '').trim().slice(0, MOST_WHY))
    const back = skill.leaveDraft()
    return { count: all.length, undo: entries.undoable(user, () => {
      for (const proposal of all) proposals.settle(proposal, 'open', null)
      back()
    }) }
  }

  /** Other words on what was found, which are published with it. By that, what was said to be wrong is answered. */
  function putRight(user, id, { fields, seal }) {
    const proposal = one(user, id)
    requireSame(sealOf(proposal) === seal)
    proposals.rewrite(id, { ...proposals.asFields(proposal, fields), editedBy: user.id, doubts: [] })
    return { undo: null }
  }

  /** Anybody's word; the last one of each counts. Administrators read it, and nobody else: not the agents either. */
  function sayWrong(user, id, why) {
    const words = cleanTextAgain(readable(why)).slice(0, MOST_WHY)
    if (!words) throw new Refusal(400, 'bad_input', '说一句哪里不对，管理员看得到')
    const { doubts = [] } = one(user, id)
    proposals.rewrite(id, { doubts: [...doubts.filter(({ by }) => by !== user.id), { by: user.id, why: words, at: now() }] })
    return { undo: null }
  }

  return { waiting, sealOf, preview, publish, leaveAll, putRight, sayWrong }
}
