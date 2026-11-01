// @ts-nocheck -- loosely typed API payloads
import AlarmsPanel from "@/components/alarms-panel";

/** All live alarms in one place for every team role (CEO, Director Operations, managers, admins, NOC agents). Opened from My day and the Monitoring menu. */
export default function AlarmsPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4">
      <div>
        <h1 className="text-2xl font-semibold">Alarms</h1>
        <p className="text-sm text-muted-foreground">Live alarms from your monitoring tools, most serious first. P1 and P2 also open a ticket and an incident channel for the NOC.</p>
      </div>
      <AlarmsPanel />
    </div>
  );
}
