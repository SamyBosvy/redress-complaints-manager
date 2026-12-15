import { AlertTriangle, Clock, OctagonAlert, PauseCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { type Status } from "@/lib/complaints";
import { clockView } from "@/lib/clock-label";
import { useMembership } from "@/lib/org";
import { useQuery } from "@tanstack/react-query";
import { openPausesQuery } from "@/lib/clock-pauses";
import { clockProgress } from "@/lib/queue";
import { formatDate } from "@/lib/letters";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const tones = {
  ok: "bg-success/10 text-success",
  risk: "bg-warning/10 text-warning",
  overdue: "bg-destructive/8 text-destructive",
  stopped: "bg-muted text-muted-foreground",
};

const bars = {
  ok: "bg-success",
  risk: "bg-warning",
  overdue: "bg-destructive",
  stopped: "bg-muted-foreground",
};

export function DeadlineClock({
  daysLeft,
  status,
  due,
  receivedAt,
  zone,
  targetDays,
  paused,
  complaintId,
}: {
  daysLeft: number | null;
  status: Status;
  due?: string | null;
  receivedAt?: string | null;
  zone?: string | undefined;
  targetDays?: number | null | undefined;
  /** An open clock pause (Spain): the countdown is frozen until the clock resumes. */
  paused?: boolean | undefined;
  /** Looks the pause up itself (one shared org-wide query) when given. */
  complaintId?: string | null | undefined;
}) {
  // Firm time zone and internal target come from the signed-in firm unless a caller passes them.
  const org = useMembership()?.org;
  const firmZone = zone ?? org?.time_zone;
  const target = targetDays ?? org?.internal_target_days ?? null;
  const view = clockView(daysLeft, status, { ...(firmZone ? { zone: firmZone } : {}), targetDays: target });
  const pauses = useQuery({ ...openPausesQuery(org?.id ?? ""), enabled: !!org?.id && !!complaintId && !paused });
  const isPaused = (!!paused || (!!complaintId && !!pauses.data?.has(complaintId))) && view.tone !== "stopped";
  const tone = isPaused ? "stopped" as const : view.tone;
  const label = isPaused ? `Paused · ${view.label}` : view.label;
  const progress = clockProgress(receivedAt ?? null, due ?? null, daysLeft, status);
  // One line (laptop queues): clock + label, then the internal target; a thin progress bar sits along the bottom edge.
  const badge = (
    <span
      tabIndex={due ? 0 : undefined}
      className={cn("relative inline-flex max-w-full items-center gap-1 overflow-hidden whitespace-nowrap rounded px-2 pb-1.5 pt-1 text-xs font-medium tabular", tones[tone])}
    >
      {(() => { const Icon = isPaused ? PauseCircle : tone === "overdue" ? OctagonAlert : tone === "risk" ? AlertTriangle : Clock; return <Icon aria-hidden="true" className="h-3 w-3 shrink-0" />; })()}{tone === "risk" && <span className="sr-only">At risk:</span>}{tone === "overdue" && !/overdue/i.test(label) && <span className="sr-only">Overdue:</span>} <span className="shrink-0">{label}</span>
      {view.target && !isPaused && <span className={cn("ml-1 min-w-0 truncate text-[10px] font-normal", view.targetMissed ? "text-warning" : undefined)}>· {view.target}</span>}
      {progress !== null && (
        <span className="absolute inset-x-0 bottom-0 h-0.5 bg-background/60" aria-hidden="true">
          <span className={cn("block h-full", bars[tone])} style={{ width: `${Math.round(progress * 100)}%` }} />
        </span>
      )}
    </span>
  );
  if (!due) return badge;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{badge}</TooltipTrigger>
      <TooltipContent>{isPaused ? "Clock paused while the customer completes the complaint; the deadlines move by the days paused when it resumes" : tone === "stopped" ? "Clock stopped" : <>Regulatory deadline {formatDate(due)}<br />Business days left, then hours left today{target ? <><br />Internal target: {target} business {target === 1 ? "day" : "days"} before the deadline</> : null}</>}</TooltipContent>
    </Tooltip>
  );
}
