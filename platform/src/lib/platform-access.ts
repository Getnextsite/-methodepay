/**
 * Who runs the platform: PLATFORM_ADMIN_USER_IDS, comma separated.
 *
 * User IDs and not email addresses: sign-up does not confirm that an address
 * belongs to the person typing it, so an address on a list could be registered
 * by anyone. An ID exists only once its account does.
 */
export function isPlatformAdminId(userId: string, list = process.env.PLATFORM_ADMIN_USER_IDS ?? ''): boolean {
  return userId.length > 0 && list.split(',').map((s) => s.trim()).includes(userId);
}
