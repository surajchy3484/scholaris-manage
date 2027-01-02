import { getAcademicYear } from "@/lib/academic-year";
import { getAccessToken } from "@/lib/app-access";
import { activeReportRoster, schoolStudentCounts } from "@/lib/overall-student-counts";
import { overallReportActivity } from "@/lib/overall-report.functions";
import { VisualAnalytics, useVisualAnalytics } from "@/components/exam/visual-analytics";
import { useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Download, FileText, Printer, Search } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RequireModule } from "@/components/require-module";
import {
  avg,
  buildClassReports,
  buildSchoolReports,
  examDataQueryOptions,
  performanceStatus,
  type StudentReport,
} from "@/lib/exam";

export const Route = createFileRoute("/overall-report")({
  head: () => ({
    meta: [
      { title: "Overall Report — SchoolRise" },
      {
        name: "description",
        content: "School, class, student, assessment and overall performance reports.",
      },
    ],
  }),
  component: () => (
    <RequireModule module="exam_report">
      <OverallReport />
    </RequireModule>
  ),
});

type Mode = "overall" | "school" | "class" | "student" | "assessment";

const modeOptions: { value: Mode; label: string; description: string }[] = [
  { value: "overall", label: "Overall Summary", description: "All-school performance overview" },
  { value: "school", label: "School-wise Report", description: "Compare schools and averages" },
  { value: "class", label: "Class-wise Report", description: "Compare classes and divisions" },
  {
    value: "student",
    label: "Individual Student Report",
    description: "Download the complete marksheet",
  },
  { value: "assessment", label: "Assessment-wise Report", description: "Compare ICA, MCA and FCA" },
];

const ASSESSMENT_TOTALS = { ICA: 10, MCA: 20, FCA: 20 } as const;

type AssessmentName = keyof typeof ASSESSMENT_TOTALS;

function marksAndPercentage(value: number | null, total: number) {
  if (value == null) return { marks: null, percentage: null };
  // Scores at or below the assessment total are raw marks (ICA 4 means 4/10).
  // Values above the total are legacy percentage scores and are converted for
  // display so older imported records remain compatible.
  const marks =
    value <= total ? Math.max(0, value) : (Math.max(0, Math.min(100, value)) / 100) * total;
  const percentage = Math.round((marks / total) * 1000) / 10;
  return {
    marks: Math.round(marks * 10) / 10,
    percentage,
  };
}

function studentPercentage(student: StudentReport) {
  const values = (
    [
      [student.ica, ASSESSMENT_TOTALS.ICA],
      [student.mca, ASSESSMENT_TOTALS.MCA],
      [student.fca, ASSESSMENT_TOTALS.FCA],
    ] as const
  )
    .map(([value, total]) => marksAndPercentage(value, total).percentage)
    .filter((value): value is number => value != null);
  return values.length ? avg(values) : 0;
}

function studentRank(student: StudentReport | undefined, students: StudentReport[]) {
  if (!student) return null;
  const peers = students
    .filter(
      (s) =>
        s.school_id === student.school_id &&
        s.class === student.class &&
        s.division === student.division,
    )
    .sort((a, b) => studentPercentage(b) - studentPercentage(a));
  const index = peers.findIndex((s) => s.id === student.id);
  return index < 0 ? null : index + 1;
}

function grade(value: number) {
  if (value >= 90) return "A+";
  if (value >= 80) return "A";
  if (value >= 70) return "B+";
  if (value >= 60) return "B";
  if (value >= 50) return "C";
  if (value >= 40) return "D";
  return "E";
}

