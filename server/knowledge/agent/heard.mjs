/** What is taken over of the words of an agent's program, whichever it is. */

/** A word of a program's own, as `error_max_turns`: nothing that anybody could have written. */
export const asCode = (value) => (typeof value === 'string' && /^[\w.-]{1,60}$/.test(value) ? value : undefined)
export const inOneLine = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 300)
/** What a call of a tool is about. */
export const inWords = (input) => String(input?.file_path ?? input?.path ?? input?.pattern ?? input?.command ?? '')
