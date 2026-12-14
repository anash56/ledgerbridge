export function getRole(user) {
  return user?.role || user?.platformRole || 'TEAM_MEMBER'
}

export function getPermissions(user) {
  if (!user) return []
  const direct = user.permissions
  if (Array.isArray(direct)) return direct.map((item) => typeof item === 'string' ? item : item.code || item.permission)
  if (Array.isArray(user.userPermissions)) return user.userPermissions.map((item) => item.permission?.code || item.code).filter(Boolean)
  return []
}

export function canAccess(user, required = []) {
  if (!required.length) return true
  const role = getRole(user)
  if (role === 'PLATFORM_ADMIN' || role === 'CUSTOMER_ADMIN') return true
  const permissions = new Set(getPermissions(user))
  return required.every((permission) => permissions.has(permission))
}

export function canAccessAny(user, required = []) {
  if (!required.length) return true
  const role = getRole(user)
  if (role === 'PLATFORM_ADMIN' || role === 'CUSTOMER_ADMIN') return true
  const permissions = new Set(getPermissions(user))
  return required.some((permission) => permissions.has(permission))
}
