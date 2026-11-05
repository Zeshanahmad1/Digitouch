#!/usr/bin/env node
/**
 * Small load check: N simulated people open pages at once. Needs a running server and one signed-in session cookie.
 *   BASE=http://localhost:8080 COOKIE='__session=...' USERS=100 ROUNDS=5 node artifacts/scripts/load-test.mjs
 * Paths tested are read-only GETs. Prints p50 / p95 / max and the number of errors. Pass = p95 under 1500 ms and no errors.
 */
const BASE = process.env.BASE || "http://localhost:8080", COOKIE = process.env.COOKIE || "";
const USERS = Number(process.env.USERS || 100), ROUNDS = Number(process.env.ROUNDS || 5);
const PATHS = (process.env.PATHS || "/api/alaris/overview,/api/alaris/traffic?days=1,/api/noc/me").split(",");
const lat = []; let errors = 0;
async function one(path) {
  const t = performance.now();
  try { const r = await fetch(BASE + path, { headers: COOKIE ? { cookie: COOKIE } : {} }); await r.arrayBuffer(); if (r.status >= 500) errors++; }
  catch { errors++; }
  lat.push(performance.now() - t);
}
for (let i = 0; i < ROUNDS; i++) await Promise.all(Array.from({ length: USERS }, (_, u) => one(PATHS[(u + i) % PATHS.length])));
lat.sort((a, b) => a - b);
const q = (p) => Math.round(lat[Math.min(lat.length - 1, Math.floor(lat.length * p))]);
console.log(`requests ${lat.length}  p50 ${q(0.5)} ms  p95 ${q(0.95)} ms  max ${q(1)} ms  errors ${errors}`);
process.exit(errors === 0 && q(0.95) < 1500 ? 0 : 1);
