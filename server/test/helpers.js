// Test setup. The real Express app, MongoDB, Clerk token verification, and webhook
// signature checks run here. Only the remote APIs of Clerk, Stripe and Cloudinary are
// replaced by small local servers, because they need private keys and network access.
import crypto from 'node:crypto'
import http from 'node:http'
import mongoose from 'mongoose'
import Stripe from 'stripe'
import { Webhook } from 'svix'

const listen = (handler) => new Promise(resolve => {
    const server = http.createServer((req, res) => {
        const chunks = []
        req.on('data', chunk => chunks.push(chunk)).on('end', () => {
            const send = (status, body) => {
                res.writeHead(status, { 'content-type': 'application/json' })
                res.end(JSON.stringify(body))
            }
            handler(req, Buffer.concat(chunks).toString('latin1'), send)
        })
    }).listen(0, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}` }))
})

// State of the stand-ins, which tests read and change
export const remote = {
    clerkUsers: new Map(),
    stripeSessions: new Map(),
    stripeFails: false,
    cloudinaryFails: false,
    uploads: 0
}

const clerk = await listen((req, body, send) => {
    const [, id, action] = req.url.match(/\/users\/([^/?]+)(\/metadata)?/) ?? []
    const user = remote.clerkUsers.get(id)
    if (!user) return send(404, { errors: [{ code: 'resource_not_found', message: 'not found' }] })
    if (action) Object.assign(user.public_metadata, JSON.parse(body).public_metadata)
    send(200, user)
})

const stripe = await listen((req, body, send) => {
    if (remote.stripeFails) return send(400, { error: { type: 'invalid_request_error', message: 'secret detail' } })

    const url = new URL(req.url, 'http://stripe')
    const [, , , , id, action] = url.pathname.split('/')

    if (req.method === 'POST' && !id) {
        const form = new URLSearchParams(body)
        const session = {
            id: `cs_test_${crypto.randomUUID()}`, object: 'checkout.session', status: 'open', payment_status: 'unpaid',
            amount_total: Number(form.get('line_items[0][price_data][unit_amount]')),
            currency: form.get('line_items[0][price_data][currency]'),
            success_url: form.get('success_url'),
            payment_intent: `pi_${crypto.randomUUID()}`,
            metadata: { purchaseId: form.get('metadata[purchaseId]') }
        }
        session.url = `https://checkout.stripe.test/${session.id}`
        remote.stripeSessions.set(session.id, session)
        return send(200, session)
    }

    if (!id) {
        const intent = url.searchParams.get('payment_intent')
        return send(200, { object: 'list', data: [...remote.stripeSessions.values()].filter(s => s.payment_intent === intent) })
    }

    const session = remote.stripeSessions.get(id)
    if (action === 'expire') session.status = 'expired'
    send(200, session)
})

const cloudinaryApi = await listen((req, body, send) => {
    if (remote.cloudinaryFails) return send(500, { error: { message: 'down' } })
    remote.uploads++
    send(200, { secure_url: `https://res.cloudinary.com/test/image/upload/${remote.uploads}.png` })
})

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
})

const CLIENT = 'http://localhost:5173'
const CLERK_WEBHOOK_SECRET = `whsec_${Buffer.from('test-secret-test-secret!').toString('base64')}`
const STRIPE_WEBHOOK_SECRET = 'whsec_test'

