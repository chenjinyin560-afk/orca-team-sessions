/** Files that are about nothing but passwords, wherever they lie in the folder of a session: a copy that answers others does not read them. What stands in any other file, `clean.mjs` looks for in the answer. */
export const SECRET_FILES = [
  '.env', '.env.*', '*.pem', '*.key', '*.p12', '*.pfx', '*.keystore', 'id_*', 'auth.json', '.credentials.json', '.netrc', '.npmrc', '.pypirc', '.pgpass', '.git-credentials'
].map((name) => `**/${name}`)
