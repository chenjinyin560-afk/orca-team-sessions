/**
 * For what the server does with nobody waiting for an answer: when a connection ends, or a time is up. If that
 * fails, as writing does while the disk is full, there is nobody to tell, and an error that nobody catches ends the
 * server for everyone. It goes to the log instead.
 * @param {(line: string) => void} log
 * @param {() => void} [otherwise] sees to it that what failed is done later
 */
export function unasked(log, work, otherwise = () => {}) {
  try {
    work()
  } catch (error) {
    log(`${error.stack}`)
    otherwise()
  }
}

/** The same for what takes a while. It begins at once. @param {() => unknown} work gives a promise */
export async function unwaited(log, work) {
  try {
    await work()
  } catch (error) {
    log(`${error.stack}`)
  }
}
