/**
 * Read-only CLI allowlist for the chat diagnostics widget.
 * Only commands that match an explicit pattern for the chosen vendor are accepted;
 * everything else (config modes, pipes, redirects, chaining, reload, clear, debug …) is refused.
 * NOTE: this validates a command. It does not execute anything: running it against a device
 * must go through a jump host / vendor API with its own credentials and audit log.
 */
export type Vendor = "cisco_ios" | "huawei_vrp" | "juniper_junos";
export const VENDORS: Vendor[] = ["cisco_ios", "huawei_vrp", "juniper_junos"];

const HOST = "[A-Za-z0-9](?:[A-Za-z0-9.-]{0,60}[A-Za-z0-9])?|[0-9A-Fa-f:]{2,39}";
const IFACE = "[A-Za-z][A-Za-z0-9/._-]{0,30}";
const rx = (body: string) => new RegExp(`^${body}$`, "i");

const COMMON_PROBES = [rx(`ping (?:${HOST})`), rx(`ping (?:${HOST}) count [1-9]\\d?`)];

const ALLOW: Record<Vendor, RegExp[]> = {
  cisco_ios: [
    ...COMMON_PROBES, rx(`traceroute (?:${HOST})`),
    rx("show ip bgp summary"), rx("show bgp summary"), rx("show ip interface brief"), rx("show version"), rx("show clock"),
    rx(`show interfaces?(?: ${IFACE})?`), rx(`show interfaces ${IFACE} status`), rx("show ip ospf neighbor"),
    rx(`show ip route(?: ${HOST}(?:/\\d{1,2})?)?`), rx("show logging"), rx("show inventory"), rx("show ip arp"),
  ],
  huawei_vrp: [
    ...COMMON_PROBES, rx(`tracert (?:${HOST})`),
    rx("display bgp peer"), rx("display bgp ipv4 all peer"), rx("display ip interface brief"), rx("display version"), rx("display clock"),
    rx(`display interface(?: ${IFACE})?`), rx("display ospf peer"), rx("display ip routing-table"), rx("display logbuffer"), rx("display alarm active"),
  ],
  juniper_junos: [
    rx(`ping (?:${HOST}) count [1-9]\\d?`), rx(`traceroute (?:${HOST})`),
    rx("show bgp summary"), rx("show interfaces terse"), rx(`show interfaces ${IFACE}(?: terse| brief)?`), rx("show route"),
    rx("show version"), rx("show system alarms"), rx("show chassis alarms"), rx("show ospf neighbor"), rx("show log messages"),
  ],
};

export type CliCheck = { ok: true; vendor: Vendor; command: string } | { ok: false; reason: string };

export function validateCliCommand(vendor: string, input: unknown): CliCheck {
  if (!VENDORS.includes(vendor as Vendor)) return { ok: false, reason: "Unsupported vendor." };
  const command = String(input ?? "").replace(/\s+/g, " ").trim();
  if (!command) return { ok: false, reason: "Enter a command." };
  if (command.length > 120) return { ok: false, reason: "Command is too long." };
  if (!/^[A-Za-z0-9 .:/_-]+$/.test(command)) return { ok: false, reason: "Only plain read-only commands are allowed (no pipes, redirects or chaining)." };
  if (ALLOW[vendor as Vendor].some((pattern) => pattern.test(command))) return { ok: true, vendor: vendor as Vendor, command };
  return { ok: false, reason: "This command is not on the read-only allowlist." };
}
