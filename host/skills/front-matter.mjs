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
