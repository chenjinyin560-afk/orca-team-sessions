/**
 * Sharing, asked for the way Orca asks, and what is collected: through a real team server, by the program on a computer.
 * What goes wrong does so between that program and the server. How a shared session is followed, library-following has.
 */
import assert from 'node:assert/strict'
import { appendFileSync, chmodSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { ServerError, ServerLink } from '../link.mjs'
import {
  A_LOOK_AROUND, ann, bob, collect, compact, cwd, env, FAILURES, fileOf, fromOlderProgram, goesOnAfter, HIDDEN, home, host, isUpload, lineOf, link, PASSWORD, restartHost, resultIn, say, sayResult, seenBy, SESSION, share, stop, TEAM, texts, until, untilBroughtAgain
} from './library-scene.mjs'

test('when a session cannot be uploaded while it is shared, it is as if nobody had shared it', async () => {
  for (const [what, failure] of Object.entries(FAILURES)) {
    link.before = (...request) => (isUpload(...request) ? failure() : undefined)
    await assert.rejects(share(), /^Error: 没有共享成功/, what)
    assert.deepEqual(await seenBy(ann), [], `no title either when ${what}`)
  }
  link.before = () => {}
  say('二')
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(await seenBy(ann), [])
  const { sharedId } = await share()
  assert.equal(await texts(bob, sharedId), '一,二', 'it can be shared after all')
})

test('sharing that fails does not bring back what its owner removed for good', async () => {
  await collect()
  const { id } = await until(async () => (await seenBy(ann))[0])
  await until(async () => await texts(ann, id) === '一')
  await ann.call('DELETE', `/api/sessions/${id}`)
  link.before = (...request) => (isUpload(...request) ? FAILURES['the connection breaks']() : undefined)
  await assert.rejects(share())
  link.before = () => {}
  say('二')
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(await seenBy(ann), [])
})

test('a collected session that could not be shared stays its owner’s alone, and is kept up to date', async () => {
  await collect()
  const { id } = await until(async () => (await seenBy(ann))[0])
  await until(async () => await texts(ann, id) === '一')
  link.before = (...request) => (isUpload(...request) ? FAILURES['the connection breaks']() : undefined)
  await assert.rejects(share())
  link.before = () => {}
  say('二')
  await until(async () => await texts(ann, id) === '一,二')
  assert.deepEqual([(await seenBy(ann)).map(({ visibility }) => visibility), await seenBy(bob)], [['private'], []])
})

test('sessions are collected and kept up to date although another account’s folder cannot be read', { skip: process.getuid?.() === 0 }, async () => {
  const closed = path.join(home, '.claude-accounts', 'second', 'projects')
  mkdirSync(closed, { recursive: true })
  chmodSync(closed, 0)
  try {
    await collect()
    const { id } = await until(async () => (await seenBy(ann))[0])
    say('二')
    await until(async () => await texts(ann, id) === '一,二')
  } finally {
    chmodSync(closed, 0o700)
  }
})

test('its owner hears that a session is shared although the answer to the computer was lost', async () => {
  let lost = 0
  link.after = (...request) => {
    if (!isUpload(...request) || lost++ > 0) return
    throw new ServerError(0, 'unreachable', '连不上服务器')
  }
  const { sharedId } = await share()
  assert.deepEqual((await seenBy(bob)).map(({ id }) => id), [sharedId])
  say('二')
  await until(async () => await texts(bob, sharedId) === '一,二')
})

test('nothing of a session is on the server before it is shared', async () => {
  link.before = async (...request) => {
    if (isUpload(...request)) assert.deepEqual([await seenBy(ann), await seenBy(bob)], [[], []])
  }
  const { sharedId } = await share()
  assert.equal(await texts(bob, sharedId), '一')
})

test('what was said arrives letter for letter, whatever characters are in it, with the session and after it', async () => {
  const said = [
    '表情 👩‍💻🎉，分行符 \u2028 和 \u2029，零宽\u200b字符，生僻字 𠮷', 'مرحبا بالعالم، كيف الحال؟ עברית', '尖括号 <b>粗</b> <!-- 注释 --> & &amp; "引号" \'单引号\' 反斜杠 \\n \\u0041',
    '反引号 `npm test` 和\n```js\nconst a = `${1 + 1}`\n```', '制表符\t和 \r\n 回车换行，结尾有 % _ * 这些'
  ]
  for (const words of said.slice(0, 3)) say(words)
  const { sharedId } = await share()
  for (const words of said.slice(3)) say(words)
  const read = async () => (await bob.call('GET', `/api/sessions/${sharedId}/items`)).map(({ blocks }) => blocks[0].text)
  await until(async () => (await read()).length === said.length + 1)
  assert.deepEqual(await read(), ['一', ...said])
})

test('of a long result from before a compaction, the beginning is kept, and how much more there was', async () => {
  const long = '长'.repeat(30_000)
  sayResult(long)
  compact()
  say('接着问')
  const { sharedId } = await share()
  const result = await resultIn(sharedId)
  assert.deepEqual([result.text, result.more], [long.slice(0, 2_000), 28_000])
})

// A result of more than 200,000 characters is cut twice: to 200,000 when it is cleaned, and to 2,000 for the compaction.
test('of a result so long that it was cut before, from before a compaction, how much more there was counts all of it', async () => {
  const long = '长'.repeat(250_000)
  sayResult(long)
  compact()
  say('接着问')
  const { sharedId } = await share()
  const result = await resultIn(sharedId)
  assert.deepEqual([result.text, result.more], [long.slice(0, 2_000), 248_000])
})

test('a result says how much of it is not there from the first cut on, and still does when a compaction comes after it was shared and the server’s copy of it is kept', async () => {
  const secret = 'tulip-4-maple'
  env(`DB_PASSWORD=${secret}\n`)
  /** How long it is once the password is left out. */
  const all = HIDDEN.length + 1 + 250_000
  sayResult(`${secret} ${'长'.repeat(250_000)}`)
  const { sharedId } = await share()
  /** The beginning of the result as others read it, how much of it is there, and how long it says that it was. */
  const result = async () => {
    const { text, more } = await resultIn(sharedId)
    return [text.slice(0, HIDDEN.length + 2), text.length, text.length + more]
  }
  assert.deepEqual(await result(), [`${HIDDEN} 长`, 200_000, all])
  // The password is not in the `.env` any more: the item stays as the server has it, and is cut again for the compaction.
  await untilBroughtAgain(sharedId, () => restartHost((known) => {
    fromOlderProgram(known)
    rmSync(path.join(cwd, '.env'))
    compact()
  }))
  assert.deepEqual(await result(), [`${HIDDEN} 长`, 2_000, all])
})

test('what is said while a session is uploaded arrives as well, all of it once and in order, without sending everything again', async () => {
  let said = 0
  const go = (count) => {
    for (const end = said + count; said < end;) say(`第 ${said++} 句`)
  }
  /** Claude has written only a part of a line, up to the middle of a character. @returns what writes the rest of it */
  const begin = () => {
    const line = Buffer.from(lineOf(`第 ${said++} 句`))
    const cut = line.indexOf(Buffer.from('句')) + 1
    appendFileSync(fileOf(), line.subarray(0, cut))
    return () => appendFileSync(fileOf(), line.subarray(cut))
  }
  rmSync(fileOf())
  goesOnAfter(null)
  go(300)
  let finish = begin() // so the file is read with half a line at its end: for the first lot, and twice for what is new
  const uploads = []
  link.before = (method, where) => {
    if (!isUpload(method, where)) return
    uploads.push(method)
    finish()
    go(20)
    finish = uploads.length < 3 ? begin() : () => {}
  }
  const { sharedId } = await share()
  await until(() => uploads.length === 4)
  link.before = (method, where) => void (isUpload(method, where) && uploads.push(method))
  go(5)
  const all = async () => {
    const found = await bob.call('GET', `/api/sessions/${sharedId}/items?limit=200`)
    for (let more = found; more.length === 200;) found.unshift(...more = await bob.call('GET', `/api/sessions/${sharedId}/items?limit=200&before=${found[0].seq}`))
    return found.map(({ blocks }) => blocks[0].text)
  }
  await until(async () => (await all()).at(-1) === `第 ${said - 1} 句`)
  assert.deepEqual(await all(), Array.from({ length: said }, (_, at) => `第 ${at} 句`))
  assert.deepEqual([...new Set(uploads)], ['POST'], 'the first one took everything in, the others brought what was new')
})

test('a session whose file has just been deleted cannot be shared, and others can', async () => {
  const other = crypto.randomUUID()
  say('别的', other)
  assert.ok((await ann.call('POST', `/api/hosts/${host.id}/call`, { method: 'sessions.list' })).value.some(({ id }) => id === SESSION))
  rmSync(fileOf())
  await assert.rejects(share(), /^Error: 没有共享成功：没有找到这个会话的文件$/)
  assert.deepEqual(await seenBy(ann), [])
  assert.equal(await texts(bob, (await share(TEAM, other)).sharedId), '别的')
})

test('a session in which nothing was said yet is not shared, and one that begins with a picture is', async () => {
  writeFileSync(fileOf(), `${JSON.stringify({ type: 'ai-title', aiTitle: '还没说话', cwd, sessionId: SESSION })}\n`)
  await assert.rejects(share(), /^Error: 没有共享成功：这个会话还没有内容$/)
  assert.deepEqual(await seenBy(ann), [])
  rmSync(fileOf())
  const picture = { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'eA==' } }
  say('图', SESSION, { message: { role: 'user', content: [picture, { type: 'text', text: '按钮歪了' }] } })
  const { sharedId } = await share()
  assert.deepEqual((await seenBy(bob)).map(({ id, title }) => [id, title]), [[sharedId, '按钮歪了']])
})

