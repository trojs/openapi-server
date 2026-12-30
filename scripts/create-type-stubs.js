import { readdir, readFile, writeFile } from 'node:fs/promises'

const { dependencies } = JSON.parse(await readFile('package.json', 'utf8'))

// JSR only links packages from the dependencies in package.json, other types become `any` without a warning.
const typePackages = {
  ajv: 'npm:ajv@^8.0.0',
  'express-serve-static-core': 'npm:@types/express-serve-static-core@^5.0.0'
}

const linkTypes = async (file) => {
  const content = await readFile(file, 'utf8')
  const linked = content.replace(/(\bfrom |\bimport\()(["'])([^."'][^"']*)\2/g, (match, start, quote, name) => {
    if (typePackages[name]) {
      return `${start}${quote}${typePackages[name]}${quote}`
    }
    if (!dependencies[name] && !name.startsWith('node:')) {
      throw new Error(`${file} uses the types of ${name}, add it to typePackages in scripts/create-type-stubs.js`)
    }
    return match
  })
  await writeFile(file, linked)
}

const files = await readdir('types', { recursive: true })
await Promise.all(
  files
    .filter((file) => file.endsWith('.d.ts'))
    .map((file) => linkTypes(`types/${file}`))
)

// JSR reads the types of src/server.js from types/server.d.ts. That file imports ./api.js and ./openapi.js,
// and JSR needs those files to exist next to it. They are not needed for npm.
await Promise.all(
  ['api', 'openapi'].map((name) =>
    writeFile(
      `types/${name}.js`,
      `/* @ts-self-types="./${name}.d.ts" */\nexport * from '../src/${name}.js'\n`
    ))
)
