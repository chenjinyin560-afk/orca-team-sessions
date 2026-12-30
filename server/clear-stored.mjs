/**
 * What older servers had stored of sessions that nobody shares, and what people left behind whom they removed, see
 * `stored-before.mjs`. `node server/clear-stored.mjs` lists it; `node server/clear-stored.mjs delete <number> <number> …` has
 * those deleted that are named, and nothing if one of them does not fit. Both with the same DATA as the server, which has to
 * run: it asks the computers, and it does the work. No title is shown.
 */
import { readFileSync } from 'node:fs'
import { request } from 'node:http'
import path from 'node:path'
import { json } from 'node:stream/consumers'
import { KEY_FILE } from './stored-before.mjs'

const ONLY_COPY = '--maybe-only-copy'
const NUMBER = /^[0-9a-f]{8}$/
const KINDS = { never: '本人没点过共享', stopped: '本人点过停止共享', left: '本人共享过，收到的人都离开了', unsure: '分不清本人有没有共享过' }
const FILES = { there: '在', gone: '找不到', unknown: '不知道（那台电脑没有连着，或者没有答上来）' }

const [how, ...given] = process.argv.slice(2)
const numbers = given.filter((one) => one !== ONLY_COPY)
if (how === undefined) await list()
else if (how === 'delete' && numbers.length > 0 && numbers.every((one) => NUMBER.test(one)) && given.slice(0, -1).every((one) => one !== ONLY_COPY)) await clear()
else fail(`用法：node server/clear-stored.mjs 列出来；node server/clear-stored.mjs delete <编号> <编号> … 删掉写明的这几个。原文件不在、或者不知道在不在的，最后还要加上 ${ONLY_COPY}`)

async function list() {
  const { stored } = await ask('/api/stored', {}, '没有列出来')
  if (stored.length === 0) return console.log('没有以前留下的会话。')
  const kindOf = ({ kind, leftDays, isShared }) => (kind === 'leaver' ? `离开了 ${leftDays} 天，${isShared ? '同事还能看' : '没有人看得到'}` : KINDS[kind])
  const line = (one) => `  ${one.number}  ${one.owner}  ${kindOf(one)}  原文件：${FILES[one.file]}`
  const [goes, stays] = [stored.filter((one) => one.goes), stored.filter((one) => !one.goes)]
  if (goes.length > 0) {
    console.log(`能删的 ${goes.length} 个：`)
    goes.forEach((one) => console.log(line(one)))
    console.log('要删，把编号一个一个写上：node server/clear-stored.mjs delete <编号> <编号> …')
    if (goes.some(({ file }) => file !== 'there')) console.log(`原文件找不到的、不知道在不在的，服务器上这份可能是唯一的一份。真要删，最后加上 ${ONLY_COPY}`)
  }
  if (stays.length > 0) console.log(`留着不删的 ${stays.length} 个：`)
  stays.forEach((one) => console.log(line(one)))
}

async function clear() {
  const isLong = setTimeout(() => console.log('在做，先等一会儿：要问各人的电脑原文件在不在，再把全部数据存一份（1 GB 大约半分钟）。服务器照常用'), 2_000)
  const { deleted, copy } = await ask('/api/stored/delete', { numbers, maybeOnlyCopy: given.includes(ONLY_COPY) }, '不知道删了没有：没有等到服务器的回话。再列一次看看')
  clearTimeout(isLong)
  console.log(`删掉了 ${deleted.length} 个：${deleted.join('、')}`)
  console.log(`删以前的全部数据在 ${copy}。要找回来只能从那里取；里面还有这些会话，确认不用了就把它删掉`)
}

/** @param {string} lost what to say when the server took it and nothing came back */
async function ask(where, body, lost) {
  const { address, port, key } = keyOfServer() ?? fail('先打开服务器。DATA 要和服务器用的一样')
  const host = ['0.0.0.0', '::'].includes(address) ? '127.0.0.1' : address
  try {
    // Not `fetch`, which gives up after five minutes: to copy much data can take longer.
    const response = await new Promise((resolve, reject) => request({ host, port, path: where, method: 'POST', headers: { 'content-type': 'application/json' } }, resolve).on('error', reject).end(JSON.stringify({ ...body, key })))
    const answer = await json(response)
    return response.statusCode === 200 ? answer : fail(answer.message)
  } catch ({ code }) {
    return fail(code === 'ECONNREFUSED' ? '先打开服务器。一个都没有删' : lost)
  }
}

function keyOfServer() {
  try {
    return JSON.parse(readFileSync(path.join(path.resolve(process.env.DATA ?? 'data'), KEY_FILE), 'utf8'))
  } catch {
    return null
  }
}

function fail(words) {
  console.error(words)
  process.exit(1)
}
