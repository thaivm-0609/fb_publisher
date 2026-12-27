# Architecture (summary)

This project follows [facebook-publisher-architecture.md](../facebook-publisher-architecture.md) as the source of truth.

## Overview

- **Chrome Extension (WXT + React):** Control panel; no OAuth tokens or external API calls (Milestone 6).
- **Node.js backend (Fastify):** OAuth, Sheets/Meta integration, scheduler, SQLite persistence.
- **packages/shared:** Zod schemas and shared types between apps.

## Milestone 1 scope

Monorepo layout, shared package, Fastify backend with Pino logging, validated configuration, SQLite + Drizzle with migrations for all core tables, and `GET /api/health`.

Runtime data lives under `%LOCALAPPDATA%\FacebookPublisher\` (database, logs), not in the repository.