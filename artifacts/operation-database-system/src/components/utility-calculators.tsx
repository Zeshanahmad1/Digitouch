/**
 * Utility Center, calculator panels. All of these run in the browser: they call no server and store nothing.
 * Maths lives in src/lib/util-*.ts (unit-tested); this file is only the screens.
 */
import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { CopyButton } from "@/components/toolbar-bits";
import { ErrorLine, Grid, Label, Note, Panel2, Row, btn, field, mono, primary, saveText } from "@/components/utility-ui";
import * as Net from "@/lib/util-net";
import * as Cv from "@/lib/util-convert";
import * as Tc from "@/lib/util-telecom";
import * as Sla from "@/lib/util-sla";
import * as Sec from "@/lib/util-security";
import * as Dt from "@/lib/util-data";
import { dec } from "@/lib/util-decimal";

const isErr = (x: unknown): x is { error: string } => Boolean(x && typeof x === "object" && "error" in (x as object));
const Sel = ({ value, onChange, items }: { value: string; onChange: (v: string) => void; items: { key: string; label: string }[] }) => (
  <select className={field} value={value} onChange={(e) => onChange(e.target.value)}>{items.map((i) => <option key={i.key} value={i.key}>{i.label}</option>)}</select>
);

/* ------------------------------- network calculators ------------------------------- */
export function SubnetTool() {
  const [q, setQ] = useState("192.168.1.10/24");
  const [split, setSplit] = useState("26");
  const [a, setA] = useState("10.0.0.0/8"); const [b, setB] = useState("10.5.0.0/16");
  const [r1, setR1] = useState("10.0.0.1"); const [r2, setR2] = useState("10.0.0.200");
  const s = useMemo(() => Net.subnet(q), [q]);
  const parts = useMemo(() => (isErr(s) ? null : Net.splitSubnet(s.cidr, Number(split))), [s, split]);
  const range = useMemo(() => Net.rangeInfo(r1, r2), [r1, r2]);
  const overlap = Net.cidrOverlap(a, b);
  return (
    <div className="space-y-4">
      <Panel2 title="IPv4 subnet / CIDR">
        <Label text="Address with prefix or mask" hint="Examples: 192.168.1.10/24 · 10.0.0.1 255.255.255.0 · 8.8.8.8"><input className={mono} value={q} onChange={(e) => setQ(e.target.value)} /></Label>
        {isErr(s) ? <ErrorLine text={s.error} /> : (
          <div>
            <Row k="Network (CIDR)" v={s.cidr} /><Row k="Subnet mask" v={s.mask} /><Row k="Wildcard mask" v={s.wildcard} /><Row k="Binary mask" v={s.binaryMask} />
            <Row k="First usable host" v={s.firstHost ?? "—"} /><Row k="Last usable host" v={s.lastHost ?? "—"} /><Row k="Broadcast" v={s.broadcast ?? "—"} copy={s.broadcast !== null} />
            <Row k="Usable hosts" v={s.usableHosts.toLocaleString()} /><Row k="Total addresses" v={s.totalAddresses.toLocaleString()} />
            <Row k="Type" v={s.kind} copy={false} /><Row k="Class / scope" v={`Class ${s.ipClass} · ${s.isPrivate ? "private (RFC 1918)" : "not RFC 1918"}`} copy={false} />
          </div>
        )}
      </Panel2>
      <Panel2 title="Split into smaller subnets">
        <Label text="New prefix length"><input className={mono} inputMode="numeric" value={split} onChange={(e) => setSplit(e.target.value)} /></Label>
        {parts === null ? null : isErr(parts) ? <ErrorLine text={parts.error} /> : (
          <div className="max-h-56 overflow-auto rounded-lg border border-border">
            <table className="w-full text-left text-xs"><thead className="bg-muted/60"><tr><th className="p-2">Subnet</th><th className="p-2">First</th><th className="p-2">Last</th></tr></thead>
              <tbody>{parts.map((p) => <tr key={p.cidr} className="border-t border-border/60 font-mono"><td className="p-2">{p.cidr}</td><td className="p-2">{p.first}</td><td className="p-2">{p.last}</td></tr>)}</tbody></table>
          </div>
        )}
      </Panel2>
      <Panel2 title="IP range to CIDR blocks">
        <Grid><Label text="First address"><input className={mono} value={r1} onChange={(e) => setR1(e.target.value)} /></Label><Label text="Last address"><input className={mono} value={r2} onChange={(e) => setR2(e.target.value)} /></Label></Grid>
        {isErr(range) ? <ErrorLine text={range.error} /> : <><Row k="Addresses in range" v={range.count.toLocaleString()} /><Row k="Smallest CIDR cover" v={range.cidrs.join(", ")} /></>}
      </Panel2>
      <Panel2 title="Do two networks overlap?">
        <Grid><Label text="Network A"><input className={mono} value={a} onChange={(e) => setA(e.target.value)} /></Label><Label text="Network B"><input className={mono} value={b} onChange={(e) => setB(e.target.value)} /></Label></Grid>
        {overlap === null ? <ErrorLine text="Enter two valid networks." /> : <Note tone={overlap ? "amber" : "green"}>{overlap ? "They overlap: they share at least one address." : "They do not overlap."}</Note>}
      </Panel2>
    </div>
  );
}

