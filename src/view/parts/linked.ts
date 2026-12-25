/**
 * A sentence of the panel's own that says where something is done: the name of that place in it is the way there. The
 * worker and the computers write the same name into what they say, so it is looked for in the sentence.
 */
import type { App } from '../acts'
import type { Child } from '../lib/preact-htm.mjs'
import { html } from '../lib/preact-htm.mjs'
import { settingsName } from '../logic/settings'
import { areListsHidden } from './sides'

/** How the place is written everywhere, whoever reads it; it is shown by the name that it has for this person. */
const COMPUTERS = '设置和成员 → 我的电脑'

/** Not for what people wrote. */
export function Linked({ app: { state, acts }, text }: { app: App; text: string }): Child {
  const go = () => {
    // Where the panel is narrow, the open session lies over the settings.
    if (areListsHidden()) acts.closeSession()
    acts.closeDialog()
    acts.showComputers()
  }
  const way = html`<button class="link inline" onClick=${go}>${settingsName(state.status.value?.me?.isAdmin)} → 我的电脑</button>`
  return text.split(COMPUTERS).flatMap((words, nth) => (nth === 0 ? [words] : [way, words]))
}
