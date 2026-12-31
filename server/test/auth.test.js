import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { after, before, test } from 'node:test'
import { CourseProgress } from '../models/CourseProgress.js'
import User from '../models/User.js'
import { api, clerkUser, remote, sendClerkEvent, stop, tokenFor } from './helpers.js'

before(() => {
    clerkUser('student')
    clerkUser('teacher', 'educator')
})
after(stop)

const PROTECTED = [
    ['GET', '/api/user/data'], ['POST', '/api/user/purchase'], ['GET', '/api/user/enrolled-courses'],
    ['POST', '/api/user/update-course-progress'], ['POST', '/api/user/get-course-progress'], ['POST', '/api/user/add-rating'],
    ['POST', '/api/educator/update-role'], ['POST', '/api/educator/add-course'], ['GET', '/api/educator/courses'],
    ['GET', '/api/educator/dashboard'], ['GET', '/api/educator/enrolled-students'],
    ['PUT', '/api/educator/course/000000000000000000000000'], ['DELETE', '/api/educator/course/000000000000000000000000']
]

test('protected routes reject missing, expired, forged and foreign tokens', async () => {
    const { privateKey: otherKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
    const tokens = {
        missing: undefined,
        garbage: 'not-a-token',
        expired: tokenFor('teacher', { expiresIn: -120 }),
        forged: tokenFor('teacher', { key: otherKey }),
        'other site': tokenFor('teacher', { azp: 'https://evil.example' })
    }
    for (const [method, path] of PROTECTED) {
        for (const [name, token] of Object.entries(tokens)) {
            const { status, data } = await api(method, path, { token })
            assert.equal(status, 401, `${method} ${path} with ${name} token`)
            assert.equal(data.success, false)
        }
    }
})

test('educator routes reject students until they become educators', async () => {
    for (const [method, path] of PROTECTED.filter(([, p]) => p.startsWith('/api/educator') && !p.endsWith('update-role'))) {
        assert.equal((await api(method, path, { as: 'student' })).status, 403, `${method} ${path}`)
    }

    clerkUser('newteacher')
    assert.equal((await api('GET', '/api/educator/update-role', { as: 'newteacher' })).status, 404, 'a GET never changes the role')
    assert.equal((await api('POST', '/api/educator/update-role', { as: 'newteacher' })).status, 200)
    assert.equal((await api('GET', '/api/educator/dashboard', { as: 'newteacher' })).status, 200)
})

test('a user whose webhook was missed is created from Clerk, also with parallel requests', async () => {
    clerkUser('fresh')
    const responses = await Promise.all(Array.from({ length: 5 }, () => api('GET', '/api/user/data', { as: 'fresh' })))
    for (const { status, data } of responses) {
        assert.equal(status, 200)
        assert.equal(data.user.name, 'fresh Test')
        assert.equal(data.user.email, 'fresh@example.com')
    }
    assert.equal(await User.countDocuments({ _id: 'fresh' }), 1)
    assert.equal((await api('GET', '/api/user/data', { as: 'deleted-account' })).status, 401)
})

test('Clerk webhook creates, updates and deletes users', async () => {
    const data = { id: 'u1', first_name: 'Ann', last_name: null, image_url: 'https://img.test/a', email_addresses: [{ id: 'x', email_address: 'ann@example.com' }] }

    assert.equal((await sendClerkEvent('user.created', data)).status, 200)
    assert.equal((await sendClerkEvent('user.created', data)).status, 200, 'a repeated event is fine')
    assert.equal((await User.findById('u1')).name, 'Ann')

    await sendClerkEvent('user.updated', { ...data, first_name: 'Anna', last_name: 'Li' })
    assert.equal((await User.findById('u1')).name, 'Anna Li')

    await CourseProgress.create({ userId: 'u1', courseId: 'c', lectureCompleted: ['l'] })
    await sendClerkEvent('user.deleted', { id: 'u1' })
    assert.equal(await User.findById('u1'), null)
    assert.equal(await CourseProgress.countDocuments({ userId: 'u1' }), 0)

    await sendClerkEvent('user.updated', data)
    assert.equal(await User.findById('u1'), null, 'a late update does not bring the user back')

    const phoneOnly = await sendClerkEvent('user.created', { id: 'u2', first_name: null, last_name: null, image_url: '', email_addresses: [] })
    assert.equal(phoneOnly.status, 200)
    assert.ok(await User.findById('u2'))
})

test('Clerk webhook rejects bad signatures and answers unknown events', async () => {
    const wrong = `whsec_${Buffer.from('another-secret-another!!').toString('base64')}`
    assert.equal((await sendClerkEvent('user.created', { id: 'hacker' }, { secret: wrong })).status, 400)
    assert.equal((await api('POST', '/clerk', { body: { type: 'user.created', data: { id: 'hacker' } } })).status, 400)
    assert.equal(await User.findById('hacker'), null)
    assert.equal((await sendClerkEvent('session.created', {})).status, 200)
})

test('errors are JSON and do not leak internals', async () => {
    const malformed = await api('POST', '/api/user/purchase', { as: 'student', raw: '{bad' })
    assert.deepEqual([malformed.status, malformed.data.message], [400, 'Request body is not valid JSON'])

    assert.equal((await api('GET', '/api/nothing')).status, 404)

    const saved = remote.clerkUsers.get('teacher')
    remote.clerkUsers.set('teacher', null)
    remote.clerkUsers.delete('teacher')
    assert.equal((await api('GET', '/api/educator/dashboard', { as: 'teacher' })).status, 401)
    remote.clerkUsers.set('teacher', saved)
})

test('only the configured frontend may call the API from a browser', async () => {
    const allowed = await api('GET', '/api/course/all')
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:5173')
    const other = await api('GET', '/api/course/all', { headers: { origin: 'https://evil.example' } })
    assert.equal(other.headers.get('access-control-allow-origin'), null)
})
