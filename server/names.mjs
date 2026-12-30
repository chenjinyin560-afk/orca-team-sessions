/**
 * People are told apart by their names, and `【name】` stands before what they write to others. So
 * a name is one line without those brackets, with nothing in it that cannot be seen.
 */
import { Refusal } from './http.mjs'

const MAX_NAME = 40

/** Names that look the same are the same after this; empty if there is nothing to read. */
export function cleanName(name) {
  return name.normalize('NFKC') // wide and narrow letters are the same, and so are brackets for vertical text
    .replace(/\s*[\r\n\t\u2028\u2029]\s*/g, ' ')
    // What joins several emoji to one is not seen either, but without it they are several. Nor are the letters that
    // make a black flag the flag of Scotland.
    .replace(/(\p{RGI_Emoji_ZWJ_Sequence}|\p{RGI_Emoji_Tag_Sequence})|[【】\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/gv, '$1')
    .replace(/[\s\u2800]+/g, ' ') // U+2800 is an empty braille cell
    .trim()
}

/** The name that someone new chose. */
export function nameFrom(typed) {
  const name = typeof typed === 'string' ? cleanName(typed) : ''
  if (!name) throw new Refusal(400, 'bad_input', '名字里至少要有一个字，不能只填空格、【】或看不见的字符')
  if (lengthOf(name) > MAX_NAME) throw new Refusal(400, 'bad_input', `名字太长了，最多 ${MAX_NAME} 个字`)
  return name
}

/** An emoji is one, whatever it is made of. Marks on top of a letter count, too: there could be any number of them. */
function lengthOf(name) {
  return [...name.replace(/\p{RGI_Emoji}/gv, '字')].length
}
