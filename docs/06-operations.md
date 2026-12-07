# 06 — Setup and Operations

## Local development

```bash
npm ci
```

```bash
npx supabase start
```

Create `.env.local` from `.env.example`, using the values printed by `npx supabase status`
(`API_URL` → `SUPABASE_URL`, `ANON_KEY` → `SUPABASE_PUBLISHABLE_KEY`, `SERVICE_ROLE_KEY` →
`SUPABASE_SERVICE_ROLE_KEY`).

```bash
node --env-file=.env.local scripts/bootstrap-admin.mjs admin@school.ac.th "ชื่อ นามสกุล"
```

```bash
npm run dev
```

## Checks

| Command | What it proves |
|---|---|
| `npm run typecheck`, `npm run lint` | Types; the service-role client is imported only by API routes and `lib/` |
| `npm run build` then `npm run check:bundle` | Nothing sent to browsers contains the service-role key (security test 14) |
| `npm test` | Database RLS tests and API tests against local Supabase and a production build |
| `npm run test:e2e` | Browser flows with Playwright: exam security (Day 3), device check, grading and results (Day 4), every page at 360 / 768 / 1280 px |

`npm test` and `npm run test:e2e` need `npm run build` and a running local Supabase.

## Hosted Supabase project settings (staging and production)

Migrations do not set these; they are dashboard settings and must match `supabase/config.jsonc`.

| Setting | Value | Why |
|---|---|---|
| Auth → Sign-ups | Disabled | Accounts come only from the admin |
| Auth → Hooks → Custom access token | `public.custom_access_token_hook` | Adds the role claim; refuses inactive accounts |
| Auth → Attack protection → Captcha | Turnstile, with the secret key | Login protection, verified by Supabase Auth |
| Auth → Rate limits → sign-ins per IP | Raised well above the number of students | All sign-ins arrive from the app server's addresses |
| Auth → Email confirmations | Off | Student addresses are synthetic and receive no mail |
| Auth → JWT signing keys | Asymmetric (ES256) | Lets the app verify tokens without calling Auth |
| Data API → exposed schemas | `public` only | `app` holds private helpers and tables |
| Data API → "expose new tables automatically" | Off | Grants are explicit in migrations |

Vercel environment variables: the names in `.env.example`. `TURNSTILE_SITE_KEY` is the only value that
reaches the browser.

## Accounts

- First admin: `scripts/bootstrap-admin.mjs` (works only while no admin exists).
- Students: Admin → "นำเข้ารายชื่อนักเรียน" with the Excel template. Temporary passwords are shown and
  downloadable once, and each student must set their own password at first sign-in.
- Forgotten password: an Academic Admin resets it from the user list; the user gets a new temporary
  password. Students have no email address, so there is no self-service reset.
- Ten failed sign-ins in five minutes lock that sign-in name for up to five minutes. An admin password
  reset clears the lock.
