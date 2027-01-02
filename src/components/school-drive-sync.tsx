import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Card } from "./ui/card";
import { Button } from "./ui/button";
import { useAuth } from "@/lib/auth";
import { getAccessToken } from "@/lib/app-access";
import { startDriveAutoSync } from "@/lib/drive-auto-sync";
import {
  getSchoolDriveStatus,
  listDriveSchools,
  syncSchoolWorkbook,
} from "@/lib/school-drive.functions";

type Result = { message: string; fileId?: string; conflicts?: string[]; error?: boolean };
export function SchoolDriveSync() {
  const { isAdmin } = useAuth();
  return isAdmin ? <DriveControls /> : null;
}
function DriveControls() {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [auto, setAuto] = useState(false);
  const [autoNotice, setAutoNotice] = useState<{ message: string; error?: boolean } | null>(null);
  const [results, setResults] = useState<Record<string, Result>>({});
  const running = useRef(false);
  const status = useQuery({
    queryKey: ["drive-sync-status"],
    queryFn: () => getSchoolDriveStatus({ data: { token: getAccessToken() } }),
    staleTime: 60000,
    retry: false,
  });
  const available = status.data?.available === true && !status.isError;
  const schools = useQuery({
    queryKey: ["drive-sync-schools"],
    queryFn: () => listDriveSchools({ data: { token: getAccessToken() } }),
    staleTime: 60000,
  });
  const sync = useCallback(
    async (ids: string[]) => {
      if (running.current) return;
      running.current = true;
      try {
        for (const schoolId of ids) {
          setBusy(schoolId);
          try {
            const result = await syncSchoolWorkbook({
              data: { token: getAccessToken(), schoolId },
            });
            setResults((prev) => ({
              ...prev,
              [schoolId]: {
                fileId: result.fileId,
                conflicts: result.conflicts,
                message: result.conflicts.length
                  ? auto
                    ? "Automatic sync paused — review conflicting rows, then turn it back on."
                    : "Sync paused — review conflicting rows."
                  : `Synced ${new Date(result.syncedAt!).toLocaleTimeString()}. ${result.imported} spreadsheet edits applied.`,
              },
            }));
            if (result.conflicts.length) {
              if (auto)
                setAutoNotice({
                  message:
                    "Automatic sync paused because workbook edits conflict with app data. Review the conflict below, then turn automatic sync back on.",
                  error: true,
                });
              setAuto(false);
              break;
            }
            // Refresh student lists, school reports and any currently observed data after imports.
            if (result.imported) await queryClient.invalidateQueries();
          } catch (error) {
            const message = error instanceof Error ? error.message : "Sync failed";
            setResults((prev) => ({
              ...prev,
              [schoolId]: {
                ...prev[schoolId],
                error: true,
                message,
              },
            }));
            if (auto)
              setAutoNotice({ message: `Automatic sync paused: ${message}`, error: true });
            setAuto(false);
            break;
          }
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unable to refresh app data";
        if (auto) setAuto(false);
        setAutoNotice({
          message: auto ? `Automatic sync paused: ${message}` : message,
          error: true,
        });
      } finally {
        running.current = false;
        setBusy(null);
      }
    },
    [auto, queryClient],
  );
  useEffect(() => {
    if (!auto || !available || !schools.data?.length) return;
    const schoolIds = schools.data.map((school) => school.id);
    return startDriveAutoSync(
      () => void sync(schoolIds),
      {
        isVisible: () => document.visibilityState === "visible",
        onVisibilityChange: (listener) => {
          document.addEventListener("visibilitychange", listener);
          return () => document.removeEventListener("visibilitychange", listener);
        },
        setInterval: (callback, delay) => window.setInterval(callback, delay),
        clearInterval: (timer) => window.clearInterval(timer),
      },
    );
  }, [auto, available, schools.data, sync]);
  return (
    <Card className="p-5">
      <h2 className="font-display text-lg font-semibold">School Excel files in Google Drive</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Each school gets one workbook in your{" "}
        <a
          className="underline"
          href="https://drive.google.com/drive/folders/1tUpZACLsarpCEiY0-43SFCvBQnASSusY"
          target="_blank"
          rel="noreferrer"
        >
          Drive folder
        </a>
        . Sync exports current app data and imports supported spreadsheet edits.
      </p>
      <p className="mt-2 text-xs text-muted-foreground">
        Read the workbook’s “Read Me” sheet before editing. Add/delete students and change
        calculated results in the app. Deleting spreadsheet rows never deletes app records. Photos
        are links; accounts and passwords are excluded. Files use the folder’s existing sharing
        permissions.
      </p>
      <div className="my-4 flex flex-wrap items-center gap-3">
        <Button
          variant="outline"
          disabled={status.isFetching || !!busy}
          onClick={() => void status.refetch()}
        >
          {status.isFetching ? "Checking connection…" : "Check connection"}
        </Button>
        <Button
          disabled={!!busy || !available || !schools.data?.length}
          onClick={() => void sync(schools.data!.map((s) => s.id))}
        >
          {busy ? "Syncing…" : "Sync all schools"}
        </Button>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            disabled={!available}
            checked={auto}
            onChange={(e) => {
              const enabled = e.target.checked;
              setAutoNotice(
                enabled
                  ? {
                      message:
                        "Automatic sync is on. It runs now, then every 2 minutes while this page is open and visible.",
                    }
                  : { message: "Automatic sync is off." },
              );
              setAuto(enabled);
            }}
          />
          Automatic sync (every 2 minutes while this page is open and visible)
        </label>
      </div>
      {autoNotice && (
        <p className="mb-3 text-xs text-muted-foreground" role={autoNotice.error ? "alert" : "status"}>
          {autoNotice.message}
        </p>
      )}
      <div className="mb-4 space-y-2 text-sm" aria-live="polite">
        {status.error && <p role="alert">Unable to check sync setup: {status.error.message}</p>}
        {status.data?.checks.map((check) => (
          <p key={check.name}>
            <strong>
              {check.name}: {check.ok ? "Ready" : "Setup needed"}.
            </strong>{" "}
            {check.message}
          </p>
        ))}
      </div>
      <p className="mb-3 text-xs text-muted-foreground">
        Keep this page open until sync finishes. Conflicts or errors pause automatic sync. More
        Drive space stores more files; database capacity is managed separately.
      </p>
      {schools.isPending && <p role="status">Loading schools…</p>}
      {schools.error && (
        <div role="alert">
          <p>Unable to load schools.</p>
          <Button variant="outline" onClick={() => void schools.refetch()}>
            Retry
          </Button>
        </div>
      )}
      {schools.data?.length === 0 && <p>No schools yet. Add a school to begin.</p>}
      <div className="max-h-96 space-y-3 overflow-y-auto" aria-live="polite">
        {schools.data?.map((school) => (
          <div key={school.id} className="rounded-lg border p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">{school.name}</span>
              <Button
                size="sm"
                variant="outline"
                disabled={!!busy || !available}
                onClick={() => void sync([school.id])}
              >
                {busy === school.id ? "Syncing…" : "Sync"}
              </Button>
            </div>
            {results[school.id] && (
              <div className="mt-2 text-xs">
                <p role={results[school.id].error ? "alert" : undefined}>
                  {results[school.id].message}
                </p>
                {results[school.id].fileId && (
                  <a
                    className="underline"
                    href={`https://drive.google.com/file/d/${encodeURIComponent(results[school.id].fileId!)}/view`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open workbook
                  </a>
                )}
                {!!results[school.id].conflicts?.length && (
                  <details>
                    <summary>View conflicts ({results[school.id].conflicts!.length})</summary>
                    <ul className="mt-2 list-disc space-y-1 pl-4">
                      {results[school.id].conflicts!.map((message, i) => (
                        <li key={i}>{message}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
}
