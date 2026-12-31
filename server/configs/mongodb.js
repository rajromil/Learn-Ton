import mongoose from "mongoose";

// Add the default database name (lms) unless the connection string already has one
export const buildMongoUri = (uri) => {

    if (!uri) throw new Error('MONGODB_URI is not set')

    const [base, query] = uri.trim().split('?')

    const hasDatabase = /^mongodb(\+srv)?:\/\/[^/]+\/[^/]+/.test(base)

    return (hasDatabase ? base : `${base.replace(/\/+$/, '')}/lms`) + (query ? `?${query}` : '')
}

// MONGODB_DB chooses the database by name, whatever the connection string says
export const getMongoOptions = (name) => name?.trim() ? { dbName: name.trim() } : {}

// Connect to the MongoDB database
const connectDB = async () => {

    mongoose.connection.on('connected', () => console.log('Database Connected'))
    mongoose.connection.on('error', (error) => console.error('Database error:', error.message))

    await mongoose.connect(buildMongoUri(process.env.MONGODB_URI), getMongoOptions(process.env.MONGODB_DB))

}

export default connectDB
