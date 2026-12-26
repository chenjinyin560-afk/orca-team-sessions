import { assert, test } from 'orca/testing'
import { type Block, excerpt, markdown, marked, markedText, plainLine, plainRuns, type Run } from './markdown'

/** Every run of some blocks, wherever it stands. */
function runsIn(blocks: Block[]): Run[] {
  return blocks.flatMap((block) => (block.kind === 'list' ? block.items.flat() : block.kind === 'table' ? block.rows.flat(2) : block.runs))
}
const textOf = (runs: Run[]) => runs.map(({ text }) => text).join('')

test('reads paragraphs, headings, lists, tables and code, and in a line what is code or bold', () => {
  const blocks = markdown([
    '## 结论', '改了 `src/a.ts`，**两处**都好了。', '', '1. 先跑测试', '', '2. 再提交', '- 别的', '后面一段', '',
    '| 文件 | 结果 |', '| --- | :-: |', '| a.ts | **通过** |', '', '```ts', 'const a = `x` // **不是粗体**', '| 也不是表格 |', '```', '* 星号也是一项'
  ].join('\n'))
  assert.deepEqual(blocks, [
    { kind: 'heading', level: 2, runs: [{ text: '结论' }] },
    { kind: 'paragraph', runs: [{ text: '改了 ' }, { text: 'src/a.ts', code: true }, { text: '，' }, { text: '两处', bold: true }, { text: '都好了。' }] },
    { kind: 'list', ordered: true, items: [[{ text: '先跑测试' }], [{ text: '再提交' }], [{ text: '别的' }]] },
    { kind: 'paragraph', runs: [{ text: '后面一段' }] },
    { kind: 'table', rows: [[[{ text: '文件' }], [{ text: '结果' }]], [[{ text: 'a.ts' }], [{ text: '通过', bold: true }]]] },
    { kind: 'code', runs: [{ text: 'const a = `x` // **不是粗体**\n| 也不是表格 |' }] },
    { kind: 'list', ordered: false, items: [[{ text: '星号也是一项' }]] }
  ])
  assert.deepEqual(runsIn(markdown('**先跑 `npm test`** 再看 [`a.ts` 的说明](https://example.com/a)')), [
    { text: '先跑 ', bold: true }, { text: 'npm test', code: true, bold: true }, { text: ' 再看 ' }, { text: 'a.ts', code: true, href: 'https://example.com/a' }, { text: ' 的说明', href: 'https://example.com/a' }
  ], 'code is code also in what is bold or a link')
  assert.deepEqual(markdown('```\n没有关上的代码\n- 到最后都是'), [{ kind: 'code', runs: [{ text: '没有关上的代码\n- 到最后都是' }] }])
  assert.deepEqual(markdown(''), [])
})

test('only an address of the web becomes a link, and what follows it in the sentence is not part of it', () => {
  const line = markdown('见 [文档](https://example.com/a?b=1)，或者 http://10.0.0.1:7420/x。还有https://example.com/路径')
  assert.deepEqual(runsIn(line), [
    { text: '见 ' }, { text: '文档', href: 'https://example.com/a?b=1' }, { text: '，或者 ' }, { text: 'http://10.0.0.1:7420/x', href: 'http://10.0.0.1:7420/x' },
    { text: '。还有' }, { text: 'https://example.com/', href: 'https://example.com/' }, { text: '路径' }
  ])
  assert.deepEqual(runsIn(markdown('(看 https://example.com/a.)')), [{ text: '(看 ' }, { text: 'https://example.com/a', href: 'https://example.com/a' }, { text: '.)' }])

  const others = markdown('[点我](javascript:alert(1)) [文件](file:///etc/passwd) [数据](data:text/html,<script>1</script>) [相对](/api/logout) javascript:alert(2)')
  assert.deepEqual(runsIn(others).filter(({ href }) => href !== undefined), [], 'nothing else can be pressed')
  assert.match(textOf(runsIn(others)), /\[点我\]\(javascript:alert\(1\)\)/, 'it stays there to be read')
})

