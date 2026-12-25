/** What is typed in for the team server's address. */

/** Everything said in the sessions travels to the server, so an open connection is only fine on this computer. */
const UNENCRYPTED = /^http:\/\/(?!localhost\b|127\.|\[::1\])/i

export const isUnencrypted = (address: string) => UNENCRYPTED.test(address.trim())
