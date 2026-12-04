/** Pure role check. The role strings mirror auth-svc's `user.roles` values. */

export const ADMIN_ROLES = ["admin", "ADMIN", "ROLE_ADMIN"] as const;

export function hasAdminRole(roles: readonly string[]): boolean {
  return roles.some((role) => ADMIN_ROLES.some((allowed) => allowed === role));
}
