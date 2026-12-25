/** Behind the title of one of this person's own sessions: the iterations that it follows, and the way to each. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import type { Rec } from '../logic/records'
import { Mark } from '../ui/mark'
import { Calendar } from './icons'

export function SessionMarks({ app: { state, acts }, rec: { own } }: { app: App; rec: Rec }) {
  if (!own) return null
  const iterations = state.following.filter(({ sourceId, hostId }) => sourceId === own.id && hostId === own.hostId)
  return html`<${Mark} name="订着迭代" targets=${iterations.map(({ space, iteration, name }) => ({ label: name, act: () => acts.openBeside({ page: 'feishu', kind: 'iteration', id: `${space}/${iteration}` }) }))}><${Calendar} /><//>`
}
