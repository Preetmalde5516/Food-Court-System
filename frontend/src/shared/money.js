export function minorUnits(input) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(input)) throw new Error('Invalid price')
  const [whole, fraction = ''] = input.split('.')
  return String(BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0')))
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
