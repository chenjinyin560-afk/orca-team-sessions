/** The process that copies all data while the server goes on, see `copyMeanwhile`: `node copy-now.mjs <the data> <where to>`. It is not run by hand. */
import { copyTo } from './copy-beside.mjs'

const [file, place] = process.argv.slice(2)
try {
  copyTo(file, place)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
