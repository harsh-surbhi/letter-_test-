# Letter Generation Portal

This is the top-level standalone home for the Letter Generation portal, aligned with the same external layout used by the other segregated apps in this workspace.

## Current state

The live implementation still resides in the main portal codebase:
- Frontend module: `DASHBOARD/frontend/src/components/letters/`
- Backend routes: `DASHBOARD/backend/src/routes/letters.ts`
- Backend controller: `DASHBOARD/backend/src/controllers/letters.ts`

The letters module is currently served through demo.surbhi.net and emd.surbhi.net as an integrated component.

## Subdomain

- **letter.surbhi.net** - Dedicated subdomain for the letter generation portal

The deployment flow matches the other standalone portals: create the SSL certificate for `letter.surbhi.net`, copy the nginx vhost into `sites-available`, enable it, and reload nginx.

## Target structure

- `frontend/` - isolated letter portal UI (React + Lexical editor)
- `backend/` - isolated letter generation API
- `docs/` - portal-specific notes and migration docs
- `deploy/` - app-specific deployment scripts and nginx config

## Migration approach

1. Keep the current portal working from the main app.
2. Extract letter generation UI into this folder as a standalone Vite app.
3. Extract API routes and controllers into this folder.
4. Add app-specific build and deployment scripts.
5. Configure letter.surbhi.net to serve the standalone app.

## Features

- Rich text editor with Lexical
- Word-like document rendering with pagination
- Template management
- Letter approval workflow
- Signature placement and management
- PDF export
- QR code letter access

## Notes

This folder is intentionally the visible top-level portal boundary, matching the external app layout pattern used by the insurance, funnel, and emd apps.