// A new database for each test file. The connection string of the app is never used.
const mongoBase = (process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017').replace(/\/+$/, '')

Object.assign(process.env, {
    MONGODB_URI: `${mongoBase}/learnton_test_${crypto.randomBytes(4).toString('hex')}`,
    MONGODB_DB: '',
    CLIENT_URL: CLIENT,
    CLOUDINARY_URL: `cloudinary://key:secret@test?upload_prefix=${cloudinaryApi.url}`,
    CURRENCY: 'USD',
    CLERK_API_URL: clerk.url,
    CLERK_SECRET_KEY: 'sk_test_local',
    CLERK_PUBLISHABLE_KEY: `pk_test_${Buffer.from('test.clerk.accounts.dev$').toString('base64')}`,
    CLERK_JWT_KEY: publicKey,
    CLERK_TELEMETRY_DISABLED: '1',
    CLERK_WEBHOOK_SECRET,
    STRIPE_SECRET_KEY: 'sk_test_local',
    STRIPE_WEBHOOK_SECRET,
    STRIPE_API_BASE: stripe.url,
    RATE_LIMIT: '100000',
    SENSITIVE_RATE_LIMIT: process.env.SENSITIVE_RATE_LIMIT || '100000'
})

const { default: app } = await import('../app.js')
const { default: connectDB } = await import('../configs/mongodb.js')

await connectDB()
await Promise.all(Object.values(mongoose.models).map(model => model.init()))

const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
export const baseUrl = `http://127.0.0.1:${server.address().port}`

export const stop = async () => {
    await mongoose.connection.dropDatabase()
    await mongoose.disconnect()
    for (const s of [server, clerk.server, stripe.server, cloudinaryApi.server]) {
        s.closeAllConnections()
        s.close()
    }
}

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')

// A Clerk session token, signed with the test key
export const tokenFor = (userId, { expiresIn = 60, key = privateKey, azp = CLIENT } = {}) => {
    const now = Math.floor(Date.now() / 1000)
    const content = `${encode({ alg: 'RS256', kid: 'ins_test', typ: 'JWT' })}.${encode({
        sub: userId, sid: 'sess_test', iss: 'https://test.clerk.accounts.dev', azp,
        iat: now - 600, nbf: now - 600, exp: now + expiresIn
    })}`
    return `${content}.${crypto.sign('sha256', Buffer.from(content), key).toString('base64url')}`
}

export const api = async (method, path, { as, token, body, form, headers = {}, raw } = {}) => {
    const auth = token ?? (as && tokenFor(as))
    const response = await fetch(baseUrl + path, {
        method,
        headers: {
            origin: CLIENT,
            ...(auth && { authorization: `Bearer ${auth}` }),
            ...((body !== undefined || raw !== undefined) && { 'content-type': 'application/json' }),
            ...headers
        },
        body: form ?? raw ?? (body && JSON.stringify(body)),
        signal: AbortSignal.timeout(5000)
    })
    const text = await response.text()
    let data
    try { data = JSON.parse(text) } catch { data = text }
    return { status: response.status, data, headers: response.headers }
}

export const clerkUser = (id, role) => {
    remote.clerkUsers.set(id, {
        object: 'user', id, first_name: id, last_name: 'Test', image_url: `https://img.test/${id}`,
        primary_email_address_id: 'e1', email_addresses: [{ id: 'e1', email_address: `${id}@example.com`, linked_to: [] }],
        phone_numbers: [], web3_wallets: [], external_accounts: [], saml_accounts: [], enterprise_accounts: [],
        public_metadata: role ? { role } : {}
    })
    return id
}

export const sendClerkEvent = (type, data, { secret = CLERK_WEBHOOK_SECRET } = {}) => {
    const raw = JSON.stringify({ type, data })
    const id = `msg_${crypto.randomUUID()}`
    const now = new Date()
    return api('POST', '/clerk', {
        raw,
        headers: {
            'svix-id': id,
            'svix-timestamp': String(Math.floor(now / 1000)),
            'svix-signature': new Webhook(secret).sign(id, now, raw)
        }
    })
}

export const sendStripeEvent = (type, object, { secret = STRIPE_WEBHOOK_SECRET } = {}) => {
    const payload = JSON.stringify({ id: `evt_${crypto.randomUUID()}`, object: 'event', type, data: { object } })
    return api('POST', '/stripe', {
        raw: payload,
        headers: { 'stripe-signature': Stripe.webhooks.generateTestHeaderString({ payload, secret }) }
    })
}

export const courseInput = (overrides = {}) => ({
    courseTitle: 'Node.js',
    courseDescription: '<p>Learn <strong>Node</strong></p>',
    coursePrice: 49.99,
    discount: 0,
    courseContent: [{
        chapterId: 'c1', chapterOrder: 1, chapterTitle: 'Start',
        chapterContent: [
            { lectureId: 'l1', lectureTitle: 'Intro', lectureDuration: 5, lectureUrl: 'https://youtu.be/aaaaaaaaaaa', isPreviewFree: true, lectureOrder: 1 },
            { lectureId: 'l2', lectureTitle: 'Paid', lectureDuration: '10', lectureUrl: 'https://youtu.be/bbbbbbbbbbb', isPreviewFree: false, lectureOrder: 2 }
        ]
    }],
    ...overrides
})

export const courseForm = (courseData, { type = 'image/png', size = 10 } = {}) => {
    const form = new FormData()
    form.append('courseData', typeof courseData === 'string' ? courseData : JSON.stringify(courseData))
    if (type) form.append('image', new Blob([Buffer.alloc(size)], { type }), 'thumb.png')
    return form
}

export const createCourse = async (educator, overrides) => {
    const { status, data } = await api('POST', '/api/educator/add-course', { as: educator, form: courseForm(courseInput(overrides)) })
    if (status !== 201) throw new Error(`Course not created: ${JSON.stringify(data)}`)
    return data.courseId
}

export const lastSession = () => [...remote.stripeSessions.values()].at(-1)

// Buy a course through the API and the signed Stripe webhook
export const buyCourse = async (userId, courseId) => {
    await api('POST', '/api/user/purchase', { as: userId, body: { courseId } })
    const session = Object.assign(lastSession(), { status: 'complete', payment_status: 'paid' })
    await sendStripeEvent('checkout.session.completed', session)
    return session
}
