import { getAuth } from "@clerk/express"
import Course from "../models/Course.js"
import ApiError from "../utils/ApiError.js"
import { assertCourseId } from "../utils/enrollment.js"
import { sanitizeDescription } from "../utils/sanitize.js"

// Ratings without the ids of the students who gave them
const publicRatings = (ratings = []) => ratings.map(({ rating }) => ({ rating }))

// Get All Courses
export const getAllCourse = async (req, res, next) => {
    try {

        const courses = await Course.find({ isPublished: true })
            .select(['-courseContent', '-enrolledStudents'])
            .populate({ path: 'educator', select: 'name imageUrl' })
            .lean()

        res.json({
            success: true,
            courses: courses.map(course => ({
                ...course,
                courseDescription: sanitizeDescription(course.courseDescription),
                courseRatings: publicRatings(course.courseRatings)
            }))
        })

    } catch (error) {
        next(error)
    }

}

// Get Course by Id
export const getCourseId = async (req, res, next) => {

    try {

        const { id } = req.params
        assertCourseId(id)

        const course = await Course.findById(id).lean()

        // An unpublished course is visible only to its educator
        if (!course || (!course.isPublished && course.educator !== getAuth(req).userId)) {
            throw new ApiError(404, 'Course not found')
        }

        await Course.populate(course, { path: 'educator', select: 'name imageUrl' })

        const { enrolledStudents = [], ...courseData } = course

        courseData.courseDescription = sanitizeDescription(course.courseDescription)
        courseData.courseRatings = publicRatings(course.courseRatings)
        courseData.enrolledStudentsCount = new Set(enrolledStudents).size

        // Remove lectureUrl if isPreviewFree is false
        courseData.courseContent.forEach(chapter => {
            chapter.chapterContent.forEach(lecture => {
                if (!lecture.isPreviewFree) {
                    lecture.lectureUrl = "";
                }
            });
        });

        res.json({ success: true, courseData })

    } catch (error) {
        next(error)
    }

}
