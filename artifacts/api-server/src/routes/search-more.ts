/** Loads the rows for the extra search groups (see lib/search-more.ts). Read-only; used by routes/search.ts. */
import { records, type Stored } from "./operation";
import { WR } from "../lib/war-room";
import { CH } from "../lib/change-mgmt";
import { RUNBOOK } from "../lib/playbook-store";
import { canSeeNoc, searchMoreGroups, type Group } from "../lib/search-more";

export async function searchMore(q: string, me: Stored): Promise<Group[]> {
  const role = String(me.payload.role ?? "");
  const hasLevel = Boolean(me.payload.nocLevel);
  if (!canSeeNoc(role, hasLevel)) return [];
  const [alarms, rooms, changes, runbooks, articles] = await Promise.all([
    records("noc-alarm"), records(WR.room), records(CH.req), records(RUNBOOK), records("kb-article"),
  ]);
  return searchMoreGroups(q, role, hasLevel, { alarms, rooms, changes, runbooks, articles } as never);
}
