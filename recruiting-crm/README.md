# Recruiting CRM

A small, full-stack recruiting workspace for candidate profiles, a hiring pipeline, follow-up reminders, audit history, and role-based access.

## Stack

- **API:** Python, FastAPI, SQLAlchemy 2, Pydantic
- **Web:** React, TypeScript, Vite
- **Database:** SQLite by default; PostgreSQL through `DATABASE_URL`

## Run locally

Requirements: Python 3.10+ and Node.js 20+.

```powershell
py -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r recruiting-crm\backend\requirements.txt
uvicorn app.main:app --app-dir recruiting-crm\backend --reload
```

In another terminal:

```powershell
cd recruiting-crm\frontend
npm.cmd install
npm.cmd run dev
```

Open the Vite URL (usually `http://localhost:5173`). The first visit lets you create the initial administrator. Candidate data is stored in `recruiting_crm.db` in the API's working directory by default. Set `DATABASE_URL` to use PostgreSQL, for example `postgresql+psycopg://user:password@localhost:5432/recruiting_crm`, and install the PostgreSQL driver with `pip install psycopg[binary]`.

Set `CRM_TOKEN_SECRET` to a long, random value before deploying beyond local development. The API uses signed, 12-hour bearer tokens and salted PBKDF2 password hashes. The bootstrap endpoint is available only until the first user is created.

## Roles

- **Admin:** manage users and all recruiting records.
- **Recruiter:** manage candidates, stages, reminders, and view audit history.
- **Viewer:** search and view candidate profiles and reminders.

All API routes are under `/api`; interactive OpenAPI docs are at `/docs`.

## Tests

```powershell
py -m pip install -r recruiting-crm\backend\requirements.txt
py -m pytest
```
