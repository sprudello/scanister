# Achievements

Scanister includes 50 achievements that reward collecting, discovering, and maintaining the catalogue. All achievements are data-driven: they are defined as rows in the `achievements` table with a rule type and configuration JSON, making it possible to add new achievements without code changes when existing rule types apply.

Achievements come in three tiers: **Bronze**, **Silver**, and **Gold**. Eleven achievements are secret: until earned they are shown only as a locked placeholder — `code`, `name`, `description`, `icon`, `tier`, `ruleType` and `sortOrder` are all hidden (`null`), `locked` is `true` and `progress` is `null`; list order still comes from the server array order (definition `sortOrder` order). Once earned, a secret achievement is fully revealed, including `tier` and `sortOrder`. Once earned, achievements are permanent and never revoked or downgraded, even after merges, undos, or catalogue corrections (evaluation uses canonical merged data). Where a rule has a minimum active member precondition (`minActiveMembers`), the achievement can only be earned while the group is large enough, but once earned it stays even if the group later shrinks. No achievements reward drinking amount, drinking speed, or per-day quantities; rules focus on finding, discovering, and catalogue care.

## Rule Types

Achievements are evaluated by rule types that check current user/group state:

- `OWNED_COUNT` — Number of editions owned
- `FIRST_GROUP_FIND` — First find in the entire group
- `DISCOVERY_COUNT` — Number of editions discovered (first find with photo)
- `CREATED_EDITION_COUNT` — Number of editions created (owned or not)
- `DISTINCT_DISCOVERED_FLAVOURS` — Number of different flavours discovered
- `DISTINCT_OWNED_BRANDS` — Number of different brands owned
- `SINGLE_BRAND_OWNED_COUNT` — Editions owned from one brand
- `SOLO_OWNED_COUNT` — Editions owned that no other member owns
- `DISCOVERED_EDITION_OWNERS` — Number of members who own an edition you discovered
- `DISCOVERY_RANK` — Current position in discovery ranking
- `POINTS_RANK` — Current position in points ranking
- `FLAVOUR_COMPLETE` — Own all known editions of a flavour (minimum 2 editions)
- `FLAVOUR_COMPLETE_COUNT` — Number of flavours completed
- `BRAND_COMPLETE` — Own all known editions of a brand (minimum 5 editions)
- `DIRECT_EAN_OWNED_COUNT` — Editions owned that have their own EAN
- `FLAVOUR_MULTI_EAN_OWNED` — Editions owned for a flavour with 3+ EANs
- `DISTINCT_FIND_COUNTRIES` — Number of countries where finds occurred
- `FINDS_WITH_PLACE_COUNT` — Finds with place text added
- `TIME_WINDOW` — Find within specific time window (hour range)
- `EAN_CONTAINS` — Find an edition whose EAN contains specific digits
- `EAN_CONTAINS_PALINDROME` — Find a can whose EAN contains a palindromic digit substring of at least 5 digits (e.g. 12321)
- `UPLOAD_DELAY_DAYS` — Days between scan time and upload time
- `OFFLINE_DISCOVERY_WAIT_DAYS` — Days offline discovery waited before sync
- `SOLE_OWNER_DAYS` — Days as sole owner of an edition
- `EXACT_TIME` — Find at exact time (HH:MM)
- `DISCOVERED_AGE_DAYS` — Days since edition was discovered when added to collection
- `LONE_COUNTRY_FIND` — Only find from a country in the group
- `EAN_MAPPINGS_ADDED` — Number of EAN mappings created
- `CORRECTIONS_MADE` — Number of corrections made
- `ACTIVE_MERGES_MADE` — Number of active merges performed
- `EXTRA_PHOTO_ON_OTHER_DISCOVERY_COUNT` — Photos added to editions discovered by others

Rule configurations may include a `minActiveMembers` precondition, used by seven achievements (PODIUM, LEADER_OF_THE_PACK, TRENDSETTER, RARE_FIND, RARITY_HUNTER, CROWN_JEWEL and DUST_COLLECTOR) that can only be earned while the group has at least 5 active members. Once earned, they stay even if the group later drops below 5.

## Rule Configuration

Each definition stores its rule parameters as JSON in `rule_config` (seeded from `src/main/resources/achievements.json`). The `description` stored for a definition is the human-readable rule text shown in the API DTOs (the Rule column of the catalogue table below). Rules are evaluated against canonical merged data, so merged editions count as one cluster. Local-time rules (`TIME_WINDOW`, `EXACT_TIME`) interpret find times in the group time zone (`GROUP_TIME_ZONE`, default `Europe/Zurich`).

