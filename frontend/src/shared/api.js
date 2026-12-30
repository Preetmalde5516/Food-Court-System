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
