import Course from "../models/Course.js"
import { CourseProgress } from "../models/CourseProgress.js"
import { Purchase } from "../models/Purchase.js"
import { getClientUrls } from "../configs/env.js"
import { getStripe } from "../configs/stripe.js"
import ApiError from "../utils/ApiError.js"
import { assertCourseId, assertEnrolled, completePurchase } from "../utils/enrollment.js"
import { discountedPrice, getCurrency, toStripeAmount } from "../utils/money.js"
import { sanitizeDescription } from "../utils/sanitize.js"
import { findOrSyncUser } from "../utils/syncUser.js"


// Get User Data
export const getUserData = async (req, res, next) => {
    try {

        const user = await findOrSyncUser(req.userId)

        res.json({ success: true, user })

    } catch (error) {
        next(error)
    }
}

// The frontend address that Stripe sends the user back to
const getReturnUrl = (req) => {

    const allowed = getClientUrls()
    const { origin } = req.headers

    if (allowed.length) return allowed.includes(origin) ? origin : allowed[0]

    if (!/^https?:\/\/[^/]+$/.test(origin ?? '')) throw new ApiError(400, 'Origin header is required')

    return origin
}

// If the user already has a checkout for this course, continue it instead of
// opening a second one that they could also pay. Returns its URL, if any.
const resumeCheckout = async (userId, courseId, amount) => {

    const purchases = await Purchase.find({
        userId, courseId, status: { $in: ['pending', 'failed'] }, stripeSessionId: { $exists: true }
    }).sort({ createdAt: -1 }).limit(5)

    let url = null

    for (const purchase of purchases) {

        const session = await getStripe().checkout.sessions.retrieve(purchase.stripeSessionId)

        if (session.status === 'complete') {

            if (session.payment_status !== 'unpaid') {
                // Paid, but the webhook has not arrived yet
                await completePurchase(purchase)
                throw new ApiError(409, 'You already paid for this course')
            }

            if (purchase.status === 'pending') throw new ApiError(409, 'Your payment is still being processed')

        } else if (session.status === 'open') {

            const samePrice = session.amount_total === toStripeAmount(amount) && session.currency === getCurrency()

            if (!url && samePrice) {
                url = session.url
                await Purchase.updateOne({ _id: purchase._id, status: 'failed' }, { $set: { status: 'pending' } })
            } else {
                await getStripe().checkout.sessions.expire(session.id)
                await Purchase.updateOne({ _id: purchase._id, status: { $ne: 'completed' } }, { $set: { status: 'expired' } })
            }

        } else {
            await Purchase.updateOne({ _id: purchase._id, status: { $ne: 'completed' } }, { $set: { status: 'expired' } })
        }
    }

    return url
}

// Purchase Course 
export const purchaseCourse = async (req, res, next) => {

    try {

        const { userId } = req
        const { courseId } = req.body

        assertCourseId(courseId)

        const returnUrl = getReturnUrl(req)

        const courseData = await Course.findOne({ _id: courseId, isPublished: true })
        if (!courseData) throw new ApiError(404, 'Course not found')

        const userData = await findOrSyncUser(userId)

        if (userData.enrolledCourses.some(id => id.equals(courseData._id))) {
            throw new ApiError(409, 'You are already enrolled in this course')
        }

        const currency = getCurrency()
        const amount = discountedPrice(courseData, currency)

        // Nothing to pay, so there is no payment to wait for
        if (amount === 0) {
            const purchase = await Purchase.create({ courseId: courseData._id, userId, amount })
            await completePurchase(purchase)
            return res.json({ success: true, session_url: `${returnUrl}/my-enrollments` })
        }

        const openCheckoutUrl = await resumeCheckout(userId, courseData._id, amount)
        if (openCheckoutUrl) return res.json({ success: true, session_url: openCheckoutUrl })

        const newPurchase = await Purchase.create({ courseId: courseData._id, userId, amount })
        const metadata = { purchaseId: newPurchase._id.toString() }

        // Creating line items to for Stripe
        const line_items = [{
            price_data: {
                currency,
                product_data: {
                    name: courseData.courseTitle
                },
                unit_amount: toStripeAmount(amount, currency)
            },
            quantity: 1
        }]

        let session

        try {
            session = await getStripe().checkout.sessions.create({
                success_url: `${returnUrl}/loading/my-enrollments`,
                cancel_url: `${returnUrl}/`,
                line_items: line_items,
                mode: 'payment',
                metadata,
                payment_intent_data: { metadata }
            })
        } catch (error) {
            console.error(`Checkout for purchase ${newPurchase._id} failed:`, error.message)
            newPurchase.status = 'failed'
            await newPurchase.save()
            throw new ApiError(502, 'Payment could not be started. Please try again.')
        }

        newPurchase.stripeSessionId = session.id
        await newPurchase.save()

        res.json({ success: true, session_url: session.url });


    } catch (error) {
        next(error)
    }
}

