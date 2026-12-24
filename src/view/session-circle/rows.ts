/** For 待办: what a colleague has shared with this person. */
import type { App } from '../acts'
import type { Row } from '../shell/todo'
import { BLOCK } from './state'

export const sharedRows = (app: App): Row[] => app.state.circle.inbox.filter(({ block, kind }) => block === BLOCK && kind === 'shared').map((item): Row => {
  const open = () => app.acts.goToItem(item)
  return {
    id: `circle ${item.id}`, urgency: 'colleague', ...(item.by && { who: item.by }), at: item.at, text: item.text, ...(item.quote && { quote: item.quote }), acts: [{ name: '打开', act: open, isMain: true }], open
  }
})
