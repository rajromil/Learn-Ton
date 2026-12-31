import { unlink } from 'fs/promises'
import { v2 as cloudinary } from 'cloudinary'
import Course from '../models/Course.js';
import { Purchase } from '../models/Purchase.js';
import { clerkClient } from '@clerk/express'
import ApiError from '../utils/ApiError.js';
import { parseCourseInput } from '../utils/courseInput.js';
import { assertCourseId } from '../utils/enrollment.js';
import { findOrSyncUser } from '../utils/syncUser.js';

// Stripe checkout sessions stay payable for 24 hours
const CHECKOUT_LIFETIME = 24 * 60 * 60 * 1000

// update role to educator
export const updateRoleToEducator = async (req, res, next) => {

    try {

        await clerkClient.users.updateUserMetadata(req.userId, {
            publicMetadata: {
                role: 'educator',
            },
        })

        res.json({ success: true, message: 'You can publish a course now' })

    } catch (error) {
        next(error)
    }

}

const uploadThumbnail = async (file) => {
    try {
        const { secure_url } = await cloudinary.uploader.upload(file.path)
        return secure_url
    } catch (error) {
        console.error('Cloudinary upload failed:', error.message ?? error)
        // Cloudinary answers 400 when the file is not a real image
        if (error.http_code === 400) throw new ApiError(400, 'Thumbnail is not a valid image')
        throw new ApiError(502, 'Thumbnail could not be uploaded. Please try again.')
    }
}

// Multer leaves the uploaded file in the temp folder
const removeTempFile = async (file) => {
    if (file) await unlink(file.path).catch(() => { })
}

// Add New Course
export const addCourse = async (req, res, next) => {

    try {

        if (!req.file) {
            throw new ApiError(400, 'Thumbnail Not Attached')
        }

        const courseInput = parseCourseInput(req.body.courseData)

        // The course page shows the educator's name
        await findOrSyncUser(req.userId)

        // Upload first, so a failed upload never leaves a course without a thumbnail
        const courseThumbnail = await uploadThumbnail(req.file)

        const course = await Course.create({ ...courseInput, courseThumbnail, educator: req.userId })

        res.status(201).json({ success: true, message: 'Course Added', courseId: course._id })

    } catch (error) {
        next(error)
    } finally {
        await removeTempFile(req.file)
    }
}

// The course, if it belongs to the signed-in educator
const findOwnCourse = async (req) => {

    assertCourseId(req.params.id)

    const course = await Course.findOne({ _id: req.params.id, educator: req.userId })
    if (!course) throw new ApiError(404, 'Course not found')

    return course
}

// Edit Course. Only the fields that are sent change. The image is optional.
export const updateCourse = async (req, res, next) => {

    try {

        const course = await findOwnCourse(req)

        const changes = parseCourseInput(req.body.courseData ?? req.body, { partial: true })

        if (req.file) changes.courseThumbnail = await uploadThumbnail(req.file)

        if (Object.keys(changes).length === 0) throw new ApiError(400, 'Nothing to update')

        course.set(changes)
        await course.save()

        res.json({ success: true, message: 'Course Updated', course })

    } catch (error) {
        next(error)
    } finally {
        await removeTempFile(req.file)
    }
}

// Delete Course. A course that students own can only be unpublished.
export const deleteCourse = async (req, res, next) => {

    try {

        const course = await findOwnCourse(req)

        const inUse = course.enrolledStudents.length > 0 || await Purchase.exists({
            courseId: course._id,
            $or: [
                { status: 'completed' },
                { status: { $in: ['pending', 'failed'] }, createdAt: { $gt: new Date(Date.now() - CHECKOUT_LIFETIME) } }
            ]
        })

        if (inUse) {
            throw new ApiError(409, 'This course has students or open checkouts. Unpublish it instead.')
        }

        await course.deleteOne()

        res.json({ success: true, message: 'Course Deleted' })

    } catch (error) {
        next(error)
    }
}

// Get Educator Courses
export const getEducatorCourses = async (req, res, next) => {
    try {

        const courses = await Course.find({ educator: req.userId }).lean()

        // What students actually paid, not the current price
        const earnings = await Purchase.aggregate([
            { $match: { courseId: { $in: courses.map(course => course._id) }, status: 'completed' } },
            { $group: { _id: '$courseId', total: { $sum: '$amount' } } }
        ])
        const earningsById = new Map(earnings.map(({ _id, total }) => [String(_id), total]))

        res.json({
            success: true,
            courses: courses.map(course => ({
                ...course,
                enrolledStudents: [...new Set(course.enrolledStudents)],
                earnings: earningsById.get(String(course._id)) ?? 0
            }))
        })

    } catch (error) {
        next(error)
    }
}

// Completed purchases of the educator's courses, oldest first
const findSales = async (educator) => {

    const courses = await Course.find({ educator }).select('courseTitle').lean()

    const purchases = await Purchase.find({
        courseId: { $in: courses.map(course => course._id) },
        status: 'completed'
    }).sort({ createdAt: 1 }).populate('userId', 'name imageUrl').populate('courseId', 'courseTitle').lean()

    // One row per student and course. A student who deleted their account has no row.
    const seen = new Set()
    const enrollments = purchases.filter(({ userId, courseId }) => {
        const key = `${userId?._id}:${courseId._id}`
        if (!userId || seen.has(key)) return false
        seen.add(key)
        return true
    })

    return { totalCourses: courses.length, purchases, enrollments }
}

// Get Educator Dashboard Data ( Total Earning, Enrolled Students, No. of Courses)
export const educatorDashboardData = async (req, res, next) => {
    try {

        const { totalCourses, purchases, enrollments } = await findSales(req.userId)

        const totalEarnings = purchases.reduce((sum, purchase) => sum + purchase.amount, 0);

        // Latest enrollments first
        const enrolledStudentsData = enrollments.reverse().map(({ userId, courseId }) => ({
            courseTitle: courseId.courseTitle,
            student: userId
        }))

        res.json({
            success: true,
            dashboardData: {
                totalEarnings: Number(totalEarnings.toFixed(2)),
                enrolledStudentsData,
                totalCourses
            }
        });
    } catch (error) {
        next(error)
    }
};

// Get Enrolled Students Data with Purchase Data
export const getEnrolledStudentsData = async (req, res, next) => {
    try {

        const { enrollments } = await findSales(req.userId)

        res.json({
            success: true,
            enrolledStudents: enrollments.map(({ userId, courseId, createdAt }) => ({
                student: userId,
                courseTitle: courseId.courseTitle,
                purchaseDate: createdAt
            }))
        });

    } catch (error) {
        next(error)
    }
};
