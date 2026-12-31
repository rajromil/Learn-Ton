import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import Course from '../models/Course.js'
import { Purchase } from '../models/Purchase.js'
import User from '../models/User.js'
import { api, clerkUser, createCourse, lastSession, remote, sendStripeEvent, stop } from './helpers.js'

let courseId
let buyer
let count = 0

before(() => clerkUser('teacher', 'educator'))
beforeEach(async () => {
    courseId = await createCourse('teacher')
    buyer = clerkUser(`buyer${++count}`)
})
after(stop)

const buy = (body = { courseId }, options) => api('POST', '/api/user/purchase', { as: buyer, body, ...options })
const enrolledCount = async () => (await User.findById(buyer)).enrolledCourses.length
const statuses = async () => (await Purchase.find({ userId: buyer }).sort('createdAt')).map(p => p.status)
const pay = () => Object.assign(lastSession(), { status: 'complete', payment_status: 'paid' })

test('checkout charges the exact price and gives no access before payment', async () => {
    const { status, data } = await buy()
    assert.equal(status, 200)
    const session = lastSession()
    assert.equal(data.session_url, session.url)
    assert.equal(session.amount_total, 4999)
    assert.equal(session.currency, 'usd')
    assert.equal(session.success_url, 'http://localhost:5173/loading/my-enrollments')
    assert.deepEqual(await statuses(), ['pending'])
    assert.equal(await enrolledCount(), 0)
})

test('the discount is applied and the client cannot choose the price', async () => {
    courseId = await createCourse('teacher', { coursePrice: 19.99, discount: 15 })
    await buy({ courseId, amount: 0.01, coursePrice: 0.01 })
    assert.equal(lastSession().amount_total, 1699)
    assert.equal((await Purchase.findOne({ userId: buyer })).amount, 16.99)
})

test('zero decimal currencies are charged in whole units', async () => {
    process.env.CURRENCY = 'JPY'
    try {
        courseId = await createCourse('teacher', { coursePrice: 1500 })
        await buy()
        assert.equal(lastSession().amount_total, 1500)
    } finally {
        process.env.CURRENCY = 'USD'
    }
})

test('repeated and parallel webhooks enroll the user once', async () => {
    await buy()
    const session = pay()
    const intent = { id: session.payment_intent, object: 'payment_intent', metadata: {} }
    const responses = await Promise.all([
        sendStripeEvent('payment_intent.succeeded', intent),
        sendStripeEvent('payment_intent.succeeded', intent),
        sendStripeEvent('checkout.session.completed', session),
        sendStripeEvent('checkout.session.completed', session)
    ])
    assert.ok(responses.every(r => r.status === 200))
    assert.equal(await enrolledCount(), 1)
    assert.deepEqual((await Course.findById(courseId)).enrolledStudents, [buyer])
    assert.deepEqual(await statuses(), ['completed'])

    assert.equal((await buy()).status, 409, 'an enrolled user cannot pay again')
})

test('forged webhooks are rejected and the server keeps running', async () => {
    await buy()
    const forged = await sendStripeEvent('checkout.session.completed', pay(), { secret: 'whsec_wrong' })
    assert.equal(forged.status, 400)
    assert.equal((await api('POST', '/stripe', { body: {} })).status, 400)
    assert.equal((await api('GET', '/')).status, 200)
    assert.equal(await enrolledCount(), 0)
    assert.deepEqual(await statuses(), ['pending'])
})

test('events that belong to no purchase are acknowledged', async () => {
    assert.equal((await sendStripeEvent('payment_intent.succeeded', { id: 'pi_other', object: 'payment_intent' })).status, 200)
    assert.equal((await sendStripeEvent('checkout.session.completed', { object: 'checkout.session', payment_status: 'paid', metadata: { purchaseId: 'x' } })).status, 200)
    assert.equal((await sendStripeEvent('customer.created', { id: 'cus_1' })).status, 200)
})

