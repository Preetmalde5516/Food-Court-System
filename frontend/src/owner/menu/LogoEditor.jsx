import React, { useState } from 'react'
import StallLogo from '../../shared/StallLogo'
export default function LogoEditor({ stall, save, busy }) {
  const [error, setError] = useState('')
  function upload(e) {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    setError('')
    if (
      file.size > 131072 ||
      !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)
    ) {
      setError('Choose a PNG, JPEG or WebP up to 128 KB.')
      return
    }
    const reader = new FileReader()
    reader.onerror = () => setError('Unable to read this file.')
    reader.onload = async () => {
      const preview = new Image()
      preview.src = reader.result
      try {
        await preview.decode()
        save('logo', 'PUT', { logo: reader.result })
      } catch {
        setError('Invalid image.')
      }
    }
    reader.readAsDataURL(file)
  }
  return (
    <article className="logo-editor">
      <StallLogo stall={stall} />
      <label>
        Stall logo
        <input
          type="file"
          disabled={busy}
          accept="image/jpeg,image/png,image/webp"
          onChange={upload}
        />
      </label>
      <small>PNG, JPEG or WebP · up to 128 KB</small>
      {error && <p role="alert">{error}</p>}
      {stall.logo && (
        <button
          disabled={busy}
          onClick={() => save('logo', 'PUT', { logo: null })}
        >
          Remove logo
        </button>
      )}
    </article>
  )
}
