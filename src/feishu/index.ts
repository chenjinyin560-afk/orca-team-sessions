/** 飞书 at the worker: what its page asks for, and what the team server sends for it. What this describes, worker/pages.ts says. */
import type { WorkerPage } from '../worker/pages'
import { answerBots, type BotsAtWork } from './bot'
import { answerProject, type ProjectAtWork } from './project'

let project: ProjectAtWork | null = null
let bots: BotsAtWork | null = null

/** Defects for whatever else is in the worker, as the command `team defect`; null until the plugin has begun. */
export const defects = () => project?.tools ?? null
/** What the server asks of the bots' part is only known once that has begun. */
const ofBots = (name: string): NonNullable<WorkerPage['calls']>[string] => (params, parts, claim) => bots!.calls[name](params, parts, claim)

export const feishu: WorkerPage = {
  name: 'feishu',
  answer(parts) {
    project = answerProject(parts)
    bots = answerBots(parts)
    // Signing in is once for both, and so is signing out.
    project.whenSignedIn(bots.signedIn)
  },
  hear(type) {
    if (type === 'feishu.project') project?.heard()
    if (type === 'feishu.bot.changed') bots?.heard()
  },
  calls: {
    'feishu.project.look': async ({ space, number }) => project!.look({ space: String(space), number: String(number) }),
    'feishu.bot.askOrcaBot': ofBots('feishu.bot.askOrcaBot'), 'feishu.bot.begin': ofBots('feishu.bot.begin'),
    'feishu.bot.canApprove': ofBots('feishu.bot.canApprove'), 'feishu.bot.approve': ofBots('feishu.bot.approve')
  },
  stop: () => project?.stop()
}
