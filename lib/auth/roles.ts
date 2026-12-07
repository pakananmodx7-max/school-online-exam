export const ROLES = ["academic_admin", "teacher", "student"] as const;
export type Role = (typeof ROLES)[number];

export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value);
}

/** Landing area of each role. */
export function homeFor(role: Role): string {
  switch (role) {
    case "academic_admin":
      return "/admin";
    case "teacher":
      return "/teacher";
    case "student":
      return "/student";
  }
}

/** Which role may open a path. null = no role restriction. */
export function requiredRolesForPath(pathname: string): Role[] | null {
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return ["academic_admin"];
  if (pathname === "/teacher" || pathname.startsWith("/teacher/")) return ["teacher", "academic_admin"];
  if (pathname === "/student" || pathname.startsWith("/student/")) return ["student"];
  if (pathname.startsWith("/api/admin/")) return ["academic_admin"];
  if (pathname.startsWith("/api/teacher/")) return ["teacher", "academic_admin"];
  if (pathname.startsWith("/api/student/")) return ["student"];
  return null;
}