export function Ipv6Tool() {
  const [q, setQ] = useState("2001:db8:abcd:12::5/64");
  const i = useMemo(() => Net.ipv6Info(q), [q]);
  return (
    <Panel2 title="IPv6 utilities">
      <Label text="IPv6 address, optionally with /prefix"><input className={mono} value={q} onChange={(e) => setQ(e.target.value)} /></Label>
      {isErr(i) ? <ErrorLine text={i.error} /> : (
        <div><Row k="Compressed" v={i.compressed} /><Row k="Expanded" v={i.expanded} /><Row k="Type" v={i.type} copy={false} /><Row k={`Network /${i.prefix}`} v={i.network} /><Row k="Last address" v={i.last} />
          <Row k="Total addresses" v={i.totalAddresses} /><Row k="/64 subnets inside" v={i.subnets64} /><Row k="Reverse DNS" v={i.reverseDns} /></div>
      )}
    </Panel2>
  );
}

export function MacTool() {
  const [q, setQ] = useState("00-1A-2B-3C-4D-5E");
  const m = useMemo(() => Net.macInfo(q), [q]);
  return (
    <Panel2 title="MAC address formats">
      <Label text="MAC address (any common format)"><input className={mono} value={q} onChange={(e) => setQ(e.target.value)} /></Label>
      {isErr(m) ? <ErrorLine text={m.error} /> : (
        <div><Row k="Colon (lower)" v={m.colon} /><Row k="Colon (upper)" v={m.colonUpper} /><Row k="Hyphen (Windows)" v={m.hyphen} /><Row k="Dotted (Cisco)" v={m.cisco} /><Row k="No separators" v={m.bare} /><Row k="OUI (vendor prefix)" v={m.oui} />
          <Row k="Flags" v={[m.multicast ? "multicast" : "unicast", m.locallyAdministered ? "locally administered" : "globally unique", m.broadcast ? "broadcast" : ""].filter(Boolean).join(", ")} copy={false} />
          <p className="mt-2 text-[11px] text-muted-foreground">The vendor name is not looked up here, because that needs an external database.</p></div>
      )}
    </Panel2>
  );
}

/* ------------------------------------ converters ------------------------------------ */
export function UnitsTool() {
  const [group, setGroup] = useState<Cv.Group>("rate");
  const [val, setVal] = useState("100"); const [from, setFrom] = useState("mbps"); const [to, setTo] = useState("gbps");
  const [tv, setTv] = useState("100"); const [tf, setTf] = useState<"C" | "F" | "K">("C");
  const [p1, setP1] = useState("15"); const [p2, setP2] = useState("200");
  const [rA, setRA] = useState("3"); const [rB, setRB] = useState("1");
  const list = Cv.GROUPS[group];
  const pick = (g: Cv.Group) => { setGroup(g); setFrom(Cv.GROUPS[g][2].key); setTo(Cv.GROUPS[g][3].key); };
  const out = Cv.convert(group, val, from, to);
  const temp = Cv.temperature(tv, tf);
  const ratio = Cv.ratioToPercent(rA, rB);
  return (
    <div className="space-y-4">
      <Panel2 title="Unit & data converter">
        <div className="flex flex-wrap gap-2">{([["rate", "Speed (Mbps…)"], ["size", "Data size (MB…)"], ["time", "Time"]] as const).map(([k, l]) => <button key={k} type="button" className={group === k ? primary : btn} onClick={() => pick(k)}>{l}</button>)}</div>
        <Grid cols={3}>
          <Label text="Value"><input className={mono} value={val} onChange={(e) => setVal(e.target.value)} inputMode="decimal" /></Label>
          <Label text="From"><Sel value={from} onChange={setFrom} items={list} /></Label>
          <Label text="To"><Sel value={to} onChange={setTo} items={list} /></Label>
        </Grid>
        {isErr(out) ? <ErrorLine text={out.error} /> : <Row k="Result" v={out.text} />}
        {group === "size" && <Note>MB / GB / TB are decimal (1000), as on vendor sheets. MiB / GiB / TiB are binary (1024), as shown by operating systems. 1 GB is about 0.931 GiB.</Note>}
        {group === "rate" && <Note>Network speed is in bits per second; file speed is usually in bytes per second. 100 Mbps is 12.5 MB/s.</Note>}
      </Panel2>
      <Panel2 title="Temperature">
        <Grid><Label text="Value"><input className={mono} value={tv} onChange={(e) => setTv(e.target.value)} inputMode="decimal" /></Label><Label text="In"><Sel value={tf} onChange={(v) => setTf(v as "C" | "F" | "K")} items={[{ key: "C", label: "Celsius" }, { key: "F", label: "Fahrenheit" }, { key: "K", label: "Kelvin" }]} /></Label></Grid>
        {isErr(temp) ? <ErrorLine text={temp.error} /> : <><Row k="Celsius" v={`${temp.C} °C`} /><Row k="Fahrenheit" v={`${temp.F} °F`} /><Row k="Kelvin" v={`${temp.K} K`} /></>}
      </Panel2>
      <Panel2 title="Percentage & ratio">
        <Grid><Label text="A"><input className={mono} value={p1} onChange={(e) => setP1(e.target.value)} inputMode="decimal" /></Label><Label text="B"><input className={mono} value={p2} onChange={(e) => setP2(e.target.value)} inputMode="decimal" /></Label></Grid>
        <Row k={`${p1 || "A"}% of ${p2 || "B"}`} v={Cv.percentOf(p1, p2) ?? "—"} /><Row k={`${p1 || "A"} is what % of ${p2 || "B"}`} v={Cv.whatPercent(p1, p2) ?? "—"} /><Row k={`Change from ${p1 || "A"} to ${p2 || "B"} (%)`} v={Cv.percentChange(p1, p2) ?? "—"} />
        <Grid><Label text="Ratio first part"><input className={mono} value={rA} onChange={(e) => setRA(e.target.value)} inputMode="decimal" /></Label><Label text="Ratio second part"><input className={mono} value={rB} onChange={(e) => setRB(e.target.value)} inputMode="decimal" /></Label></Grid>
        <Row k="Ratio as percentages" v={ratio ? `${ratio.first}% : ${ratio.second}%` : "—"} />
      </Panel2>
    </div>
  );
}

