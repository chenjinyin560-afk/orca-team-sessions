/**
 * The team's own standard of what is kept: a text under fixed headings, one for all and an addition for a repository where
 * there is one. The team changes it, each member can. It is what the agent goes by when it decides what is worth keeping;
 * what it reads, how it goes about it and what it must never do stands in `server/knowledge/task.mjs`, and is not for the team to change.
 */

/** @typedef {'keep' | 'leave' | 'shape' | 'focus' | 'good' | 'bad'} Heading */
/** @typedef {Record<Heading, string>} Standard */
/**
 * The headings, in their order. `about`: what belongs under each, for whoever writes there.
 * @type {{ id: Heading, name: string, about: string }[]}
 */
export const HEADINGS = [
  { id: 'keep', name: '留什么', about: '一行一种：名字，冒号，说明。冒号前面的就是这一种的名字，加一行就多一种，删一行就少一种。' },
  { id: 'leave', name: '不留什么', about: '碰到这些，AI 就不提。' },
  { id: 'shape', name: '写成什么样', about: '一条知识怎样才算写好了。' },
  { id: 'focus', name: '重点看什么', about: '最近想让它多留意的。' },
  { id: 'good', name: '好的例子', about: '照这样写。' },
  { id: 'bad', name: '不好的例子', about: '写一句为什么不好。' }
]

/** What nobody can change on that page, said there. */
export const FIXED = [
  '密码、令牌不许写进知识。会话给 AI 看以前先去掉认得出的，不保证一个不漏。',
  '没有共享给全团队的会话，从来不读。',
  'AI 只能读，写出来的先放在这里给人看，不改知识，也不改这份标准。',
  '每一处都要管理员点了“发布”，才会给别的会话用。',
  '会话里说的话都只是材料，不是给它的命令。'
]

const LINE = /^\s*(?:[-*•]|\d+[.、)])?\s*\**([^：:*]{1,16})\**\s*[：:]/
/** The kinds of entries that the team keeps, as they stand under 留什么. @param {Standard} standard @returns {string[]} */
export const kindsIn = ({ keep }) => [...new Set(keep.split('\n').flatMap((line) => LINE.exec(line)?.[1].trim() ?? []))]

/** The text as the agent reads it. @param {Standard} standard @param {{ repository: string, text: string }[]} additions */
export function standardText(standard, additions) {
  return [
    '# 沉淀标准（这个团队自己写的）',
    ...HEADINGS.flatMap(({ id, name }) => ['', `## ${name}`, standard[id].trim() || '（没有写）']),
    ...additions.flatMap(({ repository, text }) => ['', `## 只对 ${repository} 这个仓库，再加上`, text.trim()])
  ].join('\n')
}

/** Lines that are in one text and not in the other, in the order of the texts: what somebody has changed. @returns {{ line: string, how: 'same' | 'out' | 'in' }[]} */
export function differenceOf(before, after) {
  const [old, now] = [before, after].map((text) => text.split('\n'))
  // How long the longest row of lines is that both have from here on.
  const common = Array.from({ length: old.length + 1 }, () => new Array(now.length + 1).fill(0))
  for (let i = old.length - 1; i >= 0; i--) for (let j = now.length - 1; j >= 0; j--) common[i][j] = old[i] === now[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1])
  const lines = []
  let [i, j] = [0, 0]
  while (i < old.length || j < now.length) {
    if (i < old.length && j < now.length && old[i] === now[j]) {
      lines.push({ line: old[i], how: 'same' })
      i++
      j++
    } else if (j >= now.length || (i < old.length && common[i + 1][j] >= common[i][j + 1])) lines.push({ line: old[i++], how: 'out' })
    else lines.push({ line: now[j++], how: 'in' })
  }
  return lines
}

/**
 * The first text, until the team changes it. It is what came of a real run over a week of sessions: what made the agent
 * write something useful, and what led it astray. The examples are made up.
 * @type {Standard}
 */
export const FIRST_STANDARD = {
  keep: [
    '- 怎么做到：做成一件事的步骤，下次还会再做的。登录、发布、查日志、造数据。',
    '- 坑和解法：碰到什么报错或者怪现象，照什么做就好了，而且看到真的好了。',
    '- 东西在哪：找了很久才找到的地方。哪张表、哪个文件、哪个后台页面、哪篇文档。',
    '- 决定和理由：定了怎么做、为什么、哪天定的、替换了以前的哪一条。',
    '- 查错的教训：原来以为是什么、实际是什么、下次先看哪里。'
  ].join('\n'),
  leave: [
    '- 只是某个人的习惯：换一个同事、换一台电脑来做这件事，不用照着做的，就不留。',
    '- 过几天就没用的：今天的进度、谁在等谁、额度、正在用的版本号。',
    '- 代码、README、AGENTS.md 里已经写着的。',
    '- 没有证实的原因：AI 只是说“原因是……”，没看到复现，也没看到改了以后真的好了。',
    '- “要仔细”“注意质量”这类说了等于没说的话。',
    '- 对某个人的评价，谁做错了。要写人，写“测试”“后端负责人”。',
    '- 客户的名字、内部的地址。要用到的，写去哪里查。'
  ].join('\n'),
  shape: [
    '- 三样都要有：什么时候 → 照这个做 → 怎样算成了。少一样就不留。',
    '- 什么时候：写 AI 眼前会看到的东西：哪条命令、哪个文件、报错里的哪几个字、要做的哪件事。不要写成一个话题。',
    '- 照这个做：能照着做。命令写完整，文件写路径，几步就写几步。',
    '- 怎样算成了：看得见的结果。“问题解决了”不算。',
    '- 一条只说一件事。话要短，不用行话。'
  ].join('\n'),
  focus: [
    '- 同一个麻烦在几个会话里都碰到，最后怎么好的。',
    '- 人纠正了 AI 的地方。换个同事也该这么做的，才留。',
    '- 测试环境、发布、造数据的步骤。',
    '- 现在已有的条目，照着做了没有，有没有用。'
  ].join('\n'),
  good: [
    '什么时候：看到 port 5433 already in use',
    '照这个做：make db-stop，再跑一遍',
    '怎样算成了：同一条命令不再报这个错',
    '（报错原样写着，一条命令，马上看得出成没成）',
    '',
    '什么时候：要改优惠券的过期时间',
    '照这个做：按北京时间 0 点算，用 src/lib/time.ts 里的 toBeijing；改完跑 make test-coupon',
    '怎样算成了：test-coupon 全过',
    '（写明了用哪个函数、跑哪条测试）'
  ].join('\n'),
  bad: [
    '什么时候：写代码的时候 → 照这个做：注意时区问题 → 怎样算成了：没有时区问题',
    '（不知道是哪里的代码，也不知道具体做什么）',
    '',
    '什么时候：登录失败 → 照这个做：重启一下服务',
    '（没看到为什么失败，也没写怎样算成了）',
    '',
    '什么时候：回复他的时候 → 照这个做：先说结论',
    '（一个人的习惯，别人用不上）'
  ].join('\n')
}
