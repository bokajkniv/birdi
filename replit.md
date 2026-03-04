# Sverigelistan — Replit.md

## Overview

Sverigelistan is a mobile-first birdwatching field app for Sweden. It allows users to log bird sightings, track personal bird lists (life, year, month, region), view sightings on a map, and review personal statistics. The app targets Swedish birdwatchers and uses Swedish UI language throughout.

The project is a full-stack monorepo that combines a React Native (Expo) mobile/web frontend with a Node.js/Express backend, all running inside a single Replit environment.

Key features:
- Quick field logging in 2–3 taps (species selection, count, GPS auto-tag)
- Personal bird lists with filtering by time period and region
- Interactive map of sightings and birdwatching hotspots
- Statistics dashboard (monthly charts, top species, totals)
- Target species wishlist
- Light/dark mode support

---

## User Preferences

Preferred communication style: Simple, everyday language.

---

## System Architecture

### Frontend (React Native / Expo)

- **Framework**: Expo SDK ~54 with Expo Router v6 for file-based navigation
- **Platform targets**: iOS, Android, and Web (a single codebase serves all three)
- **Navigation**: Bottom tab navigation with 5 tabs — Home (`index`), Field (`field`), Lists (`lists`), Map (`map`), Profile (`profile`) — using `expo-router`'s `(tabs)` group
- **UI**: Custom theme system in `constants/colors.ts` with light/dark variants; Inter font via `@expo-google-fonts/inter`
- **State / Data fetching**: TanStack React Query v5 for server state; API calls go through `lib/query-client.ts` using Expo's `fetch`
- **Maps**: `react-native-maps` on native (iOS/Android); on Web, a custom Metro resolver (`metro.config.js`) swaps in a stub (`lib/react-native-maps-stub.js`) so the bundle doesn't break
- **Location**: `expo-location` for GPS auto-tagging of sightings
- **Local persistence**: `@react-native-async-storage/async-storage` used for caching recent species selections
- **Gestures / Keyboard**: `react-native-gesture-handler` and `react-native-keyboard-controller` for smooth UX
- **Error handling**: Class-based `ErrorBoundary` + `ErrorFallback` components wrapping the entire app
- **Platform-specific components**: `.native.tsx` vs `.web.tsx` suffixes (e.g., `BirdMap.native.tsx` / `BirdMap.web.tsx`) let the same import resolve to different implementations per platform

### Backend (Node.js / Express)

- **Framework**: Express v5 on Node.js, written in TypeScript and run with `tsx` in development
- **Entry**: `server/index.ts` → registers routes, sets up CORS, serves the static web build in production
- **Routes**: `server/routes.ts` handles all REST API endpoints under `/api/`:
  - `GET /api/species` — list all species
  - `GET/POST /api/observations` — list/create sightings
  - `GET/PUT/DELETE /api/observations/:id`
  - `GET /api/targets`, `POST`, `DELETE /api/targets/:id`
  - `GET /api/hotspots`
  - `GET /api/stats/summary`
- **Validation**: Zod schemas validate incoming request bodies (`ObservationSchema`, `TargetSchema`)
- **Database access**: Each route opens and closes a SQLite connection via `server/db.ts`

### Data Storage

**Primary database: SQLite (better-sqlite3)**
- File stored at `data/sverigelistan.db`, created automatically on first run
- WAL mode and foreign keys enabled
- Schema initialised in `server/db.ts` with `initDb()` called at server startup
- Tables:
  - `species` — Swedish/English/scientific names, rarity class, habitats, JSON seasonality
  - `observations` — sighting records with GPS coords, timestamp, count, notes, admin area
  - `targets` — user wishlist of target species
  - `hotspots` — notable birdwatching locations with coordinates and tags
- Seeded with 30+ Swedish bird species on first boot

**Secondary schema file: `shared/schema.ts` (Drizzle + PostgreSQL)**
- Contains a `users` table defined with Drizzle ORM targeting PostgreSQL
- `drizzle.config.ts` points at a `DATABASE_URL` environment variable
- This Postgres schema is present but **not yet wired into the main app flow** — the active backend uses SQLite only. Postgres integration is a future migration path.

**User storage**: `server/storage.ts` provides an in-memory `MemStorage` class (currently unused by routes, a placeholder for future auth).

### Authentication & Authorization

- No authentication system is currently implemented in routes
- All observations default to `user_id = 'local'` (single-user mode)
- `server/storage.ts` scaffolds a user CRUD interface for future expansion

### Build & Deployment

- **Development**: `npm run server:dev` (tsx) + `npm run expo:dev` (Expo Metro bundler) run concurrently; Expo is configured to use `REPLIT_DEV_DOMAIN` for the packager proxy URL
- **Production web build**: `scripts/build.js` starts Metro in static output mode, bundles the web app, and the Express server serves the static files
- **Server build**: esbuild compiles `server/index.ts` to `server_dist/index.js` for production

---

## External Dependencies

| Dependency | Purpose |
|---|---|
| `expo` / `expo-router` | Cross-platform mobile + web app framework and file-based routing |
| `react-native-maps` | Native map display on iOS/Android (MapView, Marker, Circle) |
| `expo-location` | GPS location access for auto-tagging sightings |
| `@tanstack/react-query` | Server state management and data fetching cache |
| `better-sqlite3` | Synchronous SQLite driver for the Node.js backend |
| `drizzle-orm` + `drizzle-kit` | ORM and migration tooling (currently targeting PostgreSQL via `shared/schema.ts`) |
| `drizzle-zod` | Auto-generate Zod schemas from Drizzle table definitions |
| `zod` | Runtime request body validation on the Express server |
| `express` v5 | HTTP server and REST API |
| `pg` | PostgreSQL client (available for future Postgres migration) |
| `expo-image-picker` | Camera/gallery access for attaching photos to sightings |
| `expo-haptics` | Tactile feedback on interactions |
| `expo-blur` / `expo-linear-gradient` / `expo-glass-effect` | Visual UI effects |
| `@expo/vector-icons` (Ionicons, Feather) | Icon set |
| `@expo-google-fonts/inter` | Inter typeface |
| `@react-native-async-storage/async-storage` | Persistent local key-value store (recent species cache) |
| `react-native-keyboard-controller` | Keyboard-aware layouts |
| `react-native-gesture-handler` | Gesture recognition |
| `react-native-reanimated` | Smooth animations |
| `http-proxy-middleware` | Dev proxy between Expo web and the Express API |
| `patch-package` | Applies patches to node_modules after install (via `postinstall`) |

**No external map tile API key is required** — the native map uses Apple/Google tiles built into `react-native-maps`, and the web stub omits mapping entirely. OpenStreetMap was listed in the original spec but is not wired up in the current codebase.