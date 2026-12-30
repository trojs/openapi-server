import { readFile } from 'node:fs/promises'

/**
 * Get the OpenAPI specification from a JSON file.
 * @async
 * @param {object} params
 * @param {string} params.file
 * @param {string=} params.base
 * @returns {Promise<{ openAPISpecification: object; }>}
 * @example
 * const { openAPISpecification } = await openAPI({ file: './openapi.json', base: import.meta.url })
 */
export async function openAPI ({ file, base = import.meta.url }) {
  const fileUrl = new URL(file, base)
  const openAPISpecification = JSON.parse(await readFile(fileUrl, 'utf8'))
  return { openAPISpecification }
}
