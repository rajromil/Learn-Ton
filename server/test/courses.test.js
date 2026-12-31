import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import os from 'node:os'
import { after, before, test } from 'node:test'
import Course from '../models/Course.js'
import { CourseProgress } from '../models/CourseProgress.js'
import User from '../models/User.js'
import { api, buyCourse, clerkUser, courseForm, courseInput, createCourse, remote, stop } from './helpers.js'

let courseId

before(async () => {
    clerkUser('teacher', 'educator')
    clerkUser('rival', 'educator')
    clerkUser('student')
    clerkUser('visitor')
    courseId = await createCourse('teacher')
    await buyCourse('student', courseId)
})
after(stop)

const add = (courseData, options) => api('POST', '/api/educator/add-course', { as: 'teacher', form: courseForm(courseData, options) })

test('a created course is stored and listed', async () => {
    const course = await Course.findById(courseId)
    assert.equal(course.educator, 'teacher')
    assert.match(course.courseThumbnail, /^https:\/\/res\.cloudinary\.com/)
    assert.equal(course.courseContent[0].chapterContent[1].lectureDuration, 10)

    const { data } = await api('GET', '/api/course/all')
    assert.ok(data.courses.some(c => c._id === courseId && c.educator.name === 'teacher Test'))
})

test('invalid courses are rejected and nothing is saved', async () => {
    const before = await Course.countDocuments()
    const lecture = courseInput().courseContent[0].chapterContent[0]
    const withLecture = (changes) => courseInput({ courseContent: [{ chapterId: 'c', chapterTitle: 't', chapterContent: [{ ...lecture, ...changes }] }] })

    const invalid = {
        'bad JSON': '{oops', 'a list': '[]', 'no title': courseInput({ courseTitle: ' ' }),
        'negative price': courseInput({ coursePrice: -1 }), 'text price': courseInput({ coursePrice: 'free' }),
        'discount over 100': courseInput({ discount: 101 }), 'content not a list': courseInput({ courseContent: {} }),
        'script link': withLecture({ lectureUrl: 'javascript:alert(1)' }), 'no duration': withLecture({ lectureDuration: '' }),
        'repeated lecture id': courseInput({ courseContent: [{ chapterId: 'c', chapterTitle: 't', chapterContent: [lecture, lecture] }] })
    }
    for (const [name, data] of Object.entries(invalid)) {
        assert.equal((await add(data)).status, 400, name)
    }
    assert.equal((await add(courseInput(), { type: null })).data.message, 'Thumbnail Not Attached')
    assert.equal((await add(courseInput(), { type: 'text/html' })).status, 400)
    assert.equal((await add(courseInput(), { type: 'image/svg+xml' })).status, 400)
    assert.equal((await add(courseInput(), { size: 5 * 1024 * 1024 + 1 })).status, 413)

    remote.cloudinaryFails = true
    assert.equal((await add(courseInput())).status, 502)
    remote.cloudinaryFails = false

    assert.equal(await Course.countDocuments(), before)
})

test('uploads do not leave files in the temp folder', async () => {
    const files = async () => (await readdir(os.tmpdir())).filter(name => /^[0-9a-f]{32}$/.test(name)).length
    const before = await files()
    await add(courseInput({ courseTitle: 'Temp' }))
    await add('{oops')
    assert.equal(await files(), before)
})

test('educators cannot set ratings, students or another owner', async () => {
    const { data } = await add(courseInput({ educator: 'rival', enrolledStudents: ['x'], courseRatings: [{ userId: 'x', rating: 5 }] }))
    const course = await Course.findById(data.courseId)
    assert.equal(course.educator, 'teacher')
    assert.equal(course.enrolledStudents.length, 0)
    assert.equal(course.courseRatings.length, 0)
})

test('scripts are removed from descriptions, also from courses saved earlier', async () => {
    const attack = '<p>Hi</p><img src=x onerror=alert(1)><script>alert(1)</script><a href="javascript:alert(1)">x</a>'
    const id = await createCourse('teacher', { courseDescription: attack })
    assert.doesNotMatch((await Course.findById(id)).courseDescription, /onerror|script/)

    await Course.updateOne({ _id: id }, { courseDescription: attack })
    const { data } = await api('GET', `/api/course/${id}`)
    assert.match(data.courseData.courseDescription, /<p>Hi<\/p>/)
    assert.doesNotMatch(data.courseData.courseDescription, /onerror|script/)
})

test('public course data hides paid links and personal data', async () => {
    await api('POST', '/api/user/add-rating', { as: 'student', body: { courseId, rating: 4 } })
    const { status, data } = await api('GET', `/api/course/${courseId}`)
    assert.equal(status, 200)
    const [free, paid] = data.courseData.courseContent[0].chapterContent
    assert.ok(free.lectureUrl)
    assert.equal(paid.lectureUrl, '')
    assert.equal(data.courseData.enrolledStudentsCount, 1)
    assert.deepEqual(data.courseData.courseRatings, [{ rating: 4 }])

    const everything = JSON.stringify([data, (await api('GET', '/api/course/all')).data])
    assert.doesNotMatch(everything, /@example\.com|"student"|enrolledCourses/)
})

