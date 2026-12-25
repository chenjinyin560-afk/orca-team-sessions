/**
 * Until 2026-12-24 administrators could name repositories of which every session was stored, shared or not. Now a session is on the
 * server because its owner shares it, and for no other reason. Panels and programs from before still ask for these rules: they
 * hear that nothing is stored by itself, which they go by.
 */
import { Refusal } from './http.mjs'

export const NOTHING_BY_ITSELF = { repositories: [], visibility: 'private', keepDays: 0 }

export function refuseRules() {
  throw new Refusal(410, 'gone', '团队服务器不再自动存会话了：只有本人点了“共享”，会话才会上传。更新插件以后，设置里就没有这几项了')
}
