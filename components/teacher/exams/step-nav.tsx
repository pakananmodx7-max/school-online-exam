import { Icon } from "@/components/ui/icons";

export const STEPS = ["ข้อมูลข้อสอบ", "เลือกข้อสอบ", "ตรวจเฉลย", "ห้องเรียนและเวลา", "ตรวจทานและส่งขออนุมัติ"] as const;

export function StepNav({ current, done, onGo }: { current: number; done: boolean[]; onGo: (i: number) => void }) {
  return (
    <nav aria-label="ขั้นตอนการสร้างข้อสอบ">
      <ol className="grid gap-2 sm:grid-cols-5">
        {STEPS.map((title, i) => {
          const active = current === i;
          return (
            <li key={title} className="min-w-0">
              <button
                type="button"
                onClick={() => onGo(i)}
                aria-current={active ? "step" : undefined}
                className={`flex min-h-11 w-full min-w-0 items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm font-medium ${
                  active ? "border-brand-700 bg-brand-50 text-brand-900" : "border-line bg-surface hover:bg-slate-50"
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs ${
                    done[i] ? "bg-success-700 text-white" : active ? "bg-brand-700 text-white" : "bg-slate-200 text-slate-700"
                  }`}
                >
                  {done[i] ? <Icon name="check" className="size-4" /> : i + 1}
                </span>
                <span className="min-w-0 break-words">{title}</span>
                {done[i] ? <span className="sr-only">(ครบแล้ว)</span> : null}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