test('unknown, invalid and unpublished courses', async () => {
    assert.equal((await api('GET', '/api/course/000000000000000000000000')).status, 404)
    assert.equal((await api('GET', '/api/course/abc')).status, 400)

    const id = await createCourse('teacher', { isPublished: false })
    assert.equal((await api('GET', `/api/course/${id}`)).status, 404)
    assert.equal((await api('GET', `/api/course/${id}`, { as: 'teacher' })).status, 200)
    assert.equal((await api('POST', '/api/user/purchase', { as: 'visitor', body: { courseId: id } })).status, 404)
})

test('educators edit and delete only their own courses', async () => {
    const id = await createCourse('teacher')
    const path = `/api/educator/course/${id}`

    assert.equal((await api('PUT', path, { as: 'rival', body: { coursePrice: 1 } })).status, 404)
    assert.equal((await api('DELETE', path, { as: 'rival' })).status, 404)

    assert.equal((await api('PUT', path, { as: 'teacher', body: { coursePrice: 20, educator: 'rival' } })).status, 200)
    assert.equal((await api('PUT', path, { as: 'teacher', form: courseForm({ courseTitle: 'New' }) })).status, 200)
    assert.equal((await api('PUT', path, { as: 'teacher', body: {} })).status, 400)
    assert.equal((await api('PUT', path, { as: 'teacher', body: { discount: 200 } })).status, 400)

    const course = await Course.findById(id)
    assert.deepEqual([course.coursePrice, course.courseTitle, course.educator, course.courseContent.length], [20, 'New', 'teacher', 1])

    assert.equal((await api('DELETE', path, { as: 'teacher' })).status, 200)
    assert.equal(await Course.findById(id), null)
    assert.equal((await api('DELETE', `/api/educator/course/${courseId}`, { as: 'teacher' })).status, 409, 'has a student')
})

test('enrolled students get lecture links without other students data', async () => {
    const { data } = await api('GET', '/api/user/enrolled-courses', { as: 'student' })
    assert.equal(data.enrolledCourses.length, 1)
    assert.ok(data.enrolledCourses[0].courseContent[0].chapterContent[1].lectureUrl)
    assert.equal(data.enrolledCourses[0].enrolledStudents, undefined)
    assert.deepEqual((await api('GET', '/api/user/enrolled-courses', { as: 'visitor' })).data.enrolledCourses, [])
})

test('progress and ratings need enrollment and valid input', async () => {
    const progress = (as, body) => api('POST', '/api/user/update-course-progress', { as, body })
    const rate = (as, body) => api('POST', '/api/user/add-rating', { as, body })

    assert.equal((await progress('visitor', { courseId, lectureId: 'l1' })).status, 403)
    assert.equal((await rate('visitor', { courseId, rating: 5 })).status, 403)
    assert.equal((await progress('student', { courseId, lectureId: 'nope' })).status, 404)
    assert.equal((await progress('student', { courseId: { $ne: null }, lectureId: 'l1' })).status, 400)
    assert.equal((await progress('student', { courseId, lectureId: { $ne: null } })).status, 404)
    for (const rating of [0, 6, 2.5, '5', 'abc', null, { $gt: 0 }]) {
        assert.equal((await rate('student', { courseId, rating })).status, 400, `rating ${JSON.stringify(rating)}`)
    }
})

test('progress is not lost with parallel requests and completes the course', async () => {
    const send = (lectureId) => api('POST', '/api/user/update-course-progress', { as: 'student', body: { courseId, lectureId } })
    const responses = await Promise.all(['l1', 'l2', 'l1', 'l2'].map(send))
    assert.ok(responses.every(r => r.status === 200))

    assert.equal(await CourseProgress.countDocuments({ userId: 'student' }), 1)
    const { data } = await api('POST', '/api/user/get-course-progress', { as: 'student', body: { courseId } })
    assert.deepEqual(data.progressData.lectureCompleted, ['l1', 'l2'])
    assert.equal(data.progressData.completed, true)
    assert.equal((await send('l1')).data.message, 'Lecture Already Completed')
})

test('a new rating replaces the old one', async () => {
    for (const rating of [2, 5]) {
        assert.equal((await api('POST', '/api/user/add-rating', { as: 'student', body: { courseId, rating } })).status, 200)
    }
    const { courseRatings } = await Course.findById(courseId)
    assert.deepEqual(courseRatings.map(r => [r.userId, r.rating]), [['student', 5]])
})

test('educator pages show real earnings and survive deleted students', async () => {
    clerkUser('leaver')
    await buyCourse('leaver', courseId)
    await User.deleteOne({ _id: 'leaver' })
    await Course.updateOne({ _id: courseId }, { coursePrice: 500 })

    const { data: list } = await api('GET', '/api/educator/courses', { as: 'teacher' })
    assert.equal(list.courses.find(c => c._id === courseId).earnings, 99.98)

    const { data: { dashboardData } } = await api('GET', '/api/educator/dashboard', { as: 'teacher' })
    assert.equal(dashboardData.totalEarnings, 99.98)
    assert.equal(dashboardData.enrolledStudentsData.length, 1)

    const { data: students } = await api('GET', '/api/educator/enrolled-students', { as: 'teacher' })
    assert.equal(students.enrolledStudents[0].student.name, 'student Test')
    assert.ok(students.enrolledStudents[0].purchaseDate)

    assert.equal((await api('GET', '/api/educator/courses', { as: 'rival' })).data.courses.length, 0)
})
