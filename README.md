# school-online-exam
School Online Examination System - A secure online examination platform supporting 500 concurrent students, teacher management, academic administration, automatic grading and exam security.

## Planning documents

Day 1 (authentication, RBAC, admin user management), Day 2 (question bank, text / Word import,
exam builder, approval workflow with versions) and Day 3 (exam engine, server-side timer, autosave,
lock and teacher unlock codes, suspension and reinstatement, exam control) are implemented and
tested locally. Essay grading, results and reports are not built yet. **No load test has been run**,
so the 500-student target is unverified; nothing has been deployed to hosted Supabase or Vercel.
See the checklist for status.

1. [Architecture plan](docs/01-architecture.md)
2. [Database schema](docs/02-database-schema.md)
3. [API specification](docs/03-api-specification.md)
4. [Security model](docs/04-security-model.md)
5. [Five-day development checklist](docs/05-five-day-checklist.md)
6. [Setup and operations](docs/06-operations.md)
7. [UI/UX design system](docs/07-ui-design-system.md)