test('a failed payment gives no access and can be retried', async () => {
    await buy()
    const session = lastSession()
    const intent = { id: session.payment_intent, object: 'payment_intent', metadata: session.metadata }

    await sendStripeEvent('payment_intent.payment_failed', intent)
    assert.deepEqual(await statuses(), ['failed'])
    assert.equal(await enrolledCount(), 0)

    assert.equal((await buy()).data.session_url, session.url, 'the same checkout continues')
    assert.deepEqual(await statuses(), ['pending'])

    await sendStripeEvent('checkout.session.completed', pay())
    await sendStripeEvent('payment_intent.payment_failed', intent)
    assert.deepEqual(await statuses(), ['completed'], 'a late failure event does not undo the payment')
})

test('a delayed bank payment gives access only when the money arrives', async () => {
    await buy()
    const session = Object.assign(lastSession(), { status: 'complete', payment_status: 'unpaid' })
    await sendStripeEvent('checkout.session.completed', session)
    assert.equal(await enrolledCount(), 0)
    assert.equal((await buy()).status, 409, 'no second payment while the first is processed')

    session.payment_status = 'paid'
    await sendStripeEvent('checkout.session.async_payment_succeeded', session)
    assert.equal(await enrolledCount(), 1)
})

test('an abandoned checkout is continued, and an expired one is replaced', async () => {
    const first = (await buy()).data.session_url
    assert.equal((await buy()).data.session_url, first)
    assert.equal(await Purchase.countDocuments({ userId: buyer }), 1)

    const session = lastSession()
    session.status = 'expired'
    await sendStripeEvent('checkout.session.expired', session)
    assert.deepEqual(await statuses(), ['expired'])
    assert.notEqual((await buy()).data.session_url, first)
    assert.deepEqual(await statuses(), ['expired', 'pending'])
})

test('a price change closes the old checkout', async () => {
    await buy()
    const old = lastSession()
    await Course.updateOne({ _id: courseId }, { coursePrice: 99 })
    await buy()
    assert.equal(old.status, 'expired')
    assert.equal(lastSession().amount_total, 9900)
})

test('a payment whose webhook is late is recognized on the next visit', async () => {
    await buy()
    pay()
    assert.equal((await buy()).status, 409)
    assert.equal(await enrolledCount(), 1)
})

test('a webhook that cannot be completed asks Stripe to retry', async () => {
    await buy()
    const course = await Course.findById(courseId).lean()
    await Course.collection.deleteOne({ _id: course._id })
    assert.equal((await sendStripeEvent('checkout.session.completed', pay())).status, 500)
    assert.deepEqual(await statuses(), ['pending'])

    await Course.collection.insertOne(course)
    assert.equal((await sendStripeEvent('checkout.session.completed', pay())).status, 200)
    assert.equal(await enrolledCount(), 1)
})

test('free courses enroll without Stripe', async () => {
    courseId = await createCourse('teacher', { discount: 100 })
    const sessions = remote.stripeSessions.size
    const { data } = await buy()
    assert.equal(data.session_url, 'http://localhost:5173/my-enrollments')
    assert.equal(remote.stripeSessions.size, sessions)
    assert.equal(await enrolledCount(), 1)
})

test('a Stripe error is reported without details', async () => {
    remote.stripeFails = true
    try {
        const { status, data } = await buy()
        assert.equal(status, 502)
        assert.doesNotMatch(data.message, /secret/)
        assert.deepEqual(await statuses(), ['failed'])
    } finally {
        remote.stripeFails = false
    }
})

test('invalid purchases are rejected', async () => {
    assert.equal((await buy({})).status, 400)
    assert.equal((await buy({ courseId: { $gt: '' } })).status, 400)
    assert.equal((await buy({ courseId: '000000000000000000000000' })).status, 404)
    await buy(undefined, { headers: { origin: 'https://evil.example' } })
    assert.match(lastSession().success_url, /^http:\/\/localhost:5173\//)
})
