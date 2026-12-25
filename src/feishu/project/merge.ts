/**
 * Two people changed the same text at the same time: what each of them did to it is put together, line by line, as Git
 * does it. Also used by the panel, so nothing of Node's own is in here.
 */

/** What stands there in the end; or a place that both changed, each otherwise, which somebody has to settle. `before`: what it was. */
export type Piece = { text: string } | { before: string; own: string; theirs: string }
export type Pick = 'own' | 'theirs' | 'both'

/** `before`: the text that both began with. */
export function merge(before: string, own: string, theirs: string): Piece[] {
  const [old, mine, other] = [before, own, theirs].map((text) => text.split('\n'))
  const [inMine, inOther] = [same(old, mine), same(old, other)]
  const pieces: Piece[] = []
  let [at, atMine, atOther] = [0, 0, 0]
  while (at < old.length || atMine < mine.length || atOther < other.length) {
    const from = at
    while (at < old.length && inMine.get(at) === atMine && inOther.get(at) === atOther) [at, atMine, atOther] = [at + 1, atMine + 1, atOther + 1]
    if (at > from) {
      pieces.push({ text: old.slice(from, at).join('\n') })
      continue
    }
    // Up to the next line that neither of them has touched.
    let next = at
    while (next < old.length && !(inMine.has(next) && inOther.has(next))) next++
    const [toMine, toOther] = next < old.length ? [inMine.get(next)!, inOther.get(next)!] : [mine.length, other.length]
    pieces.push(...settled(old.slice(at, next), mine.slice(atMine, toMine), other.slice(atOther, toOther)))
    ;[at, atMine, atOther] = [next, toMine, toOther]
  }
  return pieces
}

/** Where only one of them changed something, that is how it is. */
function settled(old: string[], mine: string[], other: string[]): Piece[] {
  const [before, own, theirs] = [old, mine, other].map((lines) => lines.join('\n'))
  const isSame = (one: string[], another: string[]) => one.length === another.length && one.every((line, at) => line.trimEnd() === another[at].trimEnd())
  const taken = isSame(mine, old) || isSame(mine, other) ? other : isSame(other, old) ? mine : null
  return taken === null ? [{ before, own, theirs }] : taken.length > 0 ? [{ text: taken.join('\n') }] : []
}

/** The whole text, once each place that both changed was settled; `picks` in the order in which those stand there. */
export function together(pieces: Piece[], picks: Pick[]): string {
  let open = 0
  const texts = pieces.flatMap((piece) => {
    if ('text' in piece) return [piece.text]
    const pick = picks[open++]
    return [...(pick === 'theirs' ? [] : [piece.own]), ...(pick === 'own' ? [] : [piece.theirs])].filter((text) => text !== '')
  })
  return texts.join('\n')
}

/** Which line of the one is which of the other, for the most lines that can be the same in both in the same order. */
function same(one: string[], other: string[]): Map<number, number> {
  const isSame = (at: number, atOther: number) => one[at].trimEnd() === other[atOther].trimEnd()
  const found = new Map<number, number>()
  let [from, end, endOther] = [0, one.length, other.length]
  while (from < end && from < endOther && isSame(from, from)) found.set(from, from++)
  while (end > from && endOther > from && isSame(end - 1, endOther - 1)) found.set(--end, --endOther)
  // How many can be the same from here to the end, for each two lines.
  const width = endOther - from + 1
  const most = new Uint32Array((end - from + 1) * width)
  const put = (at: number, atOther: number) => (at - from) * width + atOther - from
  for (let at = end - 1; at >= from; at--) {
    for (let atOther = endOther - 1; atOther >= from; atOther--) {
      most[put(at, atOther)] = isSame(at, atOther) ? most[put(at + 1, atOther + 1)] + 1 : Math.max(most[put(at + 1, atOther)], most[put(at, atOther + 1)])
    }
  }
  for (let [at, atOther] = [from, from]; at < end && atOther < endOther;) {
    if (isSame(at, atOther)) found.set(at++, atOther++)
    else if (most[put(at + 1, atOther)] >= most[put(at, atOther + 1)]) at++
    else atOther++
  }
  return found
}
