# Achievements

Scanister includes 50 achievements that reward collecting, discovering, and maintaining the catalogue. All achievements are data-driven: they are defined as rows in the `achievements` table with a rule type and configuration JSON, making it possible to add new achievements without code changes when existing rule types apply.

Achievements come in three tiers: **Bronze**, **Silver**, and **Gold**. Eleven achievements are secret and remain hidden from all users until earned. Once earned, achievements are permanent and never revoked or downgraded, even after merges, undos, or catalogue corrections (evaluation uses canonical merged data). Where a rule has a minimum active member precondition (`minActiveMembers`), the achievement can only be earned while the group is large enough, but once earned it stays even if the group later shrinks. No achievements reward drinking amount, drinking speed, or per-day quantities; rules focus on finding, discovering, and catalogue care.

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

Achievements are evaluated synchronously after mutations (finds, discoveries, corrections, merges, account changes) and when reading the achievements or profile endpoints. There are no background jobs for achievement evaluation. When a new achievement is earned, a feed event is created once to notify the user.

Secret achievements are omitted from all DTOs until earned. Once a secret achievement is earned, it becomes visible in the user's achievement list and appears in the group's overall achievement statistics.

Account deletion cascades to `user_achievements`, removing all achievement records for the deleted account. Feed events preserve snapshot text showing "Former member" as the actor.

## Adding New Achievements

New achievements can be added through data alone when existing rule types apply:

1. Insert a new row in the `achievements` table with code, name, description, icon, tier, secret flag, rule_type, and rule_config JSON
2. Set active=true and appropriate sort_order
3. The achievement will be evaluated automatically on the next relevant mutation or read

If a new rule type is needed, implement the rule evaluator in code and add it to the rule engine. Then data-only achievements can use the new rule type.
