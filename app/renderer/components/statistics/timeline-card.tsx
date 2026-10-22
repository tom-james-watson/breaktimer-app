import { Button } from "@/components/ui/button";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { ActivitySession, BreakEvent } from "../../../types/stats";
import SettingsCard from "../settings/settings-card";
import {
  formatDuration,
  getTimeline,
  startOfPeriod,
  sumDuration,
  TimelineKind,
} from "./statistics-utils";

interface TimelineCardProps {
  events: BreakEvent[];
  activity: ActivitySession[];
  intervalMs: number;
  retentionDays: number;
}

export const timelineColors: Record<TimelineKind, string> = {
  within: "bg-emerald-500",
  over: "bg-rose-500",
  taken: "bg-blue-500",
  away: "bg-violet-500",
};

const legend: { kind: TimelineKind; label: string }[] = [
  { kind: "within", label: "Working" },
  { kind: "over", label: "Overdue for a break" },
  { kind: "taken", label: "Taken" },
  { kind: "away", label: "Away" },
];

const HOUR_MS = 60 * 60 * 1000;

function dayLabel(daysAgo: number, date: Date): string {
  if (daysAgo === 0) return "Today";
  if (daysAgo === 1) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function TimelineCard({
  events,
  activity,
  intervalMs,
  retentionDays,
}: TimelineCardProps) {
  const [daysAgo, setDaysAgo] = useState(0);
  const day = startOfPeriod(daysAgo + 1);

  const segments = useMemo(
    () => getTimeline(events, activity, startOfPeriod(daysAgo + 1), intervalMs),
    [events, activity, daysAgo, intervalMs],
  );

  // Show whole hours around the recorded time
  const rangeStart =
    segments.length > 0
      ? new Date(segments[0].start).setMinutes(0, 0, 0)
      : day.getTime();
  const lastEnd = Math.max(...segments.map(({ end }) => end), rangeStart);
  const rangeEnd = Math.max(
    rangeStart + Math.ceil((lastEnd - rangeStart) / HOUR_MS) * HOUR_MS,
    rangeStart + HOUR_MS,
  );
  const rangeHours = (rangeEnd - rangeStart) / HOUR_MS;
  const labelStep = Math.ceil(rangeHours / 6);
  const hourLabels = Array.from(
    { length: Math.floor(rangeHours / labelStep) + 1 },
    (_, i) => rangeStart + i * labelStep * HOUR_MS,
  );
  const position = (ms: number) =>
    ((ms - rangeStart) / (rangeEnd - rangeStart)) * 100;

  const worked =
    sumDuration(segments, "within") + sumDuration(segments, "over");
  const over = sumDuration(segments, "over");

  return (
    <SettingsCard title="Daily timeline">
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <Button
            variant="outline"
            size="icon"
            onClick={() => setDaysAgo(daysAgo + 1)}
            disabled={daysAgo >= retentionDays - 1}
            aria-label="Previous day"
          >
            <ChevronLeft />
          </Button>
          <span className="text-sm font-medium">{dayLabel(daysAgo, day)}</span>
          <Button
            variant="outline"
            size="icon"
            onClick={() => setDaysAgo(daysAgo - 1)}
            disabled={daysAgo === 0}
            aria-label="Next day"
          >
            <ChevronRight />
          </Button>
        </div>

        {segments.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No activity recorded on this day.
          </p>
        ) : (
          <>
            <div>
              <div className="relative h-8 overflow-hidden rounded-sm bg-muted">
                {segments.map((segment) => (
                  <div
                    key={`${segment.kind}-${segment.start}`}
                    className={`absolute inset-y-0 ${timelineColors[segment.kind]}`}
                    style={{
                      left: `${position(segment.start)}%`,
                      width: `${position(segment.end) - position(segment.start)}%`,
                      minWidth: "2px",
                    }}
                    title={`${legend.find(({ kind }) => kind === segment.kind)?.label}: ${formatTime(segment.start)} – ${formatTime(segment.end)}`}
                  />
                ))}
              </div>
              <div className="relative mt-1 h-4 text-xs text-muted-foreground">
                {hourLabels.map((ms, i) => (
                  <span
                    key={ms}
                    className={`absolute whitespace-nowrap ${
                      i === 0
                        ? ""
                        : i === hourLabels.length - 1 && position(ms) >= 100
                          ? "-translate-x-full"
                          : "-translate-x-1/2"
                    }`}
                    style={{ left: `${position(ms)}%` }}
                  >
                    {new Date(ms).toLocaleTimeString(undefined, {
                      hour: "numeric",
                    })}
                  </span>
                ))}
              </div>
            </div>

            <p className="text-sm text-muted-foreground">
              Worked {formatDuration(worked)}
              {over > 0
                ? `, ${formatDuration(over)} of it more than ${formatDuration(intervalMs)} since your last break.`
                : ", always within your break interval."}
            </p>
          </>
        )}

        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
          {legend.map(({ kind, label }) => (
            <span key={kind} className="flex items-center gap-1.5">
              <span
                className={`size-2 shrink-0 rounded-full ${timelineColors[kind]}`}
              />
              {label}
            </span>
          ))}
        </div>
      </div>
    </SettingsCard>
  );
}
