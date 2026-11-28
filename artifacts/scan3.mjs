import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
const src = process.cwd();
const walk = (d, out = []) => { for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? walk(p, out) : /\.(tsx?)$/.test(n) && out.push(p); } return out; };
const app = readFileSync("App.tsx", "utf8");
const routes = new Set([...app.matchAll(/path=["']([^"']+)["']/g)].map((m) => m[1]));
const rre = [...routes].map((r) => new RegExp("^" + r.replace(/:[A-Za-z]+\??/g, "[^/]+").replace(/\*/g, ".*") + "/?$"));
const has = (p) => rre.some((r) => r.test(p));
console.log("routes in App.tsx:", routes.size);
const nav = readFileSync("lib/nav-structure.ts", "utf8");
const items = [...nav.matchAll(/"(\/[a-z0-9-]*)"/g)].map((m) => m[1]).filter((p) => !/^\/(alaris labs)$/.test(p));
const navMiss = [...new Set(items)].filter((p) => !has(p));
console.log("nav items without a route:", navMiss.length, navMiss.join(" "));
const bad = new Set();
for (const f of walk(".")) {
  const t = readFileSync(f, "utf8");
  for (const m of t.matchAll(/(?:href|to|navigate\()=?\s*[{(]?\s*["'](\/[a-z0-9\-\/]*)["']/g)) { const p = m[1].replace(/\/$/, "") || "/"; if (!has(p) && !p.startsWith("/api") && !p.startsWith("/assets")) bad.add(`${p}  <- ${f}`); }
}
console.log("links to unknown pages:", bad.size); [...bad].slice(0, 30).forEach((x) => console.log("  ", x));
// pages imported in App but file missing is covered by import scan. Pages with route but not in nav:
const inNav = new Set(items);
const orphan = [...routes].filter((r) => r.startsWith("/") && !r.includes(":") && !r.includes("*") && r !== "/" && !inNav.has(r));
console.log("routes not in any nav group (reachable by link/search only):", orphan.length, orphan.join(" "));