test('whatever a colleague wrote comes out as text, in every place of a conversation', () => {
  const hostile = [
    '<img src=x onerror="fetch(\'/api/logout\')">', '<script>alert(1)</script>', '# <b onmouseover=alert(1)>标题</b>', '- <iframe src="https://evil.example"></iframe>',
    '| <a href="javascript:alert(1)">点</a> | &lt;script&gt; |', '`<svg onload=alert(1)>`', '**<style>*{display:none}</style>**', '![图](https://evil.example/x.png)', '```', '</pre><script>alert(2)</script>', '```'
  ]
  const blocks = markdown(hostile.join('\n'))
  const kinds = new Set(blocks.map(({ kind }) => kind))
  assert.deepEqual([...kinds].sort(), ['code', 'heading', 'list', 'paragraph', 'table'])
  for (const run of runsIn(blocks)) {
    assert.deepEqual(Object.keys(run).filter((key) => !['text', 'bold', 'code', 'href', 'hit'].includes(key)), [], 'a run is text and how to draw it, nothing more')
    assert.ok(run.href === undefined || /^https?:\/\//.test(run.href))
  }
  const all = textOf(runsIn(blocks))
  for (const piece of ['<img src=x onerror="fetch(\'/api/logout\')">', '<script>alert(1)</script>', '<b onmouseover=alert(1)>标题</b>', '<iframe src="https://evil.example"></iframe>', '<a href="javascript:alert(1)">点</a>', '&lt;script&gt;', '<svg onload=alert(1)>', '</pre><script>alert(2)</script>']) {
    assert.ok(all.includes(piece), `${piece} is there as it was written`)
  }
  assert.deepEqual(markedText('<mark onclick=alert(1)>', ['mark']).map(({ text, hit }) => [text, hit]), [['<', undefined], ['mark', true], [' onclick=alert(1)>', undefined]])
})

test('marks what was searched for wherever it stands, whatever its case, and leaves the rest as it was', () => {
  assert.deepEqual(markedText('Login 失败，login 重试', ['login', '失败']), [{ text: 'Login', hit: true }, { text: ' ' }, { text: '失败', hit: true }, { text: '，' }, { text: 'login', hit: true }, { text: ' 重试' }])
  assert.deepEqual(markedText('头像缓存', ['头像', '头像缓存']), [{ text: '头像缓存', hit: true }], 'the longer of two that begin at the same place')
  assert.deepEqual(markedText('a.b 和 axb', ['a.b', '']), [{ text: 'a.b', hit: true }, { text: ' 和 axb' }], 'a word is what was typed, not a pattern')
  assert.deepEqual(markedText('没有', []), [{ text: '没有' }])

  const blocks = markdown('看 `npm test` 的**测试**结果\n- [测试文档](https://example.com/test)\n| 测试 | 好 |\n```\nrun test\n```')
  assert.equal(marked(blocks, []), blocks)
  const found = marked(blocks, ['test', '测试'])
  assert.deepEqual(runsIn(found).filter(({ hit }) => hit), [
    { text: 'test', code: true, hit: true }, { text: '测试', bold: true, hit: true }, { text: '测试', href: 'https://example.com/test', hit: true }, { text: '测试', hit: true }, { text: 'test', hit: true }
  ], 'what it is drawn as stays, and an address is not searched')
  assert.equal(textOf(runsIn(found)), textOf(runsIn(blocks)))
})

test('a text in one line has the words that would be drawn and not the signs for how, also where the end of one was cut off', () => {
  assert.equal(plainLine('按三个项目整理好了：\n- **pay**：回调重试在 `src/**/callback.ts`，见 [说明](https://a.example/b)\n## 还剩'), '按三个项目整理好了： - pay：回调重试在 src/**/callback.ts，见 说明 还剩')
  assert.equal(plainLine('动了 `src/callback.ts` 一个文件，**还没提', true), '动了 src/callback.ts 一个文件，还没提')
  assert.equal(plainLine('改了**三处，再跑 `npm te', true), '改了三处，再跑 npm te')
  assert.equal(plainLine('## 结果 `a` # 注释，3 * 4，issue #12 ## 还剩'), '结果 a # 注释，3 * 4，issue #12 还剩')
})

test('stars that are no sign stay where they are, in a row and in the conversation: of a path, a power, or what a function takes', () => {
  for (const words of ['删 src/**/*.test.ts', 'src/**/a.ts 和 test/**/b.ts', '2**10 比 3**2 大', '传 **kwargs 给 f(*args, **kwargs)', '**/*.mjs 和 **/*.ts 都算']) {
    assert.equal(plainLine(words), words)
    assert.deepEqual(runsIn(markdown(words)), [{ text: words }])
  }
  for (const words of ['看 src/**/*.te', '一共 2**1']) assert.equal(plainLine(words, true), words, 'also where the end may be missing')
  assert.deepEqual(runsIn(markdown('这是**重点**，**a.ts**：好')), [{ text: '这是' }, { text: '重点', bold: true }, { text: '，' }, { text: 'a.ts', bold: true }, { text: '：好' }])
})

test('takes the words around the first place where something was found, in one line and whole characters', () => {
  const long = `${'前'.repeat(40)}这里**提到**了 \`头像缓存\`\n的问题${'后'.repeat(80)}`
  const taken = excerpt(long, ['头像缓存', '没有的词'])
  assert.equal(taken, `…${'前'.repeat(6)}这里提到了 头像缓存 的问题${'后'.repeat(64)}…`)
  assert.equal(excerpt('头像缓存坏了', ['缓存']), '头像缓存坏了', 'all of a short text, with nothing left out to point at')
  assert.equal(excerpt(`开头${'字'.repeat(100)}`, ['不在里面']), `开头${'字'.repeat(82)}…`, 'the beginning where nothing was found')
  // Cut by places, this one would begin and end in the middle of a character.
  const emoji = excerpt(`${'🎉'.repeat(20)}x找到${'🎉'.repeat(60)}`, ['找到'])
  assert.equal(emoji.isWellFormed(), true)
  assert.match(emoji, /^…🎉+x找到🎉+…$/u)
})

test('in words as they were typed only an address is more than words: nothing else is taken away or laid out', () => {
  const typed = '**看** `这里`：https://git.example.com/a/1。还有（http://x.test/?q=1&r=2），不是 javascript:alert(1)'
  const runs = plainRuns(typed, [])
  assert.equal(runs.map(({ text }) => text).join(''), typed)
  assert.deepEqual(runs.flatMap(({ href }) => (href ? [href] : [])), ['https://git.example.com/a/1', 'http://x.test/?q=1&r=2'])
  assert.deepEqual(plainRuns('', []), [{ text: '' }])
  assert.deepEqual(plainRuns('去 https://a.test/web 看 web', ['web']), [{ text: '去 ' }, { text: 'https://a.test/', href: 'https://a.test/web' }, { text: 'web', href: 'https://a.test/web', hit: true }, { text: ' 看 ' }, { text: 'web', hit: true }])
})
