import type { ExamScoreReport } from "@/lib/reports/types";
import { tableCls, tableWrap, tbodyCls, tdCls, thCls, theadCls } from "@/components/ui/styles";
import { absentLabel, fmt } from "./format";

export function ClassroomSummaryTable({ report }: { report: ExamScoreReport }) {
  const { exam, classrooms } = report;
  const heads = ["ห้อง", "นักเรียน", "เข้าสอบ", absentLabel(exam.exam_over), "ส่งแล้ว", "เฉลี่ย", "สูงสุด", "ต่ำสุด", "เฉลี่ยปรนัย", "เฉลี่ยอัตนัย"];
  return (
    <div className={tableWrap}>
      <table className={tableCls}>
        <caption className="sr-only">สรุปคะแนนรายห้อง</caption>
        <thead className={theadCls}>
          <tr>
            {heads.map((h) => (
              <th key={h} scope="col" className={thCls}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody className={tbodyCls}>
          {classrooms.map((c) => {
            const cells = [c.assigned, c.attended, c.absent, c.submitted, fmt(c.average), fmt(c.highest), fmt(c.lowest), fmt(c.auto_average), fmt(c.essay_average)];
            return (
              <tr key={c.classroom_id}>
                <td data-label="ห้อง" className={`${tdCls} min-w-[6rem] break-words font-medium`}>{c.classroom}</td>
                {cells.map((v, i) => (
                  <td key={i} data-label={heads[i + 1]} className={`${tdCls} tabular-nums`}>{v}</td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