test('a session that is removed while it is uploaded is not shared, and does not come back empty', async () => {
  await collect()
  const { id } = await until(async () => (await seenBy(ann))[0])
  await until(async () => await texts(ann, id) === '一')
  link.before = async (...request) => {
    if (isUpload(...request)) await ann.call('DELETE', `/api/sessions/${id}`)
  }
  say('二')
  await assert.rejects(share(), /^Error: 没有共享成功：上传时这个会话被删除了/)
  link.before = () => {}
  say('三')
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([await seenBy(ann), await seenBy(bob)], [[], []])
})

test('a session that is removed the moment the server has all of it does not come back empty', async () => {
  let id = null
  link.after = async (...request) => {
    if (!isUpload(...request) || id) return
    id = (await seenBy(ann))[0].id
    await ann.call('DELETE', `/api/sessions/${id}`)
  }
  const { sharedId } = await share()
  await until(() => id)
  assert.equal(sharedId, id, 'it was shared, and removed after that')
  say('二')
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([await seenBy(ann), await seenBy(bob)], [[], []])
})

test('a session that its owner stops sharing the moment a teammate’s computer comes for it is not copied there', async () => {
  // A session of bob's, from a computer of his that this test stands in for.
  const { id: bobs } = await bob.call('POST', '/api/hosts', { name: '博的电脑', place: 'ssh:b' })
  await new Promise((resolve) => void bob.listen(`/api/hosts/${bobs}/events`, ({ type }) => type === 'connected' && resolve(), stop.signal))
  const { id } = await bob.call('POST', '/api/sessions', { hostId: bobs, sourceId: crypto.randomUUID(), title: '博的会话', project: 'web', shared: true, access: TEAM })
  await bob.call('PUT', `/api/sessions/${id}/items`, { hostId: bobs, items: [{ id: 'b1', kind: 'user', at: new Date().toISOString(), blocks: [{ t: 'text', text: '博说的' }] }], currentFrom: 0 })
  const takeOver = () => ann.call('POST', `/api/hosts/${host.id}/call`, { method: 'takeover', params: { sharedId: id, cwd } })
  const told = []
  void bob.listen('/api/events', (event) => told.push(event), stop.signal)
  link.before = async (method, where) => {
    if (where.endsWith('/takeover')) await bob.call('PATCH', `/api/sessions/${id}`, { visibility: 'private' })
  }
  await assert.rejects(takeOver(), /^Error: 没有找到，可能已经停止共享$/)
  assert.deepEqual(readdirSync(path.join(home, '.claude', 'projects')), ['-web'], 'no file of it is on her computer')
  assert.deepEqual(told.filter(({ type }) => type === 'notice'), [], 'and its owner does not hear that it was taken over')
})

