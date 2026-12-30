/**
 * What a plugin, or the program on a computer, reports: only what is known here is taken, and all of it is cleaned once more, whoever
 * says that it was. What is not as it should be is left out, and the rest is taken: a report is never refused for one line of it.
 */
import { setImmediate as soon } from 'node:timers/promises'
import { codeOk, REPORT, stackForReport, wordsForReport } from '../../host/report-words.mjs'
import { inTurns } from '../in-turns.mjs'
import { now } from '../clock.mjs'

/** Where something went wrong. What the server says of itself does not come in by a request. */
const PARTS = ['panel', 'worker', 'program']
const LEVELS = ['error', 'warn', 'info']
const PLACES = ['local', 'ssh', 'wsl']
const ID = /^[A-Za-z0-9-]{1,64}$/
const COMPUTER = /^[0-9a-f]{8,64}$/
const TOOL = /^[a-z][a-z0-9-]{0,30}$/
/** Nobody counts higher, and SQLite takes nothing larger than some of what JSON can say. */
const MOST = 1_000_000_000

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const matching = (value, pattern) => (typeof value === 'string' && pattern.test(value) ? value : '')
const oneOf = (value, all) => (all.includes(value) ? value : '')
/** A version, or what a system is called. */
const about = (value) => (typeof value === 'string' ? wordsForReport(value.replace(/[^\w .+()~-]/g, ''), { most: REPORT.about }) : '')
const amount = (value, least = 0) => (Number.isFinite(value) && value >= least ? Math.min(Math.round(value), MOST) : null)
/** A moment, or this one where it says none. */
const moment = (value) => (Number.isFinite(value) && value > 0 ? Math.min(Math.round(value), now()) : now())

/** What is said of the computer that a report comes from. */
export function originFrom(said) {
  const { place, computer, plugin, program, orca, os, tools } = isObject(said) ? said : {}
  return {
    place: oneOf(place, PLACES), computer: matching(computer, COMPUTER), plugin: about(plugin), program: amount(program), orca: about(orca), os: about(os),
    tools: Object.fromEntries(Object.entries(isObject(tools) ? tools : {}).filter(([name]) => TOOL.test(name)).slice(0, REPORT.tools).map(([name, version]) => [name, about(version)]))
  }
}

/** One request after the other, and whoever wants something else has a turn after each: fifty at once would keep them waiting for all of them. */
let line = Promise.resolve()

/** @param {unknown[]} said @returns {Promise<object[]>} what `kept.add` takes */
export function entriesFrom(said) {
  const entries = line.then(() => soon()).then(() => cleanedOf(said))
  line = entries.then(() => {}, () => {})
  return entries
}

async function cleanedOf(said) {
  // The same few steps are in the trail of each: they are cleaned once.
  const known = new Map()
  const step = (what) => {
    if (!known.has(what)) known.set(what, wordsForReport(what, { most: REPORT.what }))
    return known.get(what)
  }
  return (await inTurns(said.slice(0, REPORT.entries), (one) => entryFrom(one, step))).filter((entry) => entry !== null)
}

function entryFrom(said, step) {
  if (!isObject(said)) return null
  const { id, at, where, level, code, text, stack, times, ms, trail } = said
  if (!matching(id, ID) || !oneOf(where, PARTS) || !oneOf(level, LEVELS) || !codeOk(code)) return null
  return {
    id, at: moment(at), where, level, code, text: words(text), stack: typeof stack === 'string' ? stackForReport(stack) : '', times: amount(times, 1) ?? 1, ms: amount(ms),
    trail: (Array.isArray(trail) ? trail : []).slice(-REPORT.trail).filter((one) => isObject(one) && typeof one.what === 'string').map((one) => ({
      at: moment(one.at), what: step(one.what), ...(amount(one.ms) !== null && { ms: amount(one.ms) }), ...(typeof one.ok === 'boolean' && { ok: one.ok })
    }))
  }
}

const words = (text) => (typeof text === 'string' ? wordsForReport(text) : '')
