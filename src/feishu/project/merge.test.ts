/**
 * Two people changed the same text, or somebody wrote on while something was sent: what is put together, and what is left.
 * Against: Codex 11 and Gemini 12 of the first review of 飞书项目 (what was deleted came back), Codex 7 of the last one.
 */
import { assert, test } from 'orca/testing'
import { lessAddition, lessComment } from './less'
import { merge, together, type Piece } from './merge'
import type { Unsent } from './protocol'
import { editable, written } from './rich-text'

const lines = (...all: string[]) => all.join('\n')
const open = (pieces: Piece[]) => pieces.flatMap((piece) => ('own' in piece ? [[piece.own, piece.theirs]] : []))

test('what each of them did in another place is there, also what one of them took out', () => {
  const before = lines('一', '二', '三', '四', '五')
  for (const [own, theirs, both] of [
    [lines('一', '二改', '三', '四', '五'), lines('一', '二', '三', '五'), lines('一', '二改', '三', '五')],
    [lines('零', '一', '二', '三', '四', '五'), lines('一', '二', '三', '四', '五', '六'), lines('零', '一', '二', '三', '四', '五', '六')],
    [before, lines('一', '五'), lines('一', '五')], [lines('一', '五'), before, lines('一', '五')], [before, before, before], [lines('一', '新'), lines('一', '新'), lines('一', '新')]
  ]) {
    const pieces = merge(before, own, theirs)
    assert.deepEqual([open(pieces), together(pieces, [])], [[], both])
  }
})

test('a place that both changed is for somebody to settle, and only that', () => {
  const pieces = merge(lines('标题', '步骤一', '步骤二', '结尾'), lines('标题', '步骤一', '我的步骤', '结尾', '又一行'), lines('标题改了', '步骤一', '他的步骤', '结尾'))
  assert.deepEqual(open(pieces), [['我的步骤', '他的步骤']])
  assert.equal(together(pieces, ['own']), lines('标题改了', '步骤一', '我的步骤', '结尾', '又一行'))
  assert.equal(together(pieces, ['theirs']), lines('标题改了', '步骤一', '他的步骤', '结尾', '又一行'))
  assert.equal(together(pieces, ['both']), lines('标题改了', '步骤一', '我的步骤', '他的步骤', '结尾', '又一行'))
})

test('one changed what the other took out: both are shown, and taking it out is one of the choices', () => {
  const pieces = merge(lines('一', '二', '三'), lines('一', '二改', '三'), lines('一', '三'))
  assert.deepEqual([open(pieces), together(pieces, ['theirs']), together(pieces, ['own'])], [[['二改', '']], lines('一', '三'), lines('一', '二改', '三')])
})

test('from nothing, to nothing, and with lines that are all alike it comes to an end and loses nothing', () => {
  assert.deepEqual(open(merge('', '我', '他')), [['我', '他']])
  assert.equal(together(merge('我', '', '我'), []).trim(), '')
  const same = lines(...Array<string>(400).fill('- 同一行'))
  assert.equal(together(merge(same, `${same}\n我的`, same), []), `${same}\n我的`)
  const [long, other] = [Array.from({ length: 1_500 }, (_, nth) => `第 ${nth} 行`), Array.from({ length: 1_500 }, (_, nth) => `别的 ${nth}`)]
  assert.equal(open(merge(lines(...long), lines(...other), lines(...long.slice(1)))).length, 1)
})

test('pictures and people in it are the same after somebody changed the words around them', () => {
  const raw = '先看图\n\n![截图](https://files.example.com/a)<!-- image:{"token":"a"} -->\n\n@小王<!-- mention:{"id":"lark_user_id_8"} --> 看一下'
  const { text, ...kept } = editable(raw)
  assert.equal(text, '先看图\n\n[图1：截图]\n\n@小王 看一下')
  assert.equal(written(text, kept), raw)
  assert.equal(written(text.replace('先看图', '看下面'), kept), raw.replace('先看图', '看下面'))
})

const wrote = (about: Partial<Unsent>): Unsent => ({ text: '', mentions: [], pictures: [], addition: '', ...about })
const [A, B] = ['a', 'b'].map((id) => ({ id, name: `${id}.png`, type: 'image/png', bytes: 1 }))
const [WANG, ZHOU] = [{ key: '2', name: '小王' }, { key: '3', name: '小周' }]

test('only what was sent is gone from what was written; what came to it meanwhile stays, with whom it speaks to (Codex 7 of the last review)', () => {
  const sent = { text: '修好了', pictures: [A] }
  for (const [now, left] of [
    [{ text: '修好了\n', pictures: [A] }, {}],
    [{ text: '回复 @小王：修好了', mentions: [WANG], pictures: [A] }, { text: '回复 @小王：', mentions: [WANG] }],
    [{ text: '修好了 @小周 ', mentions: [WANG, ZHOU], pictures: [A, B] }, { text: ' @小周 ', mentions: [ZHOU], pictures: [B] }],
    [{ text: '全改了', pictures: [B], addition: '补一段' }, { text: '全改了', pictures: [B], addition: '补一段' }]
  ]) assert.deepEqual(lessComment(wrote(now), sent), wrote(left))
  assert.deepEqual(lessComment(wrote({ text: '新写的', pictures: [A] }), { text: '', pictures: [A] }), wrote({ text: '新写的' }), 'only a picture was sent')
  assert.deepEqual(lessAddition(wrote({ text: '评论', addition: '复现了' }), '复现了'), wrote({ text: '评论' }))
  assert.deepEqual(lessAddition(wrote({ addition: '复现了，又一次' }), '复现了'), wrote({ addition: '，又一次' }))
})
