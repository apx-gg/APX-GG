/**
 * Backend boundary.
 *
 * Pages read the demonstration library directly for now. When Supabase is
 * added, account, profile, social, clip, and analysis calls belong here so
 * the screens can stay the same.
 *
 * Not connected:
 * - authentication
 * - database and user profiles
 * - friends and messaging
 * - communities
 * - clip uploads
 * - AI gameplay analysis
 */

export const services = {
  backend: 'not-connected' as const,
}
