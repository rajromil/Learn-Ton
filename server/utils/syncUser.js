import User from '../models/User.js'
import { getClerkUser } from './clerkUser.js'

const DEFAULT_IMAGE = 'https://www.gravatar.com/avatar/?d=mp'

const buildUser = ({ email, firstName, lastName, imageUrl }) => ({
    email: email || 'unknown',
    name: [firstName, lastName].filter(Boolean).join(' ') || email?.split('@')[0] || 'Learn-Ton User',
    imageUrl: imageUrl || DEFAULT_IMAGE
})

// User fields from a Clerk webhook payload (snake_case)
export const userFromWebhook = (data) => {
    const emails = data.email_addresses || []
    const primary = emails.find(e => e.id && e.id === data.primary_email_address_id) || emails[0]

    return buildUser({
        email: primary?.email_address,
        firstName: data.first_name,
        lastName: data.last_name,
        imageUrl: data.image_url
    })
}

// Create the user if missing. Safe to call twice for the same user.
export const upsertUser = async (id, fields) => {
    try {
        return await User.findByIdAndUpdate(id, { $set: fields }, {
            upsert: true, returnDocument: 'after', runValidators: true, setDefaultsOnInsert: true
        })
    } catch (error) {
        // Two requests created the same user at the same moment
        if (error.code === 11000) return User.findById(id)
        throw error
    }
}

// Get the signed-in user. If the Clerk webhook has not arrived yet, or was missed,
// the profile is read from Clerk, so a new account works right away.
export const findOrSyncUser = async (userId) => {

    const user = await User.findById(userId)
    if (user) return user

    const clerkUser = await getClerkUser(userId)

    return upsertUser(userId, buildUser({
        email: clerkUser.primaryEmailAddress?.emailAddress || clerkUser.emailAddresses?.[0]?.emailAddress,
        firstName: clerkUser.firstName,
        lastName: clerkUser.lastName,
        imageUrl: clerkUser.imageUrl
    }))
}
