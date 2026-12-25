/**
 * Reads JSON as people and editors write it: with comments, and with a comma after the last of a list. Some agents keep
 * their account in such a file, and Node reads only the strict kind.
 */
/** A quote after a backslash opens none; to try it would take for ever in a long text that is no JSON. */
const TEXT = String.raw`(?<!\\)"[^"\\]*(?:\\.[^"\\]*)*"`
/** Texts are matched as well, and stay: `//` and a comma before a bracket can stand in one. */
const [COMMENTS, LAST_COMMAS] = [String.raw`\/\/[^\n\r]*|\/\*[\s\S]*?(?:\*\/|$)`, String.raw`,(?=\s*[}\]])`].map((what) => new RegExp(`(${TEXT})|${what}`, 'g'))

/** @param {string} text @returns {any} fails as `JSON.parse` does */
export const parseLooseJson = (text) => JSON.parse(text.replace(COMMENTS, '$1').replace(LAST_COMMAS, '$1'))
