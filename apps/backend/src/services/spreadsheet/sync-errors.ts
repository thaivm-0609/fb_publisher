export function syncInvalidRows(run: {
  status: string;
  totalRows: number | null;
  processedRows: number | null;
  errorMessage: string | null;
}): number {
  if (run.status !== "failed" && run.status !== "partial") {
    return 0;
  }
  const match = run.errorMessage?.match(/^(\d+) row\(s\) failed validation/);
  if (match) {
    return Number(match[1]);
  }
  const leftover = Math.max(0, (run.totalRows ?? 0) - (run.processedRows ?? 0));
  if (leftover > 0) {
    return leftover;
  }
  return run.errorMessage ? 1 : 0;
}

export function syncErrorDetails(errorMessage: string | null): string[] {
  if (!errorMessage) {
    return [];
  }
  const lines = errorMessage
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines[0] && /^\d+ row\(s\) failed validation\.?$/.test(lines[0])) {
    return lines.slice(1);
  }
  return lines;
}
