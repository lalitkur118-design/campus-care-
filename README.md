# 🏫 Campus Care Management System

### Smart Campus Complaint & Maintenance Management Portal

<p align="center">
  <strong>Rajkiya Engineering College, Bijnor (REC Bijnor)</strong>
</p>

<p align="center">
  <a href="https://campus-care-production.vercel.app/">
    <img src="https://img.shields.io/badge/Live%20Demo-Visit%20Website-success?style=for-the-badge" alt="Live Demo"/>
  </a>
  <img src="https://img.shields.io/badge/React-Vite-blue?style=for-the-badge&logo=react" alt="React"/>
  <img src="https://img.shields.io/badge/Node.js-Express-green?style=for-the-badge&logo=nodedotjs" alt="Node.js"/>
  <img src="https://img.shields.io/badge/MongoDB-Database-darkgreen?style=for-the-badge&logo=mongodb" alt="MongoDB"/>
</p>

---

## 🌐 Live Application

| Component | Live URL |
|---|---|
| Frontend | https://campus-care-production.vercel.app/ |
| Backend API | https://campus-care-5.onrender.com/ |

**Visit the application:** https://campus-care-production.vercel.app/

*Note: Backend availability depends on the hosting service and its current deployment status.*

---

## 📌 About the Project

Campus Care is a full-stack web-based complaint management system developed for Rajkiya Engineering College, Bijnor.

The platform provides a centralized digital solution for managing campus-related complaints and maintenance requests.

Students and faculty can submit complaints, track their progress, communicate with assigned staff and receive notifications. Administrators can manage complaints, staff, users, departments and campus announcements through a centralized dashboard.

The main objective is to make campus management more transparent, efficient and accessible.

---

## 🎯 Project Objectives

- Digitize the traditional campus complaint process.
- Reduce paperwork and manual complaint handling.
- Improve communication between students and staff.
- Provide transparent complaint tracking.
- Increase accountability in complaint resolution.
- Simplify administrative operations.
- Improve overall campus maintenance management.

---

## 🚀 Key Features

### 👨‍🎓 Student & Faculty Dashboard

- Secure registration and login.
- Institutional email verification through OTP.
- Submit campus-related complaints.
- Track complaint status in real time through the application.
- View complaint history.
- Upload complaint images.
- Communicate with assigned staff.
- Receive email and in-app notifications.
- Submit anonymous complaints.
- Search and filter complaints.

### 🏠 Complaint Categories

The platform supports different campus complaint categories:

- Hostel Complaints
- Mess Complaints
- Electricity Complaints
- Maintenance Complaints
- Library Complaints

### 👨‍🔧 Staff Dashboard

- View assigned complaints.
- Accept or reject assigned complaints.
- Update complaint status.
- Communicate with students.
- Add private notes.
- Upload resolution evidence.
- View assigned work.
- Receive notifications about new assignments.

### 👨‍💼 Admin Dashboard

- Manage students and users.
- Add and remove staff members.
- Assign complaints manually.
- Monitor complaint progress.
- Manage departments and categories.
- Publish campus announcements.
- View complaint analytics.
- Generate reports.
- Export complaint reports as CSV.
- Access audit logs.
- Monitor overdue complaints.

### 🔔 Notification System

- In-app notifications.
- Email notifications.
- Optional SMS notifications through Twilio.
- Background notification delivery.
- Automatic retry for temporary delivery failures.
- Duplicate notification prevention.
- Notification history.
- Unread notification count.

### 📊 Analytics & Reports

- Department-wise complaint statistics.
- Category-wise complaint statistics.
- Complaint resolution time analysis.
- Pending and resolved complaint reports.
- CSV report export.
- Admin dashboard analytics.

---

## 🛠️ Technology Stack

| Component | Technology |
|---|---|
| Frontend | React.js |
| Build Tool | Vite |
| Styling | CSS |
| Backend | Node.js |
| API | Express.js |
| Database | MongoDB |
| Authentication | JWT |
| Password Security | bcrypt |
| Cache & Rate Limiting | Redis |
| Email Service | Gmail SMTP |
| SMS Service | Twilio (Optional) |
| Testing | Vitest, Node.js Test Runner |
| Deployment | Vercel and Render |

