import { RequestError, validId, jsonBody } from '../http.js'
import { withOwner, listMenu, changeCategory, saveItem } from './service.js'

function label(value, limit = 100) {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value.length > limit ||
    value.includes('\0')
  ) {
    throw new RequestError(400, 'Invalid menu text')
  }
  return value.trim()
}

function itemFields(body, creating) {
  const allowed = [
    'name',
    'category',
    'description',
    'price_minor',
    'available',
    'preparations',
    'minutes',
    'extras',
    'translations',
  ]
  if (
    !Object.keys(body).length ||
    Object.keys(body).some((k) => !allowed.includes(k))
  ) {
    throw new RequestError(400, 'Invalid menu fields')
  }
  if (creating || 'name' in body) body.name = label(body.name, 160)
  if (body.category != null) body.category = label(body.category)
  if (body.description != null) body.description = label(body.description, 2000)
  if ('available' in body && typeof body.available !== 'boolean')
    throw new RequestError(400, 'Expected boolean availability')
  if (creating || 'price_minor' in body) {
    const price = body.price_minor
    if (
      !(typeof price === 'string' || Number.isSafeInteger(price)) ||
      !/^(0|[1-9][0-9]{0,18})$/.test(price) ||
      BigInt(price) > 9223372036854775807n
    ) {
      throw new RequestError(400, 'Invalid price_minor')
    }
  }
  if (
    'minutes' in body &&
    body.minutes !== null &&
    (!Number.isInteger(body.minutes) || body.minutes < 1 || body.minutes > 240)
  )
    throw new RequestError(400, 'Use 1–240 minutes')
  if (
    'translations' in body &&
    (!body.translations ||
      Object.entries(body.translations).some(
        ([lang, x]) =>
          !['hi', 'gu'].includes(lang) ||
          typeof x?.name !== 'string' ||
          typeof x.description !== 'string' ||
          x.name.length > 160 ||
          x.description.length > 1000,
      ))
  )
    throw new RequestError(400, 'Invalid translations')
  if ('extras' in body) {
    const list = (a, max) =>
      Array.isArray(a) &&
      a.length <= max &&
      new Set(a.map((x) => x?.name)).size === a.length &&
      a.every(
        (x) =>
          typeof x?.name === 'string' && x.name.trim() && x.name.length <= 50,
      )
    if (
      !list(body.extras, 10) ||
      body.extras.some(
        (g) =>
          !list(g.options, 20) ||
          !Number.isInteger(g.min) ||
          !Number.isInteger(g.max) ||
          g.min < 0 ||
          g.max < 1 ||
          g.min > g.max ||
          g.max > g.options.length ||
          g.options.some(
            (x) =>
              typeof x.available !== 'boolean' ||
              !Number.isInteger(x.price) ||
              x.price < 0 ||
              x.price > 99999999,
          ),
      )
    )
      throw new RequestError(
        400,
        'Check option names, prices and selection limits',
      )
  }
  return body
}

export async function guestMenu(db, token, url) {
  const params = new URL(url, 'http://localhost').searchParams
  const stall = params.get('stall_id')
  if (stall !== null && !validId(stall))
    throw new RequestError(400, 'Invalid stall ID')
  const category = params.get('category')
  const search = params.get('q')?.trim() || null
  if ([category, search].some((v) => v?.includes('\0')))
    throw new RequestError(400, 'Invalid filter')
  const { rows } = await db.query(
    `
    SELECT a.*,l.translations,z.extras,d.minutes,preparations,ordering.scoped_diet(stall_id,$1) AS diet FROM ordering.menu($1) a JOIN ordering.options($1) x ON x.id=a.item_id JOIN ordering.durations($1) d ON d.id=a.item_id JOIN ordering.addons($1) z ON z.id=a.item_id JOIN ordering.translations($1) l ON l.id=a.item_id
    WHERE ($2::uuid IS NULL OR stall_id=$2) AND ($3::text IS NULL OR category=$3)
      AND ($4::text IS NULL OR strpos(lower(item_name),lower($4))>0)
    ORDER BY stall_name,item_name,item_id`,
    [token, stall, category, search],
  )
  const ratings = (
    await db.query('SELECT * FROM ordering.ratings($1) WHERE stall=$2', [
      token,
      stall,
    ])
  ).rows
  return rows.map((i) => ({
    ...i,
    rating: ratings.find((r) => r.dish === i.item_id),
    stallRating: ratings.find((r) => !r.dish),
  }))
}

