# Part 1 — customer experience

Work in order. Each row tracks SQL, API, UI, tests and remaining work. Use disposable fixtures only.

- [x] 1. Dietary settings and variants — 018 · SQL/API/UI implemented. Fixture: classify every dish via owner menu preparations (extra paise per option), then PATCH admin/court diet veg or mixed. Legacy remains unset until classified. Variant purchase and policy rejection passed; browser regression passed.
- [x] 2. Estimates — 019 · SQL/API/UI. PUT owner/stalls/:id/kitchen minutes, capacity, delay. Work = paid pending/preparing quantity × item/default minutes, divided by capacity plus delay, rounded to five-minute bands. 028 calculates FIFO work ahead plus actual basket quantities, not elapsed time. Backend 14 passed, build passed.
- [x] 3. Tokens — 020 · SQL/API/UI. Order and inbox token, concurrent orders passed. Real token trigger tested at both sides of an IST midnight using a temporary table. Existing tickets retain UUID only.
- [x] 4. Availability — 021 · kitchen PUT supports mode, week (day 0 Sunday, from/to HH:mm), until IST. SQL/API/UI, overnight and temporary closure passed; backend 14 passed. One window per day.
- [x] 5. Add-ons — 022 · SQL/API/UI. Owner item extras in display order, min/max, available and price in paise. PUT cart/items/:id?preparation=…&line=… with selections and note. 14 backend and 5 browser passed; modal and dynamic total verified in Chromium.
- [x] 6. Reviews — 023 · PUT reviews with order_id, optional item_id, stars, comment; PUT owner/stalls/:id/reviews/:id reply. Eligibility and edit tested; latest 100 owner responses available. Browser review flow untested.
- [x] 7. Favourites — Frontend only, local UUID list per globally unique stall. Heart → leave → reopen → Favourites tested. Removed dishes omitted. Browser persistence across stall navigation passed.
- [x] 8. Languages — 024 · SQL/API/UI optional item translations, English fallback. Browser language switching passed, 14 backend + 5 UI. Includes entry and group flows; some secondary strings and uncommon server errors fall back to English.
- [x] 9. Receipts — Frontend only. Open Receipt or unpaid Order summary → PDF, Print or Share. Browser checked PDF header/trailer. Raster pages use installed fonts; device sharing falls back to download. Native print/share untested.
- [x] 10. Live updates — 025 · GET events, pooled 3s revision batches, empty invalidations, EventSource reconnect, 10s fallback and 45s safety refresh. 14 backend (401/reopen) + 5 browser passed. Vibration depends on device; EventSource-disabled polling verified; forced midstream network loss not tested.
- [x] 11. Tracking — Frontend only. Orders → per-currency balances plus independent cards, verified two-stall remaining amount and refresh in 5 passing browser tests.
- [x] 12. Group carts — 026 · GET/POST group, host lock, revocation, membership and checkout. Concurrent locks, guest checkout denial, isolation tested. 027 binds checkout to reviewed group_id; wrong/expired group rejected. Admission closes on lock.

## Setup and manual acceptance

Use the isolated demo. See [README](README.md) for the **separate** persistent upgrade and restricted grants. Do not run migrate to try the demo. From the repository root on Windows with Node 22.12+ and PostgreSQL 17:

~~~powershell
npm.cmd --prefix backend ci
npm.cmd --prefix frontend ci
powershell.exe -NoProfile -ExecutionPolicy Bypass -File database/local.ps1 start
npm.cmd --prefix frontend run demo
~~~

Open the printed 127.0.0.1 URL. Use /admin and /owner in separate tabs with the disposable operator file described in README. Use fictional contacts only. Do not share the operator file or the invite fragment with unintended recipients.