---

## 🏗️ System Architecture

```text
                STUDENTS / FACULTY / STAFF
                           |
                           v
                  REACT FRONTEND
                       (Vercel)
                           |
                           v
                   EXPRESS REST API
                       (Render)
                           |
              +------------+------------+
              |            |            |
              v            v            v
           MongoDB       Redis       SMTP
           Database      Cache       Email
              |
              v
        Complaint Management
              |
       +------+------+
       |             |
       v             v
   Admin Panel   Staff Dashboard
```

---

## 📁 Project Structure

```text
campus-care-production/
│
├── backend/
│   ├── config/
│   ├── controllers/
│   ├── middleware/
│   ├── models/
│   ├── routes/
│   ├── services/
│   ├── tests/
│   ├── workers/
│   ├── .env.example
│   ├── package.json
│   └── server.js
│
├── public/
│
├── src/
│   ├── components/
│   ├── pages/
│   ├── services/
│   ├── utils/
│   └── __tests__/
│
├── package.json
├── package-lock.json
├── README.md
└── SECURITY_AUDIT.md
```

*Folder names may vary slightly depending on the project version.*

---

## ⚙️ Installation & Setup

### 1. Prerequisites

Install the following software:

- Node.js (LTS)
- npm
- MongoDB
- Redis
- Git
- Visual Studio Code

### 2. Clone Repository

```bash
git clone YOUR_GITHUB_REPOSITORY_URL
```

Navigate to the project directory:

```bash
cd campus-care-production
```

### 3. Install Frontend Dependencies

```bash
npm install
```

### 4. Install Backend Dependencies

```bash
cd backend
npm install
```

### 5. Configure Environment Variables

Create a `.env` file inside the backend directory.

```env
NODE_ENV=development
PORT=5000

# MongoDB
MONGODB_URI=mongodb://127.0.0.1:27017/campus_care

# Authentication
JWT_SECRET=YOUR_RANDOM_SECRET_AT_LEAST_32_CHARACTERS

# Redis
REDIS_URL=redis://127.0.0.1:6379

# Primary Gmail SMTP Account
SMTP_USER=your-email@gmail.com
SMTP_PASS=your-google-app-password

# Additional Gmail SMTP Accounts (Optional)
SMTP_USER_2=
SMTP_PASS_2=

SMTP_USER_3=
SMTP_PASS_3=

SMTP_USER_4=
SMTP_PASS_4=

# SMTP Account Cooldown
SMTP_ACCOUNT_COOLDOWN_MINUTES=60
```

Configure additional environment variables according to `backend/.env.example`.

**Important Security Notes:**

- Enable Google 2-Step Verification before generating Gmail App Passwords.
- Never upload `.env` files to GitHub.
- Generate a strong random JWT secret.
- Keep database credentials private.
- Configure Redis before running production mode.
- Use separate development and production credentials.

### 6. Start MongoDB and Redis

Start your local MongoDB and Redis services.

MongoDB default connection:

```text
mongodb://127.0.0.1:27017/campus_care
```

Redis default connection:

```text
redis://127.0.0.1:6379
```

### 7. Start Backend

Open a terminal:

```bash
cd backend
npm run dev
```

Backend default address:

```text
http://localhost:5000
```

### 8. Start Frontend

Open another terminal in the project root:

```bash
npm run dev
```

Frontend default address:

```text
http://localhost:5173
```

Open the application in your browser.

---

## 🔐 Security Features

Campus Care includes several security mechanisms:

- JWT-based authentication.
- Password hashing using bcrypt.
- Institutional email restrictions.
- Email OTP verification during registration.
- Six-digit OTP verification.
- OTP expiration and resend cooldown.
- Maximum OTP verification attempts.
- Login rate limiting.
- Temporary IP-based login protection.
- Role-based access control.
- CORS allowlist.
- Helmet security headers.
- NoSQL injection protection.
- Secure file upload validation.
- Audit logging.
- Protected API endpoints.
- Secure password reset functionality.
- Protection against account enumeration.
- Token revocation on logout.

### Registration Validation

