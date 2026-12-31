import express from 'express'
import { addUserRating, getUserCourseProgress, getUserData, purchaseCourse, updateUserCourseProgress, userEnrolledCourses } from '../controllers/userController.js';
import { requireUser } from '../middlewares/authMiddleware.js';
import { sensitiveLimiter } from '../middlewares/rateLimit.js';


const userRouter = express.Router()

// Every user route needs a signed-in user
userRouter.use(requireUser)

// Get user Data
userRouter.get('/data', getUserData)
userRouter.post('/purchase', sensitiveLimiter, purchaseCourse)
userRouter.get('/enrolled-courses', userEnrolledCourses)
userRouter.post('/update-course-progress', updateUserCourseProgress)
userRouter.post('/get-course-progress', getUserCourseProgress)
userRouter.post('/add-rating', addUserRating)

export default userRouter;