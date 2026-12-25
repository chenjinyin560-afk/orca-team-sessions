/** One after the other on a line, each with its full stop but the last. What somebody wrote can end with one of its own, or with another mark. */
export const inSentences = (parts: (string | 0 | null | undefined | false)[]): string => (
  parts.filter((part): part is string => Boolean(part)).map((part, nth, all) => (nth === all.length - 1 || /[。！？!?…]”?$/.test(part) ? part : `${part}。`)).join('')
)
