/**
 * Orca's command as a stand-in. What it prints is what a real one printed (orca-answers.json: each answer whole, only long lists are
 * cut), with other names and numbers in it: a stand-in that says more than Orca does hides what does not work.
 */
import { readFileSync } from 'node:fs'

const SAID = JSON.parse(readFileSync(new URL('orca-answers.json', import.meta.url), 'utf8'))
const like = (name) => structuredClone(SAID[name])

export const pluginAs = (pluginKey, status) => ({ ...like('plugin list, installed').answer.result.plugins.at(-1), pluginKey, status })
const environmentAs = ({ id, name, endpoint }) => {
  const one = like('environment list, one').answer.result.environments[0]
  return { ...one, id, name, endpoints: [{ ...one.endpoints[0], endpoint: endpoint ?? one.endpoints[0].endpoint }] }
}

/**
 * @param {{ runtimeId: string | null, plugins?: { pluginKey: string, status: string }[], environments?: { id: string, name: string, endpoint?: string }[] }} orca as it is now; `runtimeId` null: Orca is closed.
 *   What is added and taken away changes `environments`
 * @param {string[]} words
 * @returns {{ code: number, answer: object }} how it ends, and what it prints
 */
export function printed(orca, words) {
  const { runtimeId, plugins = [], environments = [] } = orca
  const what = words.slice(0, 2).join(' ')
  const given = (flag) => words[words.indexOf(flag) + 1]
  if (words[0] === 'status') {
    if (!runtimeId) return like('status, closed')
    const said = like('status')
    said.answer.result.runtime.runtimeId = said.answer._meta.runtimeId = runtimeId
    return said
  }
  if (what === 'plugin list') {
    if (!runtimeId) return like('plugin list, closed')
    const said = like('plugin list')
    said.answer.result.plugins = [...said.answer.result.plugins.slice(0, 1), ...plugins.map(({ pluginKey, status }) => pluginAs(pluginKey, status))]
    return said
  }
  if (what === 'environment list') {
    const said = like(environments.length > 0 ? 'environment list, one' : 'environment list, none')
    said.answer.result.environments = environments.map(environmentAs)
    return said
  }
  if (what === 'environment add') {
    const one = { id: `e${orca.count = (orca.count ?? 0) + 1}`, name: given('--name'), endpoint: JSON.parse(Buffer.from(new URL(given('--pairing-code')).searchParams.get('code'), 'base64url').toString()).endpoint }
    orca.environments = [...environments, one]
    const said = like('environment add, nobody answers')
    said.answer.result.environment = environmentAs(one)
    return said
  }
  if (what === 'environment rm') {
    const one = environments.find(({ id, name }) => [id, name].includes(given('--environment')))
    if (!one) return like('environment rm, not there')
    orca.environments = environments.filter((each) => each !== one)
    const said = like('environment rm')
    said.answer.result.removed = { ...said.answer.result.removed, id: one.id, name: one.name }
    return said
  }
  throw new Error(`no answer of Orca's is written down for: ${words.join(' ')}`)
}
