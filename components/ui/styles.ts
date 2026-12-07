/**
 * Class strings of the design system. Components in components/ui use these;
 * feature code should prefer the components and use these only for native
 * elements that have no component (e.g. a bare <table>).
 */

const control =
  "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60";

export const buttonVariants = {
  primary: `${control} bg-brand-700 text-white hover:bg-brand-800`,
  secondary: `${control} border border-slate-300 bg-surface text-ink hover:bg-slate-50`,
  danger: `${control} bg-danger-700 text-white hover:bg-danger-800`,
  dangerOutline: `${control} border border-danger-200 bg-surface text-danger-700 hover:bg-danger-50`,
  ghost: `${control} text-brand-700 hover:bg-brand-50`,
} as const;

export const buttonSizes = {
  // Heights follow touch-target guidance: 44px default, 36px only in dense tables.
  md: "min-h-11 px-4 text-base",
  sm: "min-h-9 px-3 text-sm",
  lg: "min-h-12 px-6 text-lg",
} as const;

export const inputCls =
  "mt-1 block w-full min-h-11 rounded-lg border border-slate-300 bg-surface px-3 text-base text-ink placeholder:text-slate-400 focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-200 disabled:bg-slate-100";
export const labelCls = "block text-sm font-medium text-ink";
export const hintCls = "mt-1 text-sm text-ink-muted";

export const cardCls = "rounded-xl border border-line bg-surface p-4 shadow-xs sm:p-5";

export const tableWrap = "relative overflow-x-auto rounded-xl border border-line bg-surface";
// `table-stack` turns each row into a labelled card below 768px (see globals.css);
// cells need a data-label with their column name.
export const tableCls = "table-stack w-full text-left";
export const theadCls = "border-b border-line bg-slate-50";
export const thCls = "whitespace-nowrap px-4 py-3 text-sm font-semibold text-ink-muted";
export const tdCls = "px-4 py-3 align-middle text-sm";
export const tbodyCls = "divide-y divide-slate-100";

export const errorCls = "rounded-lg border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-800";
export const successCls = "rounded-lg border border-success-200 bg-success-50 px-4 py-3 text-sm text-success-800";
export const pendingCls = "rounded-lg border border-pending-200 bg-pending-50 px-4 py-3 text-sm text-pending-800";
