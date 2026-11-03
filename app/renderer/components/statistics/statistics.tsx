import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useEffect, useMemo, useState } from "react";
import { isInWorkingHours, Settings } from "../../../types/settings";
import { StatsData, statsRetentionDayOptions } from "../../../types/stats";
import { toast } from "../../toaster";
import SettingsCard from "../settings/settings-card";
import {
  BreakCounts,
  formatWeek,
  getDailyBreakCounts,
  getMaxBreaks,
  isWorkday,
  startOfPeriod,
} from "./statistics-utils";
import TimelineCard, { timelineColors } from "./timeline-card";

const categories: {
  key: keyof BreakCounts;
  label: string;
  color: string;
}[] = [
  { key: "taken", label: "Taken", color: timelineColors.taken },
  { key: "away", label: "Away", color: timelineColors.away },
];

const CHART_DAYS = 7;

export default function Statistics() {
  const [stats, setStats] = useState<StatsData | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [retentionDays, setRetentionDays] = useState<number | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  // Shared by the timeline and the bar chart
  const [weeksAgo, setWeeksAgo] = useState(0);

  useEffect(() => {
    (async () => {
      setStats((await ipcRenderer.invokeGetStats()) as StatsData);
      setSettings((await ipcRenderer.invokeGetSettings()) as Settings);
      setRetentionDays(await ipcRenderer.invokeGetStatsRetention());
    })();
  }, []);

  // Most recent day first, counting only breaks that started and ended within
  // working hours
  const daily = useMemo(() => {
    if (stats === null || settings === null) {
      return [];
    }
    const events = stats.events.filter(
      ({ timestamp, durationMs }) =>
        isInWorkingHours(timestamp - (durationMs ?? 0), settings) &&
        isInWorkingHours(timestamp, settings),
    );
    return getDailyBreakCounts(
      events,
      CHART_DAYS,
      startOfPeriod(weeksAgo * CHART_DAYS + 1),
    )
      .filter(({ date }) => isWorkday(date, settings))
      .reverse();
  }, [stats, settings, weeksAgo]);

  if (stats === null || settings === null || retentionDays === null) {
    return null;
  }

  // Scaled to a full workday of breaks, so a full bar means no missed breaks
  const maxDailyTotal = Math.max(
    1,
    ...daily.map(({ date }) => getMaxBreaks(date, settings)),
    ...daily.map(({ counts }) =>
      categories.reduce((sum, { key }) => sum + counts[key], 0),
    ),
  );

  const handleClear = async () => {
    await ipcRenderer.invokeClearStats();
    setStats({ events: [], activity: [] });
    setConfirmClear(false);
    toast("Statistics cleared");
  };

  const handleRetentionDaysChange = async (value: string) => {
    const days = Number(value);
    await ipcRenderer.invokeSetStatsRetention(days);
    setRetentionDays(days);
    // Changing the retention period can delete older events
    setStats((await ipcRenderer.invokeGetStats()) as StatsData);
  };

  return (
    <div className="h-screen w-full flex flex-col bg-background">
      <div className="border-b border-border bg-background">
        <nav className="flex items-center p-4 h-16 min-h-16">
          <h1 className="text-2xl font-bold text-foreground">Statistics</h1>
        </nav>
      </div>
      <div className="flex-1 overflow-auto p-6 min-h-0 space-y-8">
        <TimelineCard
          events={stats.events}
          activity={stats.activity}
          settings={settings}
          retentionDays={retentionDays}
          weeksAgo={weeksAgo}
          onWeeksAgoChange={setWeeksAgo}
        />

        <SettingsCard title={formatWeek(weeksAgo, CHART_DAYS)}>
          <div className="space-y-2">
            {daily.map(({ date, counts }) => {
              const total = categories.reduce(
                (sum, { key }) => sum + counts[key],
                0,
              );
              return (
                <div
                  key={date.toISOString()}
                  className="flex items-center gap-3 text-sm"
                >
                  <span className="w-10 text-muted-foreground">
                    {date.toLocaleDateString(undefined, { weekday: "short" })}
                  </span>
                  <div className="flex h-5 flex-1 overflow-hidden rounded-sm bg-muted">
                    {categories.map(({ key, label, color }) =>
                      counts[key] > 0 ? (
                        <div
                          key={key}
                          className={`${color} flex items-center justify-center text-xs font-medium tabular-nums text-white`}
                          style={{
                            width: `${(counts[key] / maxDailyTotal) * 100}%`,
                          }}
                          title={`${label}: ${counts[key]}`}
                        >
                          {counts[key]}
                        </div>
                      ) : null,
                    )}
                  </div>
                  <span className="w-6 text-right tabular-nums">{total}</span>
                </div>
              );
            })}
          </div>
          <div className="mt-4 flex gap-4 text-sm text-muted-foreground">
            {categories.map(({ key, label, color }) => (
              <span key={key} className="flex items-center gap-1.5">
                <span className={`size-2 shrink-0 rounded-full ${color}`} />
                {label}
              </span>
            ))}
          </div>
        </SettingsCard>

        <SettingsCard
          title="Data"
          helperText="Statistics are stored only on this device and deleted automatically after the retention period."
        >
          <div className="flex items-end justify-between gap-4">
            <div className="space-y-2">
              <Label className="text-sm font-medium">Keep statistics for</Label>
              <Select
                value={retentionDays.toString()}
                onValueChange={handleRetentionDaysChange}
              >
                <SelectTrigger className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {statsRetentionDayOptions.map((days) => (
                    <SelectItem key={days} value={days.toString()}>
                      {days} days
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button
              variant="outline"
              onClick={() => setConfirmClear(true)}
              disabled={
                stats.events.length === 0 && stats.activity.length === 0
              }
            >
              Clear statistics
            </Button>
          </div>
        </SettingsCard>
      </div>

      <Dialog open={confirmClear} onOpenChange={setConfirmClear}>
        <DialogContent className="max-w-[400px] w-[400px]">
          <DialogHeader className="text-left">
            <DialogTitle>Clear statistics?</DialogTitle>
            <DialogDescription>
              All recorded breaks and activity will be permanently deleted.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmClear(false)}>
              Cancel
            </Button>
            <Button onClick={handleClear}>Clear</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
