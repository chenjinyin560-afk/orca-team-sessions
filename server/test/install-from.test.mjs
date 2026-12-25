/** From which address people are told to install the plugin. Guards: on 12-24 the page of a beta named the address alone, and whoever followed it got 0.1.0, in which there is no 飞书. */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { accountIn, addressOf } from '../joining/install-from.mjs'
import { asksToTrust } from '../joining/page.mjs'
import { teamServer } from './team-server.mjs'

const team = teamServer()
const read = (file) => readFile(new URL(`../../${file}`, import.meta.url), 'utf8')

test('a beta names its own version, a release the address alone, and so does a server that does not know which it is', () => {
  const plain = addressOf('0.2.0')
  assert.equal(addressOf('0.2.0-beta.5'), `${plain}#v0.2.0-beta.5`)
  assert.deepEqual([addressOf(''), plain.includes('#')], [plain, false])
})

test('the page of an invitation names the address for the version that this server is, which is where the plugin says it comes from', async () => {
  const { version } = JSON.parse(await read('package.json'))
  const page = await (await fetch(`${team.address}/join`)).text()
  assert.ok(page.includes(`<span class="address">${addressOf(version)}</span>`), 'on the page')
  assert.equal(addressOf(''), JSON.parse(await read('orca-plugin.json')).repository.replace(/\.git$/, ''))
  assert.match(await read('Dockerfile'), /^COPY package\.json /m, 'without it the server in an image does not know its version')
})

// Found by somebody who had never seen it (12-25): they followed the page as far as 安装, and pressed 取消, as nothing said who gets to see what of theirs.
test('80 号：the page says who gets to see what, and how to tell that it is the right plugin, beside the step where Orca asks; and nothing that is not so, where an administrator has some repositories stored', async () => {
  const shown = async () => (await (await fetch(`${team.address}/join`)).text())
  const [step] = /<li>贴上这个地址[\s\S]*?<\/li>/.exec(await shown())
  assert.ok(step.includes('只有你自己点了“共享”的会话，同事才看得到；别的一直只在你的电脑上。'), step)
  const ann = await team.join('安', 'setup')
  await ann.call('PUT', '/api/rules', { repositories: ['git.example.com'], visibility: 'team', keepDays: 0 })
  const page = await shown()
  assert.ok(page.includes('管理员指定了几个代码仓库，里面的 Claude 会话会自动存到服务器') && !page.includes('别的一直只在你的电脑上'))
  assert.ok(!page.includes('git.example.com'), 'which ones, nobody reads who is not in the team')
})

// Three who had never seen it (12-25) all stopped where Orca asks whether they trust an account that they had not heard of.
test('80 号：the page says whom Orca asks them to trust, by the name that is in the address, once; where the address has none, how else to tell', async () => {
  const page = await (await fetch(`${team.address}/join`)).text()
  const [, address] = /<span class="address">([^<]+)</.exec(page)
  const account = address.split('/')[3]
  assert.ok(page.includes(`<li>Orca 会问你信不信任 <b>${account}</b>：这是做这个插件的人的账号。和上面地址里的名字一样，就点“安装”。它还会写“Orca 尚未检查此仓库”，凡是贴地址装的插件都这样写。</li>`), page)
  assert.ok(!page.includes('就是对的'), 'which would say it twice')
  assert.deepEqual(['https://git.example.com/web-team/plugin#v1.2.0', 'https://example.com', 'https://git.example.com/a/b/c', 'https://git.example.com/<b>/c', ''].map(accountIn), ['web-team', '', '', '', ''])
  assert.ok(asksToTrust('').includes('和这一页上的一样，就是对的。') && !asksToTrust('').includes('<b>'))
})
