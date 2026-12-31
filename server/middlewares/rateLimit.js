import { rateLimit } from 'express-rate-limit'

const limiter = (limit) => rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many requests. Please try again later.' }
})

// All API routes, per IP address
export const apiLimiter = limiter(Number(process.env.RATE_LIMIT) || 1000)

// Actions that call Stripe, Clerk or Cloudinary
export const sensitiveLimiter = limiter(Number(process.env.SENSITIVE_RATE_LIMIT) || 50)
