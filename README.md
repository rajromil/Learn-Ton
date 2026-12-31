# Learn-Ton - Complete Learning Management System

[![Author](https://img.shields.io/badge/Author-Romil%20Raj-green.svg)](https://github.com/rajromil)

**Learn-Ton** is a modern, full-stack Learning Management System designed to provide seamless online learning experiences. Built with cutting-edge technologies and designed for scalability.

## 🚀 Features

### For Students
- Browse and enroll in courses
- Progress tracking and completion certificates
- Course ratings and reviews
- Secure payment processing
- Mobile-responsive design

### For Educators
- Create and manage courses
- Upload video content with Cloudinary
- Track student enrollment and progress
- Earnings management

### Technical Features
- User authentication with Clerk
- Secure payment processing with Stripe
- Cloud-based video storage
- RESTful API architecture

## 🛠️ Tech Stack

### Frontend
- **React 18** - Modern UI library
- **Vite** - Fast build tool
- **Tailwind CSS** - Utility-first CSS framework
- **React Router** - Client-side routing
- **Axios** - HTTP client

### Backend
- **Node.js** - Runtime environment
- **Express.js** - Web framework
- **MongoDB** - NoSQL database
- **Mongoose** - MongoDB object modeling

### Services & APIs
- **Clerk** - Authentication and user management
- **Stripe** - Payment processing
- **Cloudinary** - Media management and delivery

## 📁 Project Structure

```
learn-ton/
├── client/                 # Frontend React application
│   ├── src/
│   │   ├── components/     # Reusable UI components
│   │   ├── pages/          # Application pages
│   │   ├── context/        # React context providers
│   │   └── assets/         # Static assets
│   └── public/            # Public static files
└── server/                # Backend Node.js application
    ├── controllers/       # Route handlers
    ├── models/           # Database models
    ├── routes/           # API routes
    ├── middlewares/      # Custom middleware
    └── configs/          # Configuration files
```


### Installation

1. **Clone the repository**
   ```bash
   git clone https://github.com/rajromil/Learn-Ton.git
   ```

2. **Install dependencies**
   ```bash
   # Install server dependencies
   cd server
   npm install

   # Install client dependencies
   cd ../client
   npm install
   ```

3. **Configure the environment**
   ```bash
   # Server: fill in your MongoDB, Clerk, Stripe and Cloudinary keys
   cp server/.env.example server/.env

   # Client: use your own Clerk key and the local backend
   cp client/.env.example client/.env.local
   ```

   Without `client/.env.local`, the client uses `client/.env`, which points to the deployed backend.

   Webhooks, set in the Clerk and Stripe dashboards:

   | Service | URL | Events |
   |---|---|---|
   | Clerk | `<backend>/clerk` | `user.created`, `user.updated`, `user.deleted` |
   | Stripe | `<backend>/stripe` | `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `payment_intent.succeeded`, `payment_intent.payment_failed` |

   To receive Stripe webhooks on your computer, run `stripe listen --forward-to localhost:5000/stripe`
   and put the secret it prints in `STRIPE_WEBHOOK_SECRET`.

4. **Run the application** (Node.js 20.19 or newer)
   ```bash
   # Start the server (from server directory)
   npm run server

   # Start the client (from client directory)
   npm run dev
   ```

5. **Access the application**
   - Frontend: http://localhost:5173
   - Backend API: http://localhost:5000

### Testing

The server tests need a running MongoDB. They create their own temporary databases and never use `MONGODB_URI`.

```bash
cd server
npm test

# With another MongoDB server
TEST_MONGODB_URI=mongodb://127.0.0.1:27018 npm test
```

The remote APIs of Clerk, Stripe and Cloudinary are replaced by local stand-ins in these tests. Token and
webhook signature checks are real.

## 📚 API Documentation

Signed-in routes need the header `Authorization: Bearer <Clerk session token>`. Every answer has `success`,
and errors have a `message` and a matching status code (400, 401, 403, 404, 409, 413, 429, 500 or 502).

| Method | Route | Access | Purpose |
|---|---|---|---|
| GET | `/api/course/all` | Public | Published courses |
| GET | `/api/course/:id` | Public | Course details, with links of free lectures only |
| GET | `/api/user/data` | Signed in | Own profile |
| POST | `/api/user/purchase` | Signed in | Start or continue the checkout of `courseId` |
| GET | `/api/user/enrolled-courses` | Signed in | Own courses with lecture links |
| POST | `/api/user/update-course-progress` | Enrolled | Complete `lectureId` of `courseId` |
| POST | `/api/user/get-course-progress` | Signed in | Own progress in `courseId` |
| POST | `/api/user/add-rating` | Enrolled | Rate `courseId` from 1 to 5 |
| POST | `/api/educator/update-role` | Signed in | Become an educator |
| POST | `/api/educator/add-course` | Educator | Form data: `courseData` (JSON) and `image` |
| PUT | `/api/educator/course/:id` | Owner | Change the fields that are sent, also `isPublished` |
| DELETE | `/api/educator/course/:id` | Owner | Delete a course that nobody bought |
| GET | `/api/educator/courses` | Educator | Own courses with earnings |
| GET | `/api/educator/dashboard` | Educator | Totals and latest enrollments |
| GET | `/api/educator/enrolled-students` | Educator | Students with purchase dates |



## 👨‍💻 Author

**Romil Raj**
- GitHub: [@rajromil](https://github.com/rajromil)
- Project: [Learn-Ton](https://github.com/rajromil/learn-ton)

## 🙏 Acknowledgments

- Built with passion for online education
- Inspired by the need for accessible learning platforms
- Thanks to the open-source community for the amazing tools

---

**© 2025 Romil Raj. All rights reserved.**
