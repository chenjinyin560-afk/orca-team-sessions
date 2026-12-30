/**
 * What a browser gets of the page: one document that says nothing of the team, whoever asks for it, and the files beside it. It loads
 * nothing from anywhere else, and none of its scripts stands in the document. All that it shows it asks for once somebody is signed in.
 */
import { readFileSync } from 'node:fs'
import { WAY_IN } from './logins.mjs'

const TYPES = { css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8' }
/** The files of `files/`, as they were when the server was started. */
export const FILES = ['look.css', 'start.js', 'asking.js', 'parts.js', 'words.js', 'now.js', 'failures.js', 'members.js', 'bots.js']
const contents = new Map(FILES.map((name) => [name, readFileSync(new URL(`./files/${name}`, import.meta.url), 'utf8')]))

const ALWAYS = { 'referrer-policy': 'no-referrer', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'x-content-type-options': 'nosniff' }

export function page(response) {
  response.writeHead(200, {
    ...ALWAYS, 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY',
    'content-security-policy': `default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`
  }).end(DOCUMENT)
}

export function sendFile(response, name) {
  response.writeHead(200, { ...ALWAYS, 'content-type': TYPES[name.split('.').at(-1)] }).end(contents.get(name))
}

const DOCUMENT = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>团队会话 • 管理</title><link rel="stylesheet" href="admin/look.css"></head>
<body><div id="page"><noscript><p class="out">这一页要打开 JavaScript 才能用。${WAY_IN}。</p></noscript></div><script type="module" src="admin/start.js"></script></body></html>
`