- Institutional email domain validation.
- 13-digit roll number validation.
- College code `0735` validation.
- Duplicate account prevention.
- Automatic account activation after successful email verification.

---

## 📧 Email OTP System

Campus Care uses email-based OTP verification for account registration.

### OTP Security

- Six-digit verification code.
- Ten-minute OTP expiration.
- Maximum five verification attempts.
- Sixty-second resend cooldown.
- Hashed OTP storage.
- Previous OTP invalidated after resend.

### Multiple Gmail SMTP Accounts

The backend supports up to four Gmail SMTP accounts.

Example:

```env
SMTP_USER=first@gmail.com
SMTP_PASS=FIRST_APP_PASSWORD

SMTP_USER_2=second@gmail.com
SMTP_PASS_2=SECOND_APP_PASSWORD

SMTP_USER_3=third@gmail.com
SMTP_PASS_3=THIRD_APP_PASSWORD

SMTP_USER_4=fourth@gmail.com
SMTP_PASS_4=FOURTH_APP_PASSWORD
```

The SMTP system supports:

- Account rotation.
- Temporary account cooldown.
- Automatic fallback.
- Retry mechanism for temporary delivery failures.
- Invalid recipient handling.

Actual email delivery depends on Gmail account limits and correct SMTP configuration.

---

## 🧪 Testing

Campus Care includes automated frontend and backend tests.

### Run Frontend Tests

```bash
npm test
```

### Run Backend Tests

```bash
npm run test:backend
```

### Frontend Lint and Build

```bash
npm run check
```

### Backend Checks

```bash
npm run check:backend
```

### Run All Checks

```bash
npm run check:all
```

### Latest Reported Test Results

| Test Category | Result |
|---|---:|
| Frontend tests | 56 passed |
| Backend tests | 130 passed |
| Backend skipped tests | 5 |
| Failed tests | 0 |
| Frontend production build | Passed |
| Frontend ESLint | Passed |
| Backend ESLint | Passed |
| npm audit vulnerabilities | 0 |

**Testing Note:** These are results from the reported local test run. Five Redis integration tests were skipped because Redis was unavailable during that run. Real Gmail SMTP delivery, real SMS delivery and complete production infrastructure should be tested separately.

---

## 🌐 Deployment

### Frontend Deployment – Vercel

1. Push the project to GitHub.
2. Import the repository into Vercel.
3. Configure the frontend API URL.
4. Set the correct production environment variables.
5. Build the application:

```bash
npm run build
```

6. Deploy the application.

Live frontend:

https://campus-care-production.vercel.app/

### Backend Deployment – Render

1. Create a new Web Service.
2. Connect the GitHub repository.
3. Configure the backend root directory.
4. Configure production environment variables.
5. Connect MongoDB and Redis.
6. Configure required email and storage services.
7. Configure CORS to allow the deployed frontend domain.
8. Deploy the backend.

Backend URL:

https://campus-care-5.onrender.com/

---

## 🔮 Future Enhancements

- AI-powered complaint categorization.
- Intelligent staff assignment.
- Progressive Web App (PWA).
- Advanced complaint analytics.
- Real-time notification improvements.
- Multilingual interface.
- Mobile application integration.
- Advanced campus service automation.

---

## 👨‍💻 Project Information

| Field | Details |
|---|---|
| Project Name | Campus Care Management System |
| Institution | Rajkiya Engineering College, Bijnor |
| Project Type | Full-Stack Web Application |
| Architecture | MERN Stack |
| Frontend Hosting | Vercel |
| Backend Hosting | Render |
| Database | MongoDB |
| Domain | Smart Campus Management |

---

## 📄 License

This project is developed as an academic and institutional campus management solution.

Add an appropriate open-source license before making the source code available for public reuse.

---

## ❤️ Acknowledgement

Developed for Rajkiya Engineering College, Bijnor, with the objective of improving campus services through digital technology.

---

<p align="center">
  <strong>Campus Care – Making Campus Management Smarter, Faster and More Transparent.</strong>
</p>

<p align="center">
  🌐 <a href="https://campus-care-production.vercel.app/">Visit Live Website</a>
</p>