test('小李 has a session that nobody shared copied from another desk of theirs, and signs out there before it is written: there is no copy', async () => {
  const [guest, { code }] = [new ServerLink({ server: ann.server }), await ann.call('POST', '/api/invites', { self: true })]
  const desk = new ServerLink({ server: ann.server, token: (await guest.call('POST', '/api/join', { name: '', code })).token })
  const files = () => readdirSync(path.join(home, '.claude', 'projects'), { recursive: true }).filter((name) => name.endsWith('.jsonl'))
  const before = files()
  link.before = async (_, where) => { if (where.endsWith('/claim')) await desk.call('POST', '/api/logout') }
  await assert.rejects(desk.call('POST', `/api/hosts/${host.id}/call`, { method: 'own.copy', params: { sessionId: SESSION, owner: '安', cwd } }), { code: 'signed_out' })
  await sleep(500)
  assert.deepEqual(files(), before)
})

test('a session that is shared again goes on as the same one', async () => {
  await collect()
  const { id } = await until(async () => (await seenBy(ann))[0])
  assert.equal((await share()).sharedId, id)
  say('二')
  await until(async () => await texts(bob, id) === '一,二')
  const { sharedId } = await share({ visibility: 'team', role: 'edit', grants: [] })
  assert.deepEqual((await seenBy(bob)).map((session) => [session.id, session.canEdit]), [[sharedId, true]])
  assert.equal(await texts(bob, id), '一,二')
})

