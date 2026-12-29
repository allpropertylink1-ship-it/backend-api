export const PERMISSION_SECTIONS = {
  dashboard: { label: "Dashboard", readOnly: true },
  users: { label: "Users", readOnly: false },
  properties: { label: "Properties", readOnly: false },
  services: { label: "Services", readOnly: false },
  // Categories UI reuses the `services` key server-side (routes/admin/categories.ts).
  // Dedicated key reserved for a future split; do not enforce until routes migrate.
  categories: { label: "Service Categories", readOnly: false },
  agents: { label: "APL Representatives", readOnly: false },
  claims: { label: "Claims", readOnly: false },
  // Payouts UI reads GET /api/admin/claims?status=PAID, enforced via `claims`
  // (no dedicated payouts route). Key reserved for a future split.
  payouts: { label: "Payouts", readOnly: false },
  disputes: { label: "Disputes", readOnly: false },
  kyc: { label: "KYC Verification", readOnly: false },
  approvals: { label: "Approvals", readOnly: false },
  reports: { label: "Reports", readOnly: true },
  audit: { label: "Audit Log", readOnly: true },
  settings: { label: "Settings", readOnly: false },
  // Admin Accounts is server-gated to SUPER_ADMIN (routes/admin/admins.ts).
  // Key controls sidebar visibility only, never authorization.
  adminAccounts: { label: "Admin Accounts", readOnly: false },
  messages: { label: "Contact Messages", readOnly: false },
  reviews: { label: "Reviews", readOnly: false },
  issues: { label: "Issues Queue", readOnly: false },
  blog: { label: "Blog", readOnly: false },
  ads: { label: "Ads Manager", readOnly: false },
  socialInsights: { label: "Social Insights", readOnly: false },
} as const;

export type PermissionSection = keyof typeof PERMISSION_SECTIONS;

export type Permissions = Record<PermissionSection, { read: boolean; write: boolean }>;

export function hasPermission(
  permissions: Permissions | null | undefined,
  section: PermissionSection,
  action: "read" | "write"
): boolean {
  if (!permissions) return false;
  const perm = permissions[section];
  if (!perm) return false;
  if (action === "read") return perm.read;
  return perm.write;
}

export function defaultPermissions(): Permissions {
  const perms = {} as Permissions;
  for (const section of Object.keys(PERMISSION_SECTIONS)) {
    const key = section as PermissionSection;
    perms[key] = { read: false, write: false };
  }
  return perms;
}

export function allPermissions(): Permissions {
  const perms = {} as Permissions;
  for (const section of Object.keys(PERMISSION_SECTIONS)) {
    const key = section as PermissionSection;
    perms[key] = { read: true, write: true };
  }
  return perms;
}
