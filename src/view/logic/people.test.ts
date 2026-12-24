import { assert, test } from 'orca/testing'
import { letterOf } from './people'

test('a person’s circle has the last character of the name itself: not a bracket, a sign or a space, and not what stands in brackets after the name', () => {
  assert.deepEqual(['张小明(外包,测试组,十二月底到期)', '小李（实习）', '王芳 [QA]（周五走）', '老赵。', 'Bob (contractor) '].map(letterOf), ['明', '李', '芳', '赵', 'b'])
  assert.deepEqual(['（外包）', '张三(未完', '👍', '小周 👩‍💻', '…', ''].map(letterOf), ['包', '完', '👍', '👩‍💻', '?', '?'], 'a name that is nothing but a note has the note’s last character; no character at all is a question mark')
})
