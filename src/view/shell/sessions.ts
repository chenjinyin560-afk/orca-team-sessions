/** 会话: one's own sessions, or those that are shared in the team, whichever its switch says. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { Mine, MineHead } from '../screens/mine'
import { Team, TeamHead } from '../screens/team'
import type { Tab } from '../store'
import type { Half } from './page'
import { Switch } from './switch'

const HALVES: Half[] = [{ id: 'mine', name: '我的' }, { id: 'team', name: '团队' }]

/** The switch and the box over the list: they stay while the list scrolls. */
export function SessionsHead({ app }: { app: App }) {
  const { state: { tab }, acts } = app
  return html`
    <div class="row gap6 toolbar"><${Switch} label="谁的会话" halves=${HALVES} value=${tab} pick=${(id: string) => acts.showTab(id as Tab)} />
      ${tab === 'mine' ? html`<${MineHead} app=${app} />` : html`<${TeamHead} app=${app} />`}</div>`
}

export const Sessions = ({ app }: { app: App }) => (app.state.tab === 'mine' ? html`<${Mine} app=${app} />` : html`<${Team} app=${app} />`)