/* ------------------------------------- telecom ------------------------------------- */
export function SmsTool() {
  const [text, setText] = useState("");
  const r = useMemo(() => Tc.smsSegments(text), [text]);
  return (
    <Panel2 title="SMS segment calculator">
      <Label text="Message text"><textarea className={`${mono} min-h-32`} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type or paste the SMS text…" /></Label>
      <Row k="Encoding" v={r.encoding} copy={false} /><Row k="Characters" v={String(r.characters)} copy={false} /><Row k="Encoded length (units)" v={String(r.units)} copy={false} />
      <Row k="Segments (billed parts)" v={String(r.segments)} copy={false} /><Row k="Room left in last part" v={String(r.remaining)} copy={false} />
      {r.nonGsm.length > 0 && <Note tone="amber">These characters force Unicode (UCS-2): {r.nonGsm.slice(0, 12).join(" ")}{r.nonGsm.length > 12 ? " …" : ""}. Replacing them can cut the segment count.</Note>}
      <p className="text-[11px] text-muted-foreground">{r.note} Carrier rules can differ (for example some routes transliterate characters).</p>
    </Panel2>
  );
}

export function TelecomTool() {
  const [cnt, setCnt] = useState("120000"); const [sec, setSec] = useState("600");
  const [sub, setSub] = useState("100000"); const [del, setDel] = useState("94000"); const [fail, setFail] = useState("4000");
  const [rate, setRate] = useState("200"); const [hrs, setHrs] = useState("24"); const [days, setDays] = useState("30");
  const [msgs, setMsgs] = useState("1000000"); const [sell, setSell] = useState("0.0045"); const [cost, setCost] = useState("0.0030"); const [dlv, setDlv] = useState("96");
  const [vol, setVol] = useState("1000000");
  const [vend, setVend] = useState([{ name: "Vendor A", rate: "0.0040", currency: "USD" }, { name: "Vendor B", rate: "0.0035", currency: "USD" }, { name: "", rate: "", currency: "USD" }]);
  const [bw, setBw] = useState("500"); const [bytes, setBytes] = useState("300");
  const ds = Tc.deliveryStats(sub, del, fail); const tv = Tc.trafficVolume(rate, hrs, days); const rev = Tc.revenueEstimate(msgs, sell, cost, dlv); const cmp = Tc.compareVendors(vend, vol); const bwr = Tc.bandwidthForMessages(bw, bytes);
  return (
    <div className="space-y-4">
      <Note>Quick estimates only. The Traffic &amp; Money billing engine remains the only source of billed figures.</Note>
      <Panel2 title="TPS (transactions per second)">
        <Grid><Label text="Messages / requests"><input className={mono} value={cnt} onChange={(e) => setCnt(e.target.value)} inputMode="decimal" /></Label><Label text="Over seconds"><input className={mono} value={sec} onChange={(e) => setSec(e.target.value)} inputMode="decimal" /></Label></Grid>
        <Row k="TPS" v={Tc.tps(cnt, sec) ?? "—"} />
      </Panel2>
      <Panel2 title="Delivery rate & failed/success ratio">
        <Grid cols={3}><Label text="Submitted"><input className={mono} value={sub} onChange={(e) => setSub(e.target.value)} inputMode="numeric" /></Label><Label text="Delivered"><input className={mono} value={del} onChange={(e) => setDel(e.target.value)} inputMode="numeric" /></Label><Label text="Failed"><input className={mono} value={fail} onChange={(e) => setFail(e.target.value)} inputMode="numeric" /></Label></Grid>
        {isErr(ds) ? <ErrorLine text={ds.error} /> : <><Row k="Delivery rate" v={`${ds.deliveryRate}%`} /><Row k="Failure rate" v={`${ds.failureRate}%`} /><Row k="Pending (no final status)" v={`${ds.pending} (${ds.pendingRate}%)`} /><Row k="Success : failure" v={ds.successToFailRatio} /><Row k="Delivery rate of finished messages" v={ds.deliveryOfFinal === null ? "—" : `${ds.deliveryOfFinal}%`} /></>}
      </Panel2>
      <Panel2 title="Traffic volume from a steady rate">
        <Grid cols={3}><Label text="Messages per second"><input className={mono} value={rate} onChange={(e) => setRate(e.target.value)} inputMode="decimal" /></Label><Label text="Active hours per day"><input className={mono} value={hrs} onChange={(e) => setHrs(e.target.value)} inputMode="decimal" /></Label><Label text="Days"><input className={mono} value={days} onChange={(e) => setDays(e.target.value)} inputMode="numeric" /></Label></Grid>
        {isErr(tv) ? <ErrorLine text={tv.error} /> : <><Row k="Per hour" v={Number(tv.perHour).toLocaleString()} /><Row k="Per day" v={Number(tv.perDay).toLocaleString()} /><Row k={`Over ${days} days`} v={Number(tv.perPeriod).toLocaleString()} /></>}
      </Panel2>
      <Panel2 title="Revenue estimation">
        <Grid cols={3}><Label text="Messages submitted"><input className={mono} value={msgs} onChange={(e) => setMsgs(e.target.value)} inputMode="numeric" /></Label><Label text="Sell rate / message"><input className={mono} value={sell} onChange={(e) => setSell(e.target.value)} inputMode="decimal" /></Label><Label text="Cost rate / message"><input className={mono} value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" /></Label></Grid>
        <Label text="Delivered % (revenue basis)"><input className={mono} value={dlv} onChange={(e) => setDlv(e.target.value)} inputMode="decimal" /></Label>
        {isErr(rev) ? <ErrorLine text={rev.error} /> : <><Row k="Billable messages" v={Number(rev.billable).toLocaleString()} /><Row k="Revenue" v={rev.revenue} /><Row k="Cost" v={rev.cost} /><Row k="Profit" v={rev.profit} /><Row k="Margin" v={rev.marginPct === null ? "—" : `${rev.marginPct}%`} /><p className="text-[11px] text-muted-foreground">{rev.note}</p></>}
      </Panel2>
      <Panel2 title="Vendor rate comparison">
        <Label text="Message volume"><input className={mono} value={vol} onChange={(e) => setVol(e.target.value)} inputMode="numeric" /></Label>
        {vend.map((v, i) => (
          <Grid key={i} cols={3}>
            <input aria-label={`Vendor ${i + 1} name`} className={field} placeholder="Vendor" value={v.name} onChange={(e) => setVend(vend.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            <input aria-label={`Vendor ${i + 1} rate`} className={mono} placeholder="Rate / message" inputMode="decimal" value={v.rate} onChange={(e) => setVend(vend.map((x, j) => (j === i ? { ...x, rate: e.target.value } : x)))} />
            <input aria-label={`Vendor ${i + 1} currency`} className={mono} placeholder="Currency" maxLength={3} value={v.currency} onChange={(e) => setVend(vend.map((x, j) => (j === i ? { ...x, currency: e.target.value } : x)))} />
          </Grid>
        ))}
        <button type="button" className={btn} onClick={() => setVend([...vend, { name: "", rate: "", currency: "USD" }].slice(0, 10))}>Add vendor</button>
        {isErr(cmp) ? <ErrorLine text={cmp.error} /> : cmp.groups.map((g) => (
          <div key={g.currency} className="overflow-auto rounded-lg border border-border"><table className="w-full text-left text-xs"><caption className="p-2 text-left font-bold">{g.currency} (currencies are never mixed)</caption>
            <thead className="bg-muted/60"><tr><th className="p-2">Vendor</th><th className="p-2">Rate</th><th className="p-2">Total</th><th className="p-2">Extra vs cheapest</th></tr></thead>
            <tbody>{g.rows.map((r) => <tr key={r.name} className={`border-t border-border/60 ${r.best ? "font-extrabold text-emerald-700 dark:text-emerald-300" : ""}`}><td className="p-2">{r.name}{r.best ? " ✓" : ""}</td><td className="p-2 font-mono">{r.rate}</td><td className="p-2 font-mono">{r.total}</td><td className="p-2 font-mono">{r.extraVsBest}</td></tr>)}</tbody></table></div>
        ))}
      </Panel2>
      <Panel2 title="Basic bandwidth">
        <Grid><Label text="Messages per second"><input className={mono} value={bw} onChange={(e) => setBw(e.target.value)} inputMode="decimal" /></Label><Label text="Bytes per message (on the wire)"><input className={mono} value={bytes} onChange={(e) => setBytes(e.target.value)} inputMode="decimal" /></Label></Grid>
        <Row k="Needed" v={bwr ? `${bwr.mbps} Mbps (${bwr.kbps} Kbps)` : "—"} /><p className="text-[11px] text-muted-foreground">Payload only. Add 20–40% for protocol overhead (TCP/TLS/HTTP) when sizing a link.</p>
      </Panel2>
    </div>
  );
}

/* --------------------------------------- SLA --------------------------------------- */
const nowLocal = () => { const d = new Date(Date.now() - new Date().getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
export function SlaTool() {
  const [from, setFrom] = useState(""); const [to, setTo] = useState(nowLocal());
  const [dm, setDm] = useState("43"); const [pm, setPm] = useState("43200"); const [target, setTarget] = useState("99.9");
  const [start, setStart] = useState(nowLocal()); const [hours, setHours] = useState("4"); const [mode, setMode] = useState<"calendar" | "business">("calendar"); const [resolved, setResolved] = useState("");
  const [cal, setCal] = useState<Sla.Calendar>(Sla.DEFAULT_CALENDAR); const [holidays, setHolidays] = useState("");
  const [ss, setSs] = useState("22:00"); const [se, setSe] = useState("06:00"); const [br, setBr] = useState("30");
  const [rev, setRev] = useState("1000"); const [cost, setCost] = useState("800");
  const [nowTick, setNowTick] = useState(() => new Date().toISOString());
  useEffect(() => { const t = window.setInterval(() => setNowTick(new Date().toISOString()), 30000); return () => window.clearInterval(t); }, []);
  const diff = from ? Sla.between(new Date(from).toISOString(), new Date(to).toISOString()) : null;
  const av = Sla.availability(dm, pm);
  const calendar = { ...cal, holidays: holidays.split(/[\s,]+/).filter((h) => /^\d{4}-\d{2}-\d{2}$/.test(h)) };
  const st = Sla.slaStatus({ start: new Date(start).toISOString(), targetHours: hours, mode, now: nowTick, resolved: resolved ? new Date(resolved).toISOString() : undefined, calendar });
  const sh = Sla.shiftLength(ss, se, br); const mg = Sla.margin(rev, cost);
  const bm = from && !isErr(diff) && diff && !diff.negative ? Sla.businessMinutes(new Date(from).getTime(), new Date(to).getTime(), calendar) : null;
  const dayChip = (d: number, l: string) => <button key={d} type="button" aria-pressed={cal.days.includes(d)} className={cal.days.includes(d) ? primary : btn} onClick={() => setCal({ ...cal, days: cal.days.includes(d) ? cal.days.filter((x) => x !== d) : [...cal.days, d] })}>{l}</button>;
  return (
    <div className="space-y-4">
      <Panel2 title="Business calendar used below">
        <Grid cols={3}><Label text="Time zone (IANA)"><input className={mono} value={cal.timeZone} onChange={(e) => setCal({ ...cal, timeZone: e.target.value })} /></Label><Label text="Opens"><input type="time" className={mono} value={cal.start} onChange={(e) => setCal({ ...cal, start: e.target.value })} /></Label><Label text="Closes"><input type="time" className={mono} value={cal.end} onChange={(e) => setCal({ ...cal, end: e.target.value })} /></Label></Grid>
        <div className="flex flex-wrap gap-2">{[[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [0, "Sun"]].map(([d, l]) => dayChip(d as number, l as string))}</div>
        <Label text="Holidays (YYYY-MM-DD, comma separated)"><input className={mono} value={holidays} onChange={(e) => setHolidays(e.target.value)} placeholder="2026-12-25, 2027-03-23" /></Label>
        <Note>This page has no saved company calendar. Set the one that applies to the SLA you are checking; it is used only for business-hours results and is not saved.</Note>
      </Panel2>
      <Panel2 title="Incident / downtime duration & time difference">
        <Grid><Label text="From"><input type="datetime-local" className={mono} value={from} onChange={(e) => setFrom(e.target.value)} /></Label><Label text="To"><input type="datetime-local" className={mono} value={to} onChange={(e) => setTo(e.target.value)} /></Label></Grid>
        {!diff ? <p className="text-xs text-muted-foreground">Enter the start of the incident.</p> : isErr(diff) ? <ErrorLine text={diff.error} /> : <><Row k="Elapsed" v={diff.text} /><Row k="Minutes" v={String(diff.minutes)} /><Row k="Hours" v={diff.hours} />{bm !== null && !isErr(bm) && <Row k="Business time only" v={Sla.fmtDuration((bm as number) * 60000)} />}{bm !== null && isErr(bm) && <ErrorLine text={bm.error} />}{diff.negative && <Note tone="amber">The end is before the start.</Note>}</>}
      </Panel2>
      <Panel2 title="SLA deadline, remaining time & breach check">
        <Grid cols={3}><Label text="Ticket / incident start"><input type="datetime-local" className={mono} value={start} onChange={(e) => setStart(e.target.value)} /></Label><Label text="SLA target (hours)"><input className={mono} value={hours} onChange={(e) => setHours(e.target.value)} inputMode="decimal" /></Label><Label text="Clock"><Sel value={mode} onChange={(v) => setMode(v as "calendar" | "business")} items={[{ key: "calendar", label: "24×7 (calendar)" }, { key: "business", label: "Business hours only" }]} /></Label></Grid>
        <Label text="Resolved at (leave empty if still open)"><input type="datetime-local" className={mono} value={resolved} onChange={(e) => setResolved(e.target.value)} /></Label>
        {isErr(st) ? <ErrorLine text={st.error} /> : <><Row k="Deadline" v={new Date(st.deadline).toLocaleString()} copy={false} /><Row k={st.remainingMs >= 0 ? "Time remaining" : "Overdue by"} v={st.remainingMs >= 0 ? st.remainingText : st.remainingText.replace("-", "")} /><Row k="Target used" v={st.pctUsed === null ? "—" : `${st.pctUsed}%`} copy={false} /><Note tone={st.breached ? "red" : st.verdict.startsWith("At risk") ? "amber" : "green"}>{st.verdict}</Note></>}
        <p className="text-[11px] text-muted-foreground">An estimate from the times you entered. The official SLA status is the one shown on the ticket.</p>
      </Panel2>
      <Panel2 title="Availability & allowed downtime">
        <Grid cols={3}><Label text="Downtime (minutes)"><input className={mono} value={dm} onChange={(e) => setDm(e.target.value)} inputMode="decimal" /></Label><Label text="Period (minutes; 43200 = 30 days)"><input className={mono} value={pm} onChange={(e) => setPm(e.target.value)} inputMode="decimal" /></Label><Label text="Target availability %"><input className={mono} value={target} onChange={(e) => setTarget(e.target.value)} inputMode="decimal" /></Label></Grid>
        <Row k="Availability" v={isErr(av) ? "—" : `${av.availabilityPct}%`} /><Row k={`Allowed downtime at ${target}%`} v={Sla.allowedDowntime(target, pm) === null ? "—" : `${Sla.allowedDowntime(target, pm)} min`} />
        {isErr(av) && <ErrorLine text={av.error} />}
      </Panel2>
      <Panel2 title="Shift duration">
        <Grid cols={3}><Label text="Start"><input type="time" className={mono} value={ss} onChange={(e) => setSs(e.target.value)} /></Label><Label text="End"><input type="time" className={mono} value={se} onChange={(e) => setSe(e.target.value)} /></Label><Label text="Unpaid break (min)"><input className={mono} value={br} onChange={(e) => setBr(e.target.value)} inputMode="numeric" /></Label></Grid>
        {isErr(sh) ? <ErrorLine text={sh.error} /> : <><Row k="Shift length" v={sh.gross} /><Row k="Working time" v={`${sh.net} (${sh.netHours} h)`} />{sh.crossesMidnight && <p className="text-[11px] text-muted-foreground">Crosses midnight.</p>}</>}
      </Panel2>
      <Panel2 title="Revenue margin">
        <Grid><Label text="Revenue"><input className={mono} value={rev} onChange={(e) => setRev(e.target.value)} inputMode="decimal" /></Label><Label text="Cost"><input className={mono} value={cost} onChange={(e) => setCost(e.target.value)} inputMode="decimal" /></Label></Grid>
        {isErr(mg) ? <ErrorLine text={mg.error} /> : <><Row k="Profit" v={mg.profit} /><Row k="Margin (of revenue)" v={mg.marginPct === null ? "—" : `${mg.marginPct}%`} /><Row k="Markup (on cost)" v={mg.markupPct === null ? "—" : `${mg.markupPct}%`} /></>}
      </Panel2>
    </div>
  );
}

/* ------------------------------------ security ------------------------------------ */
export function PasswordTool() {
  const [o, setO] = useState<Sec.PwOptions>({ length: 20, lower: true, upper: true, digits: true, symbols: true, avoidAmbiguous: true });
  const [pw, setPw] = useState(""); const [err, setErr] = useState<string | null>(null);
  const [check, setCheck] = useState(""); const [show, setShow] = useState(false);
  const make = () => { try { setPw(Sec.generatePassword(o)); setErr(null); } catch (e) { setErr(e instanceof Error ? e.message : "Could not generate."); } };
  useEffect(() => { make(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  const s = Sec.passwordStrength(check);
  const tone = ["red", "red", "amber", "green", "green"][s.score] as "red" | "amber" | "green";
  const flag = (k: "lower" | "upper" | "digits" | "symbols" | "avoidAmbiguous", label: string) => <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={o[k]} onChange={(e) => setO({ ...o, [k]: e.target.checked })} />{label}</label>;
  return (
    <div className="space-y-4">
      <Panel2 title="Secure password generator">
        <Label text={`Length: ${o.length}`}><input type="range" min={8} max={64} value={o.length} onChange={(e) => setO({ ...o, length: Number(e.target.value) })} className="w-full" /></Label>
        <div className="flex flex-wrap gap-4">{flag("lower", "a–z")}{flag("upper", "A–Z")}{flag("digits", "0–9")}{flag("symbols", "Symbols")}{flag("avoidAmbiguous", "Avoid look-alikes (l 1 I O 0)")}</div>
        <div className="flex gap-2"><input readOnly aria-label="Generated password" className={mono} value={pw} onFocus={(e) => e.currentTarget.select()} /><button type="button" className={primary} onClick={make}>Generate</button><CopyButton text={pw} /></div>
        <ErrorLine text={err} />
        <Note>Created in your browser with secure random numbers. It is never sent to the server, saved or logged; it disappears when you leave this page.</Note>
      </Panel2>
      <Panel2 title="Password strength check">
        <div className="flex gap-2"><input className={mono} type={show ? "text" : "password"} autoComplete="off" spellCheck={false} aria-label="Password to check" value={check} onChange={(e) => setCheck(e.target.value)} placeholder="Type a password to test" /><button type="button" className={btn} onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</button></div>
        {check && <><Note tone={tone}>{s.label} · about {s.entropyBits} bits</Note>{s.notes.map((n) => <p key={n} className="text-xs text-muted-foreground">• {n}</p>)}</>}
        <p className="text-[11px] text-muted-foreground">An estimate based on length, variety and common patterns. It cannot tell whether a password has appeared in a data breach. Do not type a password you currently use for a live account.</p>
      </Panel2>
    </div>
  );
}

export function HashTool() {
  const [text, setText] = useState(""); const [hash, setHash] = useState("");
  const [bytes, setBytes] = useState("32"); const [tokFmt, setTokFmt] = useState<"hex" | "base64url">("hex"); const [tok, setTok] = useState("");
  const [enc, setEnc] = useState("Hello, پاکستان ✓"); const [kind, setKind] = useState("base64");
  useEffect(() => { let live = true; Sec.sha256Hex(text).then((h) => live && setHash(h)).catch(() => live && setHash("Hashing needs a secure (https) page.")); return () => { live = false; }; }, [text]);
  const encoded = useMemo(() => ({ base64: Sec.base64Encode(enc), base64url: Sec.base64Encode(enc, true), url: Sec.urlEncode(enc), hex: Sec.hexEncode(enc), html: Sec.htmlEscape(enc) }[kind] ?? ""), [enc, kind]);
  const decoded = useMemo(() => (kind === "base64" || kind === "base64url" ? Sec.base64Decode(enc) : kind === "url" ? Sec.urlDecode(enc) : kind === "hex" ? Sec.hexDecode(enc) : { text: Sec.htmlUnescape(enc) }), [enc, kind]);
  return (
    <div className="space-y-4">
      <Panel2 title="SHA-256 hash"><Label text="Text"><textarea className={`${mono} min-h-20`} value={text} onChange={(e) => setText(e.target.value)} /></Label><Row k="SHA-256" v={hash} /><p className="text-[11px] text-muted-foreground">Computed locally. A hash is one-way: it cannot be turned back into the text. Do not use plain SHA-256 to store passwords.</p></Panel2>
      <Panel2 title="Secure random token">
        <Grid><Label text="Bytes of randomness (8–128)"><input className={mono} value={bytes} onChange={(e) => setBytes(e.target.value)} inputMode="numeric" /></Label><Label text="Format"><Sel value={tokFmt} onChange={(v) => setTokFmt(v as "hex" | "base64url")} items={[{ key: "hex", label: "Hex" }, { key: "base64url", label: "Base64 (URL-safe)" }]} /></Label></Grid>
        <div className="flex gap-2"><input readOnly aria-label="Generated token" className={mono} value={tok} /><button type="button" className={primary} onClick={() => setTok(Sec.generateToken(Number(bytes) || 32, tokFmt))}>Generate</button><CopyButton text={tok} /></div>
        <Note>Generated locally and never stored or logged. Copy it now; it cannot be recovered.</Note>
      </Panel2>
      <Panel2 title="Encode / decode">
        <Label text="Type"><Sel value={kind} onChange={setKind} items={[{ key: "base64", label: "Base64" }, { key: "base64url", label: "Base64 URL-safe" }, { key: "url", label: "URL (percent-encoding)" }, { key: "hex", label: "Hex" }, { key: "html", label: "HTML entities" }]} /></Label>
        <Label text="Input"><textarea className={`${mono} min-h-20`} value={enc} onChange={(e) => setEnc(e.target.value)} /></Label>
        <Row k="Encoded" v={encoded} />{"error" in decoded ? <Row k="Decoded" v="(input is not valid for decoding)" copy={false} /> : <Row k="Decoded" v={decoded.text} />}
        <p className="text-[11px] text-muted-foreground">Encoding is not encryption: anyone can reverse it.</p>
      </Panel2>
    </div>
  );
}

/* --------------------------------------- data --------------------------------------- */
export function JsonXmlTool() {
  const [mode, setMode] = useState<"json" | "xml">("json"); const [src, setSrc] = useState('{"ok":true,"items":[1,2,3]}'); const [indent, setIndent] = useState(2);
  const out = mode === "json" ? Dt.formatJson(src, indent) : Dt.formatXml(src, indent);
  return (
    <Panel2 title="JSON & XML formatter">
      <div className="flex flex-wrap gap-2"><button type="button" className={mode === "json" ? primary : btn} onClick={() => setMode("json")}>JSON</button><button type="button" className={mode === "xml" ? primary : btn} onClick={() => setMode("xml")}>XML</button>
        <select aria-label="Indent" className="rounded-lg border border-input bg-background px-2 text-xs font-bold" value={indent} onChange={(e) => setIndent(Number(e.target.value))}><option value={2}>2 spaces</option><option value={4}>4 spaces</option></select>
        {mode === "json" && <button type="button" className={btn} onClick={() => { const m = Dt.minifyJson(src); if ("text" in m) setSrc(m.text); }}>Minify</button>}</div>
      <Label text="Paste here"><textarea className={`${mono} min-h-40`} spellCheck={false} value={src} onChange={(e) => setSrc(e.target.value)} /></Label>
      {"error" in out ? <ErrorLine text={`Not valid ${mode.toUpperCase()}: ${out.error}${"line" in out && out.line ? ` (line ${out.line}, column ${(out as { column?: number }).column})` : ""}`} /> : <><Note tone="green">Valid {mode.toUpperCase()}{mode === "xml" ? " (well formed; not checked against a schema)" : ""}.</Note><textarea readOnly aria-label="Formatted result" className={`${mono} min-h-40`} value={out.text} /><div className="flex gap-2"><CopyButton text={out.text} /><button type="button" className={btn} onClick={() => saveText(`formatted.${mode}`, out.text)}><Download size={13} />Save</button></div></>}
    </Panel2>
  );
}

export function CsvTool() {
  const [src, setSrc] = useState(""); const [delim, setDelim] = useState(""); const [err, setErr] = useState<string | null>(null);
  const parsed = useMemo(() => (src ? Dt.parseCsv(src, delim || undefined) : null), [src, delim]);
  const open = async (f: File | undefined) => {
    setErr(null); if (!f) return;
    if (!/\.(csv|tsv|txt)$/i.test(f.name)) return setErr("Choose a .csv, .tsv or .txt file. For Excel files use CSV / Excel preview.");
    if (f.size > 5 * 1024 * 1024) return setErr("That file is over 5 MB. Open it in a spreadsheet program instead.");
    setSrc(await f.text());
  };
  return (
    <Panel2 title="CSV viewer">
      <Grid><Label text="Open a file (read in your browser only)"><input type="file" accept=".csv,.tsv,.txt,text/csv" className={field} onChange={(e) => void open(e.target.files?.[0])} /></Label>
        <Label text="Delimiter"><Sel value={delim} onChange={setDelim} items={[{ key: "", label: "Detect automatically" }, { key: ",", label: "Comma" }, { key: ";", label: "Semicolon" }, { key: "\t", label: "Tab" }, { key: "|", label: "Pipe" }]} /></Label></Grid>
      <Label text="…or paste CSV text"><textarea className={`${mono} min-h-24`} value={src} onChange={(e) => setSrc(e.target.value)} /></Label>
      <ErrorLine text={err} />
      {parsed && (<>
        <p className="text-xs text-muted-foreground">{parsed.rows.length.toLocaleString()} rows{parsed.truncated ? " (showing the first 5,000)" : ""} · delimiter “{parsed.delimiter === "\t" ? "tab" : parsed.delimiter}”</p>
        <div className="max-h-96 overflow-auto rounded-lg border border-border"><table className="w-full text-left text-xs"><thead className="sticky top-0 bg-muted">{parsed.rows[0] && <tr>{parsed.rows[0].map((h, i) => <th key={i} className="whitespace-nowrap p-2">{h}</th>)}</tr>}</thead>
          <tbody>{parsed.rows.slice(1, 501).map((r, i) => <tr key={i} className="border-t border-border/60">{r.map((c, j) => <td key={j} className="whitespace-nowrap p-2">{c}</td>)}</tr>)}</tbody></table></div>
        {parsed.rows.length > 501 && <p className="text-[11px] text-muted-foreground">Showing the first 500 data rows on screen.</p>}
      </>)}
    </Panel2>
  );
}

export function ApiTool() {
  const [code, setCode] = useState("404"); const [raw, setRaw] = useState('HTTP/1.1 200 OK\nContent-Type: application/json\n\n{"status":"ok","count":3}');
  const st = Dt.httpStatus(code); const resp = Dt.formatApiResponse(raw);
  return (
    <div className="space-y-4">
      <Panel2 title="HTTP status interpreter">
        <Label text="Status code"><input className={mono} value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" /></Label>
        {isErr(st) ? <ErrorLine text={st.error} /> : <><Row k="Code" v={`${st.code} ${st.name}`} copy={false} /><Row k="Class" v={st.class} copy={false} /><Row k="Meaning" v={st.meaning} copy={false} /><Row k="What to do" v={st.next} copy={false} /></>}
        <p className="text-[11px] text-muted-foreground">Explained from a built-in table. This tool never sends a request to any address.</p>
      </Panel2>
      <Panel2 title="API response formatter">
        <Label text="Paste a raw response (status line + headers + body, or just a body)"><textarea className={`${mono} min-h-32`} spellCheck={false} value={raw} onChange={(e) => setRaw(e.target.value)} /></Label>
        {isErr(resp) ? <ErrorLine text={resp.error} /> : <>
          {resp.status !== null && <Row k="Status" v={`${resp.status}`} copy={false} />}
          {Object.keys(resp.headers).length > 0 && <div className="rounded-lg border border-border p-2 text-xs">{Object.entries(resp.headers).map(([k, v]) => <p key={k} className="font-mono"><b>{k}</b>: {v}</p>)}</div>}
          <Note tone={resp.isJson ? "green" : "grey"}>{resp.isJson ? "Body is valid JSON." : "Body is not JSON (shown as text)."}</Note>
          <textarea readOnly aria-label="Formatted body" className={`${mono} min-h-32`} value={resp.bodyText} /><CopyButton text={resp.bodyText} /></>}
      </Panel2>
    </div>
  );
}
