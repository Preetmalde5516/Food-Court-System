# Food Court System — AI project handoff

**Snapshot: 31 December 2026 · Local working tree through migration 029**

Repository: https://github.com/Preetmalde5516/Food-Court-System (Part 1 branch: feature/customer-experience)

This is an existing application, not a greenfield design. One QR code lets a customer order from several independently owned stalls at one food court. The customer gets one cart, but each stall receives its own order, payment and kitchen queue. The food court operator manages access, not the stalls' business records.

**If you only have this file:** use it for product and architecture context. For code changes, get the matching working tree. Use the feature branch, not a checkout ending at 017. See [Part 1](PART_1_CUSTOMER_EXPERIENCE.md) for the feature checklist, APIs and test guide. Never request private keys or a database dump as project context.

## What the three users see

### Customer — /?qr=<public QR UUID>

- A valid scan starts anonymous browsing. Show the food court name and a scrollable stall directory immediately. Each card has the stall logo, name, starting price, **Dine in** and **Take away**. Do not put a combined menu or a contact form on the landing page.
- Selecting a service option opens that stall's menu. Preserve the service choice per stall. Customers can browse other stalls and add their items to the same cart.
- Ask for name and phone **at order confirmation**, not at scan. Choose online or cash separately for each stall. For cash, explain that payment at the stall is required to confirm the order.
- Show payment and preparation status per order, receipts, retry for confirmed payment failures, and pickup alerts. The full order UUID is the pickup reference. Customer EventSource invalidates status and alerts; fallback polling runs every ten seconds.
- A private HttpOnly cookie identifies the visit (six hours by default). A phone number is not a login or order lookup. Ending a visit clears its cart and revokes access without deleting purchases or pickup jobs.

### Stall owner — /owner

- Sign in to exactly one assigned stall. No stall picker or visibility into another owner's tickets, contacts, menu management or sales. Enforce this on the server, not just by hiding controls.
- Manage the stall logo, categories, menu items, descriptions, prices and availability.
- Kitchen: one FIFO grid for paid and preparing tickets, five across on wide screens and responsive on smaller screens. Sort by **original placement time**, not payment time. Show unpaid tickets separately below. Do not restore three separate status boards.
- The kitchen badge counts active and payment-pending orders, not ready tickets. A dismissible eight-second notice appears on sign-in when work exists, on new orders and when pending orders become paid. Other tabs poll a scoped summary without fetching customer numbers.
- Show a callable checkout phone number on pending, paid, preparing and ready tickets, including History. **Mark ready** queues a pickup alert and moves the ticket to **Ready for pickup**. Keep these tickets visible after refresh, newest first, five per page. There is no **Picked up** action.
- Sales: daily and monthly reports with CSV export. Use Asia/Kolkata and payment confirmation time (legacy fallback: creation time). Online = direct UPI + gateway; total = cash + online. Count only paid attempts, grouped by currency. Exclude pending, failed and refunded attempts. This is not a bank settlement report.

### Food court operator / super admin — /admin

- Rename the court, create stall slots, issue invitations, open/close, suspend/resume, remove and restore stalls. Preserve historical records. Admin APIs must not expose customer contacts, orders, payments or stall sales.
- A new owner redeems a private, single-use invitation (24 hours) on the owner page and saves the generated owner key. The system stores a digest, not a recoverable copy of that key.
- Lost key: verify the recipient, then use **Change owner key** on the assigned stall. Copy the 30-minute, single-use change code and deliver it privately. The owner uses **Change lost key** on the owner page and saves the new key. Cancellation or reissue invalidates the previous code. The old owner key works until successful redemption.
- Key changes replace the credential only. Keep owner and stall IDs, menu, availability, orders, payments and history intact. Do not recreate the stall. Anyone holding the change code can claim access; treat it as a secret.

## Part 1 decisions

- Existing dishes stay unclassified until their owners set preparations. Admin enables veg or mixed only after conflicts are resolved. Jain and Swaminarayan are never inferred. Use integer minor-unit adjustments. Cart line UUIDs distinguish choices; preserve snapshots on order items.
- Operational hours and daily display tokens use Asia/Kolkata. Admin access flags override kitchen schedules. Tokens are display-only; pickup references and access checks still use UUIDs and the authenticated session.
- The customer selects English, Hindi or Gujarati; optional owner translations fall back to original content. Favourites contain item UUIDs only. Each independent order has its own receipt, payment state and ETA. Public reviews require a paid ready purchase and a valid visit; owner replies cannot edit ratings.
- Group mode is optional. Invite secrets travel in fragments, not public QR fields. Members use independent visit cookies. The host locks the basket before choosing service and payment per stall. Always submit the reviewed group_id and reuse the idempotency key only for retries. Never split or combine payments across merchants.
- Do not use an admin SQL connection to run the app. Reapply restricted role grants after upgrading; see the README. Demo data and local access keys are disposable and private.

## Follow one checkout through the system