1. **Diet.** Owner → Menu → edit each dish. Enable Regular, Jain and Swaminarayan on one dish with different extras. Classify every other dish in each stall. Set one dish Non-Veg alone. Admin → Food Court Settings → mixed. Verify category + diet filters. Selecting vegetarian should fail until that conflict is resolved by the owner. Then verify the four vegetarian filters and distinct lines for different preparations.
2. **Estimate.** Menu → Kitchen settings → set capacity 2, default 10, delay 5. Set an item duration of 20. Compare one and four units in the cart; confirm payment and observe the workload change. Mark ready to remove it from active work.
3. **Token.** Place two orders at one stall and another at a second stall. Compare prefixes and sequences on Orders, Kitchen, Ready, History, receipt and Alerts. Expand the UUID reference; it remains authoritative.
4. **Availability.** Try Busy with extra minutes, pause for 15 minutes, custom reopening, Closed and an overnight schedule. A paused menu is browsable. Attempt mixed-stall checkout while paused: no partial purchase. Resume and verify an existing paid ticket can still advance.
5. **Extras.** Add a required group with min/max 1 and optional toppings with max 2. Disable one option. Try two preparations, quantities and different notes. Edit a cart line, check total and compare the kitchen and receipt snapshots after changing the menu.
6. **Reviews.** Pay, prepare and mark ready. Rate the stall and a dish, then replace a rating. Verify the count stays fixed. Reply from Menu → Recent reviews. Confirm a separate browser cannot access the purchase.
7. **Favourites.** Heart a dish, navigate away, reopen its stall and select Favourites. Hide the item as owner, reopen the menu, then clear favourites.
8. **Language.** Choose हिन्दी or ગુજરાતી and reload. Check labels at mobile width and optional owner translations. Brand names, user notes and historical dish snapshots keep their original spelling.
9. **Receipts.** Open a paid receipt and an unpaid summary separately. Download PDF and compare token, UUID, IST time, logo, extras and totals. Try Print and Share on a supported device; otherwise Share downloads the file.
10. **Live status.** Keep Orders open while a second tab confirms payment, prepares and marks ready. Verify the alert appears once. Disable EventSource before loading to exercise ten-second fallback. Vibration is opt-in on supported devices.
11. **Tracking.** Buy across two stalls using cash and simulated online payment. Compare paid, remaining and ready counts before and after refreshing and confirming cash. No pending payment should have a retry action.
12. **Group.** Open Cart → Create group cart. Copy the private link immediately and open it in a separate browser profile. Join, add items and refresh the group on the host. Test removal/revocation in one session. In a fresh group, lock and review, choose each stall's service and method, then check out once. Participants cannot confirm or see the host's orders. Cancel a locked group to make changes before purchase.

## API contract changes

Paths below use the existing /api prefix. Authentication stays the same. All money fields are integer minor units; preparation inputs in the owner form are converted from rupees. Do not use customer-facing tokens for authentication.

| Endpoint | Details |
| --- | --- |
| GET/PATCH admin/court | diet = veg or mixed. Conflict returns 409. |
| GET owner/menu; POST/PATCH owner/stalls/:stall/items[/:item] | preparations maps explicit labels to extras in paise. extras is an ordered array of {name,min,max,options:[{name,price,available}]}. minutes is nullable. translations maps hi/gu to {name,description}. |
| PUT owner/stalls/:stall/kitchen | minutes, capacity, delay, mode (Open, Busy, Closed), until (local IST YYYY-MM-DDTHH:mm or null), week (array of {day,from,to}). Empty week means unrestricted. |
| GET stalls; GET menu?stall_id=UUID | Directory includes hours, next opening, pricing and work. Menu includes explicit preparations, options, times, translations, rating and stallRating. |
| GET cart; PUT/DELETE cart/items/:item?preparation=Jain&line=UUID | Omit line for a new configuration. Supply line for edits/deletion. PUT takes absolute quantity, currency, price_minor, selections [{group,name,price}] and optional note (160 characters). Configurations are revalidated at checkout. |
| POST cart/checkout; GET orders and checkouts/:id; GET owner/orders; GET notifications | Per-stall display token, signed-in scope unchanged. Receipts carry immutable dish selections and instructions. Group checkout additionally requires the currently locked group_id. |
| PUT reviews; PUT owner/stalls/:stall/reviews/:review | Guest {order_id,item_id?,stars,comment?}, 1–5, 400 characters. Omit item_id for stall. Owner {reply} only. |
| GET events | Same-origin visit cookie, no owner feed. EventSource receives empty invalidations or expired; disable buffering. No provider delivery implied. |
| GET/POST group | Read membership; POST action create, join (invitation), revoke, remove (target member UUID), leave, lock or cancel. Links expire within an hour; maximum 20 members. Lock revokes admission. One visit per participant. No split billing. |

