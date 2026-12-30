import test from 'node:test'
import assert from 'node:assert'
import supertest from 'supertest'
import { setupServer } from './server.js'
import { safeLog } from './safe-log.js'

const exampleMessage = 'Example'
const fail = () => {
  throw new Error('Logger is broken')
}
const successPath = '/success'
const brokenLogger = { debug: fail, info: fail, warn: fail, error: fail }

const response = {
  description: exampleMessage,
  content: {
    'application/json': {
      schema: {
        type: 'object',
        required: ['message'],
        properties: { message: { type: 'string' } }
      }
    }
  }
}
const makeOperation = (operationId) => ({
  get: { operationId, responses: { 200: response } }
})
const specification = {
  openapi: '3.0.0',
  info: { title: exampleMessage, version: '1.0.0' },
  paths: {
    [successPath]: makeOperation('success'),
    '/client-error': makeOperation('clientError'),
    '/server-error': makeOperation('serverError'),
    '/invalid-response': makeOperation('invalidResponse'),
    '/redirect': makeOperation('redirect')
  }
}
const controllers = {
  success: () => ({ message: 'ok' }),
  clientError: () => {
    throw new TypeError('Invalid input')
  },
  serverError: () => {
    throw new Error('Something failed')
  },
  invalidResponse: () => ({ message: 42 }),
  redirect: ({ response: serverResponse }) => {
    serverResponse.redirect(`/v1${successPath}`)
  }
}

const makeRequest = async (logger) => {
  const { app } = await setupServer({
    apis: [{ version: 'v1', specification, controllers, logger }]
  })
  return supertest(app)
}

test('Test the safe log', async (t) => {
  await t.test('It should pass the data to the logger', () => {
    const logs = []
    safeLog({ warn: (data) => logs.push(data) }, 'warn', { message: exampleMessage })
    assert.deepStrictEqual(logs, [{ message: exampleMessage }])
  })

  await t.test('It should work without a logger', () => {
    assert.doesNotThrow(() => safeLog(undefined, 'error', { message: exampleMessage }))
  })

  await t.test('It should show the error, but not the data, if the logger fails', (context) => {
    const consoleError = context.mock.method(console, 'error', () => {})
    const error = new Error(exampleMessage)

    safeLog(brokenLogger, 'error', error)
    safeLog(brokenLogger, 'debug', { message: 'access', post: 'secret' })

    const calls = consoleError.mock.calls.map((call) => call.arguments)
    assert.strictEqual(calls[0][1].message, 'Logger is broken')
    assert.strictEqual(calls[0][2], error)
    assert.strictEqual(calls[1][2], 'access')
  })
})

test('Test the server with a logger that fails', async (t) => {
  t.mock.method(console, 'error', () => {})
  const request = await makeRequest(brokenLogger)

  await t.test('It should still return the response', async () => {
    const { status, body } = await request.get(`/v1${successPath}`)
    assert.strictEqual(status, 200)
    assert.deepStrictEqual(body, { message: 'ok' })
  })

  await t.test('It should still return the error of the controller', async () => {
    const clientError = await request.get('/v1/client-error')
    assert.strictEqual(clientError.status, 422)
    assert.strictEqual(clientError.body.message, 'Invalid input')

    const serverError = await request.get('/v1/server-error')
    assert.strictEqual(serverError.status, 500)
    assert.strictEqual(serverError.body.message, 'Something failed')
  })

  await t.test('It should still return a response validation error', async () => {
    const { status, body } = await request.get('/v1/invalid-response')
    assert.strictEqual(status, 502)
    assert.strictEqual(body.message, 'Bad response')
  })
})

test('Test a response that is already sent by the controller', async (t) => {
  await t.test('It should not validate it', async () => {
    const errors = []
    const request = await makeRequest({
      ...console,
      debug: () => {},
      error: (data) => errors.push(data)
    })

    const { status, headers } = await request.get('/v1/redirect')
    assert.strictEqual(status, 302)
    assert.strictEqual(headers.location, `/v1${successPath}`)
    assert.deepStrictEqual(errors, [])
  })
})
