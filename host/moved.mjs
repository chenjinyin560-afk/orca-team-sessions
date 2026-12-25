/**
 * That a session goes on in another workspace, as the folder of its own is gone. It is written into the file in which it goes
 * on (moved-copy.mjs), so that everybody who reads the conversation finds it there once, between what was said in the one place
 * and in the other: its owner, whoever it is shared with, and nobody else. Tried with Claude Code 2.1.358 and Codex 0.180.0
 * (2026-12-25): both go on with the file, and their models get what they get without this.
 */

/** The name that this has in a record of that file, beside all that the agent wrote there: no agent looks at a name that it does not know, so it is nothing that somebody said to it. */
export const MOVED = 'teamSessionsMoved'

/**
 * As an item of the conversation. Nothing is said in it: whoever does not know it, as a panel from before, or an agent that
 * goes on with a copy, passes it by.
 * @param {{ from: string, now: string, at: string }} moved what stands under `MOVED`: both places as people know them, and when that was
 */
export const movedItem = ({ from, now, at }) => ({ id: `moved ${at}`, kind: 'user', auto: true, moved: { from, now }, at, blocks: [] })

/** What everybody reads of it. That the folder was deleted nobody knows: it can have got another name, or been moved. @param {{ from: string, now: string }} moved */
export const movedWords = ({ from, now }) => `工作空间 ${from} 不在了，现在在 ${now} 里接着做`
