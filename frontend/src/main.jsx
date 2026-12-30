import React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/fraunces'
import './shared/theme.css'
import Customer from './customer/Customer'
import Owner from './owner/Owner'
import Admin from './admin/Admin'
import './customer/style.css'
createRoot(document.getElementById('root')).render(
  /^\/admin\/?$/.test(location.pathname) ? (
    <Admin />
  ) : /^\/owner\/?$/.test(location.pathname) ? (
    <Owner />
  ) : (
    <Customer />
  ),
)
