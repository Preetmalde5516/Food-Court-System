import { useRef, useState } from 'react'

// Serialize user submissions without blocking independent background polling.
export function useAction(onError, onFinish) {
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(task) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      await task()
    } catch (e) {
      await onError?.(e)
      setError(e.message)
    } finally {
      lock.current = false
      setBusy(false)
      onFinish?.()
    }
  }
  return { busy, error, setError, run }
}
