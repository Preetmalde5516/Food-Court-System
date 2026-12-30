import React, { useState, useEffect, useRef } from 'react'
import { Copy } from 'lucide-react'
export default function Secret({ title, label, value, children, onDone }) {
  const [copied, setCopied] = useState(false)
  const field = useRef(null)
  useEffect(() => {
    setCopied(false)
    field.current.scrollIntoView({ block: 'nearest' })
  }, [value])
  return (
    <section className="secret">
      <h3>{title}</h3>
      <p>{children}</p>
      <label>
        {label}
        <input
          ref={field}
          readOnly
          value={value}
          onFocus={(e) => e.target.select()}
        />
      </label>
      <div className="row">
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value)
              setCopied(true)
            } catch {
              field.current.focus()
              field.current.select()
            }
          }}
        >
          <Copy />
          {copied ? 'Copied' : 'Copy'}
        </button>
        <button type="button" className="primary" onClick={onDone}>
          Done
        </button>
      </div>
    </section>
  )
}
