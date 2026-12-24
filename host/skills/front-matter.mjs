/**
 * What stands at the head of a SKILL.md, between its two lines of `---`: the few things of it that are shown, or that say
 * what the skill does by itself. It is YAML; read here is what people write there: one word or sentence after a name, in
 * quotes or not, over several lines with `>` or `|`, and lists. What is not understood is left out, never guessed.
 */
const FENCE = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/
const NAMED = /^([A-Za-z][\w-]*):[ \t]*(.*)$/
/** Claude Code runs what stands so when the skill is opened, without asking. */
const RUNS_AT_ONCE = /(?:^|[^\w`])!`[^`\n]+`/m
const MOST = 1_024
/** What may stand at the head of a skill that is words alone: names for people, which no agent acts upon. */
const FOR_PEOPLE = new Set(['name', 'description', 'license', 'version', 'author'])
/** One name and its words on one line, written so that every reader of YAML takes them for just that: in quotes that end there, or without any sign that means something else. */
const ONE_LINE = /^([a-z]+):(?: +(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|(?![\s"'&*!|>{}[\]%@`#,?:-])(?:(?!: |:$| #).)+))? *$/
const OVER_LINES = /^([a-z]+): +[>|][+-]?[1-9]?[+-]? *$/
/** Signs that end a line for some and not for others, and those that nobody sees. */
const HIDDEN_ENDS = /\r(?!\n)|[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u2028\u2029]/
/** Anything like the ways in which agents run something when they open it, also where it might be none. */
const MAY_RUN_AT_ONCE = /!`|!\{|^[ \t]*(?:`{3,}|~{3,})[ \t]*!/m

/** The lines between the two of `---`, as they stand there; null where there is no such head at the very beginning. */
export const headIn = (text) => FENCE.exec(text)?.[1] ?? null

/**
 * Whether the head of a SKILL.md only says what the skill is, so that no agent does anything by it. It is not asked what is
 * in the way, but whether each line is one that is known: agents read more of YAML than this program does.
 */
export function isPlainHead(text) {
  const inside = headIn(text)
  if (inside === null || HIDDEN_ENDS.test(inside)) return false
  const lines = inside.split(/\r?\n/)
  for (let at = 0; at < lines.length; at++) {
    if (lines[at].trim() === '') continue
    const [, name] = ONE_LINE.exec(lines[at]) ?? OVER_LINES.exec(lines[at]) ?? []
    if (!FOR_PEOPLE.has(name)) return false
    if (OVER_LINES.test(lines[at])) while (at + 1 < lines.length && (lines[at + 1].startsWith(' ') || lines[at + 1].trim() === '')) at++
  }
  return true
}

/** Whether something under the head may be run as soon as an agent opens the file. */
export const mayRunAtOnce = (text) => MAY_RUN_AT_ONCE.test(text.slice(FENCE.exec(text)?.[0].length ?? 0))

/** @returns {{ head: Record<string, string>, body: string }} the words behind each name; of a list, all of them with commas between */
function read(text) {
  const [all, inside = ''] = FENCE.exec(text) ?? ['']
  /** @type {Record<string, string>} */
  const head = {}
  const lines = inside.split(/\r?\n/)
  for (let at = 0; at < lines.length; at++) {
    const [, name, first] = NAMED.exec(lines[at]) ?? []
    if (!name) continue
    const more = []
    while (at + 1 < lines.length && (/^\s/.test(lines[at + 1]) || /^- /.test(lines[at + 1]) || lines[at + 1] === '')) more.push(lines[++at])
    head[name] = valueOf(first, more)
  }
  return { head, body: text.slice(all.length) }
}

function valueOf(first, more) {
  const rest = more.map((line) => line.trim())
  if (/^[>|][+-]?\d?$/.test(first.trim())) return rest.join(' ').replace(/\s+/g, ' ').trim()
  if (first.trim() === '' && rest.some((line) => /^- /.test(line))) return rest.filter((line) => /^- /.test(line)).map((line) => unquoted(line.slice(2))).join(', ')
  return unquoted([first, ...rest].join(' '))
}

/** Without the quotes around it; without a note behind it where there are none. */
function unquoted(said) {
  const text = said.replace(/\s+/g, ' ').trim()
  const [, double] = /^"((?:[^"\\]|\\.)*)"/.exec(text) ?? []
  if (double !== undefined) return double.replace(/\\(["\\/])/g, '$1').replace(/\\n/g, ' ')
  const [, single] = /^'((?:[^']|'')*)'/.exec(text) ?? []
  if (single !== undefined) return single.replaceAll("''", "'")
  return text.replace(/\s#.*$/, '').trim()
}

/**
 * @param {string} text all of a SKILL.md, or its beginning
 * @returns {{ name: string, about: string, license: string, needs: string, asksNothingFor: string, hasHooks: boolean, runsAtOnce: boolean, body: string }}
 *   `needs`: the programs that it says it needs. `asksNothingFor`: the tools that an agent uses for it without asking
 */
export function headOf(text) {
  const { head, body } = read(text)
  const said = (name) => (head[name] ?? '').slice(0, MOST)
  return {
    name: said('name'), about: said('description'), license: said('license'), needs: said('compatibility'),
    asksNothingFor: said('allowed-tools'), hasHooks: 'hooks' in head, runsAtOnce: RUNS_AT_ONCE.test(body), body
  }
}
