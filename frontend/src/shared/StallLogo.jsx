import React, { useState } from 'react'
export default function StallLogo({ stall }) {
  const [failed, setFailed] = useState(null)
  const initials = stall.stall_name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join('')
    .toUpperCase()
  return stall.logo && failed !== stall.logo ? (
    <img
      className="stall-logo"
      src={stall.logo}
      alt={stall.stall_name + ' logo'}
      onError={() => setFailed(stall.logo)}
    />
  ) : (
    <span
      className="stall-logo monogram"
      role="img"
      aria-label={stall.stall_name + ' initials'}
    >
      {initials}
    </span>
  )
}
