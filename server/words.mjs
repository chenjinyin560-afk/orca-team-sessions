/**
 * Full-text search over what people and agents said and which files and commands they used.
 * SQLite splits text at spaces and punctuation, so Chinese is indexed character by character and
 * searched as a phrase: any part of a sentence can be found.
 */
import { readablePaths } from '../host/clean.mjs'

const CHARACTER = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]/g
const MAX_TEXT = 20_000
const MAX_ARGUMENT = 300
const AROUND = 40

const spaced = (text) => text.replace(CHARACTER, ' $& ')

/** Tool results are left out: they are most of the volume and mostly noise. */
export function indexedText(item) {
  return spaced(item.blocks.map(textOf).join('\n').slice(0, MAX_TEXT))
}

function textOf(block) {
  if (block.t === 'text') return block.text
  if (block.t === 'use') return Object.values(block.input).filter((value) => typeof value === 'string').map((value) => value.slice(0, MAX_ARGUMENT)).join('\n')
  return ''
}

/**
 * What is looked for in what was said: SQLite keeps letters and digits. Signs or emoji that stand alone are no word
 * to it, and nothing contains a phrase without words.
 */
const wordsOf = (search) => search.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word))

/** All of the words, in any order; the last letters of a word may be missing. Empty if there is no word to look for. */
export function matchFor(search) {
  return wordsOf(search).map((word) => {
    const phrase = `"${spaced(word).trim().replaceAll('"', '""')}"`
    return /\w$/.test(word) ? `${phrase}*` : phrase
  }).join(' AND ')
}

/** The passage of an item around the first of the words, or around where that begins if it is long; with folders as people read them. */
export function excerpt(item, search) {
  const text = readablePaths(item.blocks.map(textOf).join('\n'))
  const [word] = wordsOf(search)
  const at = Math.max(0, text.toLowerCase().indexOf(word.toLowerCase()))
  const [start, end] = [Math.max(0, at - AROUND), at + Math.min(word.length, AROUND) + AROUND]
  return `${start > 0 ? '…' : ''}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${end < text.length ? '…' : ''}`
}
