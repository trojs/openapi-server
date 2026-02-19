import { hrtime } from 'node:process'
import getStatusByError from './error-status.js'
import { parseParams, parsePost } from './params.js'
import { getRequestBodySchema } from './dates.js'
import { safeLog } from './safe-log.js'

/**
 * @typedef {import('express-serve-static-core').Request} Request
 * @typedef {import('express-serve-static-core').Response} Response
 * @typedef {import('openapi-backend').Context} Context
 * @typedef {import('./api.js').Logger} Logger
 */

const getContentType = (request) => request.headers?.['content-type']

/**
 * Make an express callback for the controller
 * @param {object} params
 * @param {Function} params.controller
 * @param {object} params.specification
 * @param {boolean=} params.errorDetails
 * @param {Logger=} params.logger
 * @param {object=} params.meta
 * @param {boolean=} params.mock
 * @returns {Function}
 */
export const makeExpressCallback
  = ({ controller, specification, errorDetails, logger, meta, mock }) =>
    /**
     * Handle controller
     * @async
     * @param {Context} context
     * @param {Request} request
     * @param {Response} response
     * @returns {Promise<any>}
     */
    async (context, request, response) => {
      const startTime = hrtime()
      try {
        const allParameters = {
          ...(context.request?.params || {}),
          ...(context.request?.query || {})
        }
        const parsedPost = parsePost({
          post: request.body,
          spec: context.operation.parameters,
          bodySchema: getRequestBodySchema(
            context.operation,
            getContentType(request)
          )
        })
        const parameters = parseParams({
          query: allParameters,
          post: parsedPost,
          spec: context.operation.parameters,
          mock
        })
        const url = `${request.protocol}://${request.get('Host')}${request.originalUrl}`

        const ipHeader = request.headers?.['x-forwarded-for']
        const ipString = Array.isArray(ipHeader) ? ipHeader[0] : ipHeader
        const ip = ipString
          ? ipString.split(',')[0].trim()
          : (request.socket?.remoteAddress || request.ip || '-')
        const { method } = request
        const userAgent = request.headers?.['user-agent'] || request.get('user-agent') || '-'

        const feedback = {
          context,
          request,
          response,
          parameters,
          specification,
          post: parsedPost,
          url,
          logger,
          meta
        }

        const responseBody = await controller(feedback)
        const responseTime = hrtime(startTime)[1] / 1000000 // convert to milliseconds

        safeLog(logger, 'debug', {
          url,
          parameters,
          post: parsedPost,
          response: responseBody,
          method,
          ip,
          userAgent,
          responseTime,
          statusCode: response.statusCode || 200,
          message: 'access'
        })

        return responseBody
      } catch (error) {
        const errorCodeStatus = getStatusByError(error)

        safeLog(logger, errorCodeStatus >= 500 ? 'error' : 'warn', error)

        response.status(errorCodeStatus)

        if (errorDetails) {
          return {
            errors: [
              {
                message: error.message,
                value: error.valueOf(),
                type: error.constructor.name
              }
            ],
            status: errorCodeStatus,
            timestamp: new Date(),
            message: error.message
          }
        }

        return {
          errors: error.errors || error.value?.errors,
          status: errorCodeStatus,
          timestamp: new Date(),
          message: error.message
        }
      }
    }
