# Food-Court-System

## BiteScene kiosk preview

Run `npm ci` and `npm run dev` from [frontend](./frontend), then open `/kiosk` on the Vite server. The standalone root opens the same experience. The database-backed demo, QR and invitation URLs, `/customer`, `/owner` and `/admin` still use the connected app.

- **1–4**: overview, stall close-up, table fly-through and pickup radar. **Space** pauses/resumes motion. **E** toggles Builder. **Esc** closes a drawer.
- Builder saves valid edits in this browser. Use Save JSON and Load JSON to transfer layouts. Publish Kiosk View previews the diner controls locally; it does not deploy changes. Each three-stall row forms a zone on desktop; phones show one counter at a time.
- Six example stalls use local prices in rupees. Orders are simulated in this tab, with a five-second queue and one second per prep minute. They do not charge a payment method or reach an actual kitchen.
- Reduced-motion, low-core-count and non-WebGL devices use the illustrated fallback. Ambience starts muted.

Run `npm run typecheck`, `npm run build` and `npm run test:kiosk` from [frontend](./frontend). The kiosk test needs Playwright Chromium or a compatible `CHROMIUM_PATH`, but no database.

React customer, stall owner and court administration UIs, Node.js APIs and PostgreSQL. An owner identity provider, live payment gateway and messaging provider are not connected yet.

## Part 1: customer experience

See the [feature checklist, endpoints, tests and manual walkthrough](PART_1_CUSTOMER_EXPERIENCE.md). The application now requires migrations **001–029** and current grants. No additional dependencies, environment variables, translation service or external payment credentials are required for the isolated demo.

**Existing Windows installation:** back up the development database first, stop application writes and verify on a scratch database. Start and verify do not upgrade the persistent database. Run migrate only for the intended local installation:

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File database/local.ps1 start
powershell.exe -NoProfile -ExecutionPolicy Bypass -File database/local.ps1 verify
powershell.exe -NoProfile -ExecutionPolicy Bypass -File database/local.ps1 migrate
powershell.exe -NoProfile -ExecutionPolicy Bypass -File database/local.ps1 shell
~~~

As the trusted operator, substitute the **existing** role names (skip optional services not provisioned). Run from the repository root in that psql shell:

~~~sql
\set ON_ERROR_STOP on
\set guest_api foodcourt_cart
\set owner_api foodcourt_menu
\set admin_api foodcourt_directory
\set worker_api foodcourt_worker
\i database/guest-grants.sql
\i database/menu-grants.sql
\i database/order-grants.sql
\i database/admin-grants.sql
\i database/worker-grants.sql
\q
~~~

Restart the configured API and frontend. Use an unbuffered same-origin proxy for GET /api/events. Initial policy is unset: owners first classify all dishes, including hidden ones. Resolve non-veg conflicts before choosing vegetarian; no automatic reclassification. An archived stall with unclassified items may need operator-assisted restoration and classification before enabling a policy. Existing historical orders keep their UUIDs and do not receive invented dietary labels or tokens.

## Super admin and stall onboarding

Open /admin with the separate court admin key. For the full flow:

1. Rename the court or enter a stall name and select **Add stall**. A slot starts closed with no owner.
2. Select **Create invitation**. Share the code privately with the intended owner. It expires in 24 hours; replacing or cancelling it invalidates the previous code.
3. The owner opens /owner, chooses **Use invitation code** and claims the slot. Save the private owner key in a password manager before clicking Done. The key is shown once to the claimant, not to the court admin. The owner can then manage only their stall.
4. Refresh the admin list and **Open stall** after the merchant account is active. Demo slots receive simulated accounts only. Normal merchant onboarding is separate. A stall needs available menu items to appear for customers.
5. **Close stall** stops new purchases but retains owner access to existing orders. **Suspend access** also blocks the owner. **Remove** archives the slot, closes it and cancels outstanding invitations. Restoring an archived stall does not automatically restore access or reopen ordering. Restore access only to the original owner; create a fresh slot for a replacement business to protect historical data.

The [admin API](backend/src/admin/http.js) returns only the court name and stall IDs, names, access states and opening flags. It has no order, customer, menu, payment or notification permissions. Only the court administrator sees the management directory. The public QR directory remains separate from owner access.

### Change a lost owner key

