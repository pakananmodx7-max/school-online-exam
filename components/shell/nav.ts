import type { IconName } from "@/components/ui/icons";

export type NavItem = { href: string; label: string; icon: IconName };
export type NavGroup = { title?: string; items: NavItem[] };

// Only pages that exist are listed.
export const ADMIN_NAV: NavGroup[] = [
  { items: [{ href: "/admin", label: "ภาพรวม", icon: "home" }] },
  {
    title: "ผู้ใช้และห้องเรียน",
    items: [
      { href: "/admin/users", label: "ผู้ใช้", icon: "users" },
      { href: "/admin/users/import", label: "นำเข้ารายชื่อนักเรียน", icon: "upload" },
      { href: "/admin/classrooms", label: "ห้องเรียน", icon: "classroom" },
    ],
  },
  {
    title: "ข้อสอบ",
    items: [
      { href: "/admin/exams", label: "อนุมัติและตารางสอบ", icon: "calendar" },
      { href: "/admin/control", label: "ควบคุมการสอบ", icon: "shield" },
      { href: "/admin/settings/exam-policy", label: "นโยบายปลดล็อก", icon: "key" },
    ],
  },
  {
    title: "รายงานและการตรวจสอบ",
    items: [
      { href: "/teacher/reports", label: "รายงานคะแนน", icon: "clipboard" },
      { href: "/admin/audit", label: "บันทึกการใช้งาน", icon: "shield" },
    ],
  },
  { title: "ข้อมูลพื้นฐาน", items: [{ href: "/admin/subjects", label: "รายวิชา", icon: "book" }] },
  { title: "มุมมองอื่น", items: [{ href: "/teacher", label: "หน้าของครู", icon: "clipboard" }] },
];

export function teacherNav(isAdmin: boolean): NavGroup[] {
  const groups: NavGroup[] = [
    { items: [{ href: "/teacher", label: "ภาพรวม", icon: "home" }] },
    {
      title: "ข้อสอบ",
      items: [
        { href: "/teacher/exams", label: "ข้อสอบของฉัน", icon: "clipboard" },
        { href: "/teacher/questions", label: "คลังข้อสอบ", icon: "book" },
        { href: "/teacher/questions/import", label: "นำเข้าข้อสอบ", icon: "upload" },
      ],
    },
    { title: "ผลสอบ", items: [{ href: "/teacher/reports", label: "รายงานคะแนน", icon: "clipboard" }] },
  ];
  if (isAdmin) groups.push({ title: "มุมมองอื่น", items: [{ href: "/admin", label: "ฝ่ายวิชาการ", icon: "shield" }] });
  return groups;
}

/** The item whose href is the longest prefix of the current path. */
export function activeHref(groups: NavGroup[], pathname: string): string | null {
  let best: string | null = null;
  for (const item of groups.flatMap((g) => g.items)) {
    const match = pathname === item.href || pathname.startsWith(item.href + "/");
    if (match && (!best || item.href.length > best.length)) best = item.href;
  }
  return best;
}
