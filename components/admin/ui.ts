export const inputCls =
  "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-200";
export const labelCls = "block text-sm font-medium";
export const btnPrimary =
  "rounded-md bg-blue-700 px-3 py-2 text-sm font-medium text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-60";
export const btnSecondary =
  "rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-60";
export const btnDanger =
  "rounded-md bg-red-700 px-3 py-2 text-sm font-medium text-white hover:bg-red-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600 disabled:opacity-60";
export const btnSmall =
  "rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800 hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-600 disabled:opacity-60";
export const btnSmallDanger =
  "rounded border border-red-300 bg-white px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-red-600 disabled:opacity-60";
export const tableWrap = "mt-4 overflow-x-auto rounded-lg border border-slate-200 bg-white";
export const thCls = "px-3 py-2 text-left text-xs font-semibold text-slate-600";
export const tdCls = "px-3 py-2 align-top text-sm";
export const errorCls = "rounded-md bg-red-50 px-3 py-2 text-sm text-red-700";
export const noticeCls = "rounded-md bg-green-50 px-3 py-2 text-sm text-green-800";
export const cardCls = "rounded-lg border border-slate-200 bg-white p-4";
export const ROLE_LABEL = { academic_admin: "ฝ่ายวิชาการ", teacher: "ครู", student: "นักเรียน" } as const;
export type Role = keyof typeof ROLE_LABEL;