For an assigned key-based stall, verify the owner first. Choose **Change owner key** and copy the single-use code privately to the owner. Anyone holding the code can take over that stall, so never post it publicly. The owner chooses **Change lost key** on /owner and saves the new private key. Only redemption changes the login; no stall, merchant, menu or order data is reset. The old key then stops working. Codes expire after 30 minutes and are invalidated by replacement, cancellation, suspension or removal. If the old key was stolen, suspend access immediately. Externally signed login identities use their original issuer for recovery.

Apply [017](database/migrations/017_owner_key_change.sql) and reapply [admin grants](database/admin-grants.sql) and [owner grants](database/menu-grants.sql) before restarting the backend.

### Configure a real court

Apply [011](database/migrations/011_court_admin.sql) after the preceding migrations. As a trusted database operator, use a private psql shell from the project root (adjust login names if needed):

~~~sql
CREATE ROLE foodcourt_directory LOGIN;
\password foodcourt_directory
\set admin_api foodcourt_directory
\i database/admin-grants.sql
\set owner_api foodcourt_menu
\i database/menu-grants.sql
SELECT id,name FROM foodcourt.courts;
\set court_id 'REPLACE_WITH_COURT_UUID'
\i database/provision-admin.sql
~~~

Give only the resulting admin key to the court operator via a private channel. Set ADMIN_DATABASE_URL to the connection URI for the separate foodcourt_directory database login, never the admin key. Also configure guest and owner roles as described below. Keys are random bearer credentials; use HTTPS and keep them out of URLs and logs. Only hashes persist in the database. Sign-out clears browser memory, not the credential. To rotate a court key, provision a new key then revoke the old entry in foodcourt.court_admins as the trusted database operator. For a compromised owner key, suspend the slot; do not resume it until the identity has been recovered by the database operator.

## Owner workspace

Open /owner at the frontend origin. The [owner workspace](frontend/src/owner/) includes a first-in, first-out kitchen queue that refreshes every eight seconds, daily and monthly sales reports, paged history, and a menu editor for prices, availability, descriptions and categories. Use the full pickup reference to verify handover. Mark ready queues an alert and moves the ticket from active orders to Ready for pickup on the same kitchen screen. Ready tickets are listed newest first, five at a time, and persist after refresh or sign-in. The phone number appears directly on pending, paid, preparing and ready tickets, including Ready for pickup and History. Tap the number to call. No collection action is needed. Existing installations must apply [016](database/migrations/016_ticket_phone.sql) and reapply [owner order grants](database/order-grants.sql).

In the disposable demo below, use two tabs: / for ordering and /owner for the kitchen. The demo runner automatically simulates successful online payments only. Cash orders wait for manual confirmation. The demo writes temporary credentials to the ignored .local/demo-keys-PORT.json outside the frontend. Use only the corresponding owner key at /owner or the admin key at /admin. Keep this operator file private; never distribute it to stall owners. Every restart generates new keys. There is no public account picker or demo key endpoint. Each owner credential must map to exactly one active slot; ambiguous legacy mappings are denied until separated by the database operator.

Outside demo mode, enter the private owner key obtained from an invitation or a short-lived signed owner JWT with both owner-menu and owner-orders in the audience array (see Menu API). It stays in memory and is cleared on sign-out or reload. Sign-out does not revoke a separately held JWT. Never enter a signing key. Serve the frontend with an SPA fallback for /owner and /admin and route /api to the backend.

### Kitchen queue and counter payments

The Kitchen badge counts active and payment-pending orders for the selected stall, excluding ready tickets. A dismissible eight-second notice appears at sign-in, on new orders and when a pending order becomes paid. Other owner tabs poll the scoped order ID and stage summary every eight seconds without downloading phone numbers.

The kitchen displays paid and preparing tickets together by original placement time, oldest first. Five tickets fit on each wide desktop row; narrower screens adapt. Pending payments appear separately below. Confirming an unpaid ticket moves it into the active queue according to its original time.

At checkout each stall can be paid separately. For cash, customers are asked to pay at the counter before preparation starts. On the pending ticket, select Cash or Direct UPI and confirm **only after checking receipt of the full amount**. Direct UPI is an owner attestation, not a gateway verification. Do not accept a screenshot as proof. The method cannot be edited after confirmation. Gateway attempts cannot be manually marked paid, and counter orders cannot be charged by the gateway.

