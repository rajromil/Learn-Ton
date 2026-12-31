import { clerkClient } from '@clerk/express'
import ApiError from './ApiError.js'

// Read a user from Clerk. A session token can outlive its account by about a minute.
export const getClerkUser = async (userId) => {
    try {
        return await clerkClient.users.getUser(userId)
    } catch (error) {
        if (error.status === 404) throw new ApiError(401, 'This account no longer exists')
        throw error
    }
}
