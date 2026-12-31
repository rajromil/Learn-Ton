import 'dotenv/config'
import app from './app.js'
import { checkEnv } from './configs/env.js'
import connectDB from './configs/mongodb.js'
import connectCloudinary from './configs/cloudinary.js'

checkEnv()

// Connect to database
await connectDB()
await connectCloudinary()

// Port
const PORT = process.env.PORT || 5000

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
})

export default app