1. The public QR identifies a court and location. The backend establishes a private visit. Cart lines refer to menu items in that court and include the price and currency the customer accepted.
2. POST /api/cart/checkout receives name, international phone and payment_methods keyed by stall UUID. Use one fresh UUID in the Idempotency-Key header per submission; reuse it only for retries of that submission.
3. PostgreSQL locks the visit, validates prices, availability, currency and merchants, snapshots contact and item details, creates one order and payment attempt per stall and clears the cart atomically. A changed price needs customer review. Monetary values are integer minor units (e.g. paise for INR).
4. Checkout itself does not charge anyone. Counter orders stay unpaid until the owner verifies full receipt and confirms **Cash** or **Direct UPI**, even when the customer originally selected cash. The method is then final. Never manually settle a gateway attempt or send a counter order to the gateway.
5. Online results come from a trusted payment adapter, not browser success screens. The result endpoint expects a signed adapter JWT, not a raw webhook. Use the attempt UUID for provider idempotency. Do not retry an ambiguous charge; a timeout is not a confirmed failure.
6. Each paid order proceeds independently. Marking one ready creates its own notification and pickup job. Deduplicate external sends by order UUID. Never log phone numbers, message contents, visit cookies or access codes.

**Example:** A customer orders ₹150 online from stall A and ₹80 at the counter from stall B. If A's payment succeeds, A can start cooking while B waits. If B receives direct UPI, B confirms that method and records ₹80 as online sales, not cash. Neither stall sees the other's ticket. A's ready alert must not mark B ready.

## Code map (paths relative to repository root)

| Start here | Responsibility |
| --- | --- |
| README.md | Setup, role grants, endpoint contracts, upgrade and recovery notes |
| frontend/src/main.jsx | React/Vite entry point and screen selection |
| frontend/src/customer/ | Entry, Stalls, Feast and ordering/ components for menu, cart and tracking |
| frontend/src/owner/ | Access, Owner, menu/, orders/Kitchen.jsx, orders/CounterPayment.jsx, orders/useKitchenNotice.js and sales/Sales.jsx |
| frontend/src/admin/Admin.jsx | Court directory, stall controls, invitations and key changes |
| frontend/src/shared/ | API client, money formatting, receipts, logos, service controls and theme |
| backend/src/server.js and backend/src/cart/http.js | Node HTTP server, restricted connection pools and route dispatch |
| backend/src/auth/owner.js and backend/src/admin/http.js | Owner identity and slot checks, admin operations and owner claims |
| backend/src/ | visits, cart, menu, orders, payments and notifications modules; inspect HTTP handlers and services together |
| backend/src/notifications/worker.js | Delivery job leasing, retries and injected send adapter |
| database/migrations/ | PostgreSQL schema and business rules. Read later function replacements as well as original definitions. |
| database/*-grants.sql | Separate least-privilege access for API and worker roles |
| backend/tests/fixture.js and frontend/scripts/ | Disposable test databases, demo server and Playwright scenarios |

The stack is JavaScript (React/Vite frontend, Node HTTP backend with pg and jose), not an ORM-based application. PostgreSQL holds core transaction and access rules. The foodcourt schema holds data; ordering exposes restricted functions. Never use a database administrator connection in application code.

**Migration index:** 001–008 cover schema, ordering, cart, menu, notifications, orders, payments and visits. 009–012 add QR directory, checkout contact, court admin and storefronts. 013–014 add counter payments and sales. 015–016 add pickup and ticket contact access. 017 adds owner key changes. 018–029 add preparations, estimates, tokens, live hours, extras, reviews, translations, event revisions, groups, reviewed checkout guards, FIFO estimates and a scoped menu catalog. For schema changes, append the next available migration, update database/local.ps1 verification and upgrade detection, backend/tests/fixture.js, affected grants, tests and README. Do not assume the persistent database has every migration just because the files exist.

## Run locally (Windows PowerShell, repository root)

Use Node 22.12+ and PostgreSQL tools. See README for first-time cluster setup. The project uses 127.0.0.1:55432, not the default PostgreSQL port 5432.

~~~powershell
npm.cmd --prefix backend ci
npm.cmd --prefix frontend ci
powershell.exe -NoProfile -ExecutionPolicy Bypass -File database/local.ps1 start
npm.cmd --prefix frontend run demo
~~~

Open the printed 127.0.0.1 URL (usually port 5173). The demo starts an isolated database, API and frontend with two example stalls. It simulates online payment for mock accounts; counter confirmation is manual. Use fictional contacts. Stop with Ctrl+C. Restarting creates fresh demo data and keys. Initial demo credentials are in the ignored local operator file under .local/; never include that directory in a handoff, commit or prompt.

For a configured non-demo environment, run the backend start and frontend dev scripts separately. Vite proxies /api to the backend (default 127.0.0.1:3000). Production requires same-origin HTTPS. **Not connected by default:** live gateway verification/charging and external SMS or messaging delivery. The in-app inbox and worker interface exist; queuing a job does not prove a message reached a phone.

## Verify changes

Run from the repository root with the local cluster running. Install Playwright Chromium from the frontend directory with `npx.cmd playwright install chromium` or set CHROMIUM_PATH to a compatible executable.

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File database/local.ps1 verify
npm.cmd --prefix backend test
npm.cmd --prefix frontend run build
npm.cmd --prefix frontend test
git diff --check
~~~

Use disposable databases for tests. The verify action is not the persistent migrate action. Do not reset existing data, rotate real credentials, charge customers or send live notifications during testing.

## Instructions for the next AI

Read this file, README and the relevant implementation before editing. Check git status and preserve existing work, including untracked migrations. Treat this as a dated snapshot: newer user decisions and the current checkout may supersede it. Keep changes focused on the requested feature. Test the affected roles, including denial of cross-stall access, and report what was actually verified. Distinguish demo behavior from production integrations. Update this handoff when product rules change.
