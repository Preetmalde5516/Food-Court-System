# Part 1 — customer experience

Work in order. Each row tracks SQL, API, UI, tests and remaining work. Use disposable fixtures only.

- [x] 1. Dietary settings and variants — 018 · SQL/API/UI implemented. Fixture: classify every dish via owner menu preparations (extra paise per option), then PATCH admin/court diet veg or mixed. Legacy remains unset until classified. Variant purchase and policy rejection passed; browser regression passed.
- [x] 2. Estimates — 019 · SQL/API/UI. PUT owner/stalls/:id/kitchen minutes, capacity, delay. Work = paid pending/preparing quantity × item/default minutes, divided by capacity plus delay, rounded to five-minute bands. 028 calculates FIFO work ahead plus actual basket quantities, not elapsed time. Backend 14 passed, build passed.
- [x] 3. Tokens — 020 · SQL/API/UI. Order and inbox token, concurrent orders passed. IST boundary tested, not a clock-driven midnight run. Existing tickets retain UUID only.
- [x] 4. Availability — 021 · kitchen PUT supports mode, week (day 0 Sunday, from/to HH:mm), until IST. SQL/API/UI, overnight and temporary closure passed; backend 14 passed. One window per day.
- [x] 5. Add-ons — 022 · SQL/API/UI. Owner item extras in display order, min/max, available and price in paise. PUT cart/items/:id?preparation=…&line=… with selections and note. 14 backend and 5 browser passed; modal-specific browser coverage pending.
- [x] 6. Reviews — 023 · PUT reviews with order_id, optional item_id, stars, comment; PUT owner/stalls/:id/reviews/:id reply. Eligibility and edit tested; latest 100 owner responses available. Browser review flow untested.
- [x] 7. Favourites — Frontend only, local UUID list per globally unique stall. Heart → leave → reopen → Favourites tested. Removed dishes omitted. Five browser tests passed.
- [x] 8. Languages — 024 · SQL/API/UI optional item translations, English fallback. Browser language switching passed, 14 backend + 5 UI. Some validation, entry and secondary strings still English.
- [x] 9. Receipts — Frontend only. Open Receipt or unpaid Order summary → PDF, Print or Share. Browser checked PDF header/trailer. Raster pages use installed fonts; device sharing falls back to download. Native print/share untested.
- [x] 10. Live updates — 025 · GET events, pooled 3s revision batches, empty invalidations, EventSource reconnect, 10s fallback and 45s safety refresh. 14 backend (401/reopen) + 5 browser passed. Vibration depends on device; forced network loss not tested.
- [x] 11. Tracking — Frontend only. Orders → per-currency balances plus independent cards, verified two-stall remaining amount and refresh in 5 passing browser tests.
- [x] 12. Group carts — 026 · GET/POST group, host lock, revocation, membership and checkout. Concurrent locks, guest checkout denial, isolation tested. 027 binds checkout to reviewed group_id; wrong/expired group rejected. Admission closes on lock.
