/**
 * The form of what an agent brings back after it has gone through the sessions. This looks only at whether the fields are
 * there and can be read, not at what they say: on the computer, so that the agent can put it right at once, and once more
 * at the server, which also looks whether every place exists. Which kinds of entries there are, the team's standard says.
 */
import { HEADINGS } from '../../host/knowledge/standard.mjs'

/** `high`: the result was seen after the cure. `middle`: a part of it was. What was only said is not written down at all. */
export const SURE = ['high', 'middle']
/** `new`: there was none about this. `change`: one says something else now. `merge`: several said the same, and become the first of them. `out`: one is of no use any more. */
export const DEEDS = ['new', 'change', 'merge', 'out']
const MOST = { when: 160, do: 800, good: 240, why: 500, quote: 400, name: 120, how: 500, sign: 200, said: 60, line: 300 }
/** Five good ones are better than twenty, and more than that nobody goes through in the morning. */
export const MOST_CHANGES = 20
/** Of one person's sessions. */
export const MOST_EACH = 10
/** By the open format of skills (agentskills.io) a description has 1,024 letters at most, which is the least that any agent takes; and some of them show less of it when there are many. */
export const MOST_DESCRIPTION = 900
const [MOST_TOPICS, MOST_WHEN] = [30, 12]
export const PLACE = /^(s\d{1,4})#(\d+)$/

const isText = (value, name) => typeof value === 'string' && value.trim() !== '' && value.length <= MOST[name]
const isTexts = (value, name, most) => value === undefined || (Array.isArray(value) && value.length <= most && value.every((one) => isText(one, name)))
const isId = (value) => Number.isSafeInteger(value) && value > 0
const isThing = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

/** @returns {string[]} what is not as it should be, for whoever wrote it */
function placesIn(places, where) {
  if (!Array.isArray(places) || places.length === 0) return [`${where}：places 至少要有一处，写明在哪个会话、原话是什么`]
  return places.flatMap((place, nth) => (
    PLACE.test(place?.at) && isText(place.quote, 'quote') ? [] : [`${where}：places 第 ${nth + 1} 处不对，要写成 { "at": "s01#123", "quote": "原话" }，原话不超过 ${MOST.quote} 个字`]
  ))
}

function fieldsIn(one, names, where) {
  return names.flatMap((name) => (isText(one[name], name) ? [] : [`${where}：${name} 没有写，或者超过 ${MOST[name]} 个字`]))
}

/** One change of the knowledge. One that takes an entry out may be about something that no session shows, as that it stands in the README by now. */
export function problemsOfChange(one, nth, kinds) {
  const where = `changes 第 ${nth + 1} 处`
  if (!isThing(one) || !DEEDS.includes(one.what)) return [`${where}：what 要是 ${DEEDS.join('、')} 里的一个`]
  const about = one.what === 'new' ? [] : one.what === 'merge'
    ? (Array.isArray(one.entries) && one.entries.length > 1 && one.entries.every(isId) ? [] : [`${where}：entries 要写合并的那几条的编号，留下来的写在第一个`])
    : (isId(one.entry) ? [] : [`${where}：entry 要写是第几条`])
  if (one.what === 'out') return [...about, ...fieldsIn(one, ['why'], where), ...(one.places?.length ? placesIn(one.places, where) : [])]
  return [
    ...about, ...fieldsIn(one, ['when', 'do', 'good', 'why'], where), ...placesIn(one.places, where),
    ...(kinds.includes(one.kind) ? [] : [`${where}：kind 要是沉淀标准“留什么”里的一种：${kinds.join('、')}`]),
    ...(SURE.includes(one.sure) ? [] : [`${where}：sure 要是 ${SURE.join('、')} 里的一个，都算不上就不要写这一条`]),
    ...(typeof one.repository === 'string' ? [] : [`${where}：repository 要写仓库，全团队都用得上的写空的 ""`]),
    ...(isTexts(one.signs, 'sign', 5) && isTexts(one.said, 'said', 5) ? [] : [`${where}：signs 和 said 是最多 5 个短句的列表`])
  ]
}

