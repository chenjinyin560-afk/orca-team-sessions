/**
 * The keyboard, once Orca has brought a session's terminal or its chat to the front: it is to be there, and not in the panel any more.
 * Orca moves it by itself, but not into a terminal that it has only just made: that one is not drawn yet when Orca looks
 * for it, so its tab comes to the front and the keys stay here. A page cannot let go of them, whatever it blurs, and
 * nothing in the plugin interface does. What helps is to ask Orca once more when the terminal is there.
 */
import type { Clock } from './clock'

/** A new terminal is drawn within the first of these, or on a slow computer within a few of them. */
const [EVERY, TIMES] = [250, 12]

/**
 * To be called when it is pressed, and not only when it is there: Orca takes a moment, and whoever presses something else
 * meanwhile, as the next session, wants to have that in front.
 * @param brought whether it came to the front
 * @param again asks Orca for the same once more; it goes to where the session runs by now. Not once this person has done something in the panel since: then it is here that they want to go on.
 */
export async function handOver(clock: Clock, brought: Promise<boolean>, again: () => Promise<unknown>): Promise<void> {
  let isUsed = false
  const use = () => { isUsed = true }
  const used = ['pointerdown', 'keydown']
  for (const what of used) document.addEventListener(what, use, true)
  const isThere = await brought
  for (let nth = 0; isThere && nth < TIMES; nth++) {
    await clock.wait(EVERY)
    if (isUsed || !document.hasFocus()) break
    await again()
  }
  for (const what of used) document.removeEventListener(what, use, true)
}
