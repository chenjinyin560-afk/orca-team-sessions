/**
 * What of an error goes out of this computer. Whatever is thrown on purpose says in a sentence what it is, for whoever asked. What the system or the
 * language says of an error that nobody thought of can name folders and files of this person, and it could stand in a group of Feishu's then.
 */
export const UNFORESEEN = '那台电脑上出了没有想到的问题，原因在它的日志里'
const OF_THE_SYSTEM = /^(?:E[A-Z]{3,}|ERR_\w+)$/
/** The same, where only the words came along: “ENOENT: no such file …”, “TypeError: …”. */
const BEGINS_SO = /^(?:E[A-Z]{3,}\b|\w*Error\b)/

/** Whether these are words of ours. A path can be in Chinese, too: what the system says has a code of its own. @param {{ message: string, code?: unknown, syscall?: unknown }} error */
export const isOurs = ({ message, code, syscall }) => /\p{Script=Han}/u.test(message) && !BEGINS_SO.test(message) && syscall === undefined && !OF_THE_SYSTEM.test(String(code ?? ''))

export const sentenceOf = (error) => (isOurs(error) ? error.message : UNFORESEEN)
