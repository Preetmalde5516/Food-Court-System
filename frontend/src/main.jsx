import React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/fraunces'
import './shared/theme.css'
import Customer from './customer/Customer'
import Owner from './owner/Owner'
import './customer/style.css'
createRoot(document.getElementById('root')).render(
  /^\/owner\/?$/.test(location.pathname) ? <Owner /> : <Customer />,
)
