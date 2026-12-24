import path from 'node:path'

/** Repositories have one name everywhere, however they were cloned: `git.example.com/team/web`. */
export function repositoryName(address) {
  return address.trim()
    .replace(/^[a-z+]+:\/\//, '')
    .replace(/^[^@/]*@/, '')
    .replace(/^([^/:]+):(\d+\/)?/, '$1/')
    .replace(/\/+$/, '')
    .replace(/\.git$/, '')
}

/** What people call the project in a folder: its repository, or the folder itself outside Git. */
export function projectName(remote, cwd) {
  return path.posix.basename(remote) || path.basename(cwd) || cwd
}

/** Is this repository one of `repositories`, or in a group or on a server that is? */
export function isUnder(name, repositories) {
  const inside = `${name}/`.toLowerCase()
  return name !== '' && repositories.some((one) => inside.startsWith(`${one}/`.toLowerCase()))
}
