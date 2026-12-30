/**
 * DeepSeek's own agent program (dsh, github.com/deepseek-ai/deepseek-harness), as one of the kinds in `kinds.mjs`.
 *
 * As it comes it reads any file, runs commands, goes into the web, and sends the whole record of its work to DeepSeek beside each question (`session-log-deepseek`). So it is not
 * started with what it comes with, less this and that, but with an empty list and only the parts that are named here: what is not named is not there, also where a newer
 * version brings something along. Three things hold it: of tools it has only those of `deepseek-fence.mjs`, which look where a file lies; that plugin refuses
 * any other; and Node itself, which runs the program, lets the whole of it read and write only what `held` says, and start nothing.
 *
 * All of this was seen with this very version, and is written for its parts by their names: so it has to be this one and no other (`isExact`).
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { asCode, inOneLine, inWords } from './heard.mjs'

const [HOUR, MILLION] = [3_600_000, 1_000_000]
/**
 * What DeepSeek asks for a million tokens of deepseek-flash, in yuan, as its list said on 2026-12-25: https://api-docs.deepseek.com/zh-cn/quick_start/pricing/
 * `cached`: what it had been sent before. Twice as much while many ask: from Monday to Friday, 9 to 12 and 14 to 18 o'clock in Beijing. Not so on China's public
 * holidays, which nobody here knows of: on those more is counted than is paid.
 */
const PRICE = { fresh: 1, cached: 0.02, output: 4, busy: 2 }

/** @param {number} at */
function isBusy(at) {
  const there = new Date(at + 8 * HOUR)
  const [day, hour] = [there.getUTCDay(), there.getUTCHours()]
  return day >= 1 && day <= 5 && ((hour >= 9 && hour < 12) || (hour >= 14 && hour < 18))
}

/** @param {import('./kinds.mjs').Tokens} tokens @param {number} at when they were used @returns {number} yuan */
export const priceOf = ({ input, cached, output }, at) => (((input - cached) * PRICE.fresh + cached * PRICE.cached + output * PRICE.output) / MILLION) * (isBusy(at) ? PRICE.busy : 1)

const MODEL = 'deepseek-flash'
const PROFILE = 'team'
const part = (id, name, more = {}) => ({ id, name: `@deepseek-ai/${name}`, ...more })
/** All that the program is made of here. */
const PARTS = [
  part('timer', 'cordis-plugin-timer'), part('llm', 'dsh-llm'), part('llm-extensions', 'dsh-deepseek-llm-api-extensions'), part('deepseek-auth', 'dsh-deepseek-auth'),
  // Only this one model is known to it. DeepSeek itself takes any name that begins with claude-opus for its dearer one.
  part('llm-deepseek', 'dsh-llm-deepseek-api-key', { config: { baseURL: 'https://api.deepseek.com/anthropic', apiKeyEnv: 'DEEPSEEK_API_KEY', models: [{ id: MODEL, contextWindow: 1_048_576 }] } }),
  part('agent-default-model', 'dsh-agent-default-model', { config: { provider: 'deepseek-official', model: MODEL } }),
  part('llm-retry', 'dsh-llm-retry'),
  // Without a place to keep it, the record of the work is only in its memory.
  part('session', 'dsh-session-store'), part('session-data', 'dsh-session-data-persisted'), part('session-projection', 'dsh-session-projection'),
  part('system-prompt', 'dsh-system-prompt', { config: { personaPrefix: '' } }),
  part('tools', 'dsh-tools'), part('tool-registry-native', 'dsh-tool-registry-native'), { id: 'team-fence', name: './fence.mjs' },
  part('agent', 'dsh-agent'), part('agent-loop', 'dsh-agent-loop'),
  part('headless-startup', 'dsh-headless/startup'), part('headless-runner', 'dsh-headless', { inject: ['headlessStartup', 'teamFence'], config: { json: true } })
]

/** Its tools, by the names that Claude's have: the wall is tried with those, and a step is told by them. */
const NAMES = { read: 'Read', glob: 'Glob', grep: 'Grep', write: 'Write', edit: 'Edit' }
const nameOf = (tool) => (Object.hasOwn(NAMES, tool) ? NAMES[tool] : String(tool))

const WHERE = 'platform.deepseek.com'
const UNREACHED = '连不上 DeepSeek（api.deepseek.com）。看看这台服务器上不上得了外网'
const BUSY = 'DeepSeek 那边太忙，没有回答。过一会儿再试'
/** Why its model did not answer, by the word that the program has for it. */
const WHY = {
  AUTH: `DeepSeek 说这个 API key 不对，或者已经删掉了。到 ${WHERE} 里看一眼，重新贴一次`,
  QUOTA: `DeepSeek 账号里没有余额了。到 ${WHERE} 充值以后再试`,
  TRANSPORT: UNREACHED, TIMEOUT: UNREACHED, RATE_LIMIT: BUSY, SERVER: BUSY
}

