/**
 * What an agent has not found in the sessions, though nobody can go by the entry without it: whom to ask, mostly, as people have no name
 * here. It leaves the place open, `（待管理员补：找谁）`, as its task says (`task.mjs`). An administrator fills that in before anybody is given the entry.
 */
const OPEN = /[（(]\s*待管理员补\s*(?:[:：]\s*([^（）()]*))?[）)]/g

/** @param {{ when?: string, do?: string, good?: string }} texts @returns {string[]} what is missing, in a few words each */
export const lacksIn = ({ when, do: act, good }) => [...new Set([when, act, good].flatMap((text) => [...String(text ?? '').matchAll(OPEN)].map(([, what]) => what?.trim() || '没有写明的内容')))]
