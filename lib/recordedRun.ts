import recordedRunData from "@/data/recordedRun.json";
import type { CaseState } from "./types";

export interface RecordedRunFile {
  recordedAt: string | null;
  modelUsed: string | null;
  steps: CaseState[];
}

export function getRecordedRun(): RecordedRunFile {
  return recordedRunData as RecordedRunFile;
}

export function hasRecordedRun(): boolean {
  const data = getRecordedRun();
  return Array.isArray(data.steps) && data.steps.length > 0;
}
