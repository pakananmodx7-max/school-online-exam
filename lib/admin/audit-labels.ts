/** Thai wording for audit actions shown to the Academic Admin. */
const ACTIONS: Record<string, string> = {
  "auth.login": "เข้าสู่ระบบ",
  "auth.login_failed": "เข้าสู่ระบบไม่สำเร็จ",
  "auth.password_change": "เปลี่ยนรหัสผ่าน",
  "auth.password_reset": "รีเซ็ตรหัสผ่านให้ผู้ใช้",
  "profiles.insert": "สร้างบัญชีผู้ใช้",
  "profiles.update": "แก้ไขบัญชีผู้ใช้",
  "classrooms.insert": "สร้างห้องเรียน",
  "classrooms.update": "แก้ไขห้องเรียน",
  "classrooms.delete": "ลบห้องเรียน",
  "classroom_students.insert": "เพิ่มนักเรียนเข้าห้อง",
  "classroom_students.delete": "นำนักเรียนออกจากห้อง",
  "subjects.insert": "สร้างรายวิชา",
  "subjects.update": "แก้ไขรายวิชา",
  "subjects.delete": "ลบรายวิชา",
};

export function auditActionLabel(action: string): string {
  return ACTIONS[action] ?? action;
}