// Users Enrolled Courses With Lecture Links
export const userEnrolledCourses = async (req, res, next) => {

    try {

        const { userId } = req

        const { enrolledCourses } = await findOrSyncUser(userId)

        const courses = await Course.find({ _id: { $in: enrolledCourses } }).select('-enrolledStudents').lean()
        const coursesById = new Map(courses.map(course => [String(course._id), course]))

        // In the order of enrollment, without other students' ids
        const ids = [...new Set(enrolledCourses.map(String))]

        res.json({
            success: true,
            enrolledCourses: ids.filter(id => coursesById.has(id)).map(id => {
                const course = coursesById.get(id)
                return {
                    ...course,
                    courseDescription: sanitizeDescription(course.courseDescription),
                    courseRatings: course.courseRatings.map(({ userId: author, rating }) =>
                        author === userId ? { userId, rating } : { rating })
                }
            })
        })

    } catch (error) {
        next(error)
    }

}

const lectureIdsOf = (course) =>
    course.courseContent.flatMap(chapter => chapter.chapterContent.map(lecture => lecture.lectureId))

// Update User Course Progress
export const updateUserCourseProgress = async (req, res, next) => {

    try {

        const { userId } = req
        const { courseId, lectureId } = req.body

        assertCourseId(courseId)
        await assertEnrolled(userId, courseId)

        const course = await Course.findById(courseId).select('courseContent').lean()
        const lectureIds = course ? lectureIdsOf(course) : []

        if (!lectureIds.includes(lectureId)) throw new ApiError(404, 'Lecture not found')

        const before = await saveLecture({ userId, courseId }, lectureId)

        if (before?.lectureCompleted.includes(lectureId)) {
            return res.json({ success: true, message: 'Lecture Already Completed' })
        }

        // Mark the course as completed once every lecture is done
        await CourseProgress.updateOne(
            { userId, courseId, lectureCompleted: { $all: lectureIds } },
            { $set: { completed: true } }
        )

        res.json({ success: true, message: 'Progress Updated' })

    } catch (error) {
        next(error)
    }

}

// Add the lecture in one atomic step, so parallel requests do not lose progress.
// Returns the progress as it was before.
const saveLecture = async (filter, lectureId, retry = true) => {
    try {
        return await CourseProgress.findOneAndUpdate(filter, { $addToSet: { lectureCompleted: lectureId } }, {
            upsert: true, returnDocument: 'before'
        })
    } catch (error) {
        // Another request created the record first
        if (error.code === 11000 && retry) return saveLecture(filter, lectureId, false)
        throw error
    }
}

// get User Course Progress
export const getUserCourseProgress = async (req, res, next) => {

    try {

        const { userId } = req
        const { courseId } = req.body

        assertCourseId(courseId)

        const progressData = await CourseProgress.findOne({ userId, courseId }).lean()

        if (progressData) {
            // Leave out lectures the educator has removed since
            const course = await Course.findById(courseId).select('courseContent').lean()
            const lectureIds = course ? lectureIdsOf(course) : []
            progressData.lectureCompleted = lectureIds.filter(id => progressData.lectureCompleted.includes(id))
            progressData.completed = lectureIds.length > 0 && progressData.lectureCompleted.length === lectureIds.length
        }

        res.json({ success: true, progressData })

    } catch (error) {
        next(error)
    }

}

// Add User Ratings to Course
export const addUserRating = async (req, res, next) => {

    try {

        const { userId } = req;
        const { courseId, rating } = req.body;

        assertCourseId(courseId)

        if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
            throw new ApiError(400, 'Rating must be a whole number from 1 to 5')
        }

        await assertEnrolled(userId, courseId)

        // Update the existing rating
        const updated = await Course.updateOne(
            { _id: courseId, 'courseRatings.userId': userId },
            { $set: { 'courseRatings.$.rating': rating } }
        )

        // Or add a new one
        if (updated.matchedCount === 0) {
            await Course.updateOne(
                { _id: courseId, 'courseRatings.userId': { $ne: userId } },
                { $push: { courseRatings: { userId, rating } } }
            )
        }

        return res.json({ success: true, message: 'Rating added' });
    } catch (error) {
        next(error)
    }
};
