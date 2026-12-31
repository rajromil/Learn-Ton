import mongoose from 'mongoose'
import multer from 'multer'
import ApiError from '../utils/ApiError.js'

// Unknown routes
export const notFound = (req, res) => {
    res.status(404).json({ success: false, message: 'Route not found' })
}

// The status and message the client may see. Anything unexpected stays in the server log.
const describe = (error) => {

    if (error instanceof ApiError) return [error.status, error.message]

    if (error instanceof multer.MulterError) {
        return error.code === 'LIMIT_FILE_SIZE' ? [413, 'Image must be 5 MB or smaller'] : [400, error.message]
    }

    if (error instanceof mongoose.Error.ValidationError) return [400, error.message]
    if (error instanceof mongoose.Error.CastError) return [400, `Invalid ${error.path}`]

    // Errors from express.json()
    if (error.type === 'entity.parse.failed') return [400, 'Request body is not valid JSON']
    if (error.type === 'entity.too.large') return [413, 'Request body is too large']

    return [500, 'Something went wrong. Please try again.']
}

// Central error handler
// eslint-disable-next-line no-unused-vars
export const errorHandler = (error, req, res, next) => {

    const [status, message] = describe(error)

    // Where an ApiError is thrown, its cause is already logged
    if (status >= 500 && !(error instanceof ApiError)) console.error(`${req.method} ${req.path} failed:`, error)

    if (res.headersSent) return next(error)

    res.status(status).json({ success: false, message })
}
