/**
 * @typedef {import('./api.js').Logger} Logger
 */

/**
 * Log data, a failing logger never affects the request or the response.
 * @param {Logger|undefined} logger
 * @param {'error'|'warn'|'info'|'debug'} level
 * @param {any} data
 * @returns {void}
 */
export const safeLog = (logger, level, data) => {
  try {
    logger?.[level](data)
  } catch (error) {
    // Only show the message of the data, it can contain request and response bodies
    // eslint-disable-next-line no-console
    console.error('Logger failed:', error, data instanceof Error ? data : data?.message)
  }
}
