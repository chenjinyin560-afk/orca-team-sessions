/**
 * What was left out of a session once does not come back, whatever becomes of the project’s `.env`, of the program that
 * brought it, and of the server; and by which title a session goes.
 */
import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { cleanTextAgain } from '../clean.mjs'
import { ServerError } from '../link.mjs'
import {
  A_LOOK_AROUND, ann, bob, claude, collect, compact, cwd, env, everything, fileOf, fromOlderProgram, goesOnAfter, HIDDEN, home, isState, leaveResultAs, link, name, PASSWORD, restartHost, resultIn, say, sayFirst, sayResult, seenBy, SESSION, share, store, TEAM, texts, until, untilBroughtAgain, watchUploads
} from './library-scene.mjs'

test('what was left out of a session once stays out, whatever became of the .env since', async () => {
  const other = path.join(home, 'pay')
  mkdirSync(other)
  writeFileSync(path.join(other, '.env'), 'PAY_PASSWORD=pay-indigo-23\n')
  const changes = {
    'the file is gone': () => rmSync(path.join(cwd, '.env')),
    'it has another password now': () => env('DB_PASSWORD=brand-new-88\n'),
    'the folder is gone': () => rmSync(cwd, { recursive: true })
  }
  env(`DB_PASSWORD=${PASSWORD}\n`)
  const first = `我用的是 ${PASSWORD} 这个`
  rmSync(fileOf())
  goesOnAfter(null)
  say(first)
  say(`${PASSWORD}${PASSWORD}，还有 pay-indigo-23`)
  const { sharedId } = await share()
  assert.equal(await texts(bob, sharedId), `我用的是 ${HIDDEN} 这个,${HIDDEN}${HIDDEN}，还有 pay-indigo-23`)
  for (const [what, change] of Object.entries(changes)) {
    await untilBroughtAgain(sharedId, () => restartHost((known) => {
      fromOlderProgram(known)
      change()
    }))
    assert.equal((await everything(sharedId)).includes(PASSWORD), false, what)
  }
  assert.equal((await seenBy(bob))[0].title, `我用的是 ${HIDDEN} 这个`)
  say(`还是 ${PASSWORD}`)
  await until(async () => (await texts(bob, sharedId)).endsWith(`还是 ${HIDDEN}`))
})

// Guards what the program does with it: an item that the server has as it was said is only cleaned anew once it is known what was left out of a later one.
test('an older program had left a password out of the second message only, and the .env is gone: what it was, this one learns from the second, and leaves it out of the first as well', async () => {
  sayFirst(`暗号 ${PASSWORD} 能用`)
  say(`再说一遍 ${PASSWORD}`)
  const { sharedId } = await share()
  const stored = (await bob.call('GET', `/api/sessions/${sharedId}/items`)).map(({ seq, ...item }) => item)
  store.replaceItems(sharedId, [stored[0], { ...stored[1], blocks: [{ t: 'text', text: `再说一遍 ${HIDDEN}` }] }], 0)
  assert.equal(await texts(bob, sharedId), `暗号 ${PASSWORD} 能用,再说一遍 ${HIDDEN}`)
  await untilBroughtAgain(sharedId, () => restartHost((known) => fromOlderProgram(known)))
  assert.equal(await texts(bob, sharedId), `暗号 ${HIDDEN} 能用,再说一遍 ${HIDDEN}`)
})

test('what was left out stays out, too, when an open session goes on after its .env changed', async () => {
  env(`DB_PASSWORD=${PASSWORD}\n`)
  say(`暗号 ${PASSWORD} 能用`)
  claude('idle')
  const { sharedId } = await share()
  await isState(sharedId, 'idle')
  await restartHost(() => {
    env('')
    say(`又说了 ${PASSWORD}`)
  })
  await until(async () => (await bob.call('GET', `/api/sessions/${sharedId}/items`)).length === 3)
  assert.equal((await everything(sharedId)).includes(PASSWORD), false)
  await share({ visibility: 'team', role: 'edit', grants: [] })
  assert.equal((await everything(sharedId)).includes(PASSWORD), false, 'nor when it is shared once more')
})

test('a password that is written into the .env after it was said is gone from the server seconds later, though nothing more is said', async () => {
  sayFirst(`暗号 ${PASSWORD} 能用`)
  const { sharedId } = await share()
  assert.equal(await texts(bob, sharedId), `暗号 ${PASSWORD} 能用`, 'nothing told yet that it is one')
  await sleep(1_500) // the computer has read all of it, and follows it
  const written = Date.now()
  env(`DB_PASSWORD=${PASSWORD}\n`)
  await until(async () => !(await everything(sharedId)).includes(PASSWORD))
  assert.ok(Date.now() - written < 2 * A_LOOK_AROUND, `took ${Date.now() - written} ms`)
  assert.deepEqual([(await seenBy(bob))[0].title, await texts(bob, sharedId)], [`暗号 ${HIDDEN} 能用`, `暗号 ${HIDDEN} 能用`])
  const uploads = watchUploads()
  await sleep(A_LOOK_AROUND)
  assert.deepEqual(uploads, [], 'and it is not brought again and again')
})

