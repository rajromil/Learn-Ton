import mongoose from 'mongoose';

const courseProgressSchema = new mongoose.Schema({
    userId: { type: String, required: true },
    courseId: { type: String, required: true },
    completed: { type: Boolean, default: false },
    lectureCompleted: [{ type: String }]
}, { minimize: false });

// One progress record per user and course
courseProgressSchema.index({ userId: 1, courseId: 1 }, { unique: true });

export const CourseProgress = mongoose.model('CourseProgress', courseProgressSchema);

// Creating the unique index fails if duplicates were saved by an earlier version
CourseProgress.on('index', (error) => {
    if (error) console.error('CourseProgress index not created. Remove duplicate records:', error.message)
});
