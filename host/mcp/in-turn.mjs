/** One after the other, by file: this program itself never has two that each write what the other did not know of. */
const going = new Map()

/** @template T @param {string} file @param {() => Promise<T>} work @returns {Promise<T>} */
export function inTurn(file, work) {
  const last = (going.get(file) ?? Promise.resolve()).then(work, work)
  going.set(file, last)
  const over = () => { if (going.get(file) === last) going.delete(file) }
  last.then(over, over)
  return last
}
