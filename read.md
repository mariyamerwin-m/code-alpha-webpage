# Ledger Board

A collaborative project management tool (Trello/Asana-style) with auth, project boards, task cards, comments, and notifications — built as a self-contained React artifact.

## Features

- **Auth** — sign up / log in with a username, password, and display name
- **Projects** — create projects, invite teammates by username
- **Boards** — each project has To Do / In Progress / Done columns
- **Task cards** — title, description, assignee, due date
- **Comments** — threaded comments on each task
- **Notifications** — bell icon alerts you when you're assigned a task, added to a project, or someone comments on your work
- **Live-ish updates** — the board polls for changes every ~3.5s, so teammates' edits show up without a manual refresh

## How it's built

This isn't a traditional client/server app — everything runs in one React component (`project-board.jsx`):

| Layer | What's actually used |
|---|---|
| Frontend | React (function components, hooks) |
| "Backend" | None — no server process |
| Database | The artifact's built-in persistent key-value storage (`window.storage`), holding one shared JSON object with all users, projects, tasks, and notifications |
| Real-time | Polling (not true WebSockets — see limitations) |
| Auth | Custom, checked against the same shared storage blob |

## Data model

Everything lives under a single storage key, `app-data` (shared = visible to everyone using this artifact):

```json
{
  "users": { "alice": { "username": "alice", "password": "...", "displayName": "Alice" } },
  "projects": { "proj_xxx": { "name": "...", "members": ["alice"], "columns": [...] } },
  "tasks": { "task_xxx": { "title": "...", "projectId": "...", "columnId": "todo", "assignee": "alice", "comments": [...] } },
  "notifications": { "alice": [{ "message": "...", "read": false }] }
}
```

## Important limitations (please read before relying on this)

- **Not secure.** Passwords are stored in plain text in shared storage. Don't reuse a real password.
- **Data is shared.** Everyone who opens this artifact reads and writes the *same* workspace. There's no per-deployment isolation.
- **No true WebSockets.** This sandbox can't run a persistent socket server, so "real-time" updates are simulated with a 3.5-second poll instead of push-based events.
- **Last-write-wins.** Two people editing the same task at the exact same moment can overwrite each other; there's no conflict resolution.
- **No file uploads, no email, no password reset** — out of scope for this version.

## If you want a real production version

This artifact is a working prototype, not a deployable service. A production version would need:

- A real backend (Node/Express, or similar) with a proper database (Postgres/MongoDB)
- Hashed + salted passwords, sessions or JWTs
- An actual WebSocket server (e.g. Socket.io) for push-based real-time updates
- Environment-based multi-tenancy so different teams don't share one global dataset

Happy to build that out as a full repo (backend, frontend, schema, and deploy instructions) if you want to take this from prototype to something you'd actually host.
