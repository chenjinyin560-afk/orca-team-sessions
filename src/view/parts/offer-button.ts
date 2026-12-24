/** The button for what is offered: it says what goes on once it is pressed, and cannot be pressed again until that is over. */
import { html } from '../lib/preact-htm.mjs'
import type { Offer } from '../logic/offers'

/** `look`: its classes besides those that every one of them has. */
export const OfferButton = ({ offer: { name, act, going, hint }, look = '' }: { offer: Offer; look?: string }) => html`<button class=${`btn sm ${look}`} title=${hint} disabled=${going !== ''} onClick=${act}>${going || name}</button>`
