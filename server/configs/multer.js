import multer from "multer";
import ApiError from "../utils/ApiError.js";

const storage = multer.diskStorage({})

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']

const upload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    fileFilter: (req, file, cb) => {
        if (ALLOWED_TYPES.includes(file.mimetype)) return cb(null, true)
        cb(new ApiError(400, 'Thumbnail must be a JPG, PNG, WebP, GIF or AVIF image'))
    }
})

export default upload