- `target` — threshold count: `OWNED_COUNT`, `DISCOVERY_COUNT`, `CREATED_EDITION_COUNT`, `DISTINCT_DISCOVERED_FLAVOURS`, `DISTINCT_OWNED_BRANDS`, `SINGLE_BRAND_OWNED_COUNT`, `SOLO_OWNED_COUNT`, `DISCOVERED_EDITION_OWNERS`, `DIRECT_EAN_OWNED_COUNT`, `DISTINCT_FIND_COUNTRIES`, `FINDS_WITH_PLACE_COUNT`, `EAN_MAPPINGS_ADDED`, `CORRECTIONS_MADE`, `ACTIVE_MERGES_MADE`, `EXTRA_PHOTO_ON_OTHER_DISCOVERY_COUNT`.
- `minEditions` — minimum cluster count for a completion rule: `FLAVOUR_COMPLETE` and `BRAND_COMPLETE`; `FLAVOUR_COMPLETE_COUNT` uses both `target` (number of completed flavours) and `minEditions`.
- `minEans` — minimum number of EANs for the flavour: `FLAVOUR_MULTI_EAN_OWNED`.
- `rank` — maximum rank (1 is best): `DISCOVERY_RANK`, `POINTS_RANK`.
- `TIME_WINDOW` — `startTime`/`endTime` as `HH:MM`, inclusive to the minute (the find's local time truncated to minutes must fall between them), plus an optional `month` + `day` pair that must also match (used by `LEAP_DAY` with `month: 2, day: 29` and `NEW_YEAR` with `month: 1, day: 1`).
- `EXACT_TIME` — `time` as `HH:MM`; the find's local time truncated to minutes must equal it.
- `EAN_CONTAINS` — `digits`: a digit substring that must appear in an EAN of the found edition's flavour.
- `EAN_CONTAINS_PALINDROME` — `minLength`: minimum length of a palindromic run of consecutive digits in an EAN.
- `days` — day threshold: `UPLOAD_DELAY_DAYS`, `OFFLINE_DISCOVERY_WAIT_DAYS`, `SOLE_OWNER_DAYS`, `DISCOVERED_AGE_DAYS`.
- `LONE_COUNTRY_FIND` — `minMembers` (minimum active members) and `minCountries` (minimum distinct countries present in the group).
- `minActiveMembers` — generic precondition checked before the rule itself, on the seven achievements listed above (PODIUM, LEADER_OF_THE_PACK, TRENDSETTER, RARE_FIND, RARITY_HUNTER, CROWN_JEWEL, DUST_COLLECTOR).
- `FIRST_GROUP_FIND` takes no configuration (`{}`).

### Rule semantics

- `EXTRA_PHOTO_ON_OTHER_DISCOVERY_COUNT` counts non-deleted extra photos — photos not linked to a find and not title photos — added by a member to an edition the member owns (has a find on the cluster) that was discovered by another member.
- `DISCOVERY_RANK` requires at least one discovery and `POINTS_RANK` requires at least one owned edition.
- `CREATED_EDITION_COUNT` counts non-deleted edition rows created by the user, including merged aliases even when an ancestor or canonical edition is soft-deleted (soft-deleted edition rows are excluded).
- `EAN_CONTAINS` and `EAN_CONTAINS_PALINDROME` check the found edition's cluster EANs plus flavour-targeted EANs, not edition-specific EANs of sibling editions.
- `FIRST_GROUP_FIND` uses the earliest find in the whole group across all finds, including former members and soft-deleted editions.
- `SOLE_OWNER_DAYS` requires being the sole active owner and accounts for other members' finds and their disabled/deleted time.
- `DISCOVERED_EDITION_OWNERS` (`CROWD_PLEASER`) counts active owners.
- `EAN_MAPPINGS_ADDED` counts current `ean` rows by `created_by`; reassigning an EAN credits the reassigner.

## Achievement Catalogue

| Code | Name | Icon idea | Rule | Level | Secret |
| --- | --- | --- | --- | --- | --- |
| FIRST_CAN | First Can | single can with sparkle | Own 1 edition | Bronze | no |
| STARTER_SHELF | Starter Shelf | small shelf of cans | Own 5 editions | Bronze | no |
| GROWING_COLLECTION | Growing Collection | two shelves of cans | Own 25 editions | Silver | no |
| COLLECTORS_WALL | Collector's Wall | wall display of cans | Own 100 editions | Gold | no |
| MUSEUM_WING | Museum Wing | museum case with one can | Own 250 editions | Gold | no |
| FOUNDING_CAN | Founding Can | flag planted in a can | First find in the whole group | Bronze | no |
| FIRST_DISCOVERY | First Discovery | magnifier over a can | Discover 1 edition | Bronze | no |
| TRAILBLAZER | Trailblazer | trail markers | Discover 5 editions | Bronze | no |
| PATHFINDER | Pathfinder | compass | Discover 15 editions | Silver | no |
| PIONEER | Pioneer | rocket and star | Discover 40 editions | Gold | no |
| CATALOGUE_BUILDER | Catalogue Builder | plus card | Create 5 editions (owned or not) | Bronze | no |
| CATALOGUE_ARCHITECT | Catalogue Architect | blueprint | Create 25 editions (owned or not) | Silver | no |
| FLAVOUR_SCOUT | Flavour Scout | three flavour droplets | Discover editions from 3 different flavours | Bronze | no |
| BRAND_EXPLORER | Brand Explorer | map of brand tags | Own editions from 5 different brands | Silver | no |
| BRAND_LOYAL | Brand Loyal | crown over one brand | Own 15 editions from one brand | Silver | no |
| RARE_FIND | Rare Find | diamond can | While the group has at least 5 active members: own an edition nobody else owns | Bronze | no |
| RARITY_HUNTER | Rarity Hunter | cluster of diamonds | While the group has at least 5 active members: own 10 editions nobody else owns | Silver | no |
| CROWN_JEWEL | Crown Jewel | crown on a can | While the group has at least 5 active members: own 25 editions nobody else owns | Gold | no |
| CROWD_PLEASER | Crowd Pleaser | cheering cans | Discover an edition later owned by at least 5 members | Silver | no |
| TRENDSETTER | Trendsetter | crown flag | While the group has at least 5 active members: hold the most discoveries in the group at any time | Silver | no |
| PODIUM | Podium | podium | While the group has at least 5 active members: reach top 3 in the points ranking | Silver | no |
| LEADER_OF_THE_PACK | Leader of the Pack | gold crown | While the group has at least 5 active members: reach first place in the points ranking | Gold | no |
| FLAVOUR_COMPLETE | Flavour Complete | checked flavour | Own all known editions of a flavour (at least 2 editions) | Silver | no |
| FLAVOUR_MASTER | Flavour Master | five stars | Complete 5 flavours | Gold | no |
| BRAND_COMPLETE | Brand Complete | complete brand shelf | Own all known editions of a brand (at least 5 editions) | Gold | no |
| EDITION_EXPERT | Edition Expert | barcode with sparkle | Own 5 editions that have their own EAN | Bronze | no |
| BARCODE_FAMILY | Barcode Family | linked barcodes | Own editions of a flavour that has 3 or more EANs | Silver | no |
| PASSPORT_STAMP | Passport Stamp | passport stamp | Add a country to a find | Bronze | no |
| FIVE_FLAGS | Five Flags | five flags | Finds in 5 countries | Silver | no |
| WORLD_TOUR | World Tour | globe | Finds in 10 countries | Gold | no |
| REGULAR | Regular | shop pin | Add a place text to 10 finds | Bronze | no |
| DAWN_PATROL | Dawn Patrol | sunrise behind a can | Find a can between 05:00 and 07:59 local time | Bronze | no |
| AFTER_HOURS | After Hours | moon behind a can | Find a can between 22:00 and 23:59 local time | Bronze | no |
| MAPPER | Mapper | barcode with plus | Add 5 EAN mappings (new flavour or extra EAN) | Bronze | no |
| EAN_ARCHITECT | EAN Architect | barcode blueprint | Add 20 EAN mappings | Silver | no |
| COPY_EDITOR | Copy Editor | pencil | Make 5 corrections | Bronze | no |
| TIDIER | Tidier | two cans merging into one | Perform 1 active merge | Bronze | no |
| ORGANIZER | Organizer | sorted shelves | Perform 5 active merges | Silver | no |
| SECOND_OPINION | Second Opinion | two cameras | Add your photo to 5 editions discovered by others | Bronze | no |
| THREE_AM | Three in the Morning | clock showing 3:00 | Find a can between 03:00 and 03:59 local time | Bronze | yes |
| LEAP_DAY | Leap Day Legend | calendar page 29 | Find a can on 29 February | Gold | yes |
| NEW_YEAR | New Year, New Can | party-hat can | Find a can on 1 January | Bronze | yes |
| LUCKY_BARCODE | Lucky Barcode | four-leaf clover barcode | Find a can whose EAN contains 777 | Bronze | yes |
| MIRROR_CODE | Mirror Code | mirrored barcode | Find a can whose EAN contains a palindrome of at least 5 consecutive digits | Silver | yes |
| TIME_CAPSULE | Time Capsule | hourglass and phone | Upload a find at least 3 days after its scan time | Silver | yes |
| OFFLINE_HERO | Offline Hero | paper plane with signal | Be the discoverer through an offline find that waited at least 7 days | Silver | yes |
| DUST_COLLECTOR | Dust Collector | dusty can | While the group has at least 5 active members: stay the sole owner of an edition for 30 days | Silver | yes |
| PERFECT_TIMING | Perfect Timing | clock showing 12:34 | Find a can at 12:34 local time | Bronze | yes |
| LATE_BLOOMER | Late Bloomer | late-blooming flower with can | Add to your collection an edition discovered more than a year earlier | Bronze | yes |
| LONE_FLAG | Lone Flag | single flag on a globe | Have the only find from a country in the group (at least 5 active members and 2 countries present) | Gold | yes |

## Achievement Evaluation

Achievements are evaluated synchronously after mutations (finds, brand/flavour/edition creation, rename corrections, EAN add/reassign, merges and undos, edition delete/restore, sync mutations except wishlist add/remove — including the extra-photo sync mutation `ADD_EDITION_PHOTO`, admin user update/delete, and registration/invite acceptance; plain `POST /api/photos` uploads only stage photos before linking and do not trigger evaluation) and lazily for the caller when reading `GET /api/achievements` or `GET /api/achievements/me`. There are no background jobs for achievement evaluation. Evaluation after mutations is deferred and runs once per transaction (`beforeCommit`), with the final state. Evaluation runs in the same transaction inside a JDBC savepoint, so an evaluation failure never rolls back the core mutation. When a new achievement is earned, it is reported through the `AchievementEarnedHook` interface (`src/main/java/ch/sprudello/scanister/achievement/AchievementEarnedHook.java`); the feed event that consumes the hook is implemented in E7-S1 (`FeedAchievementHook`). Hook implementations must do plain database work through `JdbcTemplate`/JDBC joining the caller's current transaction, must not be annotated `@Transactional`, and must not perform external side effects; a hook failure rolls back the evaluation part (earned rows and hook database writes) while the core mutation commits, and the next mutation or read retries.

Secret achievements are shown as a locked placeholder until earned: `code`, `name`, `description`, `icon`, `tier`, `ruleType` and `sortOrder` are all `null`, `locked` is `true` and `progress` is `null`; list order still comes from the server array order (definition `sortOrder` order). Once earned, a secret achievement is fully revealed in the user's achievement list, including `tier` and `sortOrder`. Evaluation failure logs record only the exception class name and static context — never raw exception messages or secret identifiers (rule/progress failures for secret definitions log a generic "a secret achievement", non-secret definitions log their code). When no transaction synchronization is active, post-mutation evaluation runs inside a `TransactionTemplate` so the connection is transaction-bound.

Admin account deletion removes `user_achievements` rows explicitly: `AdminController.deleteUser` soft-deletes the user row, so the `ON DELETE CASCADE` foreign key in `V16__achievements.sql` does not fire, and then calls `AchievementRepository.deleteByUserId(id)` for the deleted user; other users' rows are not deleted by that call. Disabling and re-enabling an account keeps its earned rows, and evaluation only runs for active members: the after-mutation evaluation iterates only active members, and the lazy/read evaluation (`loadDtoList`/`evaluateUserSafely`) and `doEvaluateUser` check the already-loaded `GroupSnapshot` and skip disabled or soft-deleted users, so an in-flight read for a just-deleted user cannot re-insert rows. Earned rows are inserted with `INSERT ... ON CONFLICT(user_id, achievement_code) DO NOTHING`, so only duplicate-key conflicts are ignored. `feed_events` exists (V17); E7-S1 keeps a snapshot of the achievement name/tier at the time it was earned.

## Seeding

`src/main/resources/achievements.json` is the source of truth for seeded definitions. At startup `AchievementSeeder` validates every definition before upserting (non-blank `code`/`name`/`description`/`icon`/`ruleType`, non-null `ruleConfig`, `tier` in `BRONZE`/`SILVER`/`GOLD`, `sortOrder >= 1`, no duplicate codes, and a rule type supported by `RuleEngine`); an invalid definition fails startup with an `IllegalStateException` naming the index and reason, plus the code only for non-secret definitions. The startup upsert updates the seeded fields idempotently (`AchievementRepository.upsertAll` is `@Transactional`, so a failing row rolls back the whole seed), extra DB-only definitions are kept, and earned rows are never touched.

## Adding New Achievements

New achievements can be added through data alone when existing rule types apply:

1. Insert a new row in the `achievements` table with code, name, description, icon, tier, secret flag, rule_type, and rule_config JSON
2. Set active=true and appropriate sort_order
3. The achievement will be evaluated automatically on the next relevant mutation or read

If a new rule type is needed, implement the rule evaluator in code and add it to the rule engine. Then data-only achievements can use the new rule type.
