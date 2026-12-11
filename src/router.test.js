import test from 'node:test'
import assert from 'node:assert'
import express from 'express'
import supertest from 'supertest'
import { OpenAPIBackend } from 'openapi-backend'
import { setupRouter } from './router.js'
import openAPISpecification from './__fixtures__/spec.js'
import makeResponseValidation from './handlers/response-validation.js'

const envExample = {
  SECRET: 'test',
  PORT: 3000
}

const logger = {
  debug: (data) => { },
  error: (data) => { },
  info: (data) => { }
}

const resMock = {
  newStatus: null,
  response: null,
  type: () => true,
  status: (newStatus) => ({
    json: (data) => {
      resMock.newStatus = newStatus
      resMock.response = data
    },
    send: (data) => {
      resMock.newStatus = newStatus
      resMock.response = data
    }
  }),
  json: (data) => {
    resMock.response = data
  }
}

test('Test the router', async (t) => {
  await t.test('It should send an explicitly typed HTML response without JSON encoding', async () => {
    const app = express()
    const html = '<!doctype html><p>Mock login</p>'
    const handler = makeResponseValidation(logger, true)
    app.get('/html', (request, response) => {
      response.type('html')
      return handler({
        response: html,
        operation: {},
        api: { validateResponse: () => ({ errors: null }) }
      }, request, response)
    })

    await Promise.all([undefined, 'application/json', 'text/html', '*/*'].map(async (accept) => {
      let request = supertest(app).get('/html')
      if (accept) request = request.set('Accept', accept)
      const response = await request
      assert.match(response.headers['content-type'], /^text\/html/)
      assert.strictEqual(response.text, html, `Accept: ${accept ?? '(absent)'}`)
    }))
  })

  await t.test('It should preserve JSON serialization for default and explicitly typed JSON responses', async () => {
    const app = express()
    const handler = makeResponseValidation(logger, true)
    app.get('/:kind', (request, response) => {
      if (request.params.kind === 'explicit') response.type('json')
      return handler({
        response: 'a string',
        operation: {},
        api: { validateResponse: () => ({ errors: null }) }
      }, request, response)
    })

    await Promise.all([['default', undefined], ['explicit', 'text/html']].map(async ([path, accept]) => {
      let request = supertest(app).get(`/${path}`)
      if (accept) request = request.set('Accept', accept)
      const response = await request
      assert.match(response.headers['content-type'], /^application\/json/)
      assert.strictEqual(response.body, 'a string')
    }))
  })

  await t.test('It should JSON-encode strings for explicit structured JSON content types', async () => {
    const app = express()
    const handler = makeResponseValidation(logger, true)
    app.get('/', (request, response) => {
      response.setHeader('Content-Type', 'application/vnd.example+json; charset=utf-8')
      return handler({
        response: 'a string',
        operation: {},
        api: { validateResponse: () => ({ errors: null }) }
      }, request, response)
    })

    await Promise.all([undefined, 'text/html'].map(async (accept) => {
      let request = supertest(app).get('/')
      if (accept) request = request.set('Accept', accept)
      const response = await request
      assert.match(response.headers['content-type'], /^application\/vnd\.example\+json/)
      assert.strictEqual(response.body, 'a string')
    }))
  })

  await t.test('It should use a JSON content type for response validation errors', async () => {
    const operation = {
      operationId: 'getPage',
      responses: {
        200: {
          description: 'Page',
          content: {
            'text/html': { schema: { type: 'string' } },
            'application/json': { schema: { type: 'object' } }
          }
        }
      }
    }
    const api = new OpenAPIBackend({
      definition: {
        openapi: '3.0.3',
        info: { title: 'Test', version: '1.0.0' },
        paths: { '/': { get: operation } }
      }
    })
    await api.init()
    const app = express()
    const handler = makeResponseValidation(logger, true)
    app.get('/', (request, response) => {
      response.type('html')
      return handler({
        response: '<p>Hello</p>',
        operation: api.router.getOperation('getPage'),
        api
      }, request, response)
    })

    const result = await supertest(app).get('/')
    assert.strictEqual(result.status, 502)
    assert.match(result.headers['content-type'], /^application\/json/)
    assert.strictEqual(result.body.message, 'Bad response')
  })

  await t.test(
    'It should response with a nice message if the response is invalid',
    async () => {
      const controllers = {
        getMessages: () => ({
          test: 'ok'
        })
      }

      const { api } = setupRouter({
        secret: envExample.SECRET,
        openAPISpecification,
        controllers,
        validateResponse: true,
        customizeAjv: (originalAjv) => {
          originalAjv.addKeyword('example', {
            validate: (schema, data) => data === 'example',
            errors: false
          })
          return originalAjv
        },
        logger
      })
      const context = {
        response: {
          status: 200,
          timestamp: new Date(),
          message: 'OK'
        },
        operation: 'get',
        api: {
          validateResponse: () => ({ errors: 'test' }),
          validateResponseHeaders: () => undefined
        }
      }
      const request = {}
      const response = resMock

      api.handlers.postResponseHandler(context, request, response)

      assert.strictEqual(resMock.newStatus, 502)

      const responseBody = resMock.response
      assert.deepEqual(
        {
          message: responseBody.message,
          status: responseBody.status,
          errors: responseBody.errors
        },
        {
          message: 'Bad response',
          status: 502,
          errors: 'test'
        }
      )
    }
  )

  await t.test(
    'It should not validate response when validateResponse is false',
    async () => {
      const controllers = {
        getMessages: () => ({
          test: 'ok'
        })
      }

      const { api } = setupRouter({
        secret: envExample.SECRET,
        openAPISpecification,
        controllers,
        validateResponse: false,
        logger
      })

      // Handler should exist but not perform validation
      assert.notStrictEqual(api.handlers.postResponseHandler, undefined)
      assert.strictEqual(typeof api.handlers.postResponseHandler, 'function')

      // Test that validation is not performed (no 502 error even with invalid response)
      const context = {
        response: {
          status: 200,
          timestamp: new Date(),
          message: 'OK'
        },
        operation: 'get',
        api: {
          validateResponse: () => ({ errors: 'test' }),
          validateResponseHeaders: () => undefined
        }
      }
      const request = {}
      const response = { ...resMock, values: { ...resMock.values } }

      api.handlers.postResponseHandler(context, request, response)

      // Should not return 502 because validation is disabled
      assert.strictEqual(resMock.response.status, 200)
      assert.strictEqual(resMock.response.message, 'OK')
    }
  )

  await t.test(
    'It should register postResponseHandler when validateResponse is true',
    async () => {
      const controllers = {
        getMessages: () => ({
          test: 'ok'
        })
      }

      const { api } = setupRouter({
        secret: envExample.SECRET,
        openAPISpecification,
        controllers,
        validateResponse: true,
        logger
      })

      assert.notStrictEqual(api.handlers.postResponseHandler, undefined)
      assert.strictEqual(typeof api.handlers.postResponseHandler, 'function')
    }
  )

  await t.test(
    'It should register postResponseHandler by default (when validateResponse is not specified)',
    async () => {
      const controllers = {
        getMessages: () => ({
          test: 'ok'
        })
      }

      const { api } = setupRouter({
        secret: envExample.SECRET,
        openAPISpecification,
        controllers,
        logger
      })

      assert.notStrictEqual(api.handlers.postResponseHandler, undefined)
      assert.strictEqual(typeof api.handlers.postResponseHandler, 'function')
    }
  )
})