test('a session that is shared again right after that was stopped is followed as before', async () => {
  const stopSharing = (id) => ann.call('PATCH', `/api/sessions/${id}`, { visibility: 'private' })
  const { sharedId: first } = await share()
  await stopSharing(first)
  const { sharedId } = await share()
  assert.deepEqual((await seenBy(bob)).map(({ id }) => id), [sharedId])
  say('二')
  await until(async () => await texts(bob, sharedId) === '一,二')

  await collect() // from now on, its owner keeps it when they stop
  await stopSharing(sharedId)
  assert.deepEqual([(await seenBy(ann)).map(({ id }) => id), await seenBy(bob)], [[sharedId], []])
  assert.equal((await share()).sharedId, sharedId)
  assert.equal(await texts(bob, sharedId), '一,二')
  say('三')
  await until(async () => await texts(bob, sharedId) === '一,二,三')
})

test('a team server from before sessions were shared in one step still gets them', async () => {
  link.isOldServer = true
  const { sharedId } = await share()
  assert.deepEqual([(await seenBy(bob)).map(({ id }) => id), await texts(bob, sharedId)], [[sharedId], '一'])
  say('二')
  await until(async () => await texts(bob, sharedId) === '一,二')
})

test('when sharing in steps fails half-way, only its owner sees what an older server keeps of it, and it can be shared after all', async () => {
  link.isOldServer = true
  link.before = (...request) => (isUpload(...request) ? FAILURES['the connection breaks']() : undefined)
  await assert.rejects(share(), /^Error: 没有共享成功/)
  link.before = () => {}
  await until(async () => (await seenBy(ann)).length === 1)
  const [{ id, visibility }] = await seenBy(ann)
  assert.deepEqual([visibility, await seenBy(bob)], ['private', []])
  assert.equal((await share()).sharedId, id)
  assert.equal(await texts(bob, id), '一')
})

