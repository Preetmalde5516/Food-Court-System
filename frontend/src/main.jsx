import React from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/dm-sans'
import '@fontsource-variable/fraunces'
import Customer from './customer/Customer'
import './customer/style.css'
createRoot(document.getElementById('root')).render(<Customer />)