const PROBLEMS = {
  checked: (one, where) => (isId(one.entry) && ['helped', 'wrong', 'unused'].includes(one.how) && (one.how === 'unused' || placesIn(one.places, where).length === 0) ? [] : [`${where}：要有 entry、how（helped、wrong、unused 里的一个）和 places`]),
  roots: (one, where) => [...fieldsIn(one, ['name', 'how'], where), ...placesIn(one.places, where)],
  rootsSeen: (one, where) => (isId(one.root) && typeof one.seen === 'boolean' && (!one.seen || placesIn(one.places, where).length === 0) ? [] : [`${where}：要有 root 和 seen，seen 是 true 时写 places`]),
  skills: (one, where) => (/^[a-z0-9][a-z0-9-]{1,62}$/.test(one.name) && isText(one.why, 'why') && isText(one.about, 'how') && typeof one.steps === 'string' && one.steps.trim() !== '' && one.steps.length < 20_000
    ? placesIn(one.places, where) : [`${where}：要有 name（小写字母、数字、短横线）、about、steps、why`]),
  standard: (one, where) => (HEADINGS.some(({ name }) => name === one.under) && isText(one.why, 'why') && (isText(one.add, 'line') || isText(one.takeOut, 'line'))
    ? [] : [`${where}：要有 under（${HEADINGS.map(({ name }) => name).join('、')} 里的一个）、add 或者 takeOut（一行字）、why`])
}

/**
 * All of it. Parts that are not there count as empty.
 * @param {any} result @param {string[]} kinds
 * @returns {string[]}
 */
export function problemsOf(result, kinds) {
  if (!isThing(result)) return ['整个文件要是一个 { … }']
  const { changes = [] } = result
  const names = ['changes', ...Object.keys(PROBLEMS)].filter((name) => result[name] !== undefined && !Array.isArray(result[name]))
  if (names.length > 0) return names.map((name) => `${name} 要是一个列表`)
  return [
    ...(changes.length > MOST_CHANGES ? [`changes 最多 ${MOST_CHANGES} 处，现在有 ${changes.length} 处，挑最有用的`] : []),
    ...changes.flatMap((one, nth) => problemsOfChange(one, nth, kinds)), ...problemsOfSkill(result.skill),
    ...Object.entries(PROBLEMS).flatMap(([name, problems]) => (result[name] ?? []).flatMap((one, nth) => (isThing(one) ? problems(one, `${name} 第 ${nth + 1} 个`) : [`${name} 第 ${nth + 1} 个要是一个 { … }`])))
  ]
}

/** The next version of the skill 团队知识. It may be missing: then nothing changes but the list of entries. @param {any} skill @returns {string[]} */
export function problemsOfSkill(skill) {
  if (skill === undefined || skill === null) return []
  if (!isThing(skill)) return ['skill 要是一个 { … }']
  const { description, when, topics, note, why } = skill
  return [
    ...(typeof description === 'string' && description.trim() !== '' && [...description].length <= MOST_DESCRIPTION && !/[<>]/.test(description) ? [] : [`skill 的 description 没有写，或者超过 ${MOST_DESCRIPTION} 个字，或者里面有尖括号`]),
    ...(Array.isArray(when) && when.length > 0 && isTexts(when, 'when', MOST_WHEN) ? [] : [`skill 的 when 是 1 到 ${MOST_WHEN} 句话，每句不超过 ${MOST.when} 个字`]),
    ...(isText(note, 'why') && isText(why, 'why') ? [] : ['skill 的 note（这一版改了什么）和 why（为什么这样改）都要写']),
    ...(Array.isArray(topics) && topics.length <= MOST_TOPICS ? topics.flatMap((topic, nth) => problemsOfTopic(topic, `skill 的 topics 第 ${nth + 1} 个`)) : [`skill 的 topics 是最多 ${MOST_TOPICS} 组的列表`])
  ]
}

function problemsOfTopic(topic, where) {
  if (!isThing(topic) || !isText(topic.name, 'said') || typeof topic.repository !== 'string' || !Array.isArray(topic.lines)) return [`${where}：要有 name（不超过 ${MOST.said} 个字）、repository、lines`]
  return topic.lines.every((one) => isThing(one) && isText(one.line, 'when') && (isId(one.entry) || (Number.isSafeInteger(one.change) && one.change >= 0))) ? [] : [`${where}：lines 里每一个要有 line（一句话），和 entry（现在第几条）或者 change（你在 changes 里写的第几个，从 0 数）`]
}

/** Those of a list that are as they should be: one that is not does not take the others along. */
export const wellFormed = (result, name) => (Array.isArray(result?.[name]) ? result[name].filter((one) => isThing(one) && PROBLEMS[name](one, '').length === 0) : [])
