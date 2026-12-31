export function pickupMessage({ token, stall_name, pickup_reference, stage }) {
  const status =
    stage === 'collected' ? 'has been collected' : 'is ready for pickup'
  return (
    (token ? token + ' · ' : '') +
    'Your order from ' +
    stall_name +
    ' ' +
    status +
    '. Pickup reference: ' +
    pickup_reference
  )
}