## Database and limitations

The migration numbers above cover 018–026. 027 binds confirmations to group identity, scopes diet reads and calculates minimum configurable prices. 028 validates hours and computes FIFO estimates. 029 serves one scoped catalog and indexes active work. Apply every migration in sequence with the restricted grant scripts in README. No credentials or new environment variables are needed for these features.

- Estimates are workload bands, not promises. They do not subtract elapsed cooking time. Busy delay persists until the owner clears it. Hours support one interval per weekday in the editor.
- PDF pages are rasterized locally, not searchable text. Rendering uses browser fonts. Native sharing, printing and vibration require device support. No live payments or messages were sent.
- Group changes use Refresh group. Copy the one-time-displayed link before leaving the cart; after removal, admission is revoked. Expired membership is cleaned up on access. No guest identity or payment details are shared. Only share a cart with people you trust.
- Test evidence covers disposable PostgreSQL and headless Chromium, not production traffic, every mobile browser or native share targets. Remaining verification: native print/share/vibration, human translation review and load testing. No production migration or deployment was performed.

## Verification log

| Command (repository root) | Result |
| --- | --- |
| powershell.exe -NoProfile -ExecutionPolicy Bypass -File database/local.ps1 verify | Passed: disposable migration, rollback and ordering checks |
| npm.cmd --prefix backend test | 14 passed, 0 failed |
| npm.cmd --prefix frontend run build | Passed; bundler emitted nonfatal module directive warnings |
| npm.cmd --prefix frontend test | 6 passed, 0 failed, including 2 browser profiles and EventSource-disabled polling |
| git diff --check | Passed |

For the UI suite, install Chromium via `cd frontend; npx.cmd playwright install chromium; cd ..` or point CHROMIUM_PATH at an installed compatible executable. The test run used the installed headless Chromium shell.

Security checks include guest visit revocation and cross-order denial, owner isolation, restricted administration, invitation redemption and key change, failed-payment retry and checkout replay, pickup deduplication, unauthenticated event rejection, verified review ownership, denial of another stall's reply, group lock races, expired group rejection and denial of participant checkout. The independent review identified stale group confirmations, scoped diet reads, surcharge display, kitchen dates and queue estimates; fixes are in 027–028 and the corresponding UI/API code.

## Change inventory relative to 5995b07

### Created

- [PART_1_CUSTOMER_EXPERIENCE.md](./PART_1_CUSTOMER_EXPERIENCE.md)
- [backend/src/events.js](./backend/src/events.js)
- [backend/tests/experience.test.js](./backend/tests/experience.test.js)
- [database/migrations/018_preparations.sql](./database/migrations/018_preparations.sql)
- [database/migrations/019_wait.sql](./database/migrations/019_wait.sql)
- [database/migrations/020_tokens.sql](./database/migrations/020_tokens.sql)
- [database/migrations/021_hours.sql](./database/migrations/021_hours.sql)
- [database/migrations/022_extras.sql](./database/migrations/022_extras.sql)
- [database/migrations/023_reviews.sql](./database/migrations/023_reviews.sql)
- [database/migrations/024_translations.sql](./database/migrations/024_translations.sql)
- [database/migrations/025_updates.sql](./database/migrations/025_updates.sql)
- [database/migrations/026_groups.sql](./database/migrations/026_groups.sql)
- [database/migrations/027_review_guards.sql](./database/migrations/027_review_guards.sql)
- [database/migrations/028_fifo_wait.sql](./database/migrations/028_fifo_wait.sql)
- [database/migrations/029_catalog.sql](./database/migrations/029_catalog.sql)
- [frontend/src/customer/Wait.jsx](./frontend/src/customer/Wait.jsx)
- [frontend/src/customer/messages.js](./frontend/src/customer/messages.js)
- [frontend/src/customer/ordering/Bill.jsx](./frontend/src/customer/ordering/Bill.jsx)
- [frontend/src/customer/ordering/Customize.jsx](./frontend/src/customer/ordering/Customize.jsx)
- [frontend/src/customer/ordering/Group.jsx](./frontend/src/customer/ordering/Group.jsx)
- [frontend/src/customer/ordering/pdf.js](./frontend/src/customer/ordering/pdf.js)
- [frontend/src/owner/menu/Extras.jsx](./frontend/src/owner/menu/Extras.jsx)

