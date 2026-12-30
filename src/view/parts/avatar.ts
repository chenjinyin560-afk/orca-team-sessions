/** A person's picture. Without one from elsewhere: the last character of the name on a colour of their own. */
import { html } from '../lib/preact-htm.mjs'
import { hueOf, letterOf } from '../logic/people'

/** `online`: a dot says whether one of their computers is connected; left out where the server does not say. `isPale`: the character has their colour, and the ground a little of it. */
export function Avatar({ id, name, size = 28, online, isPale = false }: { id: string; name: string; size?: number; online?: boolean; isPale?: boolean }) {
  const note = online === undefined ? '' : online ? '（在线）' : '（不在线）'
  const theirs = `hsl(${hueOf(id)} 52% 45%)`
  return html`
    <span class=${`ava ${isPale ? 'pale' : ''}`} title=${`${name}${note}`} style=${`width:${size}px;height:${size}px;font-size:${Math.round(size * (isPale ? 0.43 : 0.46))}px;${isPale ? '--who' : 'background'}:${theirs}`}>
      ${letterOf(name)}${online !== undefined && html`<i class=${online ? 'dot' : 'dot off'}></i>`}
    </span>`
}
