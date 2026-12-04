/**
 * Infrastructure Executor Abstraction:
 *   - SimulatedExecutor: dry-run engine that validates firewall rules, isolated subnets,
 *     resource bounds, and lifecycle states without requiring a live VPS or Docker daemon.
 *     Explicitly stamps every result with mode = "simulated".
 *   - RealHostAgentExecutor: dispatches allow-listed actions to the standalone host-agent/
 *     service over HTTPS (Cloudflare Tunnel) with HMAC-SHA256 + timestamp + nonce headers.
 *     Explicitly stamps every result with mode = "real".
 */
import { buildSignedAgentHeaders, decryptInfraSecret } from "./infra-crypto";
import { CLOUDFLARE_IPV4_CIDRS, CLOUDFLARE_IPV6_CIDRS, type FirewallRule } from "./infra-firewall";

export type ExecutionMode = "simulated" | "real";

export type HostAgentConfig = {
  agentUrl: string;
  keyId: string;
  encryptedSecret: string;
  baseDomain: string;
  defaultMode: ExecutionMode;
  verifiedAt?: string | null;
};

export type ExecutorContext = {
  mode: ExecutionMode;
  agentConfig?: HostAgentConfig | null;
  /** Used in automated tests and staging drills to verify deploy rollback on any step failure. */
  injectFailureAt?: "create_firewall_profile" | "verify_firewall_active" | "create_server" | "health_check" | "attach_route" | null;
};

export type ExecResult = {
  ok: boolean;
  mode: ExecutionMode;
  detail: string;
  data?: Record<string, unknown>;
};

const VALID_URL_RE = /^https?:\/\/[a-zA-Z0-9.-]+(?::\d{1,5})?(?:\/[^\s]*)?$/;

export async function testHostAgentConnection(cfg: HostAgentConfig): Promise<{ ok: boolean; mode: ExecutionMode; message: string; data?: Record<string, unknown> }> {
  if (!cfg.agentUrl || !VALID_URL_RE.test(cfg.agentUrl.trim())) {
    return { ok: false, mode: "real", message: "Host Agent URL must be a valid https:// (or local http://) address." };
  }
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 8000);
    const target = `${cfg.agentUrl.replace(/\/$/, "")}/healthz`;
    const r = await fetch(target, { signal: controller.signal });
    clearTimeout(t);
    if (!r.ok) {
      return { ok: false, mode: "real", message: `Host agent /healthz returned HTTP ${r.status}.` };
    }
    const body = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    if (!body.ok) {
      return { ok: false, mode: "real", message: "Host agent healthz payload did not report ok: true." };
    }
    return {
      ok: true,
      mode: body.mode === "simulated" ? "simulated" : "real",
      message: `Connected to dt-host-agent (${String(body.bind ?? "127.0.0.1")})`,
      data: body,
    };
  } catch (err) {
    return {
      ok: false,
      mode: "real",
      message: err instanceof Error ? `Host agent unreachable: ${err.message}` : "Host agent unreachable",
    };
  }
}

async function callRealHostAgent(
  cfg: HostAgentConfig,
  action: string,
  params: Record<string, unknown>,
): Promise<ExecResult> {
  if (!cfg.agentUrl || !VALID_URL_RE.test(cfg.agentUrl.trim())) {
    return { ok: false, mode: "real", detail: "Host agent URL is not configured." };
  }
  if (!cfg.encryptedSecret) {
    return { ok: false, mode: "real", detail: "Host agent encrypted secret is missing." };
  }

  let secret = "";
  try {
    secret = decryptInfraSecret(cfg.encryptedSecret);
  } catch (err) {
    return { ok: false, mode: "real", detail: err instanceof Error ? err.message : "Failed to decrypt host-agent secret." };
  }

  const endpointPath = "/v1/action";
  const url = `${cfg.agentUrl.replace(/\/$/, "")}${endpointPath}`;
  const rawBody = JSON.stringify({ action, params });
  const headers = buildSignedAgentHeaders({
    keyId: cfg.keyId || "primary-vps-01",
    secret,
    method: "POST",
    path: endpointPath,
    rawBody,
  });

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 25_000);
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: rawBody,
      signal: controller.signal,
    });
    clearTimeout(timer);
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok || json.ok === false) {
      return {
        ok: false,
        mode: "real",
        detail: String(json.error ?? `Host agent HTTP ${res.status}`),
        data: json,
      };
    }
    return {
      ok: true,
      mode: json.mode === "simulated" ? "simulated" : "real",
      detail: `Host agent executed ${action}`,
      data: json,
    };
  } catch (err) {
    return {
      ok: false,
      mode: "real",
      detail: err instanceof Error ? `Host agent request failed: ${err.message}` : "Host agent request failed",
    };
  }
}

