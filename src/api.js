import express from 'express'
import swaggerUi from 'swagger-ui-express'
import crypto from 'node:crypto'
import { setupRouter } from './router.js'

/**
 * A handler of openapi-backend.
 * @typedef {import('openapi-backend').Handler} Handler
 */

/**
 * The options of the Ajv validator.
 * @typedef {import('ajv').Options} AjvOpts
 */

/**
 * A function to customize the Ajv validator.
 * @typedef {import('openapi-backend').AjvCustomizer} AjvCustomizer
 */

/**
 * The logger that is used for access logs and errors.
 * @typedef {object} Logger
 * @property {Function} error
 * @property {Function} warn
 * @property {Function} info
 * @property {Function} debug
 */

/**
 * A handler for a security scheme in the OpenAPI specification.
 * @typedef {object} SecurityHandler
 * @property {string} name
 * @property {Handler} handler
 */

/**
 * The configuration of a single API.
 * @typedef {object} ApiSchema
 * @property {string} version
 * @property {object} specification
 * @property {object} controllers
 * @property {string=} apiRoot
 * @property {boolean=} strictSpecification
 * @property {boolean=} errorDetails
 * @property {Logger=} logger
 * @property {object=} meta
 * @property {SecurityHandler[]=} securityHandlers
 * @property {Handler=} unauthorizedHandler
 * @property {boolean=} swagger
 * @property {boolean=} apiDocs
 * @property {boolean=} validateResponse
 * @property {AjvOpts=} ajvOptions
 * @property {AjvCustomizer=} customizeAjv
 * @property {any[]=} middleware
 */

/**
 * Setup the server for a specific API, so every server can run multiple instances of the API,
 * like different versions, for e.g. different clients
 */
export class Api {
  /**
   * Create a new instance of the API
   * @class
   * @param {ApiSchema} params
   */
  constructor ({
    version,
    specification,
    controllers,
    apiRoot,
    strictSpecification,
    errorDetails,
    logger,
    meta,
    securityHandlers,
    unauthorizedHandler,
    swagger,
    apiDocs,
    validateResponse,
    ajvOptions,
    customizeAjv,
    middleware = []
  }) {
    this.version = version
    this.specification = specification
    this.controllers = controllers
    this.apiRoot = apiRoot
    this.strictSpecification = strictSpecification
    this.errorDetails = errorDetails || false
    this.logger = logger || console
    this.meta = meta || {}
    this.securityHandlers = securityHandlers || []
    this.unauthorizedHandler = unauthorizedHandler || undefined
    this.swagger = swagger ?? true
    this.apiDocs = apiDocs ?? true
    this.validateResponse = validateResponse ?? true
    this.ajvOptions = ajvOptions ?? { allErrors: false }
    this.customizeAjv = customizeAjv
    this.middleware = middleware
  }

  /**
   * Create the Express router, with the API, the Swagger UI and the API docs.
   * @returns {import('express').Router}
   */
  setup () {
    const router = express.Router()

    if (this.swagger) {
      router.use(
        '/swagger',
        swaggerUi.serveFiles(this.specification, {}),
        swaggerUi.setup(this.specification)
      )
    }

    if (this.apiDocs) {
    // Generate an ETag for the specification (simple hash or JSON string)
      const apiDocsString = JSON.stringify(this.specification)
      const etag = `"${crypto.createHash('sha256').update(apiDocsString).digest('base64')}"`

      router.get('/api-docs', (request, response) => {
        // Check for If-None-Match header
        const ifNoneMatchHeader = request.headers['if-none-match']
        if (ifNoneMatchHeader) {
          const etags = ifNoneMatchHeader.split(',').map((tag) => tag.trim())
          if (etags.includes('*') || etags.includes(etag)) {
            response.status(304).end()
            return
          }
        }
        response.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate')
        response.setHeader('ETag', etag)
        response.json(this.specification)
      })
    }

    const { api } = setupRouter({
      openAPISpecification: this.specification,
      controllers: this.controllers,
      apiRoot: this.apiRoot,
      strictSpecification: this.strictSpecification,
      errorDetails: this.errorDetails,
      logger: this.logger,
      meta: this.meta,
      securityHandlers: this.securityHandlers,
      unauthorizedHandler: this.unauthorizedHandler,
      validateResponse: this.validateResponse,
      ajvOptions: this.ajvOptions,
      customizeAjv: this.customizeAjv
    })
    api.init()

    this.middleware.forEach((fn) => router.use(fn))

    router.use((request, response) =>
      api.handleRequest(request, request, response))

    return router
  }
}
