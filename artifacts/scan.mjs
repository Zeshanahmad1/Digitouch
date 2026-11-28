import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
const root = process.cwd();
const walk = (d, out = []) => { for (const n of readdirSync(d)) { if (n === "node_modules" || n === "dist") continue; const p = join(d, n); statSync(p).isDirectory() ? walk(p, out) : /\.(ts|tsx)$/.test(n) && !n.endsWith(".d.ts") && out.push(p); } return out; };
const pkgs = { "api-server": join(root, "api-server/src"), "operation-database-system": join(root, "operation-database-system/src") };
const exts = ["", ".ts", ".tsx", ".js", ".mjs", ".css", ".json", "/index.ts", "/index.tsx"];
const problems = [];
for (const [name, src] of Object.entries(pkgs)) {
  for (const f of walk(src)) {
    const t = readFileSync(f, "utf8");
    for (const m of t.matchAll(/(?:import|export)\s+(?:type\s+)?(?:[^'"`;]*?\sfrom\s+)?["']([^"']+)["']/g)) {
      const spec = m[1]; let base = null;
      if (spec.startsWith(".")) base = resolve(dirname(f), spec);
      else if (spec.startsWith("@/") && name === "operation-database-system") base = join(src, spec.slice(2));
      if (!base) continue;
      const stripped = base.replace(/\.js$/, "");
      if (!exts.some((e) => existsSync(base + e)) && !exts.some((e) => existsSync(stripped + e))) problems.push(`${f.replace(root + "/", "")}: cannot resolve "${spec}"`);
    }
  }
}
console.log("unresolved imports:", problems.length); problems.slice(0, 40).forEach((p) => console.log(" ", p));
