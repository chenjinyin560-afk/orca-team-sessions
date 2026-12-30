/** Who may do what with a session of one's own, in the few words of a row. */
import { assert, test } from 'orca/testing'
import type { Grant } from '../../protocol'
import { sharedWith } from './shared-with'

const given = (name: string, role: Grant['role']): Grant => ({ userId: name, name, role })
const people = (...grants: Grant[]) => sharedWith({ visibility: 'people', role: 'view', grants })

test('names who may write into it before who may only look, and of many no more than two and how many they are', () => {
  assert.equal(people(given('小周', 'view'), given('小王', 'edit')), '小王能发话，小周能看')
  assert.equal(people(given('小周', 'view')), '小周能看')
  assert.equal(people(...['小王', '小林'].map((name) => given(name, 'edit')), ...['甲', '乙', '丙', '丁'].map((name) => given(name, 'view'))), '小王、小林能发话，甲、乙等 4 人能看')
})

test('says of the whole team what it may do, and does not say that people only look where the server did not tell', () => {
  assert.deepEqual([sharedWith({ visibility: 'team', role: 'view' }), sharedWith({ visibility: 'team', role: 'edit' }), sharedWith({ visibility: 'private' })], ['全团队能看', '全团队能看、能发话', '只有我能看'])
  assert.equal(people(), '共享给的同事都离开了，现在只有我能看', 'a server that tells the names has none left to tell')
  assert.deepEqual([sharedWith({ visibility: 'people', role: 'view' }), people({ userId: 'x', role: 'edit' })], ['共享给了指定的同事', '一位同事能发话'])
})