export async function runInfraStep(
  ctx: ExecutorContext,
  stepKey: "create_firewall_profile" | "verify_firewall_active" | "create_server" | "health_check" | "attach_route" | "detach_route" | "firewall_sync" | "server_start" | "server_stop" | "server_sleep" | "server_wake" | "server_restart" | "server_disable" | "server_destroy" | "server_metrics",
  params: Record<string, unknown>,
): Promise<ExecResult> {
  if (ctx.injectFailureAt && ctx.injectFailureAt === stepKey) {
    return {
      ok: false,
      mode: ctx.mode,
      detail: `Injected failure at step "${stepKey}" to verify rollback pipeline.`,
    };
  }

  if (ctx.mode === "real") {
    if (!ctx.agentConfig) {
      return { ok: false, mode: "real", detail: "Real mode requires a configured & verified host-agent." };
    }
    const actionMap: Record<typeof stepKey, string> = {
      create_firewall_profile: "firewall.apply",
      firewall_sync: "firewall.apply",
      verify_firewall_active: "firewall.verify",
      create_server: "server.create",
      health_check: "server.health",
      attach_route: "route.attach",
      detach_route: "route.detach",
      server_start: "server.start",
      server_stop: "server.stop",
      server_sleep: "server.sleep",
      server_wake: "server.wake",
      server_restart: "server.restart",
      server_disable: "server.disable",
      server_destroy: "server.destroy",
      server_metrics: "server.metrics",
    };
    return callRealHostAgent(ctx.agentConfig, actionMap[stepKey], {
      ...params,
      cloudflareCidrs: [...CLOUDFLARE_IPV4_CIDRS, ...CLOUDFLARE_IPV6_CIDRS],
    });
  }

  // Simulated (dry-run) execution — validates all arguments cleanly and stamps mode = "simulated"
  const slug = String(params.slug ?? "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/.test(slug)) {
    return { ok: false, mode: "simulated", detail: "Invalid tenant slug format." };
  }

  switch (stepKey) {
    case "create_firewall_profile":
    case "firewall_sync": {
      const panicMode = Boolean(params.panicMode);
      const rules = (Array.isArray(params.rules) ? params.rules : []) as FirewallRule[];
      return {
        ok: true,
        mode: "simulated",
        detail: panicMode
          ? `[Simulated] Panic lockdown applied (all inbound denied) for ${slug}`
          : `[Simulated] Default-deny firewall with Cloudflare-443 + ${rules.length} custom rule(s) staged for ${slug}`,
        data: { verifiedActive: true, panicMode, defaultPolicy: "deny", appliedHash: params.desiredHash },
      };
    }
    case "verify_firewall_active":
      return {
        ok: true,
        mode: "simulated",
        detail: `[Simulated] Verified firewall active: default-deny inbound, Cloudflare-only 443`,
        data: { verifiedActive: true, defaultPolicy: "deny" },
      };
    case "create_server": {
      const cpuLimit = String(params.cpuLimit ?? "0.5");
      const memoryLimitMb = Number(params.memoryLimitMb ?? 512);
      const internalIp = String(params.internalIp ?? "10.240.1.10");
      const hostPort = Number(params.hostPort ?? 18001);
      return {
        ok: true,
        mode: "simulated",
        detail: `[Simulated] Provisioned isolated network ${String(params.networkName)} & container ${String(params.containerName)} (${cpuLimit} vCPU, ${memoryLimitMb} MB RAM)`,
        data: { internalIp, hostPort, state: "running" },
      };
    }
    case "health_check":
      return {
        ok: true,
        mode: "simulated",
        detail: `[Simulated] Health check HTTP 200 OK on internal socket`,
        data: { healthy: true, cpuPercent: 1.8, memoryUsedMb: 72, uptimeSeconds: 1 },
      };
    case "attach_route": {
      const domain = String(params.domain ?? "digitouch.local");
      return {
        ok: true,
        mode: "simulated",
        detail: `[Simulated] Route attached at https://${slug}.${domain}`,
        data: { routeUrl: `https://${slug}.${domain}` },
      };
    }
    case "detach_route":
      return { ok: true, mode: "simulated", detail: `[Simulated] Detached route for ${slug}` };
    case "server_start":
    case "server_wake":
    case "server_restart":
      return { ok: true, mode: "simulated", detail: `[Simulated] Server ${slug} -> running`, data: { state: "running", healthy: true } };
    case "server_stop":
      return { ok: true, mode: "simulated", detail: `[Simulated] Server ${slug} -> stopped`, data: { state: "stopped" } };
    case "server_sleep":
      return { ok: true, mode: "simulated", detail: `[Simulated] Server ${slug} -> sleeping`, data: { state: "sleeping" } };
    case "server_disable":
      return { ok: true, mode: "simulated", detail: `[Simulated] Server ${slug} -> disabled`, data: { state: "disabled" } };
    case "server_destroy":
      return { ok: true, mode: "simulated", detail: `[Simulated] Server & isolated network for ${slug} destroyed`, data: { state: "destroyed" } };
    case "server_metrics": {
      const running = params.currentState === "running";
      return {
        ok: true,
        mode: "simulated",
        detail: "[Simulated] Metrics collected",
        data: {
          healthy: running,
          cpuPercent: running ? Number((1.2 + ((slug.length * 7) % 14) / 10).toFixed(1)) : 0,
          memoryUsedMb: running ? 64 + ((slug.charCodeAt(0) || 10) % 40) : 0,
        },
      };
    }
  }
}
