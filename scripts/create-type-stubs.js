import { writeFile } from 'node:fs/promises'

// JSR reads the types of src/server.js from types/server.d.ts. That file imports ./api.js and ./openapi.js,
// and JSR needs those files to exist next to it. They are not needed for npm.
await Promise.all(
  ['api', 'openapi'].map((name) =>
    writeFile(
      `types/${name}.js`,
      `/* @ts-self-types="./${name}.d.ts" */\nexport * from '../src/${name}.js'\n`
    ))
)
