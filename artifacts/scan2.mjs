import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
const root = process.cwd();
const walk = (d, out = []) => { for (const n of readdirSync(d)) { if (n === "node_modules" || n === "dist") continue; const p = join(d, n); statSync(p).isDirectory() ? walk(p, out) : /\.(ts|tsx)$/.test(n) && !n.endsWith(".d.ts") && out.push(p); } return out; };
// ---- backend routes
const be = new Map(); const dup = [];
for (const f of walk(join(root, "api-server/src/routes"))) {
  const t = readFileSync(f, "utf8");
  for (const m of t.matchAll(/\b(?:router|[A-Za-z]*[Rr]outer)\.(get|post|put|patch|delete)\(\s*[`"']([^`"']+)[`"']/g)) {
    const key = m[1].toUpperCase() + " " + m[2].replace(/\$\{[^}]+\}/g, ":p");
    if (be.has(key) && be.get(key) !== f) dup.push(`${key}  (${be.get(key).split("/").pop()} + ${f.split("/").pop()})`);
    be.set(key, f);
  }
}
console.log("backend routes:", be.size, "| duplicates across files:", dup.length); dup.slice(0, 15).forEach((d) => console.log("  dup", d));
const toRe = (p) => new RegExp("^" + p.replace(/:[A-Za-z]+/g, "[^/]+").replace(/\*/g, ".*") + "$");
const beRes = [...be.keys()].map((k) => { const [m, p] = k.split(" "); return { m, re: toRe(p) }; });
// ---- frontend api calls
const miss = new Set();
for (const f of walk(join(root, "operation-database-system/src"))) {
  const t = readFileSync(f, "utf8");
  for (const m of t.matchAll(/apiFetch(?:<[^>]*>)?\(\s*([`"'])(\/[^`"']*?)\1(?:\s*,\s*\{([^}]*)\})?/g)) {
    let path = m[2].replace(/\$\{[^}]+\}/g, "1").split("?")[0];
    const method = /method:\s*["'](\w+)["']/.exec(m[3] ?? "")?.[1]?.toUpperCase() ?? "GET";
    if (!beRes.some((r) => r.m === method && r.re.test(path))) miss.add(`${method} ${path}  <- ${f.replace(root + "/", "").split("/").slice(-2).join("/")}`);
  }
}
console.log("frontend calls with no matching backend route:", miss.size); [...miss].slice(0, 40).forEach((x) => console.log("  ", x));