function escapeHtml(value: unknown) {
  return String(value ?? "—")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function reportShell(title: string, body: string) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>
  @page{size:A4;margin:11mm}body{font-family:Arial,sans-serif;color:#333333;font-size:11px;line-height:1.4;background:#F4F8F5}.report-frame{border:2px solid #17764C;border-radius:16px;padding:18px;background:#fff;box-shadow:inset 0 0 0 5px #EDF5EF}.brand{display:flex;align-items:center;gap:14px;border:1px solid #CFE3D5;border-left:7px solid #17764C;border-radius:12px;padding:10px 14px;background:linear-gradient(110deg,#EDF5EF,#F4F8F5);position:relative}.brand:after{content:"";position:absolute;left:0;right:0;bottom:-5px;height:3px;border-radius:4px;background:linear-gradient(90deg,#17764C,#333333,#5C9972,#84AC91,#17764C)}h1{font-size:22px;margin:0 0 3px;color:#17764C}h2{font-size:15px;border:1px solid #CFE3D5;border-left:6px solid #17764C;border-radius:8px;padding:7px 10px;margin:20px 0 8px;color:#17764C;background:linear-gradient(90deg,#EDF5EF,#fff)}.reap-logo{width:66px;height:66px;border-radius:50%;object-fit:cover;object-position:center}.logo{width:58px;height:58px;border:2px solid #17764C;border-radius:50%;display:grid;place-items:center;color:#17764C;font-size:16px;font-weight:800}.muted{color:#667085}.meta{margin:10px 0 16px}.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:8px 18px}.field{border:1px solid #D9E5DC;border-left:4px solid #2A9463;border-radius:7px;padding:7px 9px;background:#F9FCFA}.field b{display:inline-block;min-width:120px;color:#17764C}.summary{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}.stat{border:1px solid #CFE3D5;border-top:4px solid #17764C;border-radius:9px;padding:10px;text-align:center;background:#F7FAF8}.stat:nth-child(2){border-top-color:#2A9463}.stat:nth-child(3){border-top-color:#5C9972}.stat:nth-child(4){border-top-color:#84AC91}.stat:nth-child(5){border-top-color:#17764C}.stat b{display:block;font-size:17px;color:#17764C}table{width:100%;border-collapse:separate;border-spacing:0;margin:9px 0 16px;border:1px solid #b8c5d9;border-radius:9px;overflow:hidden}th{background:linear-gradient(100deg,#17764C,#333333);color:white;text-align:left}th,td{border-right:1px solid #d8e0ec;border-bottom:1px solid #d8e0ec;padding:7px}th:last-child,td:last-child{border-right:0}tr:last-child td{border-bottom:0}tr:nth-child(even){background:#F4F8F5}.right{text-align:right}.footer{margin-top:20px;border-top:1px solid #d8dee9;padding-top:10px;color:#667085;font-size:10px}.signature{border:1px dashed #94a3b8;border-radius:9px;min-height:60px;padding:10px;background:#fffdf5}
  </style></head><body><div class="report-frame"><div class="brand"><img class="reap-logo" src="/reap-logo-circle.png" alt="REAP logo"><div><h1>${escapeHtml(title)}</h1><div class="muted">SchoolRise · Student Learning &amp; Performance Management System</div></div></div>${body}<div class="footer">This is a computer-generated report. Academic Year: ${escapeHtml(getAcademicYear() ?? "Current")} · REAP / SchoolRise</div></div></body></html>`;
}

function downloadWord(filename: string, html: string) {
  const blob = new Blob([html], { type: "application/msword" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${filename}.doc`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function downloadPdf(title: string, html: string) {
  const popup = window.open("", "_blank", "width=1000,height=800");
  if (!popup) {
    toast.error("Allow pop-ups to download the PDF.");
    return;
  }
  popup.document.write(html);
  popup.document.close();
  popup.document.title = title;
  popup.focus();
  const images = Array.from(popup.document.images);
  const imageReady = images.map((image) =>
    image.complete
      ? Promise.resolve()
      : new Promise<void>((resolve) => {
          image.addEventListener("load", () => resolve(), { once: true });
          image.addEventListener("error", () => resolve(), { once: true });
        }),
  );
  Promise.all(imageReady).then(() => {
    setTimeout(() => popup.print(), 150);
  });
}

function table(headers: string[], rows: (string | number)[][]) {
  return `<table><thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead><tbody>${rows
    .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`)
    .join("")}</tbody></table>`;
}

function OverallReport() {
  const [mode, setMode] = useState<Mode>("overall");
  const [schoolId, setSchoolId] = useState("all");
  const [classKey, setClassKey] = useState("all");
  const [studentId, setStudentId] = useState("");
  const [studentPreviewOpen, setStudentPreviewOpen] = useState(false);
  const [search, setSearch] = useState("");
  const { data, isLoading, error } = useQuery({
    ...examDataQueryOptions(),
  });

  const schools = data?.schools ?? [];
  const roster = useMemo(
    () => activeReportRoster(data?.students ?? [], data?.schools ?? [], getAcademicYear()),
    [data],
  );
  const students = roster.students;
  const activity = useQuery({
    queryKey: ["overall-report-activity", getAcademicYear()],
    queryFn: () =>
      overallReportActivity({ data: { token: getAccessToken(), academicYear: getAcademicYear() } }),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const classes = useMemo(
    () =>
      [
        ...new Set(
          students
            .filter((s) => schoolId === "all" || s.school_id === schoolId)
            .map((s) => `${s.class}|${s.division}`),
        ),
      ].sort(),
    [students, schoolId],
  );
  const selectedSchool = schools.find((s) => s.id === schoolId);
  const visibleStudents = students.filter((s) => {
    const matchesSchool = schoolId === "all" || s.school_id === schoolId;
    const matchesClass = classKey === "all" || `${s.class}|${s.division}` === classKey;
    const needle = search.trim().toLowerCase();
    const matchesSearch =
      !needle ||
      [s.name, s.student_code, s.class, s.division, s.school_name].some((v) =>
        String(v).toLowerCase().includes(needle),
      );
    return matchesSchool && matchesClass && matchesSearch;
  });
  const selectedStudent = visibleStudents.find((s) => s.id === studentId) ?? visibleStudents[0];

  const selectedSchools = schools.filter((s) => schoolId === "all" || s.id === schoolId);
  const reports = buildSchoolReports({ schools: selectedSchools, students: visibleStudents });
  const schoolCounts = schoolStudentCounts(
    selectedSchools,
    visibleStudents,
    activity.data?.sessions ?? [],
    activity.data?.assessments ?? [],
    classKey,
  );
  const schoolTableHeaders = [
    "School Name",
    "Location",
    "Total Students",
    "Classes",
    "Sessions",
    "Assessments",
  ];
  const schoolTableRows = schoolCounts.map((r) => [
    r.school.name,
    r.school.location,
    r.totalStudents,
    r.classes,
    activity.data ? r.sessions : "—",
    activity.data ? r.assessments : "—",
  ]);
  const classReports = useMemo(() => buildClassReports(visibleStudents), [visibleStudents]);

  const analytics = useVisualAnalytics({
    students: visibleStudents,
    schools: selectedSchools,
    schoolId,
    schoolName: selectedSchool?.name ?? "",
    classKey,
    studentId: selectedStudent?.id ?? "",
    mode,
  });
  const analyticsRequired = mode === "class" || mode === "school" || mode === "student";
  const exportDisabled =
    (analyticsRequired && !analytics.ready) ||
    ((mode === "overall" || mode === "school") && !activity.data);

  const buildReport = () => {
    const schoolRows = reports.filter((r) => schoolId === "all" || r.school.id === schoolId);
    const base = visibleStudents;
    const total = base.length;
    const body = (() => {
      if (mode === "student")
        return (
          studentHtml(selectedStudent, students, studentRank(selectedStudent, students)) +
          analytics.html
        );
      if (mode === "class" || (mode === "school" && schoolId !== "all")) return analytics.html;
      if (mode === "school") {
        return (
          analytics.html +
          `<h2>ICA / MCA / FCA Summary</h2>${table(
            ["School", "Students", "Attendance %", "ICA", "MCA", "FCA", "Overall %", "Grade"],
            schoolRows.map((r) => [
              r.school.name,
              r.students,
              r.attendance,
              r.ica,
              r.mca,
              r.fca,
              r.performance,
              grade(r.performance),
            ]),
          )}`
        );
      }
      if (mode === "assessment") {
        return `<h2>ASSESSMENT-WISE REPORT</h2>${table(
          ["Assessment", "Students with Score", "Average Score", "Grade"],
          (["ICA", "MCA", "FCA"] as const).map((type) => {
            const values = base
              .map((s) => s[type.toLowerCase() as "ica" | "mca" | "fca"])
              .filter((v): v is number => v != null);
            const value = avg(values);
            return [type, values.length, value, grade(value)];
          }),
        )}`;
      }
      const attendance = avg(base.map((s) => s.attendance_pct));
      const ica = avg(base.filter((s) => s.ica != null).map((s) => s.ica as number));
      const mca = avg(base.filter((s) => s.mca != null).map((s) => s.mca as number));
      const fca = avg(base.filter((s) => s.fca != null).map((s) => s.fca as number));
      const performance = avg(base.map((s) => s.performance));
      return `<h2>OVERALL SUMMARY</h2><div class="summary"><div class="stat"><b>${selectedSchools.length}</b>Schools</div><div class="stat"><b>${total}</b>Students</div><div class="stat"><b>${attendance}%</b>Attendance</div><div class="stat"><b>${ica}%</b>ICA Average</div><div class="stat"><b>${performance}%</b>Overall</div></div>${table(
        ["Metric", "Value", "Grade"],
        [
          ["ICA Average", ica, grade(ica)],
          ["MCA Average", mca, grade(mca)],
          ["FCA Average", fca, grade(fca)],
          ["Overall Performance", performance, grade(performance)],
        ],
      )}`;
    })();
    return reportShell(
      modeOptions.find((m) => m.value === mode)?.label ?? "Overall Report",
      (mode === "overall" || mode === "school"
        ? `<h2>Schools</h2>${table(schoolTableHeaders, schoolTableRows)}`
        : "") + body,
    ).replace(
      'src="/reap-logo-circle.png"',
      `src="${window.location.origin}/reap-logo-circle.png"`,
    );
  };

  if (isLoading) return <div className="mx-auto max-w-7xl px-4 py-12">Loading reports…</div>;
  if (error)
    return (
      <div className="mx-auto max-w-7xl px-4 py-12 text-destructive">
        Unable to load report data. Please check the database connection.
      </div>
    );

  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6">
      <header>
        <div className="flex flex-wrap items-center gap-3">
          <img
            src="/reap-logo-circle.png"
            alt="REAP"
            className="h-12 w-12 shrink-0 rounded-full object-cover"
          />
          <div>
            <h1 className="font-display text-3xl font-bold">Overall Report</h1>
            <p className="text-sm text-muted-foreground">
              Five report formats with REAP-branded Word and PDF downloads.
            </p>
          </div>
        </div>
      </header>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {modeOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => setMode(option.value)}
            className={`rounded-xl border p-4 text-left transition ${mode === option.value ? "border-primary bg-primary/10 shadow-soft" : "border-border/60 bg-card hover:border-primary/50"}`}
          >
            <p className="font-semibold">{option.label}</p>
            <p className="mt-1 text-xs text-muted-foreground">{option.description}</p>
          </button>
        ))}
      </section>

      <Card className="grid gap-3 border-border/60 p-4 shadow-soft lg:grid-cols-[1fr_1fr_1fr_auto_auto]">
        <Select
          value={schoolId}
          onValueChange={(value) => {
            setSchoolId(value);
            setClassKey("all");
            setStudentId("");
            setStudentPreviewOpen(false);
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder="All schools" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All schools</SelectItem>
            {schools.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={classKey} onValueChange={setClassKey}>
          <SelectTrigger>
            <SelectValue placeholder="All classes" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All classes</SelectItem>
            {classes.map((key) => {
              const [cls, division] = key.split("|");
              return (
                <SelectItem key={key} value={key}>
                  Class {cls} · {division}
                </SelectItem>
              );
            })}
          </SelectContent>
        </Select>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search students..."
            className="pl-9"
          />
        </div>
        <Button
          disabled={exportDisabled}
          variant="outline"
          onClick={() => downloadWord("schoolrise-report", buildReport())}
        >
          <FileText className="h-4 w-4" /> Word
        </Button>
        <Button
          disabled={exportDisabled}
          onClick={() => downloadPdf("SchoolRise Report", buildReport())}
        >
          <Printer className="h-4 w-4" /> PDF
        </Button>
      </Card>

      {mode === "student" && (
        <Card className="border-border/60 p-4 shadow-soft">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Student marksheet
              </p>
              <p className="font-semibold">{selectedStudent?.name ?? "Select a student"}</p>
            </div>
            <Select
              value={selectedStudent?.id ?? ""}
              onValueChange={(value) => {
                setStudentId(value);
                setStudentPreviewOpen(true);
              }}
            >
              <SelectTrigger className="w-full sm:w-80">
                <SelectValue placeholder="Choose student" />
              </SelectTrigger>
              <SelectContent>
                {visibleStudents.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name} · {s.class} · {s.school_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {visibleStudents.length === 0 ? (
              <p className="col-span-full rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                No students match the selected school, class, or search.
              </p>
            ) : (
              visibleStudents.map((student) => (
                <button
                  key={student.id}
                  type="button"
                  onClick={() => {
                    setStudentId(student.id);
                    setStudentPreviewOpen(true);
                  }}
                  className={`rounded-xl border p-4 text-left transition hover:-translate-y-0.5 hover:border-primary hover:shadow-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selectedStudent?.id === student.id ? "border-primary bg-primary/10 shadow-soft" : "border-border/60 bg-card"}`}
                >
                  <p className="font-semibold">{student.name}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {student.student_code} · Roll {student.roll_number}
                  </p>
                  <div className="mt-3 flex items-center justify-between text-xs">
                    <span>
                      Class {student.class} · {student.division}
                    </span>
                    <span className="font-semibold text-primary">Open marksheet →</span>
                  </div>
                </button>
              ))
            )}
          </div>
        </Card>
      )}

      {mode === "student" && selectedStudent && (
        <Dialog open={studentPreviewOpen} onOpenChange={setStudentPreviewOpen}>
          <DialogContent className="max-h-[94vh] max-w-6xl overflow-y-auto p-3 sm:p-6">
            <DialogHeader className="sr-only">
              <DialogTitle>{selectedStudent.name} performance marksheet</DialogTitle>
              <DialogDescription>Student performance preview and PDF download.</DialogDescription>
            </DialogHeader>
            <StudentPreview
              student={selectedStudent}
              allStudents={students}
              onDownloadPdf={() =>
                exportDisabled
                  ? toast.info("Wait for analytics to load before exporting.")
                  : downloadPdf("Student Performance Report", buildReport())
              }
            />
          </DialogContent>
        </Dialog>
      )}

      {roster.duplicateRows > 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          {roster.duplicateRows} duplicate student record(s) excluded from counts. Review duplicate
          Student IDs in the student list.
        </p>
      )}
      {(mode === "overall" || mode === "school") && (
        <>
          <p className="text-sm text-muted-foreground">
            Academic Year: {getAcademicYear() ?? "Current"} · Total Students:{" "}
            {visibleStudents.length} · Active enrollments
          </p>
          {activity.error && (
            <p role="alert" className="text-sm text-destructive">
              Session and assessment counts could not load. Student totals remain available.
            </p>
          )}
          <PreviewTable title="Schools" headers={schoolTableHeaders} rows={schoolTableRows} />
        </>
      )}
      <VisualAnalytics analytics={analytics} />

      {(!analyticsRequired || (mode === "school" && schoolId === "all")) && (
        <ReportPreview
          mode={mode}
          reports={reports}
          classReports={classReports}
          students={visibleStudents}
          selectedSchool={selectedSchool?.name}
        />
      )}
    </main>
  );
}

function ReportPreview({
  mode,
  reports,
  classReports,
  students,
  selectedSchool,
}: {
  mode: Mode;
  reports: ReturnType<typeof buildSchoolReports>;
  classReports: ReturnType<typeof buildClassReports>;
  students: StudentReport[];
  selectedSchool?: string;
}) {
  if (mode === "student") return null;
  if (mode === "school")
    return (
      <PreviewTable
        title="ICA / MCA / FCA Summary"
        headers={["School", "Students", "Attendance", "ICA", "MCA", "FCA", "Overall", "Grade"]}
        rows={reports
          .filter((r) => !selectedSchool || r.school.name === selectedSchool)
          .map((r) => [
            r.school.name,
            r.students,
            `${r.attendance}%`,
            r.ica,
            r.mca,
            r.fca,
            `${r.performance}%`,
            grade(r.performance),
          ])}
      />
    );
  if (mode === "class")
    return (
      <PreviewTable
        title="Class-wise Report"
        headers={[
          "Class",
          "Division",
          "Students",
          "Attendance",
          "ICA",
          "MCA",
          "FCA",
          "Overall",
          "Grade",
        ]}
        rows={classReports.map((r) => [
          r.class,
          r.division,
          r.students,
          `${r.attendance}%`,
          r.ica,
          r.mca,
          r.fca,
          `${r.performance}%`,
          grade(r.performance),
        ])}
      />
    );
  if (mode === "assessment")
    return (
      <PreviewTable
        title="Assessment-wise Report"
        headers={["Assessment", "Students", "Average", "Grade"]}
        rows={(["ica", "mca", "fca"] as const).map((type) => {
          const values = students.map((s) => s[type]).filter((v): v is number => v != null);
          const value = avg(values);
          return [type.toUpperCase(), values.length, `${value}%`, grade(value)];
        })}
      />
    );
  const performance = avg(students.map((s) => s.performance));
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
      <Metric label="Schools" value={new Set(students.map((s) => s.school_id)).size} />
      <Metric label="Students" value={students.length} />
      <Metric label="Attendance" value={`${avg(students.map((s) => s.attendance_pct))}%`} />
      <Metric label="Overall" value={`${performance}%`} />
      <Metric label="Grade" value={grade(performance)} />
    </div>
  );
}

function PreviewTable({
  title,
  headers,
  rows,
}: {
  title: string;
  headers: string[];
  rows: (string | number)[][];
}) {
  return (
    <Card className="overflow-x-auto border-border/60 p-4 shadow-soft">
      <h2 className="mb-4 font-display text-xl font-semibold">{title}</h2>
      <table className="w-full min-w-[720px] border-collapse text-sm">
        <thead>
          <tr>
            {headers.map((h) => (
              <th
                key={h}
                className="border border-border bg-primary px-3 py-2 text-left text-primary-foreground"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="odd:bg-muted/30">
              {row.map((cell, j) => (
                <td key={j} className="border border-border px-3 py-2">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
function Metric({ label, value }: { label: string; value: string | number }) {
  return (
    <Card className="border-border/60 p-5 shadow-soft">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {label}
      </p>
      <p className="mt-2 text-2xl font-bold text-primary">{value}</p>
    </Card>
  );
}
function StudentPreview({
  student,
  allStudents,
  onDownloadPdf,
}: {
  student?: StudentReport;
  allStudents: StudentReport[];
  onDownloadPdf: () => void;
}) {
  if (!student)
    return (
      <Card className="p-8 text-center text-muted-foreground">
        Choose a student to preview the marksheet.
      </Card>
    );
  const scores = [
    ["ICA", student.ica, ASSESSMENT_TOTALS.ICA],
    ["MCA", student.mca, ASSESSMENT_TOTALS.MCA],
    ["FCA", student.fca, ASSESSMENT_TOTALS.FCA],
  ] as const;
  const converted = scores.map(
    ([name, value, max]) => [name, marksAndPercentage(value, max), max] as const,
  );
  const total = converted.reduce((sum, [, result]) => sum + (result.marks ?? 0), 0);
  const rank = studentRank(student, allStudents);
  return (
    <Card className="relative overflow-hidden rounded-2xl border-2 border-primary/40 bg-gradient-to-br from-card via-card to-primary/5 p-4 shadow-elegant before:absolute before:inset-2 before:rounded-xl before:border before:border-primary/15 sm:p-6">
      <div className="relative z-10 grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 rounded-xl border border-primary/20 border-b-4 border-b-dashboard-emerald bg-gradient-to-r from-primary/5 via-card to-dashboard-emerald/10 p-3 sm:flex sm:p-4">
        <img
          src="/reap-logo-circle.png"
          alt="REAP logo"
          className="h-12 w-12 shrink-0 rounded-full object-cover sm:h-14 sm:w-14"
        />
        <div className="min-w-0 flex-1">
          <h2 className="break-words font-display text-lg font-bold sm:text-2xl">
            STUDENT PERFORMANCE MARKSHEET
          </h2>
          <p className="text-sm text-muted-foreground">
            Academic Year: {getAcademicYear() ?? "2026"} · SchoolRise
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          onClick={onDownloadPdf}
          className="col-span-2 w-full sm:w-auto sm:shrink-0"
        >
          <Printer className="h-4 w-4" /> Download PDF
        </Button>
      </div>
      <div className="relative z-10 mt-6 grid gap-3 rounded-xl border border-dashboard-emerald/20 bg-dashboard-emerald/5 p-3 sm:grid-cols-2">
        <Info label="School Name" value={student.school_name} />
        <Info label="Student Name" value={student.name} />
        <Info label="Student ID" value={student.student_code} />
        <Info label="Roll No." value={student.roll_number} />
        <Info label="Class" value={student.class} />
        <Info label="Section / Division" value={student.division} />
      </div>
      <h3 className="relative z-10 mt-7 rounded-lg border border-dashboard-emerald/20 border-l-4 border-l-dashboard-emerald bg-dashboard-emerald/5 px-3 py-2 font-display text-lg font-semibold text-primary">
        ACADEMIC PERFORMANCE
      </h3>
      <div
        className="relative z-10 mt-3 overflow-x-auto rounded-xl"
        role="region"
        aria-label="Assessment marks"
        tabIndex={0}
      >
        <table className="w-full min-w-[34rem] border-collapse rounded-xl border-2 border-primary/20 text-sm">
          <thead>
            <tr>
              <th className="border border-border bg-primary px-3 py-2 text-left text-primary-foreground">
                Sr. No.
              </th>
              <th className="border border-border bg-primary px-3 py-2 text-left text-primary-foreground">
                Subject / Assessment
              </th>
              <th className="border border-border bg-primary px-3 py-2 text-right text-primary-foreground">
                Total Marks
              </th>
              <th className="border border-border bg-primary px-3 py-2 text-right text-primary-foreground">
                Marks Obtained
              </th>
              <th className="border border-border bg-primary px-3 py-2 text-right text-primary-foreground">
                Percentage
              </th>
            </tr>
          </thead>
          <tbody>
            {converted.map(([name, result, max], index) => (
              <tr key={name}>
                <td className="border border-border px-3 py-2">{index + 1}</td>
                <td className="border border-border px-3 py-2">{name}</td>
                <td className="border border-border px-3 py-2 text-right">{max}</td>
                <td className="border border-border px-3 py-2 text-right">
                  {result.marks ?? "—"}
                </td>
                <td className="border border-border px-3 py-2 text-right">
                  {result.percentage == null ? "—" : `${result.percentage}%`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="relative z-10 mt-5 grid grid-cols-2 gap-3 rounded-xl border border-dashboard-emerald/20 bg-dashboard-emerald/5 p-3 sm:grid-cols-3 lg:grid-cols-5">
        <Metric label="Total Marks" value="50" />
        <Metric label="Obtained" value={total} />
        <Metric label="Percentage" value={`${studentPercentage(student)}%`} />
        <Metric label="Overall Grade" value={grade(studentPercentage(student))} />
        <Metric label="Status" value={performanceStatus(studentPercentage(student))} />
      </div>
      <p className="relative z-10 mt-6 rounded-xl border border-emerald-200 border-l-4 border-l-emerald-500 bg-emerald-50/60 p-4 text-sm">
        <b>Overall Performance:</b> {performanceStatus(studentPercentage(student))}
        <br />
        <b>Class / Section Rank:</b> {rank ? `${rank}` : "—"}
      </p>
    </Card>
  );
}
function Info({ label, value }: { label: string; value: string | number | null }) {
  return (
    <div className="min-w-0 rounded-md border border-border/60 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="break-words font-medium">{value || "—"}</p>
    </div>
  );
}
function studentHtml(
  student: StudentReport | undefined,
  allStudents: StudentReport[],
  rank: number | null,
) {
  if (!student) return "<h2>INDIVIDUAL STUDENT REPORT</h2><p>No student selected.</p>";
  const scores = [
    ["ICA", student.ica, ASSESSMENT_TOTALS.ICA],
    ["MCA", student.mca, ASSESSMENT_TOTALS.MCA],
    ["FCA", student.fca, ASSESSMENT_TOTALS.FCA],
  ] as const;
  const rows = scores.map(([name, score, total], i) => {
    const result = marksAndPercentage(score, total);
    return [
      i + 1,
      name,
      total,
      result.marks ?? "—",
      result.percentage == null ? "—" : `${result.percentage}%`,
    ];
  });
  const obtained = scores.reduce(
    (sum, [, score, total]) => sum + (marksAndPercentage(score, total).marks ?? 0),
    0,
  );
  return `<h2>STUDENT DETAILS</h2><div class="grid"><div class="field"><b>Student Name:</b>${escapeHtml(student.name)}</div><div class="field"><b>Student ID:</b>${escapeHtml(student.student_code)}</div><div class="field"><b>School Name:</b>${escapeHtml(student.school_name)}</div><div class="field"><b>Roll No.:</b>${escapeHtml(student.roll_number)}</div><div class="field"><b>Class:</b>${escapeHtml(student.class)}</div><div class="field"><b>Section:</b>${escapeHtml(student.division)}</div></div><h2>ACADEMIC PERFORMANCE</h2>${table(["Sr. No.", "Subject / Assessment", "Total Marks", "Marks Obtained", "Percentage"], rows)}<h2>PERFORMANCE SUMMARY</h2>${table(["Total Marks", "Obtained Marks", "Percentage", "Overall Grade", "Ranking"], [[50, obtained, `${studentPercentage(student)}%`, grade(studentPercentage(student)), rank == null ? "—" : rank]])}<h2>RESULT</h2><p><b>Overall Performance:</b> ${escapeHtml(performanceStatus(studentPercentage(student)))}</p><p><b>Class / Section Rank:</b> ${rank == null ? "__________________________" : rank}</p><h2>TEACHER / TRAINER REMARKS</h2><p style="height:70px;border-bottom:1px solid #d8dee9"></p>`;
}
