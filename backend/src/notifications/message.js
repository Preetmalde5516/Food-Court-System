export function pickupMessage({ stall_name, pickup_reference, stage }) {
  const status = stage === 'collected' ? 'has been collected' : 'is ready for pickup'
  return 'Your order from ' + stall_name + ' ' + status + '. Pickup reference: ' + pickup_reference
}
