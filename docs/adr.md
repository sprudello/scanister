# Architecture Decision Records

This file records the significant decisions made while building Scanister. Each record
captures the context, the decision, and its consequences. New decisions are appended;
accepted decisions are changed only by adding a new record that supersedes the old one.

Each ADR is stored as its own file under `docs/adr/` named `ADR-NNN-<slug>.md`, and
every ADR has exactly one row in the index below.

---

## Index

| ADR | Title | Topic | Status | Link |
| --- | --- | --- | --- | --- |
| ADR-001 | Java 25 LTS (Eclipse Temurin) and Maven | stack | Accepted | [ADR-001](adr/ADR-001-java-25-lts-temurin-and-maven.md) |
| ADR-002 | Spring Boot 4.2.1 and React + Vite + TypeScript + Tailwind | stack | Accepted | [ADR-002](adr/ADR-002-spring-boot-and-react-stack.md) |
| ADR-003 | SQLite with JDBC and Flyway migrations | backend | Accepted | [ADR-003](adr/ADR-003-sqlite-with-jdbc-and-flyway-migrations.md) |
| ADR-004 | Single container on port 24751 with a memory limit | operations | Accepted | [ADR-004](adr/ADR-004-single-container-on-port-24751-with-memory-limit.md) |
| ADR-005 | Offline-first client catalogue and idempotent outbox | offline | Accepted | [ADR-005](adr/ADR-005-offline-first-client-catalogue-and-idempotent-outbox.md) |
| ADR-006 | Open Food Facts called directly from the phone | food-data | Accepted | [ADR-006](adr/ADR-006-open-food-facts-called-directly-from-the-phone.md) |
| ADR-007 | Barcode scanning with ZXing WebAssembly served locally | scanning | Accepted | [ADR-007](adr/ADR-007-barcode-scanning-with-zxing-wasm-served-locally.md) |
| ADR-008 | Phone-side photo compression and server-side photo validation | photos, security | Accepted | [ADR-008](adr/ADR-008-phone-side-photo-compression-and-server-side-validation.md) |
| ADR-009 | Passkey-only accounts with invite and recovery links | auth, security | Accepted | [ADR-009](adr/ADR-009-passkey-only-accounts-with-invite-and-recovery-links.md) |
| ADR-010 | Edition corrections, merges, undo and delete permissions | catalogue | Accepted | [ADR-010](adr/ADR-010-edition-corrections-merges-undo-and-delete-permissions.md) |
| ADR-011 | Points, rarity and permanent discoverer bonus | points | Accepted | [ADR-011](adr/ADR-011-points-rarity-and-permanent-discoverer-bonus.md) |
| ADR-012 | Achievements defined as data-driven rules | achievements | Accepted | [ADR-012](adr/ADR-012-achievements-defined-as-data-driven-rules.md) |
| ADR-013 | Web Push with VAPID, opt-in categories and no background bundling | push | Accepted | [ADR-013](adr/ADR-013-web-push-with-vapid-opt-in-categories-and-bundling.md) |
| ADR-014 | Account deletion keeps discoveries as former member | accounts | Accepted | [ADR-014](adr/ADR-014-account-deletion-keeps-discoveries-as-former-member.md) |
| ADR-015 | Group time zone for Wrapped year boundaries | wrapped, config | Accepted | [ADR-015](adr/ADR-015-group-time-zone-for-wrapped-year-boundaries.md) |
| ADR-016 | Opt-in Open Food Facts contributions through the server | food-data | Accepted | [ADR-016](adr/ADR-016-opt-in-open-food-facts-contributions-through-the-server.md) |
| ADR-017 | Standard edition type and flavour-scoped duplicate warnings | catalogue, offline, sync | Accepted | [ADR-017](adr/ADR-017-standard-edition-type-and-flavour-scoped-duplicates.md) |
| ADR-018 | Multiple targets per EAN code | catalogue, sync | Accepted | [ADR-018](adr/ADR-018-multiple-targets-per-ean.md) |
| ADR-019 | Server-side photo sanitising instead of metadata rejection | photos, security | Accepted | [ADR-019](adr/ADR-019-server-side-photo-sanitising.md) |
