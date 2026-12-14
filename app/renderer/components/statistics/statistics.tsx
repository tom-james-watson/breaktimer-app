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
import { useEffect, useState } from "react";
import { Settings } from "../../../types/settings";
import { StatsData, statsRetentionDayOptions } from "../../../types/stats";
import { toast } from "../../toaster";
import SettingsCard from "../settings/settings-card";
import TimelineCard from "./timeline-card";

export default function Statistics() {
  const [stats, setStats] = useState<StatsData | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [retentionDays, setRetentionDays] = useState<number | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    (async () => {
      const [stats, settings, retentionDays] = await Promise.all([
        ipcRenderer.invokeGetStats() as Promise<StatsData>,
        ipcRenderer.invokeGetSettings() as Promise<Settings>,
        ipcRenderer.invokeGetStatsRetention(),
      ]);
      setStats(stats);
      setSettings(settings);
      setRetentionDays(retentionDays);
    })();
  }, []);

  if (stats === null || settings === null || retentionDays === null) {
    return null;
  }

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
        />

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
