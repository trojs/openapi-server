/* @ts-self-types="../types/server.d.ts" */
import express from 'express'
import cors from 'cors'
import compression from 'compression'
import helmet from 'helmet'
import * as Sentry from '@sentry/node'
import bodyParser from 'body-parser'
import { hostname } from 'node:os'
import { openAPI } from './openapi.js'
import { Api } from './api.js'

/* eslint-disable sonarjs/cors */

/**
 * Get the origin resource policy
 * @param {string} origin
 * @returns {{ crossOriginResourcePolicy: { policy: string, directives: object } }}
 */
const getOriginResourcePolicy = (origin) => ({
  crossOriginResourcePolicy: {
    policy: origin === '*' ? 'cross-origin' : 'same-origin',
    directives: {
      // ...
      'require-trusted-types-for': ['\'script\'']
    }
  }
})

const denyIpHeaders = {
  deny: ['forwarded', '-ip', 'remote-', 'via', '-user']
}

// Equivalent to the Sentry v10 defaults (`sendDefaultPii: false`), v11 collects more by default
const defaultDataCollection = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: denyIpHeaders, response: denyIpHeaders },
  httpBodies: [],
  urlQueryParams: denyIpHeaders,
  genAI: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  graphQL: { document: false, variables: false }
}

/**
 * The Express request.
 * @typedef {import('express-serve-static-core').Request} Request
 */

/**
 * The Express response.
 * @typedef {import('express-serve-static-core').Response} Response
 */

/**
 * The context of openapi-backend, with the parsed request and the matched operation.
 * @typedef {import('openapi-backend').Context} Context
 */

/**
 * The configuration of a single API.
 * @typedef {import('./api.js').ApiSchema} ApiSchema
 */

/**
 * The logger that is used for access logs and errors.
 * @typedef {import('./api.js').Logger} Logger
 */

/**
 * The Express application.
 * @typedef {import('express').Express} Express
 */

/**
 * The data that every controller receives, `T` is the type of the request body.
 * @template [T=unknown]
 * @typedef {object} Controller
 * @property {Context=} context
 * @property {Request=} request
 * @property {Response=} response
 * @property {object=} parameters
 * @property {object=} specification
 * @property {T=} post
 * @property {string=} url
 * @property {Logger=} logger
 * @property {object=} meta
 */

/**
 * The Sentry options, Sentry is only used if you add them.
 * @typedef {object} SentryConfig
 * @property {string=} dsn
 * @property {number=} tracesSampleRate
 * @property {number=} profilesSampleRate Deprecated: removed in Sentry v11 and ignored. Use `profileSessionSampleRate`.
 * @property {number=} profileSessionSampleRate
 * @property {'manual'|'trace'=} profileLifecycle
 * @property {import('@sentry/node').NodeOptions['dataCollection']=} dataCollection
 * @property {string=} release
 * @property {string=} environment
 * @property {string=} serverName
 */

/**
 * Setup an Express server for one or more APIs, based on their OpenAPI specification.
 * @async
 * @param {object} params
 * @param {ApiSchema[]} params.apis
 * @param {string=} params.origin
 * @param {string=} params.staticFolder
 * @param {SentryConfig=} params.sentry
 * @param {string=} params.poweredBy
 * @param {string=} params.version
 * @param {any[]=} params.middleware
 * @param {string|number=} params.maximumBodySize
 * @returns {Promise<{ app: Express }>}
 * @example
 * const { openAPISpecification } = await openAPI({ file: './openapi.json', base: import.meta.url })
 * const { app } = await setupServer({
 *   apis: [{ version: 'v1', specification: openAPISpecification, controllers }]
 * })
 * app.listen(3000)
 */
export async function setupServer ({
  apis,
  origin = '*',
  staticFolder,
  sentry,
  poweredBy = 'TroJS',
  version = '1.0.0',
  middleware = [],
  maximumBodySize = undefined
}) {
  const corsOptions = {
    origin
  }

  const app = express()

  if (sentry) {
    Sentry.init({
      dsn: sentry.dsn,
      environment: sentry.environment || process.env.NODE_ENV || 'production',
      tracesSampleRate: sentry.tracesSampleRate || 1.0,
      profileSessionSampleRate: sentry.profileSessionSampleRate,
      profileLifecycle: sentry.profileLifecycle,
      dataCollection: sentry.dataCollection || defaultDataCollection,
      release: sentry.release || process.env.SOURCE_VERSION,
      serverName: sentry.serverName || process.env.SERVER_NAME || hostname()
    })
  }

  app.use(cors(corsOptions))
  app.use(compression())
  app.use(helmet(getOriginResourcePolicy(origin)))
  app.use(express.json({ limit: maximumBodySize }))
  middleware.forEach((fn) => app.use(fn))
  app.use(bodyParser.urlencoded({ extended: false, limit: maximumBodySize }))
  app.use((_request, response, next) => {
    response.setHeader('X-Powered-By', poweredBy)
    response.setHeader('X-Version', version)
    next()
  })

  if (staticFolder) {
    app.use(express.static(staticFolder))
  }

  apis.forEach((api) => {
    const apiRoutes = new Api(api)
    const routes = apiRoutes.setup()
    app.use(`/${api.version}`, routes)
  })

  if (sentry) {
    Sentry.setupExpressErrorHandler(app)
  }

  return { app }
}

export { openAPI, Api }