export async function ownerMenu(owner, req, res, path) {
  if (!owner) throw new RequestError(503, 'Owner API not configured')
  const subject = await owner.verify(req.headers.authorization)
  const method = req.method
  if (method === 'GET' && path === '/api/owner/menu')
    return withOwner(owner.pool, subject, listMenu)
  const response = path.match(
    /^\/api\/owner\/stalls\/([a-f0-9-]+)\/reviews\/([a-f0-9-]+)$/,
  )
  if (response && method === 'PUT' && validId(response[2])) {
    const { reply } = await jsonBody(req)
    if (typeof reply !== 'string' || !reply.trim() || reply.length > 400)
      throw new RequestError(400, 'Invalid reply')
    return withOwner(owner.pool, subject, async (db, stalls) => {
      if (
        stalls[0].stall_id !== response[1] ||
        !(
          await db.query('SELECT ordering.respond($1,$2) AS id', [
            response[2],
            reply,
          ])
        ).rows[0].id
      )
        throw new RequestError(404, 'Review unavailable')
      return { saved: true }
    })
  }
  const settings = path.match(/^\/api\/owner\/stalls\/([a-f0-9-]+)\/kitchen$/)
  if (settings && validId(settings[1]) && method === 'PUT') {
    const {
      minutes,
      capacity,
      delay,
      mode = 'Open',
      week = [],
      until = null,
    } = await jsonBody(req)
    const config = { minutes, capacity, delay, mode, week, until }
    const clock = (x) =>
      typeof x === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(x)
    if (
      !['Open', 'Busy', 'Closed'].includes(mode) ||
      (mode === 'Busy' && delay < 1) ||
      (until !== null &&
        (typeof until !== 'string' ||
          !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(until) ||
          !(Date.parse(until + '+05:30') > Date.now()) ||
          new Date(until + 'Z').toISOString().slice(0, 16) !== until)) ||
      !Array.isArray(week) ||
      week.length > 7 ||
      week.some(
        (x) =>
          !x ||
          !Number.isInteger(x.day) ||
          x.day < 0 ||
          x.day > 6 ||
          !clock(x.from) ||
          !clock(x.to) ||
          x.from === x.to,
      )
    )
      throw new RequestError(
        400,
        'Check hours and reopening time; busy requires extra minutes',
      )
    if (
      !['minutes', 'capacity', 'delay'].every((k) =>
        Number.isInteger(config[k]),
      )
    )
      throw new RequestError(400, 'Invalid kitchen settings')
    return withOwner(
      owner.pool,
      subject,
      async (db) =>
        (
          await db.query('SELECT ordering.kitchen($1,$2)', [
            settings[1],
            config,
          ])
        ).rows[0],
    )
  }
  const logoPath = path.match(/^\/api\/owner\/stalls\/([^/]+)\/logo$/)
  if (logoPath && validId(logoPath[1]) && method === 'PUT') {
    const { logo } = await jsonBody(req, 176000)
    if (
      logo !== null &&
      (typeof logo !== 'string' ||
        logo.length > 175000 ||
        !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(logo))
    ) {
      throw new RequestError(400, 'Use a PNG, JPEG or WebP logo up to 128 KB')
    }
    return withOwner(owner.pool, subject, async (db) => {
      const {
        rows: [result],
      } = await db.query('SELECT ordering.save_logo($1,$2) AS saved', [
        logoPath[1],
        logo,
      ])
      if (!result.saved) throw new RequestError(404, 'Stall not found')
      return result
    })
  }
  const match = path.match(
    /^\/api\/owner\/stalls\/([^/]+)\/(items|categories)(?:\/([^/]+))?$/,
  )
  if (!match) throw new RequestError(404, 'Unknown menu route')
  const [, stallId, kind, key] = match
  if (!validId(stallId)) throw new RequestError(400, 'Invalid stall ID')
  const stall = stallId.toLowerCase()
  const creating = method === 'POST' && !key
  if (!creating && !(key && ['PATCH', 'DELETE'].includes(method)))
    throw new RequestError(405, 'Unsupported menu operation')
  const body = method === 'DELETE' ? null : await jsonBody(req)
  let operation
  if (kind === 'items') {
    if (key && !validId(key)) throw new RequestError(400, 'Invalid item ID')
    const changes = body ? itemFields(body, creating) : { available: false }
    operation = (db) => saveItem(db, stall, key ?? null, changes)
  } else {
    let previous = null
    if (key) {
      try {
        previous = decodeURIComponent(key)
      } catch {
        throw new RequestError(400, 'Invalid category encoding')
      }
      if (previous.includes('\0'))
        throw new RequestError(400, 'Invalid category')
    }
    const name = body ? label(body.name) : null
    operation = (db) => changeCategory(db, stall, previous, name)
  }
  const result = await withOwner(owner.pool, subject, (db, stalls) => {
    if (!stalls.some((s) => s.stall_id === stall))
      throw new RequestError(404, 'Stall not found')
    return operation(db)
  })
  if (creating) res.statusCode = 201
  return result
}