test('what was left out of a session that was rewound stays out, however often it is brought again', async () => {
  env(`DB_PASSWORD=${PASSWORD}\n`)
  sayFirst(`暗号 ${PASSWORD} 能用`, { uuid: 'new', forkedFrom: { sessionId: crypto.randomUUID(), messageUuid: 'old' } })
  const { sharedId } = await share()
  for (const change of [() => env(''), () => rmSync(cwd, { recursive: true })]) {
    await untilBroughtAgain(sharedId, () => restartHost((known) => {
      fromOlderProgram(known)
      change()
    }))
    assert.deepEqual([(await seenBy(bob))[0].title, await texts(bob, sharedId)], [`暗号 ${HIDDEN} 能用`, `暗号 ${HIDDEN} 能用`])
  }
})

test('what was left out stays out where it is not certain any more what it was', async () => {
  const cases = [
    // The first password has in it what stands between the two.
    ['login correct horse 77 battery other-pass-99', 'DB_PASSWORD="correct horse 77 battery"\nPAY_PASSWORD=other-pass-99\n', `login ${HIDDEN} [REDACTED:env:PAY_PASSWORD]`],
    ['连 amqp://u@mq.example.com:5672/v1:tok-12345678 吧', 'MQ_TOKEN=amqp://u@mq.example.com:5672/v1\nDB_PASSWORD=tok-12345678\n', `连 [REDACTED:env:MQ_TOKEN]:${HIDDEN} 吧`]
  ]
  for (const [words, passwords, hidden] of cases) {
    mkdirSync(cwd, { recursive: true })
    env(passwords)
    sayFirst(words)
    appendFileSync(fileOf(), `${JSON.stringify({ type: 'ai-title', aiTitle: `关于 ${words}`, sessionId: SESSION })}\n`)
    const { sharedId } = await share()
    assert.deepEqual([(await seenBy(bob))[0].title, await texts(bob, sharedId)], [`关于 ${hidden}`.slice(0, 60), hidden])
    await untilBroughtAgain(sharedId, () => restartHost((known) => {
      fromOlderProgram(known)
      rmSync(cwd, { recursive: true })
    }))
    assert.deepEqual([(await seenBy(bob))[0].title, await texts(bob, sharedId)], [hidden, hidden], 'nor in a title of which nobody knows any more')
    appendFileSync(fileOf(), `${JSON.stringify({ type: 'custom-title', customTitle: '新名字', sessionId: SESSION })}\n`)
    await until(async () => (await seenBy(bob))[0].title === '新名字')
    await ann.call('DELETE', `/api/sessions/${sharedId}`)
    await sleep(500)
  }
})

// Of a result from before a compaction, 2,000 characters are kept. Where that would end in the middle of the marker that stands
// for a password, all of the marker is kept: by it, the server tells that something was left out of the item.
test('a password in an old result stays out when the cut of that result goes through its marker and the .env is gone', async () => {
  const secret = 'tulip-4-maple'
  env(`DB_PASSWORD=${secret}\n`)
  const before = '长'.repeat(2_000 - 13) // of `[REDACTED:env:DB_PASSWORD]`, the first 13 characters are kept
  sayResult(`${before}${secret} 是数据库的，后面还有别的`)
  compact()
  say('接着问')
  const { sharedId } = await share()
  /** What others can read of the result from where the password stood. */
  const shown = async () => (await resultIn(sharedId)).text.slice(before.length)
  assert.equal((await shown()).includes('tulip'), false, 'it was left out when the session was shared')
  await untilBroughtAgain(sharedId, () => restartHost((known) => {
    fromOlderProgram(known)
    rmSync(path.join(cwd, '.env'))
  }))
  const again = await shown()
  assert.equal(again.includes('tulip'), false, `after the session was brought again, the result ends in “${again}”`)
})

