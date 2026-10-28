import { Button } from "@/components/ui/button";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { getWorkingRanges, Settings } from "../../../types/settings";
import { ActivitySession, BreakEvent } from "../../../types/stats";
import SettingsCard from "../settings/settings-card";
import {
  formatDuration,
  getTimeline,
  isWorkday,
  startOfPeriod,
  sumDuration,
  TimelineKind,
} from "./statistics-utils";

interface TimelineCardProps {
  events: BreakEvent[];
  activity: ActivitySession[];
  settings: Settings;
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

const DAYS = 7;
const HOUR_MS = 60 * 60 * 1000;

function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatDate(date: Date): string {
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function TooltipRow({
  label,
  value,
  color,
  indent = false,
}: {
  label: string;
  value: number;
  color?: string;
  indent?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-between gap-3 ${
        indent ? "pl-3.5 text-muted-foreground" : ""
      }`}
    >
      <span className="flex items-center gap-1.5">
        {color && <span className={`size-2 shrink-0 rounded-full ${color}`} />}
        {label}
      </span>
      <span className="whitespace-nowrap tabular-nums">
        {formatDuration(value)}
      </span>
    </div>
  );
}

export default function TimelineCard({
  events,
  activity,
  settings,
  retentionDays,
}: TimelineCardProps) {
  const [weeksAgo, setWeeksAgo] = useState(0);
  const intervalMs = settings.breakFrequencySeconds * 1000;

  // Most recent day first, like the bar chart
  const days = useMemo(
    () =>
      Array.from({ length: DAYS }, (_, i) =>
        startOfPeriod(weeksAgo * DAYS + 1 + i),
      )
        .filter((date) => isWorkday(date, settings))
        .map((date) => {
          const workingRanges = getWorkingRanges(date, settings);
          const segments = getTimeline(
            events,
            activity,
            date,
            intervalMs,
            settings.workingHoursEnabled ? workingRanges : undefined,
          );
          return {
            date,
            // Working hours stay on the axis even on days without activity
            workingOffsets: settings.workingHoursEnabled
              ? workingRanges.flatMap(({ start, end }) => [
                  start - date.getTime(),
                  end - date.getTime(),
                ])
              : [],
            // Offsets from the start of the day, so all days share one axis
            segments: segments.map((segment) => ({
              ...segment,
              startOffset: segment.start - date.getTime(),
              endOffset: segment.end - date.getTime(),
            })),
            within: sumDuration(segments, "within"),
            over: sumDuration(segments, "over"),
            taken: sumDuration(segments, "taken"),
            away: sumDuration(segments, "away"),
          };
        }),
    [events, activity, intervalMs, settings, weeksAgo],
  );

  const offsets = days.flatMap(({ segments, workingOffsets }) => [
    ...workingOffsets,
    ...segments.flatMap(({ startOffset, endOffset }) => [
      startOffset,
      endOffset,
    ]),
  ]);

  // Whole hours around the week's working hours and activity
  const rangeStart =
    offsets.length > 0
      ? Math.floor(Math.min(...offsets) / HOUR_MS) * HOUR_MS
      : 9 * HOUR_MS;
  const rangeEnd = Math.max(
    offsets.length > 0
      ? Math.ceil(Math.max(...offsets) / HOUR_MS) * HOUR_MS
      : 17 * HOUR_MS,
    rangeStart + HOUR_MS,
  );
  const rangeHours = (rangeEnd - rangeStart) / HOUR_MS;
  const labelStep = Math.ceil(rangeHours / 6);
  const hourLabels = Array.from(
    { length: Math.floor(rangeHours / labelStep) + 1 },
    (_, i) => rangeStart + i * labelStep * HOUR_MS,
  );
  const position = (offset: number) =>
    ((offset - rangeStart) / (rangeEnd - rangeStart)) * 100;

  const firstDay = startOfPeriod((weeksAgo + 1) * DAYS);
  const lastDay = startOfPeriod(weeksAgo * DAYS + 1);

  return (
    <SettingsCard title="Timeline">
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <Button
            variant="outline"
            size="icon"
            onClick={() => setWeeksAgo(weeksAgo + 1)}
            disabled={(weeksAgo + 1) * DAYS >= retentionDays}
            aria-label="Previous week"
          >
            <ChevronLeft />
          </Button>
          <span className="text-sm font-medium">
            {weeksAgo === 0
              ? "Last week"
              : `${formatDate(firstDay)} – ${formatDate(lastDay)}`}
          </span>
          <Button
            variant="outline"
            size="icon"
            onClick={() => setWeeksAgo(weeksAgo - 1)}
            disabled={weeksAgo === 0}
            aria-label="Next week"
          >
            <ChevronRight />
          </Button>
        </div>

        <div className="space-y-2">
          {days.map(({ date, segments, within, over, taken, away }) => (
            <div
              key={date.toISOString()}
              className="group relative flex items-center gap-3 text-sm"
            >
              <span className="w-10 text-muted-foreground">
                {date.toLocaleDateString(undefined, { weekday: "short" })}
              </span>
              <div className="relative h-5 flex-1 overflow-hidden rounded-sm bg-muted">
                {segments.map((segment) => (
                  <div
                    key={`${segment.kind}-${segment.start}`}
                    className={`absolute inset-y-0 ${timelineColors[segment.kind]}`}
                    style={{
                      left: `${position(segment.startOffset)}%`,
                      width: `${position(segment.endOffset) - position(segment.startOffset)}%`,
                      minWidth: "2px",
                    }}
                  />
                ))}
              </div>
              <span
                className="w-14 text-right tabular-nums text-muted-foreground"
                title="Time worked past your break interval"
              >
                {over > 0 ? formatDuration(over) : "–"}
              </span>

              <div className="pointer-events-none absolute top-full left-13 z-10 mt-1 hidden w-64 rounded-md border border-border bg-popover p-3 text-popover-foreground shadow-md group-hover:block">
                <div className="mb-2 font-medium">
                  {date.toLocaleDateString(undefined, {
                    weekday: "long",
                    month: "short",
                    day: "numeric",
                  })}
                </div>
                {segments.length === 0 ? (
                  <div className="text-muted-foreground">
                    No activity recorded
                  </div>
                ) : (
                  <div className="space-y-1">
                    <TooltipRow label="Worked" value={within + over} />
                    <TooltipRow
                      label="Within interval"
                      value={within}
                      color={timelineColors.within}
                      indent
                    />
                    <TooltipRow
                      label="Overdue for a break"
                      value={over}
                      color={timelineColors.over}
                      indent
                    />
                    <TooltipRow
                      label="Breaks"
                      value={taken}
                      color={timelineColors.taken}
                    />
                    <TooltipRow
                      label="Away"
                      value={away}
                      color={timelineColors.away}
                    />
                    <div className="pt-1 text-xs text-muted-foreground">
                      {formatTime(segments[0].start)} –{" "}
                      {formatTime(segments[segments.length - 1].end)}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}

          <div className="flex gap-3">
            <span className="w-10" />
            <div className="relative h-4 flex-1 text-xs text-muted-foreground">
              {hourLabels.map((offset, i) => (
                <span
                  key={offset}
                  className={`absolute whitespace-nowrap ${
                    i === 0
                      ? ""
                      : i === hourLabels.length - 1 && position(offset) >= 100
                        ? "-translate-x-full"
                        : "-translate-x-1/2"
                  }`}
                  style={{ left: `${position(offset)}%` }}
                >
                  {new Date(firstDay.getTime() + offset).toLocaleTimeString(
                    undefined,
                    { hour: "numeric" },
                  )}
                </span>
              ))}
            </div>
            <span className="w-14" />
          </div>
        </div>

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