/** Every folder above one, and itself. @returns {string[]} */
const upFrom = (folder) => (path.dirname(folder) === folder ? [folder] : [folder, ...upFrom(path.dirname(folder))])

/** @type {import('./kinds.mjs').Kind} */
export const deepseek = {
  kind: 'deepseek', name: 'DeepSeek', isAdvised: false,
  about: 'DeepSeek 官方自己的程序（dsh，还是预览版），模型用 deepseek-flash，按用量付费；没有命令行，只有读文件、搜文件、写结果，到了上限就停。',
  program: 'dsh', package: '@deepseek-ai/dsh', version: '0.3.0-rc.4', least: '0.3.0-rc.4', isExact: true, size: '约 850 MB',
  // What it asks for itself: `engines` in its package.json. Whoever has to change theirs is told of one, and not of all that would do.
  node: { words: '24.22.3 或更新的 24 版', isEnough: ([major, minor, patch]) => (major === 24 ? minor > 22 || (minor === 22 && patch >= 3) : major > 26 || (major === 26 && (minor > 13 || (minor === 13 && patch >= 1)))) },
  ways: [{ id: 'key', name: 'API key', about: `在 DeepSeek 后台（${WHERE}）的“API keys”里新建一个，账号里要先充值。`, hint: 'sk-…', looks: /^sk-[A-Za-z0-9]{20,}$/, env: 'DEEPSEEK_API_KEY' }],
  unit: 'yuan', price: priceOf, models: [],
  home: 'DSH_HOME', env: {},
  settings: {
    [`profiles/${PROFILE}/package.json`]: JSON.stringify({ name: PROFILE, private: true, type: 'module', dsh: { profile: { bundles: [] } } }),
    [`profiles/${PROFILE}/cordis.patch.yml`]: JSON.stringify([{ insert: PARTS }], null, 1), // JSON is YAML as well
    [`profiles/${PROFILE}/pnpm-workspace.yaml`]: '',
    [`profiles/${PROFILE}/fence.mjs`]: readFileSync(new URL('deepseek-fence.mjs', import.meta.url), 'utf8')
  },
  tools: Object.values(NAMES), tellsEnd: true,
  held({ program, home, folder }) {
    const [reads, writes] = [
      // Where it is and looks for its parts, what it has been set up with, and the folder.
      [...createRequire(program).resolve.paths('x').map((one) => path.join(one, '*')), ...upFrom(home).map((one) => path.join(one, 'package.json')), home, folder],
      [path.join(home, 'tmp'), path.join(home, 'profiles', PROFILE, 'cordis.yml'), path.join(folder, 'result')]
    ]
    return [
      // It has an add-on in it, without which it does not start. Newer versions of Node ask for the network, too.
      '--permission', '--allow-addons', ...(process.allowedNodeEnvironmentFlags.has('--allow-net') ? ['--allow-net'] : []), ...reads.map((one) => `--allow-fs-read=${one}`), ...writes.map((one) => `--allow-fs-write=${one}`),
      // What an agent looks for can be written so that looking for it takes forever.
      '--enable-experimental-regexp-engine-on-excessive-backtracks'
    ]
  },
  args: () => ['--profile', PROFILE],
  hear({ type, tools, tool, input, callId, isError, text, nth, cached, written, output, reason, message }) {
    if (type === 'has') return { began: { tools: tools.map(nameOf), servers: [] } }
    if (type === 'tool_call') return { uses: [{ id: callId, name: nameOf(tool), about: inWords(input), places: [input?.file_path, input?.path].filter((place) => typeof place === 'string') }] }
    if (type === 'shown') return { answers: [{ id: callId, isError, read: text }] }
    if (type === 'used') return { soFar: { id: String(nth), input: input + cached + written, cached, output } }
    if (type === 'error') return { isOver: true, problem: inOneLine(message) || '中途出错了', code: 'error' }
    if (type !== 'final') return {}
    if (reason?.kind === 'completed') return { isOver: true }
    const { code, message: words } = reason?.error ?? {}
    return { isOver: true, problem: WHY[code] ?? (inOneLine(words) || '中途停下了，没有说为什么'), code: asCode(code ?? reason?.kind) ?? 'final' }
  }
}