// Programs up to the released one cut such a result after exactly 2,000 characters, also in the middle of the marker. Items like
// that are on servers: they are still items that something was left out of, and stay as they are. So they do when the server
// has cleaned them once more, by rules that the older program did not have, and they are shorter for that.
test('a password stays out of an old result that an older program left with half a marker, whatever the team server is', async () => {
  const secret = 'tulip-4-maple'
  const [plain, command] = ['长'.repeat(2_000 - 13), "sshpass -p 'two words and then some more of them' ssh a@b "]
  const cases = [false, true].flatMap((isOld) => [plain, command + plain.slice(command.length)].map((said) => ({ isOld, said })))
  for (const { isOld, said } of cases) {
    env(`DB_PASSWORD=${secret}\n`)
    sayFirst('一')
    sayResult(`${said}${secret} 是数据库的，后面还有别的`)
    compact()
    say('接着问')
    const { sharedId } = await share()
    const before = cleanTextAgain(said)
    await leaveResultAs(sharedId, `${before}[REDACTED:env`)
    link.isOldServer = isOld
    await untilBroughtAgain(sharedId, () => restartHost((known) => {
      fromOlderProgram(known)
      rmSync(path.join(cwd, '.env'))
    }))
    const { text } = await resultIn(sharedId)
    assert.equal(text.slice(before.length), '[REDACTED:env', `with ${isOld ? 'an older' : 'this'} server, the result ends as it did, ${before.length} characters before that`)
    link.isOldServer = false
    await ann.call('DELETE', `/api/sessions/${sharedId}`)
  }
})

// Once the `.env` is gone, the rules still know a password by the word before it, and leave it out there. Alone, as in a title, nobody knows it.
test('a title with a password in it is not shown again when an older program left half a marker after “API_TOKEN=” and the .env is gone', async () => {
  const secret = 'tulip-4-maple-77-window'
  for (const half of ['[', '[REDACTED:']) {
    const before = '\nAPI_TOKEN='.padStart(2_000 - half.length, 'x')
    env(`API_TOKEN=${secret}\n`)
    sayFirst('第一句话')
    sayResult(`${before}${secret}\nPORT=8080`)
    compact()
    say('接着问')
    name('custom-title', `用 ${secret} 调接口`)
    const { sharedId } = await share()
    const title = async () => (await seenBy(bob))[0].title
    assert.equal(await title(), '用 [REDACTED:env:API_TOKEN] 调接口')
    await leaveResultAs(sharedId, `${before}${half}`)
    await untilBroughtAgain(sharedId, () => restartHost((known) => {
      fromOlderProgram(known)
      rmSync(path.join(cwd, '.env'))
    }))
    assert.deepEqual([await title(), (await everything(sharedId)).includes(secret)], ['第一句话', false], half)
    await ann.call('DELETE', `/api/sessions/${sharedId}`)
  }
})

// The server gives back every item that could have had something left out of it, this one, too. Nothing was.
test('a session keeps the title that its owner gave it when the cut of an old result comes right after an ordinary “[”', async () => {
  sayResult(`${'x'.repeat(1_999)}[ 1, 2, 3 ]`)
  compact()
  say('接着问')
  name('custom-title', '我起的名字')
  const { sharedId } = await share()
  const title = async () => (await seenBy(bob))[0].title
  assert.equal(await title(), '我起的名字')
  await untilBroughtAgain(sharedId, () => restartHost(fromOlderProgram))
  assert.equal(await title(), '我起的名字')
})

// The first words are made into a title, every run of blanks into one space: only after the cleaner has seen them as they were said.
test('a password with two spaces in a row is left out of the title, too, of a session without a title of its own', async () => {
  const spaced = 'tulip  marble 42  window'
  env(`DB_PASSWORD="${spaced}"\n`)
  sayFirst(`连数据库用 ${spaced} 这个口令`)
  const { sharedId } = await share()
  const hidden = `连数据库用 ${HIDDEN} 这个口令`
  assert.deepEqual([await texts(bob, sharedId), (await seenBy(bob))[0].title], [hidden, hidden])
})

test('a session goes by the title that it was given as that is written, also where that is only a tag, and by its first words where that is blank', async () => {
  env('DB_PASSWORD="tulip  marble 42"\n')
  const cases = [
    ['custom-title', '<Select>', '<Select>'], ['ai-title', '<Select>', '<Select>'], ['custom-title', '延迟 <100ms，吞吐 >5k', '延迟 <100ms，吞吐 >5k'],
    ['custom-title', '改  <Select> 用 tulip  marble 42', `改  <Select> 用 ${HIDDEN}`], ['custom-title', '  ', '第一句 话']
  ]
  for (const [type, title, seen] of cases) {
    sayFirst('第一句  <b>话</b>')
    name(type, title)
    const { sharedId } = await share()
    assert.equal((await seenBy(bob))[0].title, seen, `${type} “${title}”`)
    await ann.call('DELETE', `/api/sessions/${sharedId}`)
    await sleep(500)
  }
})

