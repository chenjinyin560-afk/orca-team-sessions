/**
 * 飞书项目 on the page 飞书: the iterations and their defects on 迭代, what is open beside them, and its login on 账号. How the
 * two parts of the page come together, index.ts says; what each screen is, stands in project/.
 */
import { html } from '../lib/preact-htm.mjs'
import { AccountCard } from './account'
import type { FeishuPart } from './part'
import { createProjectActs, type ProjectActs } from './project/acts'
import { DefectBeside } from './project/defect'
import { DefectList, DefectsHead } from './project/defects'
import { IterationList, SpaceTools } from './project/iterations'
import { NotReadLine } from './project/not-read'
import { initial, isSignedIn, type ProjectState } from './project/state'
import { IterationBeside } from './project/subscribe'

export const project: FeishuPart<ProjectState, ProjectActs> = {
  initial,
  createActs: createProjectActs,
  read({ state, acts }, where) {
    if (where === 'account') return acts.readAccount(true)
    return Promise.all([acts.readAccount(), state.iteration ? acts.readDefects() : acts.readIterations(), state.told && acts.readTold(state.told)])
  },
  readTodo: ({ acts }) => acts.readAccount(),
  hear: ({ acts }, change) => acts.hear(change.about),
  needsLogin: ({ state }) => ['none', 'out', 'over'].includes(state.account.value?.is ?? ''),
  coversSwitch: ({ state, acts }) => state.iteration !== null && acts.isOnLists(),
  Tools: ({ own: { state, acts } }) => !state.iteration && isSignedIn(state) && html`<${SpaceTools} state=${state} acts=${acts} />`,
  Head: ({ app, own: { state, acts } }) => html`<${DefectsHead} app=${app} state=${state} acts=${acts} />`,
  List({ app, own: { state, acts } }) {
    if (!isSignedIn(state)) return html`<div class="mt8"><${AccountCard} app=${app} project=${{ state, acts }} isOnward=${false} /></div>`
    const { iteration, defects, iterations } = state
    return html`
      <${NotReadLine} state=${state} acts=${acts} now=${app.state.now} since=${(iteration ? defects : iterations).value?.at} />
      ${iteration ? html`<${DefectList} app=${app} state=${state} acts=${acts} needs=${acts} />` : html`<${IterationList} app=${app} state=${state} acts=${acts} />`}`
  },
  kinds: ['defect', 'iteration'],
  Beside: ({ app, own: { state, acts }, beside }) => html`<${beside.kind === 'iteration' ? IterationBeside : DefectBeside} key=${beside.id} app=${app} state=${state} acts=${acts} id=${beside.id} />`
}
