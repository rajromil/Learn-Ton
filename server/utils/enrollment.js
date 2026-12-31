import mongoose from 'mongoose'
import ApiError from './ApiError.js'
import Course from '../models/Course.js'
import User from '../models/User.js'
import { Purchase } from '../models/Purchase.js'
import { findOrSyncUser } from './syncUser.js'

// Ids come from the request, so only a plain 24 character id is accepted
export const assertCourseId = (id) => {
    if (typeof id !== 'string' || !mongoose.isObjectIdOrHexString(id)) {
        throw new ApiError(400, 'Invalid course id')
    }
}

export const assertEnrolled = async (userId, courseId) => {
    if (!await User.exists({ _id: userId, enrolledCourses: courseId })) {
        throw new ApiError(403, 'You are not enrolled in this course')
    }
}

// Give the user access to the course and mark the purchase as completed.
// Call it only after the payment is confirmed. Every step can be repeated safely,
// so a retried or duplicated webhook never enrolls a user twice.
export const completePurchase = async (purchase) => {

    if (purchase.status === 'completed') return

    const course = await Course.exists({ _id: purchase.courseId })
    if (!course) throw new Error(`Purchase ${purchase._id} is paid but course ${purchase.courseId} does not exist`)

    await findOrSyncUser(purchase.userId)

    const earlier = await Purchase.exists({
        _id: { $ne: purchase._id }, userId: purchase.userId, courseId: purchase.courseId, status: 'completed'
    })
    if (earlier) console.warn(`Purchase ${purchase._id} pays again for a course the user owns. Consider a refund.`)

    await Course.updateOne({ _id: purchase.courseId }, { $addToSet: { enrolledStudents: purchase.userId } })
    await User.updateOne({ _id: purchase.userId }, { $addToSet: { enrolledCourses: purchase.courseId } })

    // Last, so that a failure above leaves the purchase open for the next webhook retry
    await Purchase.updateOne({ _id: purchase._id }, { $set: { status: 'completed' } })
}
