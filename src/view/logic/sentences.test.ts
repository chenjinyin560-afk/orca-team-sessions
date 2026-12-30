import { assert, test } from 'orca/testing'
import { inSentences } from './sentences'

// Guards 0.2.0-beta.4: "要写周报的时候用。。里面有：SKILL.md" stood in 待办, as whoever writes what a skill is for ends that with a full stop.
test('sentences on one line have one full stop between them, whatever each ends with; what is not there leaves none', () => {
  assert.equal(inSentences(['做什么：要写周报的时候用。', '里面有：SKILL.md']), '做什么：要写周报的时候用。里面有：SKILL.md')
  assert.equal(inSentences(['“可以上线了吗？”', '写到：FT-12', '会通知 小王']), '“可以上线了吗？”写到：FT-12。会通知 小王')
  assert.deepEqual([inSentences(['', null, '只有一句。']), inSentences([undefined, false])], ['只有一句。', ''])
})
