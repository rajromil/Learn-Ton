import mongoose from 'mongoose'
import assert from 'node:assert/strict'
import { after, test } from 'node:test'

process.env.SENSITIVE_RATE_LIMIT = '3'
const { api, clerkUser, stop } = await import('./helpers.js')
const { buildMongoUri, getMongoOptions } = await import('../configs/mongodb.js')

after(stop)

test('the database name is added to every kind of connection string', () => {
    assert.equal(buildMongoUri('mongodb+srv://u:p@host'), 'mongodb+srv://u:p@host/lms')
    assert.equal(buildMongoUri('mongodb+srv://u:p@host/'), 'mongodb+srv://u:p@host/lms')
    assert.equal(buildMongoUri('mongodb+srv://u:p@host/?retryWrites=true'), 'mongodb+srv://u:p@host/lms?retryWrites=true')
    assert.equal(buildMongoUri('mongodb://a:1,b:2/school?x=1'), 'mongodb://a:1,b:2/school?x=1')
    assert.throws(() => buildMongoUri(undefined), /MONGODB_URI/)
})

test('MONGODB_DB overrides the database name', async () => {
    assert.deepEqual(getMongoOptions(undefined), {})
    assert.deepEqual(getMongoOptions(' '), {})

    const connection = await mongoose.createConnection(process.env.MONGODB_URI, getMongoOptions('other_name')).asPromise()
    assert.equal(connection.name, 'other_name')
    await connection.close()
})

test('too many sensitive requests are blocked', async () => {
    clerkUser('spammer')
    const statuses = []
    for (let i = 0; i < 4; i++) statuses.push((await api('POST', '/api/user/purchase', { as: 'spammer', body: {} })).status)
    assert.deepEqual(statuses, [400, 400, 400, 429])
})
