/** An entry of the team's knowledge goes into a session of this person's. The words are as if they had written them, and they see them before they are sent. */
import type { Handing } from '../../hand-to-session'
import type { Entry } from '../../knowledge/protocol'
import { shorten } from './words'

export const toUse = ({ id, when, do: act, repository }: Entry): Handing => ({
  about: `entry ${id}`, title: shorten(when, 40), words: `${when}。照团队的做法来。`, along: [{ kind: 'knowledge', id: String(id), name: `知识：${shorten(when, 14)}`, about: `${when} → ${act}` }], into: 'last', ...(repository && { project: repository })
})
