/**
 * Application-Level Firewall (WAF), Zone Security Policy Enforcer & Multi-Domain Tenant Router.
 * Intercepts incoming requests before application or database execution.
 */
import type { Request, Response, NextFunction } from "express";
import {
  checkRateLimit,
  evaluateFirewallPolicies,
  getActiveIpRules,
  getFirewallConfig,
  getFirewallPolicies,
  getOrganizationRoutes,
  inspectAny,
  inspectPayloadForSqli,
  inspectPayloadForXss,
  logThreat,
  matchIpRule,
  recordPolicyHit,
  recordRouteTrafficHit,
  resolveRouteByHostname,
  trackActiveSession,
  trackRequestStart,
} from "../lib/waf-engine";
import { getAuthCompat } from "../lib/auth-compat";

export function extractClientIp(req: Request): string {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded) {
    const parts = forwarded.split(",").map((s) => s.trim());
    if (parts[0]) return parts[0];
  }
  const realIp = req.headers["x-real-ip"];
  if (typeof realIp === "string" && realIp) return realIp.trim();
  const cfIp = req.headers["cf-connecting-ip"];
  if (typeof cfIp === "string" && cfIp) return cfIp.trim();
  return (req.socket?.remoteAddress || "127.0.0.1").replace(/^::ffff:/, "");
}

export function extractCountry(req: Request): string {
  const cfCountry = req.headers["cf-ipcountry"];
  if (typeof cfCountry === "string" && cfCountry) return cfCountry.toUpperCase().trim();
  const xCountry = req.headers["x-country-code"];
  if (typeof xCountry === "string" && xCountry) return xCountry.toUpperCase().trim();
  return "ZZ";
}

function requestPort(req: Request): number {
  const host = String(req.headers.host ?? "");
  const colonIdx = host.lastIndexOf(":");
  if (colonIdx > 0) {
    const p = Number(host.slice(colonIdx + 1));
    if (Number.isInteger(p) && p > 0 && p <= 65535) return p;
  }
  const xfPort = Number(req.headers["x-forwarded-port"]);
  if (Number.isInteger(xfPort) && xfPort > 0 && xfPort <= 65535) return xfPort;
  const proto = String(req.headers["x-forwarded-proto"] ?? req.protocol ?? "").split(",")[0]?.trim().toLowerCase();
  if (proto === "https") return 443;
  return Number(process.env.PORT ?? 3000) || 80;
}

