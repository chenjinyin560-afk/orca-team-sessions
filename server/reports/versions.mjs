/** Which of two versions is the newer one: `0.2.0-beta.7` is from before `0.2.0-beta.12`, and both are from before `0.2.0`. */

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([\w.-]+))?/

/** @returns {{ numbers: number[], beta: (string | number)[] | null } | null} null for what is no version */
function partsOf(version) {
  const [is, major, minor, patch, beta] = VERSION.exec(version) ?? []
  if (is === undefined) return null
  return { numbers: [major, minor, patch].map(Number), beta: beta ? beta.split('.').map((part) => (/^\d+$/.test(part) ? Number(part) : part)) : null }
}

/** Below nothing where `one` is from before `other`. */
function compare(one, other) {
  const at = one.numbers.findIndex((part, nth) => part !== other.numbers[nth])
  if (at !== -1) return one.numbers[at] - other.numbers[at]
  if (!one.beta || !other.beta) return Number(!one.beta) - Number(!other.beta)
  for (const [nth, part] of one.beta.entries()) {
    const than = other.beta[nth]
    if (part === than) continue
    if (than === undefined) return 1
    return typeof part === 'number' && typeof than === 'number' ? part - than : String(part) < String(than) ? -1 : 1
  }
  return one.beta.length - other.beta.length
}

/** @param {string[]} versions @returns {string} '' where none of them is one */
export function newestOf(versions) {
  const known = versions.map((version) => ({ version, parts: partsOf(version) })).filter(({ parts }) => parts)
  return known.sort((one, other) => compare(other.parts, one.parts))[0]?.version ?? ''
}

/** Whether a version is from before `newest`. One that nobody can read is not said to be. */
export function isOlder(version, newest) {
  const [one, other] = [partsOf(version), partsOf(newest)]
  return Boolean(one && other) && compare(one, other) < 0
}
