/**
 * For checks in which elements of the page are compared. When two differ, Node writes down all that hangs on both: the whole
 * page, its window and what belongs to that. That takes gigabytes and never ends, so a check that failed looked like a
 * panel that hangs, and the tests after it did not run at all. Here an element is compared, and told, by a name that no
 * other one has. Importing this is enough; kit.ts does.
 */
import { assert } from 'orca/testing'

const names = new WeakMap<object, string>()
let count = 0

const isNode = (value: object): value is Node => typeof (value as Node).nodeType === 'number' && typeof (value as Node).nodeName === 'string'

function nameOf(node: Node): string {
  const known = names.get(node)
  if (known) return known
  const { className = '' } = node as Element
  const name = `<${node.nodeName.toLowerCase()}${className && ` class="${className}"`}> “${(node.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)}”, element ${++count}`
  names.set(node, name)
  return name
}

/** The same with a name in the place of each element, as far in as checks have them. */
export function named(value: unknown): unknown {
  if (typeof value !== 'object' || value === null) return value
  if (isNode(value)) return nameOf(value)
  if (Array.isArray(value)) return value.some(hasNode) ? value.map(named) : value
  return hasNode(value) ? Object.fromEntries(Object.entries(value).map(([key, one]) => [key, named(one)])) : value
}

function hasNode(value: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false
  if (isNode(value)) return true
  const { constructor } = value
  return (Array.isArray(value) || constructor === Object) && Object.values(value).some(hasNode)
}

type Compare = (actual: unknown, expected: unknown, message?: string | Error) => void
const checks = assert as unknown as Record<string, Compare>
for (const how of ['equal', 'strictEqual', 'notEqual', 'notStrictEqual', 'deepEqual', 'deepStrictEqual', 'notDeepEqual', 'notDeepStrictEqual']) {
  const compare = checks[how]
  checks[how] = (actual, expected, message) => compare(named(actual), named(expected), message)
}
