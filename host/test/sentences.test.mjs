/** What of an error goes out of this computer. */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { sentenceOf, UNFORESEEN } from '../sentences.mjs'

test('a sentence of ours goes out as it is; what the system or the language says of an error does not, also with a path in Chinese in it', async () => {
  for (const words of ['没有找到这个会话的文件', '没能写入 a.json，请检查磁盘空间和文件夹权限（ENOSPC）']) assert.equal(sentenceOf(new Error(words)), words)
  assert.equal(sentenceOf(Object.assign(new Error('这条没有送进去'), { code: 'closed' })), '这条没有送进去')
  const missing = await readFile('/没有/这个项目/notes.txt').catch((error) => error)
  assert.match(missing.message, /这个项目/)
  assert.equal(sentenceOf(new Error(missing.message)), UNFORESEEN, 'as it comes from an older program')
  for (const error of [missing, new TypeError("Cannot read properties of undefined (reading 'id')"), Object.assign(new Error('文件夹 /home/li/项目'), { code: 'ERR_INVALID_ARG_VALUE' })]) assert.equal(sentenceOf(error), UNFORESEEN)
})
