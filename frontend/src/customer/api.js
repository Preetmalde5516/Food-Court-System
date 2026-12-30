export async function api(path, method = 'GET', body, headers = {}) {
  const response = await fetch('/api/' + path, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await response.json().catch(() => null)
  if (!response.ok || !data)
    throw Object.assign(
      new Error(
        data?.error || 'Could not reach the food court. Please try again.',
      ),
      { status: response.status },
    )
  return data
}
export function money(value, currency = 'INR') {
  if (value == null) return '—'
  const n = BigInt(value),
    decimals = String(n % 100n).padStart(2, '0')
  return (
    (currency === 'INR' ? '₹' : currency + ' ') +
    (n / 100n).toLocaleString('en-IN') +
    (decimals === '00' ? '' : '.' + decimals)
  )
}
