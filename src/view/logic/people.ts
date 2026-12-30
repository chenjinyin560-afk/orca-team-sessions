/** A person's picture while there is none: the last character of the name, on a colour that is always theirs. */

/** Notes in brackets after a name, as in “张小明(外包)”: they are not what the person is called. */
const NOTES_AT_END = /(?:\s*[(（\[【][^()（）\[\]【】]*[)）\]】])+\s*$/u
/** What a reader takes for a character of a name: a letter, a digit or a picture; not a bracket, a dot or a space. */
const OF_A_NAME = /[\p{L}\p{N}\p{Extended_Pictographic}\p{Regional_Indicator}]/u

/** An emoji made of several parts is one character. */
const lastIn = (text: string) => [...new Intl.Segmenter().segment(text)].map(({ segment }) => segment).findLast((one) => OF_A_NAME.test(one))

/** The last character of the name itself; of all that is written where the name is nothing but a note in brackets; “?” where there is none at all. */
export const letterOf = (name: string) => lastIn(name.replace(NOTES_AT_END, '')) ?? lastIn(name) ?? '?'

/** So many names stand in a line of words at most. */
const NAMED = 3
/** Several people in few words: of more, the first two and how many there are. */
export const named = (names: string[]): string => (names.length > NAMED ? `${names.slice(0, 2).join('、')}等 ${names.length} 人` : names.join('、'))

/** The same person has the same colour in every Orca: it comes from their id, not from the order in a list. */
export function hueOf(id: string): number {
  let sum = 0
  for (const char of id) sum = (sum * 31 + char.codePointAt(0)!) % 360
  return sum
}
