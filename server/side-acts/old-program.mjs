/** The program of whoever is asked can be from before there was this. It says so itself, in the same words since the first one. */
import { Refusal } from '../http.mjs'

export const isOld = ({ message = '' }) => message.startsWith('这个版本不认识')
export const oldProgram = (owner) => new Refusal(409, 'old_program', `${owner} 的插件是旧版，对方要更新插件才行`)
