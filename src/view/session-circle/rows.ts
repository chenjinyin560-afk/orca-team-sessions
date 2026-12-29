/** For 待办: what a colleague has shared with this person. */
import type { App } from '../acts'
import { html } from '../lib/preact-htm.mjs'
import { OPENING } from '../logic/offers'
import { Avatar } from '../parts/avatar'
import type { TodoRow } from '../todo/rows'
import { BLOCK } from './state'

export const sharedRows = ({ state, acts }: App): TodoRow[] => state.circle.inbox.filter(({ block, kind }) => block === BLOCK && kind === 'shared').map((item): TodoRow => {
  const open = () => acts.goToItem(item)
  const about = Object.values(state.records).find(({ id }) => id !== null && id === item.sessionId)
  return { lead: item.by && html`<${Avatar} id=${item.by.id} name=${item.by.name} />`, id: about?.key ?? item.sessionId ?? `circle ${item.id}`, title: `${item.by?.name ?? '有人'}${item.text}`, sub: [about?.project, about?.agent.name].filter(Boolean).join(' · '), at: item.at, act: { name: '打开', act: open, isBusy: about !== undefined && state.showing.includes(about.key), going: OPENING }, open }
})
