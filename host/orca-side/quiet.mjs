/**
 * What an Orca asks a remote machine for besides sessions. None of it is here, and that must not show as something that is
 * broken: what Orca asks for by itself, over and over, gets an answer that keeps it still; what a person asked for gets a
 * sentence that says why not. Whatever is not named here is refused as an older Orca would, which each Orca knows how to take.
 */

/** Orca shows this where somebody opens the files of such a “machine”, or wants a terminal or a workspace on it. */
export const NOT_HERE = '这里只有同事共享给你的会话，不能新建项目、开终端或看文件。'
/** The same where somebody wants a colleague, or one of their projects, to have another name or picture, or to be gone. */
export const FOLLOWS = '同事和项目是跟着共享来的，在这里改不了，也删不掉。不想看到某个同事，点他名字右边“⋯”里的“在侧边栏中隐藏”；全都不要，到“团队会话”面板的设置里，关掉“在 Orca 左边显示同事的会话”。'
const NOTHING_LIKE_IT = '这里只有同事共享给你的会话，没有这一项。'
const UNKNOWN = 'method_not_found'
/** With this one Orca neither asks again nor offers to repair it. */
export const REFUSED = 'forbidden'

export class Refused extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

/** Asked for by Orca itself: when it connects, when a window opens, and some of it every few seconds. */
const STILL = {
  'projectGroup.list': () => ({ groups: [] }),
  'folderWorkspace.list': () => ({ folderWorkspaces: [] }),
  'worktree.lineageList': () => ({ lineage: {}, workspaceLineage: {} }),
  'ssh.listTargetSummaries': () => ({ targets: [] }),
  'ssh.listRemovedTargetLabels': () => ({ labels: {} }),
  'agentSession.restartResumable': () => ({ sessions: [], failed: [] }),
  'aiVault.listSessions': () => ({ sessions: [], issues: [], scannedAt: new Date().toISOString() }), // asked with every other machine for one's own past sessions, which have in red above them what one of the machines refuses
  'preflight.detectAgents': () => [],
  'jira.status': () => ({ connected: false, viewer: null }), // asked with the settings of a project, which write in red what they are refused with
  'workspacePorts.scan': () => ({ platform: 'unknown', scannedAt: Date.now(), ports: [], skipped: true })
}

/** What Orca asks for by itself and leaves alone once it may not have it. Of `repo.hooksCheck` it would say otherwise that a setup script could not be checked. */
const NOT_FOR_YOU = new Set(['repo.hooksCheck', 'repo.setupScriptImports'])

/** What a person sets going. */
const ABOUT_A_PROJECT = /^(repo\.(rm|update|setHidden|setBaseRef|reorder)|worktree\.(rm|set|archive|restore|sleep)|project\.(update|setSecretBinding|deleteSecretBinding)|projectGroup\.(create|update|updateMany|delete|moveProject))$/
const BY_HAND = /^(files|git|terminal|worktree|repo|project|projectGroup|projectHostSetup|folderWorkspace|agent|browser|emulator|session\.tabs|agentSession)\./

export function quietAnswer(method) {
  if (Object.hasOwn(STILL, method)) return STILL[method]()
  if (NOT_FOR_YOU.has(method)) throw new Refused(REFUSED, NOT_HERE)
  if (ABOUT_A_PROJECT.test(method)) throw new Refused(UNKNOWN, FOLLOWS)
  throw new Refused(UNKNOWN, BY_HAND.test(method) ? NOT_HERE : NOTHING_LIKE_IT)
}