- POST /api/cart/checkout accepts payment_methods alongside name and phone, mapping each stall UUID to cash or online. Omission retains the legacy online default. Reuse the same idempotency key only for a retry.
- GET /api/owner/orders?stage=queue&stall_id=UUID returns active and pending tickets plus a separate ready list (ready_offset selects older pickups). POST /api/owner/orders/:orderId/payment accepts {"method":"cash"} or {"method":"upi"} for counter tickets. Identical retries are safe; a different second method is rejected.
- GET /api/owner/orders/sales?stall_id=UUID&month=YYYY-MM returns daily rows and monthly totals by currency for that owner only. Use Sales to select a day, inspect the corresponding month or export CSV. Online equals Direct UPI plus Gateway; total equals Online plus Cash. Only paid attempts count, using confirmation time in Asia/Kolkata (creation time for legacy paid rows without a timestamp). Pending, failed and refunded attempts are excluded. This is a sales summary, not a bank settlement report.

Existing installations: apply [013](database/migrations/013_counter_payments.sql) and [014](database/migrations/014_stall_sales.sql) after the previous migrations. Reapply [guest](database/guest-grants.sql) and [order](database/order-grants.sql) permissions using the existing guest_api and owner_api role variables. No live gateway is enabled by these changes.

## Customer frontend

Point the printed QR at the frontend URL with ?qr=YOUR_QR_UUID. The [stall directory](frontend/src/customer/Stalls.jsx) shows the court name and scrollable storefronts immediately. Each card displays a logo or initials, stall name and lowest available price. Choose Dine in or Take away to load only the selected menu. Change the selection in the cart; each stall ticket records its own service type at checkout. No personal details are needed to browse. Place order opens the pickup form. Confirm order submits the name and mobile number with the cart. During a visit, switch stalls or select All stalls without clearing the cart. For existing installations apply all migrations through [029](database/migrations/029_catalog.sql) and reapply [guest](database/guest-grants.sql), [menu](database/menu-grants.sql) and [order](database/order-grants.sql) grants before serving the updated frontend.

From the project root with Node 22.12+ and the local PostgreSQL tools:

~~~powershell
npm.cmd --prefix backend ci
npm.cmd --prefix frontend ci
.\database\local.ps1 start
npm.cmd --prefix frontend run demo
~~~