### Modified

- [PROJECT_CONTEXT.md](./PROJECT_CONTEXT.md)
- [README.md](./README.md)
- [backend/package.json](./backend/package.json)
- [backend/src/admin/http.js](./backend/src/admin/http.js)
- [backend/src/cart/http.js](./backend/src/cart/http.js)
- [backend/src/cart/service.js](./backend/src/cart/service.js)
- [backend/src/menu/http.js](./backend/src/menu/http.js)
- [backend/src/menu/service.js](./backend/src/menu/service.js)
- [backend/src/notifications/http.js](./backend/src/notifications/http.js)
- [backend/src/notifications/message.js](./backend/src/notifications/message.js)
- [backend/src/notifications/worker.js](./backend/src/notifications/worker.js)
- [backend/src/orders/service.js](./backend/src/orders/service.js)
- [backend/tests/fixture.js](./backend/tests/fixture.js)
- [database/guest-grants.sql](./database/guest-grants.sql)
- [database/local.ps1](./database/local.ps1)
- [database/menu-grants.sql](./database/menu-grants.sql)
- [database/order-grants.sql](./database/order-grants.sql)
- [database/worker-grants.sql](./database/worker-grants.sql)
- [frontend/scripts/test.js](./frontend/scripts/test.js)
- [frontend/src/admin/Admin.jsx](./frontend/src/admin/Admin.jsx)
- [frontend/src/customer/Customer.jsx](./frontend/src/customer/Customer.jsx)
- [frontend/src/customer/Entry.jsx](./frontend/src/customer/Entry.jsx)
- [frontend/src/customer/Stalls.jsx](./frontend/src/customer/Stalls.jsx)
- [frontend/src/customer/ordering/Cart.jsx](./frontend/src/customer/ordering/Cart.jsx)
- [frontend/src/customer/ordering/Menu.jsx](./frontend/src/customer/ordering/Menu.jsx)
- [frontend/src/customer/ordering/Orders.jsx](./frontend/src/customer/ordering/Orders.jsx)
- [frontend/src/customer/style.css](./frontend/src/customer/style.css)
- [frontend/src/owner/menu/Editor.jsx](./frontend/src/owner/menu/Editor.jsx)
- [frontend/src/owner/orders/Kitchen.jsx](./frontend/src/owner/orders/Kitchen.jsx)
- [frontend/src/shared/Header.jsx](./frontend/src/shared/Header.jsx)
- [frontend/src/shared/Receipt.jsx](./frontend/src/shared/Receipt.jsx)
- [frontend/src/shared/Service.jsx](./frontend/src/shared/Service.jsx)

### Implementation commits (oldest first)

- 75a8912 feat: configure court diets and preserve priced preparations through checkout
- b5d98d4 feat: estimate kitchen workload and configure dish times and capacity
- 980e84f feat: allocate daily stall tokens atomically and display in pickup messages
- 07dbad2 feat: show live stall hours and enforce closures at atomic checkout
- ce0518a feat: validate and snapshot configurable add-ons and instructions per cart line
- 2471fae feat: restrict item and stall reviews to ready paid purchases
- 75e3ce7 feat: remember per-stall favourites without storing personal data
- 6d2778c feat: add Hindi and Gujarati customer labels and owner menu translations
- 24d7202 feat: print download and share separate Unicode stall receipts
- 1afbd81 feat: stream authenticated visit invalidations and retain polling fallback
- 3a21115 feat: summarize multi-stall orders and preserve independent payment actions
- 3677a40 feat: coordinate anonymous group contributions and host-only checkout
- 7bf2b2b fix: bind group checkout to reviewed membership and correct pricing and FIFO estimates
- 5ee1c8d test: exercise IST rollover, unavailable extras, reviews, group locking and polling fallback
- 4644cbc feat: localize group and entry flows and refine mobile menu and cart controls
- 9870003 perf: load one scoped catalog and merge repeated custom selections

The final documentation commit contains this report, README upgrade notes and the updated AI context. No merge into main.
