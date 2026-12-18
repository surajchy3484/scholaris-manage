export const STANDARD_MAXIMUMS = {
  ICA: 10,
  MCA: 20,
  FCA: 20,
} as const;

export type SupportedExamType = keyof typeof STANDARD_MAXIMUMS;
export type NormalizationStatus = "valid" | "unknown_total" | "invalid" | "already_normalized";

export type NormalizedScore = {
  status: NormalizationStatus;
  examType: string;
  originalMarks: number | null;
  originalMaximum: number | null;
  normalizedMarks: number | null;
  normalizedMaximum: number | null;
  percentage: number | null;
  reason?: string;
};

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function standardMaximum(examType: string | null | undefined): number | null {
  const key = String(examType ?? "")
    .trim()
    .toUpperCase() as SupportedExamType;
  return STANDARD_MAXIMUMS[key] ?? null;
}

/**
 * Convert raw obtained marks using the assessment's actual maximum.
 * Callers must pass raw marks; an explicit alreadyNormalized flag prevents
 * accidentally applying the conversion to an existing standardized value.
 */
export function normalizeScore(input: {
  examType: string | null | undefined;
  originalMarks: unknown;
  originalMaximum: unknown;
  alreadyNormalized?: boolean;
}): NormalizedScore {
  const examType = String(input.examType ?? "")
    .trim()
    .toUpperCase();
  const normalizedMaximum = standardMaximum(examType);
  const originalMarks = finite(input.originalMarks) ? input.originalMarks : null;
  const originalMaximum = finite(input.originalMaximum) ? input.originalMaximum : null;

  if (input.alreadyNormalized) {
    return {
      status: "already_normalized",
      examType,
      originalMarks,
      originalMaximum,
      normalizedMarks: originalMarks,
      normalizedMaximum,
      percentage: null,
      reason: "The supplied value is already standardized.",
    };
  }
  if (!normalizedMaximum) {
    return {
      status: "invalid",
      examType,
      originalMarks,
      originalMaximum,
      normalizedMarks: null,
      normalizedMaximum: null,
      percentage: null,
      reason: "Exam type must be ICA, MCA, or FCA.",
    };
  }
  if (originalMaximum == null) {
    return {
      status: "unknown_total",
      examType,
      originalMarks,
      originalMaximum: null,
      normalizedMarks: null,
      normalizedMaximum,
      percentage: null,
      reason: "Original maximum marks are unknown.",
    };
  }
  if (originalMaximum <= 0) {
    return {
      status: "invalid",
      examType,
      originalMarks,
      originalMaximum,
      normalizedMarks: null,
      normalizedMaximum,
      percentage: null,
      reason: "Original maximum marks must be greater than zero.",
    };
  }
  if (originalMarks == null || originalMarks < 0 || originalMarks > originalMaximum) {
    return {
      status: "invalid",
      examType,
      originalMarks,
      originalMaximum,
      normalizedMarks: null,
      normalizedMaximum,
      percentage: null,
      reason: "Obtained marks must be between zero and the original maximum.",
    };
  }
  const ratio = originalMarks / originalMaximum;
  return {
    status: "valid",
    examType,
    originalMarks,
    originalMaximum,
    normalizedMarks: ratio * normalizedMaximum,
    normalizedMaximum,
    percentage: ratio * 100,
  };
}

export function formatScore(value: number | null, digits = 2): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return Number(value.toFixed(digits)).toString();
}