Open the printed loopback URL and use fictional details. Demo mode starts an isolated database, API and Vite UI with two stalls. Stop with Ctrl+C for cleanup. The existing foodcourt database is not seeded or migrated. For normal development run the configured backend and `npm.cmd --prefix frontend run dev`. Open /?qr=YOUR_QR_UUID or enter the QR link at /. Vite proxies /api to API_ORIGIN (default http://127.0.0.1:3000). In production serve the build and API on the same HTTPS origin.

The [customer app](frontend/src/customer/) supports QR entry, menu filtering, multi-stall checkout, individual order status, failed-payment retries and pickup alerts. SSE invalidations refresh customer status and alerts; polling falls back to ten seconds. A pending payment is not a successful payment. Use End visit on shared devices.

Build with `npm.cmd --prefix frontend run build`. Install Chromium from the frontend directory with `npx.cmd playwright install chromium` or set CHROMIUM_PATH to a compatible executable, then run `npm.cmd --prefix frontend test` from the root against the local test cluster.

## Guest cart backend

Node 22+ and npm. The [HTTP integration test](backend/tests/cart.test.js) launches the real server with separate restricted guest and owner logins and disposable PostgreSQL database on the local cluster. It does not migrate the existing foodcourt database.

~~~powershell
.\database\local.ps1 start
npm.cmd --prefix backend ci
npm.cmd --prefix backend test
~~~

To run against your own private development data, first run the migrate action below, then open the shell action from the project root. Create a dedicated login once, set a password interactively, and apply the guest grants (repeat the grants after upgrading):

~~~sql
CREATE ROLE foodcourt_cart LOGIN;
\password foodcourt_cart
\set guest_api foodcourt_cart
\i database/guest-grants.sql
\q
~~~

Set DATABASE_URL in the backend process environment to a PostgreSQL connection URI for foodcourt_cart at 127.0.0.1:55432/foodcourt (URL-encode the password). Run `npm.cmd --prefix backend start`. The [server](backend/src/server.js) binds to loopback on PORT (default 3000). Never use the cluster administrator login. Production requires NODE_ENV=production and same-origin HTTPS with the original Host forwarded. Keep the HttpOnly visit cookie private; it is a bearer credential. Use active QR and menu records from the target database; the tests do not seed permanent data.

| Method and path | Input and result |
|---|---|
| POST /api/visits | JSON with qr_id only. Returns 201 and sets the six-hour cookie. |
| GET /api/menu | Open stalls' available items and current prices. |
| GET /api/cart | Lines grouped by stall, subtotals, total_minor, needs_review and can_checkout. |
| PUT /api/cart/items/:itemId | Set absolute quantity with JSON such as {"quantity":2,"price_minor":"25000","currency":"INR"}. Confirm the current menu price. |
| DELETE /api/cart/items/:itemId | Remove one line; returns updated cart. |
| DELETE /api/cart | Clear this visit's cart. |
| POST /api/cart/checkout | Send JSON with name and phone (international format) and a fresh UUID in Idempotency-Key per submission. Reuse it on retry. Returns checkout_id, orders and total_minor without charging anyone. |

Use application/json for request bodies. Monetary outputs are decimal strings in minor units. A 401 means start another visit. On 409 refresh the cart/menu and resolve unavailable items, price changes or payment setup before submitting again. Cart totals use quoted prices; checkout always revalidates them.

## Local PostgreSQL (Windows)

Run from the project root in PowerShell with PostgreSQL 17 installed:

~~~powershell
.\database\local.ps1 start
.\database\local.ps1 test
.\database\local.ps1 shell
.\database\local.ps1 stop
~~~

The first start creates a separate loopback-only PostgreSQL cluster in the ignored .local directory and applies [the initial schema](database/migrations/001_initial.sql). Subsequent starts reuse it. Pass -Bin with the PostgreSQL bin directory if installed elsewhere. Starting the cluster does not upgrade an existing database.

Database and schema: foodcourt. Host: 127.0.0.1, port: 55432. Local administrator: foodcourt_dev. Its generated password stays in .local/dev-password. Never ship this folder or use this admin account in production. In the SQL shell use SET search_path = foodcourt, pg_catalog; before querying unqualified tables.

## Menu API

GET /api/stalls lists active storefronts for this visit. PUT /api/stalls/:stallId/service accepts {"choice":"dine_in"} or {"choice":"take_away"}. Existing clients and historical orders without a selection retain null. Stall owners can upload a PNG, JPEG or WebP up to 128 KB in Menu via PUT /api/owner/stalls/:stallId/logo with a base64 image data URL in logo, or null to remove it.

Guest GET /api/menu keeps the original array format. Optional query parameters: stall_id (UUID), category (exact label), q (case-insensitive item name substring). Only available items at open stalls in the current visit's court are returned.

Owner routes require a separate database pool and either an invitation-issued owner key or a signed bearer token. Without both owner settings the guest API still works; owner requests return 503 when not configured. After applying all migrations, use the local SQL shell from the project root to set up a dedicated menu login:

~~~sql
CREATE ROLE foodcourt_menu LOGIN;
\password foodcourt_menu
\set owner_api foodcourt_menu
\i database/menu-grants.sql
~~~

Set OWNER_DATABASE_URL for this role on the same database as DATABASE_URL. Set OWNER_JWT_SECRET to 32 random bytes encoded as 64 hex characters in the backend environment. Keep this signing secret out of browsers, source control and logs. A trusted issuer must sign HS256 tokens with iss=foodcourt, aud=owner-menu, sub matching owners.auth_subject, iat and exp. The verifier rejects tokens older than one hour. Send Authorization: Bearer <token>. There is no public self-registration. The slot: subject prefix is reserved for invitation-issued keys. The [integration test](backend/tests/cart.test.js) demonstrates signing with a temporary test key.

GET /api/owner/menu returns the signed-in owner's stalls, including empty or closed stalls, their currency, categories and all items (including unavailable ones). For writes, prefix these paths with /api/owner/stalls/:stallId:

| Method and path | JSON or behavior |
|---|---|
| POST /categories | {"name":"Breakfast"} |
| PATCH /categories/:encodedName | {"name":"Morning specials"}; updates associated items |
| DELETE /categories/:encodedName | Remove an empty category; returns 409 if still used |
| POST /items | {"name":"Jini Roll Dosa","price_minor":"25000","category":"Breakfast","description":"Served with chutney","available":true} |
| PATCH /items/:itemId | Send only changed fields. Use null to clear category or description. |
| DELETE /items/:itemId | Set available=false without deleting receipt history. PATCH available=true to restore. |

Only name and price_minor are required for a new item. Prices use integral minor units; a new category label on an item is registered for that stall. Out-of-scope stalls and items return 404. Price and availability changes affect future checkout validation, not prior receipts.

## Visits

Apply [008](database/migrations/008_visits.sql) with the migrate action and reapply [guest permissions](database/guest-grants.sql) before starting this version. The [visit routes](backend/src/visits/http.js) use the existing six-hour session; there is no phone-number login or public order lookup.

| Request | Behavior |
|---|---|
| GET /api/visits/qr/:qrId | Public active QR context: court name, location label and currency. Add ?include=stalls for open stalls with available items (stall ID, name and item count only). Unknown or disabled codes return 404. |
| POST /api/visits | Submit qr_id to start anonymous browsing. Older clients may still provide both name and phone at entry. Every successful submission creates a distinct visit and replaces the browser cookie. |
| GET /api/visits/current | Restore the current session from its HttpOnly cookie. Returns the customer name and last four phone digits (both null until supplied), court, location, currency, creation and expiry times. Missing, expired or revoked sessions return 401. |
| DELETE /api/visits/current | Invalidate the current session server-side, clear its cart and expire the cookie. Safe to repeat. Purchases and pickup jobs remain intact. |

On a shared device, explicitly end the current visit before starting another. Disabling a QR blocks new scans, not existing customers tracking already-paid orders. Never put the private cookie in URLs or logs.


## Payments

After [007](database/migrations/007_payments.sql), reapply guest grants as below. GET /api/payments lists this visit's attempts, including failures. GET /api/payments/:attemptId returns one. POST /api/payments/:attemptId/retry creates a pending attempt only for a verified failure. Repeating the same request returns the same successor. A timeout or pending payment is not a failure. No route charges a card or contacts a gateway.

For the optional trusted adapter, create a separate login from the local SQL shell:

~~~sql
CREATE ROLE foodcourt_payment LOGIN;
\password foodcourt_payment
\set payment_api foodcourt_payment
\i database/payment-grants.sql
~~~

Set PAYMENT_DATABASE_URL for that login and PAYMENT_JWT_SECRET to an independent random 32-byte hex key. Without these settings result ingestion is disabled. After checkout commits, the [internal adapter helper](backend/src/payments/service.js) paymentTarget returns a pending attempt's authoritative merchant, provider, amount and currency. Use the attempt UUID as the gateway idempotency key. The real provider integration must verify the gateway signature and final settlement outcome before signing any result.

POST /api/payments/result takes a signed Bearer JWT, not a browser status or raw provider webhook. Use HS256, issuer foodcourt-payment-adapter, audience payment-result, iat, exp and maximum age five minutes. Signed fields: attempt_id, provider, merchant_ref, amount_minor (positive decimal string), currency, provider_ref and status (paid or failed). Exact replays return duplicate; mismatches return 409. Never share the signing key with guests or owners. The [HTTP tests](backend/tests/cart.test.js) simulate the adapter with temporary credentials.


## Orders and receipts

The [orders service](backend/src/orders/service.js) uses [migration 006](database/migrations/006_orders.sql). Before starting this version, run the local migrate action below and reapply guest and order grants as shown under Pickup notifications. This also updates the receipt returned by cart checkout. The API does not initiate or confirm charges.

| Request | Result |
|---|---|
| GET /api/orders | All stall orders for the current visit, newest first. |
| GET /api/orders/:orderId | One stall ticket with purchase-time items and prices, stage, payment status and timestamps. |
| GET /api/checkouts/:checkoutId | All stall orders for a single submission with total_minor, paid_minor and outstanding_minor. |
| GET /api/owner/orders/:orderId | One ticket for an owned stall, with the pickup phone but no checkout or payment attempt ID. |
| GET /api/owner/orders?stage=all&limit=25&offset=0 | Owner history, newest first. Optionally filter with stall_id. |

The first three routes require the visit cookie, not a phone number. A missing or expired session returns 401. Valid IDs outside the current visit or owner's stalls return 404 on detail requests. Use the order_id as the pickup reference. History reflects current payment and kitchen state, but item names and prices are frozen at purchase. Historical preparing_at and collected_at values are null when no timestamp was recorded.

Owner lists default to the full active queue (paid and preparing). The stage filter accepts active, all, pending, paid, preparing, ready, collected or cancelled. Non-active queries default to 50 tickets. Explicit limit must be 1–100 and offset nonnegative. Failed attempts remain pending orders with payment_status failed. Only a verified payment unlocks preparation.

## Pickup notifications

After [005](database/migrations/005_notifications.sql) and [006](database/migrations/006_orders.sql), reapply the guest grants and add order permissions to the backend owner login in the local SQL shell. The separate worker role is only needed when connecting a delivery adapter:

~~~sql
\set guest_api foodcourt_cart
\i database/guest-grants.sql
\set owner_api foodcourt_menu
\i database/order-grants.sql
CREATE ROLE foodcourt_worker LOGIN;
\password foodcourt_worker
\set worker_api foodcourt_worker
\i database/worker-grants.sql
~~~

The [owner order routes](backend/src/orders/http.js) use the same verified subject and signing settings as the menu API, but require the owner-orders audience. A menu-only token cannot change orders. Do not issue order access to unauthenticated clients.

| Request | Behavior |
|---|---|
| GET /api/owner/orders | Active paid and preparing tickets for the authenticated owner's stalls. Includes the checkout phone number. |
| POST /api/owner/orders/:orderId/preparing | Start a paid ticket. |
| POST /api/owner/orders/:orderId/ready | Mark a preparing ticket ready and enqueue its alert atomically. Repeating the current stage succeeds without a second alert. |
| GET /api/owner/orders/:orderId/pickup-contact | Reveal the checkout mobile number only to the owner of the matching ready ticket. |
| GET /api/notifications | Poll with the visit cookie for unread count and notifications, newest first. The pickup_reference is the order UUID. |
| POST /api/notifications/:pickupReference/read | Acknowledge one alert with the same visit cookie. Repeated requests return the original read time. |

POST actions need no body. Wrong stall or visit returns 404, invalid progress returns 409. The inbox is available immediately regardless of phone delivery; reading it does not update sent_at.

The [worker](backend/src/notifications/worker.js) exports deliverNext(pool, send). Call it from a separate process using the restricted worker pool in autocommit mode. It handles one job per call; back off when idle. No transport or background process is enabled by default. The adapter receives { to, message, idempotencyKey, signal }, must honor the 30-second timeout and return a nonempty provider reference on acceptance. Never log the phone or message. The database grants a 60-second lease and retries failures after 30, 60, 120 and 240 seconds, up to five claims including crashed workers. Inspect foodcourt.pickup_jobs for failed jobs. Provider acceptance is not handset delivery. A crash after acceptance can cause a retry, so the adapter must reuse the order UUID for provider-side deduplication.

## Upgrade and recovery

PostgreSQL 17.12, plain SQL migrations and PowerShell. There is no ORM. [003](database/migrations/003_cart.sql) adds cart session locking, detailed lines and clearing for the [cart service](backend/src/cart/service.js).

~~~powershell
# Rehearse on a unique disposable database only (recommended check)
.\database\local.ps1 verify
# Explicit opt-in upgrade of the private local development database after review
.\database\local.ps1 migrate
~~~

The original test command runs [checkout.sql](database/tests/checkout.sql) in a rolled-back transaction. The verify command runs it on 001, seeds [legacy records](database/tests/legacy.sql), rehearses [002](database/migrations/002_ordering.sql) with ROLLBACK instead of COMMIT, [checks rollback](database/tests/rollback.sql), applies 002 through 029, then runs the original and [multi-stall tests](database/tests/ordering.sql). It needs local database and role creation privileges. Test roles are transaction-scoped and the scratch database is dropped in a finally block. No payment or messaging network calls are made.

002 through 029 are individually transactional. With ON_ERROR_STOP a failing noninteractive migration disconnects and rolls back; in an open SQL session run ROLLBACK; before retrying. After commit, keep purchase data: stop new ordering writes, retain the applied migrations, and apply a reviewed corrective migration rather than dropping tables or rerunning 001. For example, from the project root after preparing 030:

~~~powershell
.\database\local.ps1 shell
# At the psql prompt:
\set ON_ERROR_STOP on
\i database/migrations/030_correction.sql
~~~

030 is an example filename, not a pending migration. Rehearse corrections on a disposable copy first. The migrate action recognizes 002 by its ordering schema, 003 by cart_details, 004 by menu_stalls, 005 by inbox, 006 by visit_orders, 007 by visit_payments, 008 by current_visit, 009 by qr_stalls, 010 by checkout_contact, 011 by court_directory, 012 by storefronts, 013 by collect_counter, 014 by stall_sales, 015 by pickup_contact, 016 by ticket_phone and 017 by change_owner_key. Later checks use the function signatures listed in database/local.ps1 through 029 (catalog).

## Application boundaries

- [Customer ordering](frontend/src/customer/ordering/): QR form, court menu, cart and history.
- Owner [menu](frontend/src/owner/menu/) and [orders](frontend/src/owner/orders/): separate management screens. [Shared](frontend/src/shared/) supplies the responsive navigation, error handling, API client, receipt lines, stage badges, pickup references, exact minor-unit formatting and theme for both interfaces.
- [Backend](backend/src/): [Visits](backend/src/visits/) handles guest sessions; [cart](backend/src/cart/) handles cart edits and checkout. [Menu](backend/src/menu/) serves customers and manages owner menus with [token verification](backend/src/auth/owner.js). [Backend tests](backend/tests/) remain separate from database tests.

## Data model and backend contract

| Relationship | Rules |
|---|---|
| courts → qr_codes → visits | ordering.begin_visit requires an active QR. Anonymous visits have no contact details. Checkout validates the name and normalized international phone and snapshots both on the checkout in the same transaction. Keep the returned random UUID in the private HttpOnly cookie, never in QR URLs or logs. Six-hour default expiry; existing visits expire six hours after creation. No phone-based lookup. |
| owners → stalls → menu_categories / menu_items | Existing auth_subject maps to owned stalls. Category names are scoped by stall and cascade on rename. Existing item categories are copied without changing ownership. |
| visits → cart_lines → menu_items | ordering.menu lists open stalls' available items. set_line takes quantity, confirmed minor-unit price and currency; zero quantity removes a line. Cross-court lines are rejected. |
| visits → checkouts → stall_orders → order_items | ordering.submit locks the visit, checks current prices, currency, availability and active merchants, snapshots lines, creates attempts and clears the cart atomically. Reuse the same submission UUID on retry. A price change requires review and set_line again. history returns tickets and receipt lines for that visit only. |
| stall_orders → payment_accounts / payments | Each order fixes one merchant and currency. Rotate accounts by deactivating and inserting, never repointing. Amounts are integer minor units (INR by default); each stall subtotal must be positive. Payment attempts reference their predecessor on retry. |
| stall_orders → ready_notifications | One queue row per order. pickup_jobs supplies the stall name, order UUID as pickup reference, checkout phone, delivery state, attempt count and message reference. The worker uses restricted functions, not direct view access. |

### Access and integrations still required

Use [grants.sql](database/grants.sql) with psql variables guest_api, owner_api and payment_api naming three separate, unprivileged backend roles. No browser, stall owner or guest gets SQL credentials. Do not give these roles table access, schema creation privileges or membership in one another. The migration grants no application access by default.

- Owner backend: verify login first. In one transaction use parameterized SELECT set_config('foodcourt.subject', $1, true) with the verified subject, then call ordering.my_stalls, owner_menu, categories, save_category, save_item, owner_orders or advance. Never accept a subject from request data. The setting is a server assertion, not authentication; anyone with that SQL login can set it. Only authorized stall order views receive pickup_phone from the checkout snapshot. Guest receipts, sales reports and court administration do not include the number.
- Payment backend: after commit read ordering.payment_target and use the attempt UUID for gateway idempotency. Verify the provider signature and final result externally before calling record_result with the matching attempt, provider, merchant, amount, currency, reference and paid/failed result. A timeout is not a failure. Only a confirmed failure permits ordering.retry; never retry an ambiguous charge. No gateway credentials belong in these tables.
- ticket_summary derives paid from a successful payment while the order is pending. The owner advances paid → preparing → ready. The existing mark_ready function writes Ready and its job together. Legacy checkouts have a null request key and retain the original payment path; 002 does not reinterpret old payment outcomes.
- A future provider adapter must deduplicate by pickup reference and return its message reference. Decide login provider, payment gateway, messaging channel, contact retention and session lifetime before launch.
