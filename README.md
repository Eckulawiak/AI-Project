# Quinnipiac Career Services Platform

A full-stack AI-powered career services application built for Quinnipiac University. Features automated resume generation, personalized career roadmaps, skill assessments, and an admin dashboard — all powered by Google Gemini AI.

## Features

- **AI Resume Builder** — Generates tailored resumes from student profiles using Google Gemini, exported as PDF and DOCX
- **Career Roadmap Generator** — Creates personalized career paths with milestone tracking based on major, interests, and goals
- **Skill Assessment Engine** — AI-driven competency evaluations with actionable improvement plans
- **Course Catalog Scraper** — Automated course data ingestion from university catalog using Cheerio
- **Role-Based Access Control** — Student, Faculty, and Admin roles with JWT authentication and middleware guards
- **Admin Dashboard** — Audit logging, user management, and platform analytics
- **Faculty Progress View** — Monitor student milestones and career development progress

## Tech Stack

**Backend**
- Node.js / Express 5 / TypeScript
- Supabase (PostgreSQL)
- JWT Authentication with bcrypt
- Google Gemini AI (`@google/genai`)
- Cheerio (web scraping)
- `docx` + `@react-pdf/renderer` (document generation)
- Nodemailer (email notifications)

**Frontend**
- React 19 / TypeScript
- Vite 7
- Material UI (MUI) 7
- React Router 7
- React Hook Form

## Architecture

```
├── BACKEND/
│   ├── src/
│   │   ├── Server.ts              # Express server with 13 route groups
│   │   ├── Controllers/           # 16 controllers
│   │   ├── Models/                # 30+ Supabase models
│   │   ├── Routers/               # 13 routers
│   │   ├── Middleware/            # Auth, RBAC (RequireAuth, RequireAdmin, RequireStudent)
│   │   └── Services/             # AI integration, scraping, document generation
│   └── package.json
├── FRONTEND/
│   ├── src/
│   │   ├── pages/                # 20+ pages (Resume, Roadmap, Assessment, Admin, etc.)
│   │   └── components/           # Reusable UI components
│   └── package.json
```

## Getting Started

### Prerequisites
- Node.js 18+
- Supabase project (or local instance)

### Installation

```bash
# Backend
cd BACKEND
npm install
cp .env.example .env   # Add your Supabase URL, keys, and Gemini API key
npm run dev

# Frontend
cd FRONTEND
npm install
npm run dev
```

### Environment Variables

```
SUPABASE_URL=your_supabase_url
SUPABASE_KEY=your_supabase_key
GEMINI_API_KEY=your_gemini_api_key
JWT_SECRET=your_jwt_secret
```

## API Routes

| Route | Description |
|-------|-------------|
| `/auth` | Login, register, session management |
| `/courses` | Course catalog CRUD + scraper |
| `/resume` | AI resume generation and export |
| `/roadmap` | Career roadmap generation |
| `/milestones` | Milestone tracking and progress |
| `/assessment` | Skill assessments |
| `/skill-reviews` | AI-powered skill review feedback |
| `/student-projects` | Student project portfolio |
| `/student-research` | Research tracking |
| `/audit-logs` | Admin audit trail |
| `/autofill` | Smart form autofill |
| `/history` | User activity history |

## License

MIT
