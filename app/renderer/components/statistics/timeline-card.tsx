import { Button } from "@/components/ui/button";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo, useState } from "react";
import { getWorkingRanges, Settings } from "../../../types/settings";
import { ActivitySession, BreakEvent } from "../../../types/stats";
import SettingsCard from "../settings/settings-card";
import {
  formatDuration,
  formatWeek,
  getOldestWeek,
  getTimeline,
  getTimeOfDay,
  getWeek,
  sumDuration,
  TimelineKind,
  TimelineSegment,
} from "./statistics-utils";

interface TimelineCardProps {
  events: BreakEvent[];
  activity: ActivitySession[];
  settings: Settings;
  retentionDays: number;
}

const timelineColors: Record<TimelineKind, string> = {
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

function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
  });
}

// Any date without a daylight saving change will do
function formatHour(timeOfDay: number): string {
  return new Date(2000, 0, 1, timeOfDay / HOUR_MS).toLocaleTimeString(
    undefined,
    { hour: "numeric" },
  );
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

function DayTooltip({
  date,
  segments,
}: {
  date: Date;
  segments: TimelineSegment[];
}) {
  const within = sumDuration(segments, "within");
  const over = sumDuration(segments, "over");

  return (
    <div className="pointer-events-none absolute top-full left-13 z-10 mt-1 hidden w-64 rounded-md border border-border bg-popover p-3 text-popover-foreground shadow-md group-hover:block">
      <div className="mb-2 font-medium">
        {date.toLocaleDateString(undefined, {
          weekday: "long",
          month: "short",
          day: "numeric",
        })}
      </div>
      {segments.length === 0 ? (
        <div className="text-muted-foreground">No activity recorded</div>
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
            value={sumDuration(segments, "taken")}
            color={timelineColors.taken}
          />
          <TooltipRow
            label="Away"
            value={sumDuration(segments, "away")}
            color={timelineColors.away}
          />
          <div className="pt-1 text-xs text-muted-foreground">
            {formatTime(segments[0].start)} –{" "}
            {formatTime(Math.max(...segments.map(({ end }) => end)))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function TimelineCard({
  events,
  activity,
  settings,
  retentionDays,
}: TimelineCardProps) {
  const [selectedWeek, setSelectedWeek] = useState(0);
  // Shortening the retention period can delete the selected week
  const oldestWeek = getOldestWeek(retentionDays);
  const weeksAgo = Math.min(selectedWeek, oldestWeek);

  const days = useMemo(
    () =>
      getWeek(weeksAgo).flatMap((date) => {
        const workingRanges = getWorkingRanges(date, settings);
        // Days switched off in working hours have no ranges
        if (workingRanges.length === 0) {
          return [];
        }
        // With working hours off, the interval carries over from the day before
        const ranges = settings.workingHoursEnabled ? workingRanges : undefined;
        const segments = getTimeline(
          events,
          activity,
          date,
          settings.breakFrequencySeconds * 1000,
          ranges,
        );
        // Working hours stay on the axis even on days without activity
        const offsets = [...(ranges ?? []), ...segments].flatMap(
          ({ start, end }) => [
            getTimeOfDay(start, date),
            getTimeOfDay(end, date),
          ],
        );
        return [{ date, segments, offsets }];
      }),
    [events, activity, settings, weeksAgo],
  );

  const offsets = days.flatMap((day) => day.offsets);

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

  return (
    <SettingsCard title="Timeline">
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <Button
            variant="outline"
            size="icon"
            onClick={() => setSelectedWeek(weeksAgo + 1)}
            disabled={weeksAgo === oldestWeek}
            aria-label="Previous week"
          >
            <ChevronLeft />
          </Button>
          <span className="text-sm font-medium">{formatWeek(weeksAgo)}</span>
          <Button
            variant="outline"
            size="icon"
            onClick={() => setSelectedWeek(weeksAgo - 1)}
            disabled={weeksAgo === 0}
            aria-label="Next week"
          >
            <ChevronRight />
          </Button>
        </div>

        <div className="space-y-2">
          {days.map(({ date, segments }) => (
            <div
              key={date.toISOString()}
              className="group relative flex items-center gap-3 text-sm"
            >
              <span className="w-10 text-muted-foreground">
                {date.toLocaleDateString(undefined, { weekday: "short" })}
              </span>
              <div className="relative h-5 flex-1 overflow-hidden rounded-sm bg-muted">
                {segments.map(({ kind, start, end }) => {
                  const left = position(getTimeOfDay(start, date));
                  const right = position(getTimeOfDay(end, date));
                  return (
                    <div
                      key={`${kind}-${start}`}
                      className={`absolute inset-y-0 min-w-0.5 ${timelineColors[kind]}`}
                      style={{ left: `${left}%`, width: `${right - left}%` }}
                    />
                  );
                })}
              </div>

              <DayTooltip date={date} segments={segments} />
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
                  {formatHour(offset)}
                </span>
              ))}
            </div>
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