test('its owner is asked first about a project whose .env is gone, whatever the team server is', async () => {
  rmSync(cwd, { recursive: true })
  for (const isOld of [true, false]) {
    link.isOldServer = isOld
    const ask = (how) => ann.call('POST', `/api/hosts/${host.id}/call`, { method: 'share', params: { sessionId: SESSION, access: TEAM, ...how } })
    assert.equal((await ask({ askFirst: true })).value.sharedId, null)
    assert.deepEqual(await seenBy(ann), [])
    const { sharedId } = (await ask({ askFirst: false })).value
    assert.equal(await texts(bob, sharedId), '一')
    await until(async () => (await ann.call('GET', `/api/sessions/${sharedId}`)).envMissing)
    await ann.call('DELETE', `/api/sessions/${sharedId}`)
  }
})

test('its owner is asked first, too, while the .env of a project is there and may not be read', { skip: process.getuid?.() === 0 }, async () => {
  env(`DB_PASSWORD=${PASSWORD}\n`)
  chmodSync(path.join(cwd, '.env'), 0)
  say(`用 ${PASSWORD} 连`)
  const ask = async () => (await ann.call('POST', `/api/hosts/${host.id}/call`, { method: 'share', params: { sessionId: SESSION, access: TEAM, askFirst: true } })).value
  assert.equal((await ask()).sharedId, null)
  assert.deepEqual(await seenBy(ann), [], 'nothing is there before she has decided')
  chmodSync(path.join(cwd, '.env'), 0o600)
  const { sharedId } = await ask()
  assert.deepEqual([await texts(bob, sharedId), (await ann.call('GET', `/api/sessions/${sharedId}`)).envMissing], [`一,用 ${HIDDEN} 连`, false], 'once it can be read, there is nothing to ask')
})

// The `.env` is in a folder of the project that this program may not look into: the password in it is not known.
test('its owner is asked first, too, while a folder of the project is there and may not be looked into', { skip: process.getuid?.() === 0 }, async () => {
  const closed = path.join(cwd, 'deploy')
  mkdirSync(closed)
  writeFileSync(path.join(closed, '.env'), `DB_PASSWORD=${PASSWORD}\n`)
  chmodSync(closed, 0)
  say(`用 ${PASSWORD} 连`)
  try {
    const { sharedId } = (await ann.call('POST', `/api/hosts/${host.id}/call`, { method: 'share', params: { sessionId: SESSION, access: TEAM, askFirst: true } })).value
    assert.deepEqual([sharedId, await seenBy(bob)], [null, []], 'nothing is there before she has decided')
  } finally {
    chmodSync(closed, 0o700) // or the folder cannot be removed after the test
  }
})

test('a session whose .env cannot be read is collected all the same, for its owner alone, who is told that passwords may be left in it', { skip: process.getuid?.() === 0 }, async () => {
  /** What its owner gets to know about the one session of hers that says this. */
  const stored = async (words) => {
    const sessions = await Promise.all((await seenBy(ann)).map(async ({ id }) => ({ ...await ann.call('GET', `/api/sessions/${id}`), said: await texts(ann, id) })))
    return sessions.find(({ said }) => said.endsWith(words))
  }
  env(`DB_PASSWORD=${PASSWORD}\n`)
  chmodSync(path.join(cwd, '.env'), 0)
  say(`用 ${PASSWORD} 连`)
  await collect()
  const { id, visibility } = await until(async () => (await stored(`用 ${PASSWORD} 连`))?.envMissing && stored(`用 ${PASSWORD} 连`))
  assert.deepEqual([visibility, await seenBy(bob)], ['private', []])
  chmodSync(path.join(cwd, '.env'), 0o600)
  await until(async () => (await ann.call('GET', `/api/sessions/${id}`)).envMissing === false)
  assert.equal(await texts(ann, id), `一,用 ${HIDDEN} 连`, 'once it can be read, what it says is left out, and she is not warned any more')

  // The computer has seen which repository the folder belongs to, so a session there is collected after the folder is gone.
  const later = '99999999-2222-4333-8444-555555555555'
  rmSync(cwd, { recursive: true })
  say(`还是 ${PASSWORD}`, later)
  const gone = await until(() => stored(`还是 ${PASSWORD}`))
  await until(async () => (await ann.call('GET', `/api/sessions/${gone.id}`)).envMissing)
  assert.deepEqual([gone.visibility, await seenBy(bob)], ['private', []])
})
