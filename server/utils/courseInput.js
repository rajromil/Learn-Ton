import ApiError from './ApiError.js'
import { sanitizeDescription } from './sanitize.js'

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

const text = (value, label) => {
    if (typeof value !== 'string' || !value.trim()) throw new ApiError(400, `${label} is required`)
    return value.trim()
}

const number = (value, label, min, max = Number.MAX_SAFE_INTEGER) => {
    const parsed = typeof value === 'string' && value.trim() ? Number(value) : value
    if (typeof parsed !== 'number' || !Number.isFinite(parsed) || parsed < min || parsed > max) {
        throw new ApiError(400, max === Number.MAX_SAFE_INTEGER
            ? `${label} must be ${min} or more`
            : `${label} must be between ${min} and ${max}`)
    }
    return parsed
}

const videoUrl = (value, label) => {
    const url = text(value, label)
    // A bare YouTube video id also works in the player
    if (/^[\w-]{11}$/.test(url)) return url
    const protocol = URL.canParse(url) && new URL(url).protocol
    if (protocol !== 'https:' && protocol !== 'http:') throw new ApiError(400, `${label} must be a valid link`)
    return url
}

const unique = (ids, label) => {
    if (new Set(ids).size !== ids.length) throw new ApiError(400, `${label} ids must be unique`)
}

const parseContent = (chapters) => {
    if (!Array.isArray(chapters)) throw new ApiError(400, 'Course content must be a list of chapters')

    const content = chapters.map((chapter, i) => {
        if (!isPlainObject(chapter)) throw new ApiError(400, `Chapter ${i + 1} is invalid`)
        const lectures = chapter.chapterContent ?? []
        if (!Array.isArray(lectures)) throw new ApiError(400, `Chapter ${i + 1} must have a list of lectures`)

        return {
            chapterId: text(chapter.chapterId, `Chapter ${i + 1} id`),
            chapterOrder: number(chapter.chapterOrder ?? i + 1, `Chapter ${i + 1} order`, 0),
            chapterTitle: text(chapter.chapterTitle, `Chapter ${i + 1} title`),
            chapterContent: lectures.map((lecture, j) => {
                const label = `Lecture ${i + 1}.${j + 1}`
                if (!isPlainObject(lecture)) throw new ApiError(400, `${label} is invalid`)
                return {
                    lectureId: text(lecture.lectureId, `${label} id`),
                    lectureTitle: text(lecture.lectureTitle, `${label} title`),
                    lectureDuration: number(lecture.lectureDuration, `${label} duration`, 0),
                    lectureUrl: videoUrl(lecture.lectureUrl, `${label} URL`),
                    isPreviewFree: lecture.isPreviewFree === true,
                    lectureOrder: number(lecture.lectureOrder ?? j + 1, `${label} order`, 0)
                }
            })
        }
    })

    unique(content.map(c => c.chapterId), 'Chapter')
    unique(content.flatMap(c => c.chapterContent.map(l => l.lectureId)), 'Lecture')

    return content
}

const parsers = {
    courseTitle: (v) => text(v, 'Course title'),
    courseDescription: (v) => sanitizeDescription(text(v, 'Course description')),
    coursePrice: (v) => number(v, 'Course price', 0),
    discount: (v) => number(v, 'Discount', 0, 100),
    courseContent: parseContent,
    isPublished: (v) => {
        if (typeof v !== 'boolean') throw new ApiError(400, 'isPublished must be true or false')
        return v
    }
}

// Read the course fields an educator may set. Everything else in the request
// (educator, ratings, enrolled students...) is ignored on purpose.
// With partial: true only the fields that were sent are checked and returned.
export const parseCourseInput = (raw, { partial = false } = {}) => {

    let input = raw

    if (typeof raw === 'string') {
        try {
            input = JSON.parse(raw)
        } catch {
            throw new ApiError(400, 'Course data is not valid JSON')
        }
    }

    if (!isPlainObject(input)) throw new ApiError(400, 'Course data is required')

    const course = {}
    for (const [field, parse] of Object.entries(parsers)) {
        const optional = partial || field === 'isPublished'
        if (input[field] === undefined && optional) continue
        course[field] = parse(input[field])
    }

    return course
}
