/**
 * What somebody can do first who has just joined: no tour of what there is, but up to three things that are of use to them
 * now, each done by one press. By what is there: a login that is missing, a colleague's session to look at, one of their own
 * to share. Once one of them is done, all of it is gone for good.
 */
import type { App } from '../acts'
import { isShared } from '../logic/records'
import type { State } from '../store'

/** `name`: on its button. `isDone`: this person did it, now or before they were asked. A page of the panel gives one of its own by `first` (shell/page.ts). */
export type First = { id: string; title: string; about: string; name: string; act(): void; isDone: boolean }

const MOST = 3

/** What the skill 团队助手 is called (`TEAM_HELPER` in host/cli/helper-text.mjs), and by which name the page 技能 gives its own first thing: to install that. */
const [HELPER, INSTALLING] = ['team-helper', 'skills']
/** What is read here of the state of the page 技能, once that has read it. */
type Skills = { skills?: { value: { team: { name: string; here: string }[] } | null } }
/** Whether the agents on this computer know what to do with such words: they do once 团队助手 is installed. */
const understands = (state: State): boolean => (state.pageStates.skills as Skills | undefined)?.skills?.value?.team.some(({ name, here }) => name === HELPER && here !== 'no') ?? false

/** All that could be done first, the most useful ahead. */
function firsts(app: App): First[] {
  const { state, acts } = app
  const status = state.status.value!
  const records = Object.values(state.records)
  const others = state.people.filter(({ id }) => id !== status.me!.id)
  /** What a colleague did last, of what they share. It is opened, and not the list of all: whoever has just joined is there already. */
  const newest = records.filter(({ mine, canOpen }) => !mine && canOpen).toSorted((one, other) => other.updatedAt - one.updatedAt)[0]
  const isHelped = understands(state)
  /** Connecting is behind them, and not what they just did from here. */
  const isPast = status.connects && state.firsts !== 'connecting'
  return [
    // That the helper is installed is no end: what can be said to it from now on comes in the place of that.
    ...acts.pagesNow().flatMap((page) => page.first(app) ?? []).filter(({ id }) => !(isHelped && id === INSTALLING)),
    ...(isHelped ? [{
      id: 'say', title: '你可以这样说：“今天有什么要我做的”', about: '点一下，替你跟 AI 说。以后在任何一个聊天里直接说也行。', name: '说',
      act: () => {
        // Where it could not be handed on, this is still to do.
        void acts.handToSession({ about: 'first today', title: '今天要做的', words: '今天有什么要我做的？', into: 'new' }).then((isHanded) => { if (isHanded) acts.endFirsts() })
      }, isDone: false
    }] : []),
    ...(others.length === 0 && status.me!.isAdmin ? [{ id: 'invite', title: '请一位同事进来', about: '给你一个链接，发给他就行。', name: '邀请', act: acts.inviteColleague, isDone: false }] : []),
    ...(newest ? [{
      id: 'look', title: '看看同事在做什么', about: `${newest.owner} 共享的「${newest.title}」，点开就能跟着看。`, name: '去看', act: () => acts.openSession(newest.key),
      isDone: records.some(({ key, mine }) => !mine && state.seen[key] !== undefined)
    }] : []),
    isPast
      ? { id: 'share', title: '把一个会话共享给同事', about: '在“我的”里点它的 ⋯，再点“共享”，选给谁看。', name: '去选一个', act: () => acts.showTab('mine'), isDone: records.some((rec) => rec.mine && isShared(rec)) }
      : { id: 'connect', title: '连接这台电脑', about: '连上以后，才能共享自己的会话，或者把同事的接过来做。', name: '去连接', isDone: status.connects && !status.problem,
        act: () => {
          acts.firstConnects()
          acts.showComputers()
        } }
  ]
}

/** What is shown; null where one of them is done, and nothing once that is known. */
export function firstSteps(app: App): First[] | null {
  const all = firsts(app)
  return all.some(({ isDone }) => isDone) ? null : all.slice(0, MOST)
}
