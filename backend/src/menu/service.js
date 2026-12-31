import { RequestError } from '../http.js'
import { ownerTransaction } from '../auth/owner.js'

export async function withOwner(pool, subject, operation) {
  try {
    // A concurrent edit must not overwrite fields from a stale PATCH snapshot.
    return await ownerTransaction(
      pool,
      subject,
      async (db) => {
        const { rows } = await db.query(
          'SELECT *,ordering.kitchen(stall_id,NULL) AS kitchen,ordering.scoped_diet(stall_id,NULL) AS diet, ordering.owner_logo(stall_id) AS logo FROM ordering.menu_stalls()',
        )
        return operation(db, rows)
      },
      { repeatable: true },
    )
  } catch (error) {
    if (error.code === '23505')
      throw new RequestError(409, 'Category already exists')
    if (error.code === '23503')
      throw new RequestError(409, 'Move items out of this category first')
    if (['40001', '40P01'].includes(error.code))
      throw new RequestError(409, 'Menu changed; refresh and retry')
    throw error
  }
}

export async function listMenu(db, stalls) {
  const { rows: categories } = await db.query(
    'SELECT * FROM ordering.categories() ORDER BY name',
  )
  const { rows: items } = await db.query(
    'SELECT * FROM ordering.owner_menu() ORDER BY category,name,id',
  )
  const feedback = (await db.query('SELECT * FROM ordering.feedback()')).rows
  return {
    stalls: stalls.map((stall) => ({
      ...stall,
      feedback,
      categories: categories
        .filter((c) => c.stall_id === stall.stall_id)
        .map((c) => c.name),
      items: items.filter((i) => i.stall_id === stall.stall_id),
    })),
  }
}

export async function changeCategory(db, stall, previous, name) {
  const {
    rows: [result],
  } =
    name === null
      ? await db.query('SELECT ordering.remove_category($1,$2) AS saved', [
          stall,
          previous,
        ])
      : await db.query('SELECT ordering.save_category($1,$2,$3) AS saved', [
          stall,
          previous,
          name,
        ])
  if (!result.saved) {
    if (previous === null)
      throw new RequestError(409, 'Category already exists')
    throw new RequestError(404, 'Category not found')
  }
  return name === null ? { removed: previous } : { name }
}

export async function saveItem(db, stall, id, changes) {
  const get = async (key) =>
    (
      await db.query(
        'SELECT * FROM ordering.owner_menu() WHERE stall_id=$1 AND id=$2',
        [stall, key],
      )
    ).rows[0]
  const current = id
    ? await get(id)
    : { category: null, description: null, available: true }
  if (!current) throw new RequestError(404, 'Item not found')
  const item = { ...current, ...changes }
  const {
    rows: [saved],
  } = await db.query('SELECT ordering.save_item($1,$2,$3,$4,$5,$6,$7) AS id', [
    stall,
    id,
    item.name,
    item.category,
    item.description,
    item.price_minor,
    item.available,
  ])
  if (!saved.id) throw new RequestError(404, 'Item not found')
  if ('preparations' in changes)
    await db.query('SELECT ordering.classify($1,$2)', [
      saved.id,
      JSON.stringify(changes.preparations),
    ])
  if ('minutes' in changes)
    await db.query('SELECT ordering.item_time($1,$2)', [
      saved.id,
      changes.minutes,
    ])
  if ('extras' in changes)
    await db.query('SELECT ordering.extras($1,$2)', [
      saved.id,
      JSON.stringify(changes.extras),
    ])
  if ('translations' in changes)
    await db.query('SELECT ordering.translate_item($1,$2)', [
      saved.id,
      changes.translations,
    ])
  return get(saved.id)
}