test('a session whose title is only a tag is collected under it', async () => {
  name('custom-title', '<Select>')
  await collect()
  await until(async () => (await seenBy(ann))[0]?.title === '<Select>')
})

test('a title waits until it is known what was left out of the session, and whether it is open does not', async () => {
  env(`DB_PASSWORD=${PASSWORD}\n`)
  sayFirst(`暗号 ${PASSWORD} 能用`)
  claude('idle')
  const { sharedId } = await share()
  await isState(sharedId, 'idle')
  let failures = 0
  link.before = (_, where) => {
    if (!where.endsWith('/left-out') || failures++ > 1) return
    throw new ServerError(0, 'unreachable', '连不上服务器')
  }
  await restartHost(() => {
    env('')
    claude('busy')
    say('接着说')
  })
  const titles = new Set()
  await until(async () => {
    const { title, state } = await bob.call('GET', `/api/sessions/${sharedId}`)
    titles.add(title)
    if (failures < 2) assert.ok(!(await texts(bob, sharedId)).includes('接着说'))
    else assert.equal(state, 'working')
    return (await texts(bob, sharedId)).endsWith('接着说')
  })
  await sleep(1_500)
  titles.add((await seenBy(bob))[0].title)
  assert.deepEqual([...titles], [`暗号 ${HIDDEN} 能用`])
})

test('what was left out stays out when this computer did not know that the session is on the server', async () => {
  env(`DB_PASSWORD=${PASSWORD}\n`)
  sayFirst(`暗号 ${PASSWORD} 能用`)
  const { sharedId } = await share()
  const aside = path.join(home, 'aside.jsonl')
  await restartHost((_, notes) => {
    env('')
    renameSync(fileOf(), aside)
    delete notes.known[SESSION]
  })
  await sleep(1_500)
  renameSync(aside, fileOf())
  say('接着说')
  assert.equal((await share()).sharedId, sharedId)
  assert.deepEqual([(await seenBy(bob))[0].title, await texts(bob, sharedId)], [`暗号 ${HIDDEN} 能用`, `暗号 ${HIDDEN} 能用,接着说`])

  const copy = crypto.randomUUID()
  say(`暗号 ${PASSWORD} 能用`, copy, { uuid: 'copied', forkedFrom: { sessionId: SESSION, messageUuid: `暗号 ${PASSWORD} 能用` } })
  const { sharedId: copyId } = await share(TEAM, copy)
  assert.equal(await texts(bob, copyId), `暗号 ${HIDDEN} 能用`, 'nor does a copy of it bring it back')
})

test('what was left out stays out with an older server, which cannot look for that', async () => {
  env(`DB_PASSWORD=${PASSWORD}\n`)
  sayFirst(`暗号 ${PASSWORD} 能用`)
  claude('idle')
  const { sharedId } = await share()
  await isState(sharedId, 'idle')
  link.isOldServer = true
  await untilBroughtAgain(sharedId, () => restartHost((known) => {
    fromOlderProgram(known)
    env('')
    for (let at = 0; at < 250; at++) say(`第 ${at} 句`) // more than it gives at once
  }))
  await untilBroughtAgain(sharedId, () => restartHost((known) => {
    known.size = -1
    say(`又说了 ${PASSWORD}`)
  }))
  await share({ visibility: 'team', role: 'edit', grants: [] })
  const all = []
  for (let before = ''; before !== undefined; before = all.length < 252 ? all[0].seq : undefined) all.unshift(...await bob.call('GET', `/api/sessions/${sharedId}/items?limit=200&before=${before}`))
  assert.deepEqual([all.length, JSON.stringify([await seenBy(bob), all.map(({ blocks }) => blocks)]).includes(PASSWORD)], [252, false])
})

test('an older server that does not let this login read a session keeps what it has until it can say what was left out', async () => {
  env(`DB_PASSWORD=${PASSWORD}\n`)
  say(`暗号 ${PASSWORD} 能用`)
  const { sharedId } = await share()
  link.isOldServer = true
  const uploads = watchUploads()
  const { before } = link
  link.before = (method, where) => {
    if (method === 'GET' && where.includes('/items')) throw new ServerError(403, 'forbidden', '这个登录只能给电脑用')
    return before(method, where)
  }
  await restartHost((known) => {
    fromOlderProgram(known)
    env('')
  })
  await sleep(A_LOOK_AROUND)
  assert.deepEqual([uploads.length, (await everything(sharedId)).includes(PASSWORD)], [0, false])
  link.isOldServer = false
  await restartHost(() => {})
  await until(() => uploads.length === 1)
  await sleep(1_500)
  assert.equal((await everything(sharedId)).includes(PASSWORD), false)
})
