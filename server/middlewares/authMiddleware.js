import { getAuth } from "@clerk/express"
import { getClerkUser } from "../utils/clerkUser.js"

// Middleware ( Require a signed-in user ). Sets req.userId from the verified session token.
export const requireUser = (req, res, next) => {

    const { userId } = getAuth(req)

    if (!userId) {
        return res.status(401).json({ success: false, message: 'Please sign in to continue' })
    }

    req.userId = userId
    next()

}

// Middleware ( Protect Educator Routes ). Use after requireUser.
export const protectEducator = async (req, res, next) => {

    try {

        const user = await getClerkUser(req.userId)

        if (user.publicMetadata.role !== 'educator') {
            return res.status(403).json({ success: false, message: 'Unauthorized Access' })
        }

        next()

    } catch (error) {
        next(error)
    }

}
