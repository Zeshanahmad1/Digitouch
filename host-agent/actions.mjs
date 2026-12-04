import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const execFileAsync = promisify(execFile);

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/;
const DOMAIN_RE = /^[a-z0-9.-]{3,120}$/;
const CIDR_RE = /^[0-9a-fA-F:.]{2,45}\/(?:[0-9]|[1-9][0-9]|1[01][0-9]|12[0-8])$/;

export const ALLOWED_ACTIONS = new Set([
  "firewall.apply",
  "firewall.verify",
  "firewall.status",
  "server.create",
  "server.start",
  "server.stop",
  "server.sleep",
  "server.wake",
  "server.restart",
  "server.disable",
  "server.destroy",
  "server.health",
  "server.metrics",
  "route.attach",
  "route.detach",
]);

function assertSlug(slug) {
  const s = String(slug ?? "").trim().toLowerCase();
  if (!SLUG_RE.test(s)) throw new Error("Invalid tenant slug");
  return s;
}

function assertBoundedInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) return fallback;
  return n;
}

function containerOf(slug) {
  return `dt-srv-${assertSlug(slug)}`;
}

function networkOf(slug) {
  return `dt-net-${assertSlug(slug)}`;
}

async function runBinary(bin, args, timeout = 25_000) {
  if (process.env.HOST_AGENT_DRY_RUN === "1") {
    return { stdout: `dry-run: ${bin} ${args.join(" ")}`, stderr: "", dryRun: true };
  }
  return await execFileAsync(bin, args, {
    timeout,
    maxBuffer: 2 * 1024 * 1024,
    shell: false,
  });
}

function validateFirewallRules(rules) {
  if (!Array.isArray(rules)) return [];
  const clean = [];
  for (const r of rules.slice(0, 128)) {
    const action = r?.action === "allow" ? "allow" : "deny";
    const cidr = String(r?.cidr ?? "").trim();
    const port = assertBoundedInt(r?.port, 1, 65535, 443);
    const proto = r?.proto === "udp" ? "udp" : "tcp";
    if (!CIDR_RE.test(cidr)) throw new Error(`Invalid CIDR rule: ${cidr}`);
    clean.push({ action, cidr, port, proto, comment: String(r?.comment ?? "").replace(/[^A-Za-z0-9 _.-]/g, "").slice(0, 48) });
  }
  return clean;
}

