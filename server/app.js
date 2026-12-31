import express from 'express'
import cors from 'cors'
import { clerkMiddleware } from '@clerk/express'
import { getClientUrls } from './configs/env.js'
import { clerkWebhooks, stripeWebhooks } from './controllers/webhooks.js'
import { errorHandler, notFound } from './middlewares/errorMiddleware.js'
import { apiLimiter } from './middlewares/rateLimit.js'
import courseRouter from './routes/courseRoute.js'
import educatorRouter from './routes/educatorRoutes.js'
import userRouter from './routes/userRoutes.js'

// Initialize Express
const app = express()

app.disable('x-powered-by')

// Behind a proxy the client IP address, used for rate limits, is in a header
if (process.env.VERCEL || process.env.TRUST_PROXY) app.set('trust proxy', 1)

const clientUrls = getClientUrls()

app.use(cors(clientUrls.length ? { origin: clientUrls } : {}))

app.get('/', (req, res) => res.send("API Working"))

// Webhooks need the raw body to verify the signature. They have no user session.
app.post('/clerk', express.raw({ type: 'application/json', limit: '1mb' }), clerkWebhooks)
app.post('/stripe', express.raw({ type: 'application/json', limit: '1mb' }), stripeWebhooks)

// Middlewares
app.use('/api', apiLimiter)
app.use('/api', clerkMiddleware(clientUrls.length ? { authorizedParties: clientUrls } : {}))
app.use('/api', express.json({ limit: '1mb' }))

// Routes
app.use('/api/educator', educatorRouter)
app.use('/api/course', courseRouter)
app.use('/api/user', userRouter)

app.use(notFound)
app.use(errorHandler)

export default app
