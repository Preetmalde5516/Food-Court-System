const market =
  location.pathname === '/kiosk' ||
  (location.pathname === '/' &&
    !location.search &&
    !location.hash &&
    !__DEMO_QR__)
if (market) import('./market')
else import('./main.jsx')
