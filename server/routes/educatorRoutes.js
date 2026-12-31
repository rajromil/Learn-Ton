import express from 'express'
import { addCourse, deleteCourse, educatorDashboardData, getEducatorCourses, getEnrolledStudentsData, updateCourse, updateRoleToEducator } from '../controllers/educatorController.js';
import upload from '../configs/multer.js';
import { protectEducator, requireUser } from '../middlewares/authMiddleware.js';
import { sensitiveLimiter } from '../middlewares/rateLimit.js';


const educatorRouter = express.Router()

// Every educator route needs a signed-in user
educatorRouter.use(requireUser)

// Add Educator Role 
educatorRouter.post('/update-role', sensitiveLimiter, updateRoleToEducator)

// Add Courses. The role is checked before the file is accepted.
educatorRouter.post('/add-course', sensitiveLimiter, protectEducator, upload.single('image'), addCourse)

// Edit and Delete Course
educatorRouter.put('/course/:id', sensitiveLimiter, protectEducator, upload.single('image'), updateCourse)
educatorRouter.delete('/course/:id', sensitiveLimiter, protectEducator, deleteCourse)

// Get Educator Courses 
educatorRouter.get('/courses', protectEducator, getEducatorCourses)

// Get Educator Dashboard Data
educatorRouter.get('/dashboard', protectEducator, educatorDashboardData)

// Get Educator Students Data
educatorRouter.get('/enrolled-students', protectEducator, getEnrolledStudentsData)


export default educatorRouter;