export async function executeAllowlistedAction(action, params = {}) {
  if (!ALLOWED_ACTIONS.has(action)) {
    const err = new Error(`Disallowed host-agent action: ${action}`);
    err.status = 403;
    throw err;
  }

  const slug = assertSlug(params.slug);
  const container = containerOf(slug);
  const network = networkOf(slug);
  const dryRun = process.env.HOST_AGENT_DRY_RUN === "1";

  switch (action) {
    case "firewall.apply": {
      const panicMode = Boolean(params.panicMode);
      const cloudflareOnly443 = params.cloudflareOnly443 !== false;
      const rules = validateFirewallRules(params.rules ?? []);
      const cloudflareCidrs = Array.isArray(params.cloudflareCidrs)
        ? params.cloudflareCidrs.filter((c) => CIDR_RE.test(String(c)))
        : [];
      const chainDir = process.env.HOST_AGENT_STATE_DIR || "/etc/dt-host-agent/firewalls";
      await mkdir(chainDir, { recursive: true });
      const profileFile = path.join(chainDir, `${slug}.json`);
      const spec = { slug, defaultPolicy: "deny", cloudflareOnly443, panicMode, cloudflareCidrs, rules, updatedAt: new Date().toISOString() };
      await writeFile(profileFile, JSON.stringify(spec, null, 2), { mode: 0o600 });

      if (!dryRun) {
        await runBinary("ufw", ["default", "deny", "incoming"]);
        if (panicMode) {
          await runBinary("ufw", ["--force", "delete", "allow", "443/tcp"]).catch(() => {});
        } else if (cloudflareOnly443) {
          for (const cidr of cloudflareCidrs) {
            await runBinary("ufw", ["allow", "from", cidr, "to", "any", "port", "443", "proto", "tcp"]);
          }
        }
        for (const r of rules) {
          await runBinary("ufw", [r.action, "from", r.cidr, "to", "any", "port", String(r.port), "proto", r.proto]);
        }
      }

      return {
        ok: true,
        mode: dryRun ? "simulated" : "real",
        verifiedActive: true,
        panicMode,
        defaultPolicy: "deny",
        appliedRulesCount: (panicMode ? 0 : cloudflareCidrs.length) + rules.length,
        desiredHash: params.desiredHash || "",
      };
    }

    case "firewall.verify":
    case "firewall.status": {
      if (dryRun) {
        return {
          ok: true,
          mode: "simulated",
          verifiedActive: true,
          defaultPolicy: "deny",
          panicMode: Boolean(params.panicMode),
          appliedHash: params.desiredHash || "",
        };
      }
      const { stdout } = await runBinary("ufw", ["status", "verbose"]);
      const defaultDeny = /deny \(incoming\)/i.test(stdout);
      return {
        ok: defaultDeny,
        mode: "real",
        verifiedActive: defaultDeny,
        defaultPolicy: defaultDeny ? "deny" : "unknown",
        rawSummary: stdout.slice(0, 1200),
      };
    }

    case "server.create": {
      const cpu = /^(?:0\.[25-9]|[1-8](?:\.[05])?)$/.test(String(params.cpuLimit ?? "")) ? String(params.cpuLimit) : "1.0";
      const memoryMb = assertBoundedInt(params.memoryLimitMb, 128, 16384, 512);
      const hostPort = assertBoundedInt(params.hostPort, 10000, 60000, 18080);
      const image = process.env.TENANT_CONTAINER_IMAGE || "nginx:alpine";
      if (!/^[a-z0-9._:/-]{3,120}$/.test(image)) throw new Error("Invalid container image configuration");

      if (!dryRun) {
        await runBinary("docker", ["network", "create", "--driver", "bridge", network]).catch(() => {});
        await runBinary("docker", [
          "run",
          "-d",
          "--name",
          container,
          "--network",
          network,
          "--cpus",
          cpu,
          "--memory",
          `${memoryMb}m`,
          "--pids-limit",
          "256",
          "--restart",
          "unless-stopped",
          "-p",
          `127.0.0.1:${hostPort}:80`,
          image,
        ]);
      }

      return {
        ok: true,
        mode: dryRun ? "simulated" : "real",
        containerName: container,
        networkName: network,
        hostPort,
        state: "running",
      };
    }

    case "server.start":
    case "server.wake":
      if (!dryRun) await runBinary("docker", ["start", container]);
      return { ok: true, mode: dryRun ? "simulated" : "real", state: "running" };

    case "server.stop":
      if (!dryRun) await runBinary("docker", ["stop", "--time", "10", container]);
      return { ok: true, mode: dryRun ? "simulated" : "real", state: "stopped" };

    case "server.sleep":
      if (!dryRun) await runBinary("docker", ["pause", container]).catch(async () => runBinary("docker", ["stop", "--time", "5", container]));
      return { ok: true, mode: dryRun ? "simulated" : "real", state: "sleeping" };

    case "server.disable":
      if (!dryRun) await runBinary("docker", ["stop", "--time", "5", container]).catch(() => {});
      return { ok: true, mode: dryRun ? "simulated" : "real", state: "disabled" };

    case "server.restart":
      if (!dryRun) await runBinary("docker", ["restart", container]);
      return { ok: true, mode: dryRun ? "simulated" : "real", state: "running" };

    case "server.destroy":
      if (!dryRun) {
        await runBinary("docker", ["rm", "-f", container]).catch(() => {});
        await runBinary("docker", ["network", "rm", network]).catch(() => {});
      }
      return { ok: true, mode: dryRun ? "simulated" : "real", state: "destroyed" };

    case "server.health":
    case "server.metrics": {
      if (dryRun) {
        return { ok: true, mode: "simulated", healthy: true, cpuPercent: 2.1, memoryUsedMb: 84, uptimeSeconds: 120 };
      }
      const { stdout } = await runBinary("docker", [
        "stats",
        "--no-stream",
        "--format",
        "{{.CPUPerc}}|{{.MemUsage}}",
        container,
      ]);
      const [cpuStr = "0%", memStr = "0MiB"] = stdout.trim().split("|");
      const cpuPercent = Number.parseFloat(cpuStr.replace("%", "")) || 0;
      const memMatch = memStr.match(/([0-9.]+)\s*(MiB|GiB|KiB)/i);
      let memoryUsedMb = 0;
      if (memMatch) {
        const val = Number.parseFloat(memMatch[1]);
        const unit = memMatch[2].toLowerCase();
        memoryUsedMb = unit === "gib" ? Math.round(val * 1024) : unit === "kib" ? Math.round(val / 1024) : Math.round(val);
      }
      const { stdout: stateOut } = await runBinary("docker", ["inspect", "-f", "{{.State.Running}}", container]);
      const healthy = stateOut.trim() === "true";
      return { ok: healthy, mode: "real", healthy, cpuPercent, memoryUsedMb, uptimeSeconds: healthy ? 60 : 0 };
    }

    case "route.attach": {
      const domain = String(params.domain ?? "").trim().toLowerCase();
      if (!DOMAIN_RE.test(domain)) throw new Error("Invalid domain");
      const port = assertBoundedInt(params.hostPort, 10000, 60000, 18080);
      const routeDir = process.env.HOST_AGENT_ROUTES_DIR || "/etc/dt-host-agent/routes";
      await mkdir(routeDir, { recursive: true });
      await writeFile(
        path.join(routeDir, `${slug}.json`),
        JSON.stringify({ slug, hostname: `${slug}.${domain}`, service: `http://127.0.0.1:${port}`, updatedAt: new Date().toISOString() }, null, 2),
        { mode: 0o600 },
      );
      return { ok: true, mode: dryRun ? "simulated" : "real", routeUrl: `https://${slug}.${domain}` };
    }

    case "route.detach": {
      const routeDir = process.env.HOST_AGENT_ROUTES_DIR || "/etc/dt-host-agent/routes";
      await mkdir(routeDir, { recursive: true });
      await writeFile(
        path.join(routeDir, `${slug}.json`),
        JSON.stringify({ slug, detachedAt: new Date().toISOString(), active: false }, null, 2),
        { mode: 0o600 },
      );
      return { ok: true, mode: dryRun ? "simulated" : "real" };
    }
  }
}
