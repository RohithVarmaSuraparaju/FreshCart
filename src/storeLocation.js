// Single source of truth for "where the store is" — used by the backend API
// and mirrored on the live delivery map so the two never drift apart.
// This is a demo fixture, not a real warehouse address.
const STORE_LOCATION = {
  lat: 30.2672,
  lng: -97.7431,
  label: 'FreshCart Market — Downtown',
};

module.exports = { STORE_LOCATION };
