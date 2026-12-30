const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
export const validId = value => typeof value === 'string' && uuid.test(value)

export class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export async function jsonBody(req, limit = 8192) {
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new RequestError(415, 'JSON required')
  }
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new RequestError(413, 'Request too large')
    chunks.push(chunk)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString())
    if (body && typeof body === 'object' && !Array.isArray(body)) return body
  } catch { /* reject malformed JSON below */ }
  throw new RequestError(400, 'Invalid JSON object')
}


