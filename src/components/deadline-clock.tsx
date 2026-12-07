import { Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { type Status } from "@/lib/complaints";
import { clockView } from "@/lib/clock-label";
import { useMembership } from "@/lib/org";
import { clockProgress } from "@/lib/queue";
import { formatDate } from "@/lib/letters";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

const tones = {
  ok: "bg-success/10 text-success",
  risk: "bg-warning/15 text-warning",
  overdue: "bg-destructive/10 text-destructive",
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
}: {
  daysLeft: number | null;
  status: Status;
  due?: string | null;
  receivedAt?: string | null;
  zone?: string | undefined;
  targetDays?: number | null | undefined;
}) {
  // Firm time zone and internal target come from the signed-in firm unless a caller passes them.
  const org = useMembership()?.org;
  const firmZone = zone ?? org?.time_zone;
  const target = targetDays ?? org?.internal_target_days ?? null;
  const view = clockView(daysLeft, status, { ...(firmZone ? { zone: firmZone } : {}), targetDays: target });
  const { tone, label } = view;
  const progress = clockProgress(receivedAt ?? null, due ?? null, daysLeft, status);
  const badge = (
    <span
      tabIndex={due ? 0 : undefined}
      className={cn("inline-flex min-w-20 flex-col gap-1 rounded px-2 py-1 text-xs font-medium tabular", tones[tone])}
    >
      <span className="inline-flex items-center gap-1">
        <Clock aria-hidden="true" className="h-3 w-3" /> {label}
      </span>
      {view.target && <span className={cn("text-[10px] font-normal", view.targetMissed ? "text-warning" : "opacity-80")}>{view.target}</span>}
      {progress !== null && (
        <span className="h-1 w-full overflow-hidden rounded-full bg-background/60" aria-hidden="true">
          <span className={cn("block h-full rounded-full", bars[tone])} style={{ width: `${Math.round(progress * 100)}%` }} />
        </span>
      )}
    </span>
  );
  if (!due) return badge;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{badge}</TooltipTrigger>
      <TooltipContent>{tone === "stopped" ? "Clock stopped" : <>Regulatory deadline {formatDate(due)}<br />Business days left, then hours left today{target ? <><br />Internal target: {target} business {target === 1 ? "day" : "days"} before the deadline</> : null}</>}</TooltipContent>
    </Tooltip>
  );
}
