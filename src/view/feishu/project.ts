/**
 * 飞书项目 on the page 飞书: on 项目 the defects of one iteration, beside them that iteration or one of its defects; and its
 * login on 账号. How the two parts of the page come together, index.ts says; what each screen is, stands in project/.
 */
import { html } from '../lib/preact-htm.mjs'
import { SignInHere } from './account'
import type { FeishuPart } from './part'
import { createProjectActs, type ProjectActs } from './project/acts'
import { DefectBeside } from './project/defect'
import { DefectList, DefectsHead } from './project/defects'
import { NotReadLine } from './project/not-read'
import { initial, isSignedIn, type ProjectState } from './project/state'
import { IterationBeside, IterationPane } from './project/subscribe'

export const project: FeishuPart<ProjectState, ProjectActs> = {
  initial,
  createActs: createProjectActs,
  read({ state, acts }, where, isAsked) {
    if (where === 'account') return acts.readAccount(true)
    return Promise.all([acts.showSeen(), acts.readAccount(), acts.readIterations(isAsked), acts.readDefects(isAsked), isAsked && acts.readOpen(), state.told && acts.readTold(state.told), state.sessions.value && acts.readSessions(true)])
  },
  readTodo: ({ acts }) => acts.readAccount(),
  hear: ({ acts }, change) => acts.hear(change.about),
  needsLogin: ({ state }) => ['none', 'out', 'over'].includes(state.account.value?.is ?? ''),
  Head: ({ app, own: { state, acts } }) => html`<${DefectsHead} app=${app} state=${state} acts=${acts} />`,
  List({ app, own: { state, acts } }) {
    if (!isSignedIn(state)) return html`<${SignInHere} app=${app} project=${{ state, acts }} />`
    const { iteration, defects, iterations } = state
    return html`
      <${NotReadLine} state=${state} acts=${acts} now=${app.state.now} since=${(iteration ? defects : iterations).value?.at} />
      <${DefectList} app=${app} state=${state} acts=${acts} needs=${acts} />`
  },
  unopened: ({ state, acts }, app) => state.iteration && isSignedIn(state) && html`<${IterationPane} key=${state.iteration.iteration} app=${app} state=${state} acts=${acts} where=${state.iteration} />`,
  kinds: ['defect', 'iteration'],
  Beside: ({ app, own: { state, acts }, beside }) => html`<${beside.kind === 'iteration' ? IterationBeside : DefectBeside} key=${beside.id} app=${app} state=${state} acts=${acts} id=${beside.id} />`
}
