/**
 * What an agent did on the way to an answer, as it may be told in a group: how many files it read and changed, how often it
 * ran tests. Never which file and which command: a group can have people in it who may not see that.
 */

const LOOKS = new Set(['read', 'grep', 'glob', 'ls', 'notebookread'])
const CHANGES = new Set(['edit', 'multiedit', 'write', 'notebookedit', 'apply_patch'])
const RUNS = new Set(['bash', 'powershell', 'shell', 'exec', 'exec_command'])
const ASKS_OTHERS = new Set(['agent', 'task'])
const SEARCHES = new Set(['websearch', 'webfetch', 'web_search'])
/** A command that runs tests, whatever the project is written in. */
const TESTS = /\b(?:test|tests|pytest|vitest|jest|mocha|playwright|tsc|typecheck)\b/i

/** What kind of step a tool's use is, and about what: the same file twice is one file. */
function kindOf({ name, input = {} }) {
  const tool = String(name).toLowerCase()
  const about = String(input.file_path ?? input.path ?? input.pattern ?? '')
  if (LOOKS.has(tool)) return { kind: 'looks', about }
  if (CHANGES.has(tool)) return { kind: 'changes', about }
  if (RUNS.has(tool)) return { kind: TESTS.test(String(input.command ?? input.input ?? '')) ? 'tests' : 'runs' }
  if (ASKS_OTHERS.has(tool)) return { kind: 'others' }
  return { kind: SEARCHES.has(tool) ? 'searches' : 'more' }
}

const SAID = {
  looks: (count) => `看了 ${count} 个文件`, changes: (count) => `改了 ${count} 个文件`, tests: (count) => `跑了 ${count} 次测试`, runs: (count) => `运行了 ${count} 条命令`,
  searches: (count) => `上网查了 ${count} 次`, others: (count) => `分给别的 AI 做了 ${count} 件`, more: (count) => `别的 ${count} 步`
}
const NOW = { looks: '正在看文件', changes: '正在改文件', tests: '正在运行测试', runs: '正在运行命令', searches: '正在上网查', others: '正在等别的 AI', more: '正在做' }

/**
 * @param {{ name: string, input?: object }[]} uses the tools that were used, in their order
 * @returns {{ count: number, lines: string[] }} `count`: how many steps
 */
export function stepsOf(uses) {
  const found = new Map()
  uses.forEach((use, nth) => {
    const { kind, about } = kindOf(use)
    found.set(kind, (found.get(kind) ?? new Set()).add(about || nth))
  })
  return { count: uses.length, lines: Object.keys(SAID).filter((kind) => found.has(kind)).map((kind) => SAID[kind](found.get(kind).size)) }
}

/** What it is at now, in a few words. @param {{ name: string, input?: object } | null} use */
export const nowAt = (use) => `${use ? NOW[kindOf(use).kind] : '正在想'}……`
