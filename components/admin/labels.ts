export const ROLE_LABEL = { academic_admin: "ฝ่ายวิชาการ", teacher: "ครู", student: "นักเรียน" } as const;
export type Role = keyof typeof ROLE_LABEL;