export function wafMiddleware() {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const path = String(req.originalUrl ?? req.url ?? "").split("?")[0] ?? "";

    // 1. Skip system health check & static bypass paths
    if (
      path.startsWith("/api/healthz") ||
      path.startsWith("/healthz") ||
      path.startsWith("/api/local-auth/session") ||
      path.startsWith("/assets/") ||
      path.endsWith(".ico") ||
      path.endsWith(".png") ||
      path.endsWith(".svg")
    ) {
      return next();
    }

    const ip = extractClientIp(req);
    const country = extractCountry(req);
    const method = req.method;
    const userAgent = String(req.headers["user-agent"] ?? "");
    const port = requestPort(req);

    // Track active connection, latency & live session table
    const finishTracker = trackRequestStart();
    let blockedThisRequest = false;
    let resolvedTenantSlug = "";

    res.on("finish", () => {
      finishTracker();
      trackActiveSession({
        ip,
        country,
        method,
        path,
        tenantSlug: resolvedTenantSlug,
        userAgent,
        statusCode: res.statusCode,
        blocked: blockedThisRequest || res.statusCode === 403 || res.statusCode === 429 || res.statusCode === 423,
      });
    });

    try {
      const [config, ipRules, policies] = await Promise.all([
        getFirewallConfig(),
        getActiveIpRules(),
        getFirewallPolicies(),
      ]);

      const isAdminConsolePath = path.startsWith("/api/infra") || path.startsWith("/api/local-auth");

      // 2. IP Rule Evaluation (Whitelist or Ban)
      const matchedRule = matchIpRule(ip, ipRules);
      if (matchedRule) {
        if (matchedRule.ruleType === "allow") {
          return next();
        }
        if (matchedRule.ruleType === "ban") {
          blockedThisRequest = true;
          void logThreat({
            ip,
            country,
            method,
            path,
            threatType: "banned_ip",
            blockedReason: `IP is on active blocklist: ${matchedRule.reason}`,
            severity: "high",
            userAgent,
            actionTaken: "blocked",
          });
          res.status(403).json({
            error: "Access denied by Cloud Firewall (IP Blocked)",
            code: "IP_BANNED",
            reason: matchedRule.reason,
          });
          return;
        }
      }

      // 2b. Enterprise Zone-to-Zone Security Policy Enforcement (Palo Alto / Fortinet style)
      if (!isAdminConsolePath && policies.length > 0) {
        const matchedPolicy = evaluateFirewallPolicies(ip, port, policies);
        if (matchedPolicy) {
          void recordPolicyHit(matchedPolicy.id);
          if (matchedPolicy.action === "deny" || matchedPolicy.action === "drop" || matchedPolicy.action === "quarantine") {
            blockedThisRequest = true;
            void logThreat({
              ip,
              country,
              method,
              path,
              threatType: `policy_${matchedPolicy.action}`,
              blockedReason: `Blocked by Security Policy "${matchedPolicy.name}" (${matchedPolicy.sourceZone} -> ${matchedPolicy.destZone})`,
              severity: matchedPolicy.action === "quarantine" ? "critical" : "high",
              userAgent,
              actionTaken: "blocked",
            });
            res.status(403).json({
              error: `Traffic denied by Security Policy: ${matchedPolicy.name}`,
              code: "POLICY_DENIED",
              policy: matchedPolicy.name,
            });
            return;
          }
        }
      }

      // 3. Emergency Global Server Lockdown Check
      if (config.globalLockdown) {
        const isAuthRoute = path.startsWith("/api/local-auth") || path.startsWith("/clerk");
        const isInfraRoute = path.startsWith("/api/infra");
        let isCloudAdmin = false;

        try {
          const auth = getAuthCompat(req);
          const memberHeader = String(req.headers["x-local-user"] ?? "");
          if (
            auth.userId === "usr_superadmin" ||
            auth.userId === "usr_cloud_admin" ||
            memberHeader.includes("superadmin") ||
            memberHeader.includes("cloud_admin")
          ) {
            isCloudAdmin = true;
          }
        } catch {
          // ignore
        }

        if (!isCloudAdmin && !isAuthRoute && !isInfraRoute) {
          blockedThisRequest = true;
          void logThreat({
            ip,
            country,
            method,
            path,
            threatType: "emergency_lockdown",
            blockedReason: "Request refused: Server is in Emergency Lockdown mode",
            severity: "critical",
            userAgent,
            actionTaken: "locked_down",
          });
          res.status(423).json({
            error: config.lockdownMessage,
            code: "GLOBAL_LOCKDOWN",
            retryAfter: 60,
          });
          return;
        }
      }

      // 4. Geo-blocking Evaluation
      if (config.geoBlockEnabled && config.blockedCountries.length > 0 && !isAdminConsolePath) {
        if (config.blockedCountries.includes(country)) {
          blockedThisRequest = true;
          void logThreat({
            ip,
            country,
            method,
            path,
            threatType: "geo_blocked",
            blockedReason: `Country ${country} is on geo-blocklist`,
            severity: "warning",
            userAgent,
            actionTaken: "blocked",
          });
          res.status(403).json({
            error: "Access denied from your geographic region.",
            code: "GEO_BLOCKED",
            country,
          });
          return;
        }
      }

      // 5. Sliding-Window Rate Limiting (DDoS / Brute Force) - Skip for /api/infra admin polling & telemetry
      const isInfraPath = path.startsWith("/api/infra");
      if (!isInfraPath) {
        const rateLimitCheck = checkRateLimit(ip, config.rateLimitRpm, config.burstLimit);
        if (!rateLimitCheck.allowed) {
          blockedThisRequest = true;
          void logThreat({
            ip,
            country,
            method,
            path,
            threatType: "rate_limit_exceeded",
            blockedReason: `Exceeded RPM ceiling (${rateLimitCheck.currentRpm}/${config.rateLimitRpm})`,
            severity: "warning",
            userAgent,
            actionTaken: "rate_limited",
          });
          res.setHeader("Retry-After", "30");
          res.status(429).json({
            error: "Too many requests. Cloud Firewall rate limit exceeded.",
            code: "RATE_LIMITED",
            rpm: rateLimitCheck.currentRpm,
          });
          return;
        }
      }

      // 6. Payload Inspection (SQLi & XSS)
      const isIngestOrUpload = path.includes("/upload") || path.includes("/attachments");
      if (!isIngestOrUpload && !isInfraPath) {
        if (config.sqliProtection) {
          const sqliInQuery = inspectAny(req.query, inspectPayloadForSqli);
          const sqliInBody = inspectAny(req.body, inspectPayloadForSqli);
          const detectedSqli = sqliInQuery || sqliInBody;

          if (detectedSqli) {
            blockedThisRequest = true;
            void logThreat({
              ip,
              country,
              method,
              path,
              threatType: "sqli_attempt",
              blockedReason: `Malicious SQL syntax detected: ${detectedSqli}`,
              severity: "critical",
              userAgent,
              payloadSnippet: detectedSqli,
              actionTaken: "blocked",
            });
            res.status(400).json({
              error: "Malicious payload detected by Cloud WAF (SQL Injection pattern).",
              code: "SQLI_BLOCKED",
            });
            return;
          }
        }

        if (config.xssProtection) {
          const xssInQuery = inspectAny(req.query, inspectPayloadForXss);
          const xssInBody = inspectAny(req.body, inspectPayloadForXss);
          const detectedXss = xssInQuery || xssInBody;

          if (detectedXss) {
            blockedThisRequest = true;
            void logThreat({
              ip,
              country,
              method,
              path,
              threatType: "xss_attempt",
              blockedReason: `Malicious script payload detected: ${detectedXss}`,
              severity: "high",
              userAgent,
              payloadSnippet: detectedXss,
              actionTaken: "blocked",
            });
            res.status(400).json({
              error: "Malicious payload detected by Cloud WAF (Cross-Site Scripting pattern).",
              code: "XSS_BLOCKED",
            });
            return;
          }
        }
      }

      // 7. Organization Route, Custom Domain Host & Tenant Isolation Check
      const tenantSlugHeader = String(req.headers["x-tenant-slug"] ?? "").trim().toLowerCase();
      let routeSlug = tenantSlugHeader;

      const orgMatch = path.match(/^\/(?:api\/)?(?:org|tenant)\/([a-z0-9-]+)/i);
      if (orgMatch && orgMatch[1]) {
        routeSlug = orgMatch[1].toLowerCase();
      }

      const routes = await getOrganizationRoutes();
      let tenantRoute = routeSlug ? routes.find((r) => r.slug === routeSlug) : undefined;

      if (!tenantRoute) {
        const hostHeader = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "");
        const matchedHostRoute = await resolveRouteByHostname(hostHeader);
        if (matchedHostRoute) {
          tenantRoute = matchedHostRoute;
        }
      }

      if (tenantRoute) {
        resolvedTenantSlug = tenantRoute.slug;
        void recordRouteTrafficHit(tenantRoute.id);

        if (tenantRoute.status === "suspended") {
          blockedThisRequest = true;
          void logThreat({
            ip,
            country,
            method,
            path,
            tenantId: tenantRoute.tenantId,
            tenantSlug: tenantRoute.slug,
            threatType: "tenant_suspended",
            blockedReason: `Request to suspended tenant route: ${tenantRoute.slug}`,
            severity: "warning",
            userAgent,
            actionTaken: "blocked",
          });
          res.status(503).json({
            error: `Organization module '${tenantRoute.slug}' is currently suspended.`,
            code: "ORG_SUSPENDED",
          });
          return;
        }

        if (tenantRoute.lockdown) {
          blockedThisRequest = true;
          void logThreat({
            ip,
            country,
            method,
            path,
            tenantId: tenantRoute.tenantId,
            tenantSlug: tenantRoute.slug,
            threatType: "tenant_lockdown",
            blockedReason: `Tenant '${tenantRoute.slug}' is in emergency lockdown mode`,
            severity: "critical",
            userAgent,
            actionTaken: "locked_down",
          });
          res.status(423).json({
            error: `Organization '${tenantRoute.slug}' is currently under emergency lockdown. Contact Cloud Administrator.`,
            code: "ORG_LOCKED",
          });
          return;
        }

        (req as Request & { tenantId?: number; tenantSlug?: string }).tenantId = tenantRoute.tenantId;
        (req as Request & { tenantId?: number; tenantSlug?: string }).tenantSlug = tenantRoute.slug;
      }

      next();
    } catch {
      next();
    }
  };
}
