const REQUIRED = [
    'MONGODB_URI', 'CLERK_PUBLISHABLE_KEY', 'CLERK_SECRET_KEY', 'CLERK_WEBHOOK_SECRET',
    'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET',
    'CLOUDINARY_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_SECRET_KEY'
]

// Say at startup what is not configured, instead of failing later with an unclear error
export const checkEnv = () => {

    const missing = REQUIRED.filter(name => !process.env[name])

    if (missing.length) {
        console.warn(`Missing environment variables: ${missing.join(', ')}. See server/.env.example`)
    }

    if (!process.env.CLIENT_URL) {
        console.warn('CLIENT_URL is not set, so requests from every origin are allowed')
    }
}

// Origins of the frontend, from a comma separated list. Empty means any origin.
export const getClientUrls = () => (process.env.CLIENT_URL || '')
    .split(',')
    .map(url => url.trim().replace(/\/+$/, ''))
    .filter(Boolean)
