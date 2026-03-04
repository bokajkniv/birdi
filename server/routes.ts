import type { Express, Request, Response } from "express";
import { createServer, type Server } from "node:http";
import { initDb, getDb } from "./db";
import { z } from "zod";

function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}

const now = () => new Date().toISOString();

// ─── Haversine (km) ──────────────────────────────────────────────────────────
function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// ─── Quiet hours check ────────────────────────────────────────────────────────
function isQuietHours(quietJson: string): boolean {
  try {
    const { start, end } = JSON.parse(quietJson);
    const n = new Date();
    const [sh, sm] = (start as string).split(":").map(Number);
    const [eh, em] = (end as string).split(":").map(Number);
    const nowMin = n.getHours() * 60 + n.getMinutes();
    const startMin = sh * 60 + sm;
    const endMin = eh * 60 + em;
    if (startMin <= endMin) return nowMin >= startMin && nowMin < endMin;
    return nowMin >= startMin || nowMin < endMin; // crosses midnight
  } catch {
    return false;
  }
}

// ─── Validation schemas ───────────────────────────────────────────────────────
const ObservationSchema = z.object({
  species_id: z.string().min(1),
  observed_at: z.string().min(1),
  lat: z.number().optional().nullable(),
  lon: z.number().optional().nullable(),
  accuracy_m: z.number().optional().nullable(),
  place_name: z.string().optional().nullable(),
  admin_area: z.string().optional().nullable(),
  count: z.number().int().positive().default(1),
  notes: z.string().optional().nullable(),
});

const TargetSchema = z.object({
  species_id: z.string().min(1),
  priority: z.number().int().min(1).max(5).default(3),
  notes: z.string().optional().nullable(),
});

const quietHoursRegex = /^\d{2}:\d{2}$/;

const SettingsSchema = z.object({
  home_name: z.string().optional().nullable(),
  home_lat: z.number().min(-90).max(90).optional().nullable(),
  home_lon: z.number().min(-180).max(180).optional().nullable(),
  home_radius_km: z.number().min(1).max(100).optional(),
  quiet_hours_json: z.string().optional().refine(v => {
    if (!v) return true;
    try {
      const p = JSON.parse(v);
      return quietHoursRegex.test(p.start) && quietHoursRegex.test(p.end);
    } catch { return false; }
  }, "quiet_hours_json must be valid {start,end} HH:MM JSON"),
});

const WatchRuleSchema = z.object({
  species_id: z.string().min(1),
  radius_km: z.number().min(1).max(100).optional(),
  hours_window: z.number().int().min(1).max(168).optional(),
  quiet_hours_json: z.string().optional().nullable(),
  enabled: z.number().int().min(0).max(1).optional(),
});

// ─── Alert engine ─────────────────────────────────────────────────────────────
function runAlertEngine() {
  const db = getDb();
  try {
    const settings = db.prepare("SELECT * FROM user_settings WHERE user_id = 'local'").get() as any;
    if (!settings || settings.home_lat == null || settings.home_lon == null) return;

    const rules = db.prepare(
      "SELECT wr.*, s.sv_name FROM watch_rules wr JOIN species s ON s.species_id = wr.species_id WHERE wr.user_id = 'local' AND wr.enabled = 1"
    ).all() as any[];

    for (const rule of rules) {
      const effectiveRadius = rule.radius_km ?? settings.home_radius_km;
      const effectiveQuiet = rule.quiet_hours_json ?? settings.quiet_hours_json ?? '{"start":"22:00","end":"07:00"}';

      if (isQuietHours(effectiveQuiet)) continue;

      const cutoff = new Date(Date.now() - rule.hours_window * 3600000).toISOString();
      const candidates = db.prepare(`
        SELECT * FROM external_sightings
        WHERE species_id = ?
          AND observed_at >= ?
          AND lat IS NOT NULL
          AND lon IS NOT NULL
      `).all(rule.species_id, cutoff) as any[];

      for (const sighting of candidates) {
        const distKm = haversineKm(settings.home_lat, settings.home_lon, sighting.lat, sighting.lon);
        if (distKm > effectiveRadius) continue;

        // Try to fire (unique constraint prevents duplicate)
        try {
          const fireId = genId();
          db.prepare(
            "INSERT INTO alert_fires (id, rule_id, external_id, fired_at) VALUES (?, ?, ?, ?)"
          ).run(fireId, rule.rule_id, sighting.external_id, now());

          const distStr = distKm < 1 ? "<1 km" : `${Math.round(distKm)} km`;
          const placeStr = sighting.place_name || "okänd plats";
          const obsDate = sighting.observed_at ? sighting.observed_at.slice(0, 10) : "?";

          db.prepare(`
            INSERT INTO alerts (alert_id, user_id, rule_id, external_id, title, message, lat, lon, place_name, observed_at, created_at, read)
            VALUES (?, 'local', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
          `).run(
            genId(),
            rule.rule_id,
            sighting.external_id,
            `${rule.sv_name} rapporterad nära dig`,
            `${rule.sv_name} sedd vid ${placeStr} (${distStr} bort) – ${obsDate}`,
            sighting.lat,
            sighting.lon,
            sighting.place_name ?? null,
            sighting.observed_at ?? null,
            now()
          );

          console.log(`[alerts] Fired: ${rule.sv_name} @ ${placeStr} (${distStr})`);
        } catch (e: any) {
          if (!e.message?.includes("UNIQUE")) {
            console.error("[alerts] Error firing alert:", e.message);
          }
        }
      }
    }
  } catch (e: any) {
    console.error("[alerts] Engine error:", e.message);
  } finally {
    db.close();
  }
}

export async function registerRoutes(app: Express): Promise<Server> {
  initDb();

  // Start alert engine loop (every 10 minutes)
  setTimeout(runAlertEngine, 5000); // initial run after 5s
  setInterval(runAlertEngine, 10 * 60 * 1000);

  // ─── Species ─────────────────────────────────────────────────────────────
  app.get("/api/species", (_req: Request, res: Response) => {
    const db = getDb();
    try {
      const rows = db.prepare("SELECT * FROM species ORDER BY sv_name").all();
      res.json(rows);
    } finally {
      db.close();
    }
  });

  app.get("/api/species/:id", (req: Request, res: Response) => {
    const db = getDb();
    try {
      const row = db.prepare("SELECT * FROM species WHERE species_id = ?").get(req.params.id);
      if (!row) return res.status(404).json({ message: "Not found" });
      res.json(row);
    } finally {
      db.close();
    }
  });

  // ─── Observations ─────────────────────────────────────────────────────────
  app.get("/api/observations", (req: Request, res: Response) => {
    const db = getDb();
    try {
      const { from, to, species_id, admin_area } = req.query as Record<string, string>;
      let sql = `
        SELECT o.*, s.sv_name, s.en_name, s.sci_name, s.rarity_class
        FROM observations o
        JOIN species s ON s.species_id = o.species_id
        WHERE 1=1
      `;
      const params: (string | number)[] = [];
      if (from) { sql += " AND o.observed_at >= ?"; params.push(from); }
      if (to) { sql += " AND o.observed_at <= ?"; params.push(to); }
      if (species_id) { sql += " AND o.species_id = ?"; params.push(species_id); }
      if (admin_area) { sql += " AND o.admin_area = ?"; params.push(admin_area); }
      sql += " ORDER BY o.observed_at DESC";
      const rows = db.prepare(sql).all(...params);
      res.json(rows);
    } finally {
      db.close();
    }
  });

  app.post("/api/observations", (req: Request, res: Response) => {
    const parse = ObservationSchema.safeParse(req.body);
    if (!parse.success) return res.status(400).json({ message: parse.error.message });
    const d = parse.data;
    const db = getDb();
    try {
      const id = genId();
      const ts = now();
      db.prepare(`
        INSERT INTO observations
          (observation_id, user_id, species_id, observed_at, lat, lon, accuracy_m, place_name, admin_area, count, notes, created_at, updated_at)
        VALUES (?, 'local', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, d.species_id, d.observed_at, d.lat ?? null, d.lon ?? null, d.accuracy_m ?? null, d.place_name ?? null, d.admin_area ?? null, d.count, d.notes ?? null, ts, ts);
      const row = db.prepare("SELECT * FROM observations WHERE observation_id = ?").get(id);
      res.status(201).json(row);
    } finally {
      db.close();
    }
  });

  app.put("/api/observations/:id", (req: Request, res: Response) => {
    const parse = ObservationSchema.partial().safeParse(req.body);
    if (!parse.success) return res.status(400).json({ message: parse.error.message });
    const d = parse.data;
    const db = getDb();
    try {
      const existing = db.prepare("SELECT * FROM observations WHERE observation_id = ?").get(req.params.id);
      if (!existing) return res.status(404).json({ message: "Not found" });
      const fields = Object.keys(d).filter(k => k !== "user_id");
      if (fields.length === 0) return res.status(400).json({ message: "No fields to update" });
      const setClause = fields.map(f => `${f} = ?`).join(", ");
      const values = fields.map(f => (d as Record<string, unknown>)[f] ?? null);
      db.prepare(`UPDATE observations SET ${setClause}, updated_at = ? WHERE observation_id = ?`).run(...values, now(), req.params.id);
      const row = db.prepare("SELECT * FROM observations WHERE observation_id = ?").get(req.params.id);
      res.json(row);
    } finally {
      db.close();
    }
  });

  app.delete("/api/observations/:id", (req: Request, res: Response) => {
    const db = getDb();
    try {
      const info = db.prepare("DELETE FROM observations WHERE observation_id = ?").run(req.params.id);
      if (info.changes === 0) return res.status(404).json({ message: "Not found" });
      res.json({ ok: true });
    } finally {
      db.close();
    }
  });

  // ─── Lists (computed) ─────────────────────────────────────────────────────
  app.get("/api/lists/life", (_req: Request, res: Response) => {
    const db = getDb();
    try {
      const seen = db.prepare(`
        SELECT DISTINCT s.*
        FROM observations o
        JOIN species s ON s.species_id = o.species_id
        ORDER BY s.sv_name
      `).all();
      const seenIds = new Set((seen as Array<{ species_id: string }>).map(s => s.species_id));
      const all = db.prepare("SELECT * FROM species ORDER BY sv_name").all() as Array<{ species_id: string }>;
      const unseen = all.filter(s => !seenIds.has(s.species_id));
      res.json({ seen, unseen, count: seen.length, total: all.length });
    } finally {
      db.close();
    }
  });

  app.get("/api/lists/year", (req: Request, res: Response) => {
    const year = req.query.year || new Date().getFullYear().toString();
    const db = getDb();
    try {
      const seen = db.prepare(`
        SELECT DISTINCT s.*
        FROM observations o
        JOIN species s ON s.species_id = o.species_id
        WHERE strftime('%Y', o.observed_at) = ?
        ORDER BY s.sv_name
      `).all(year);
      const seenIds = new Set((seen as Array<{ species_id: string }>).map(s => s.species_id));
      const all = db.prepare("SELECT * FROM species ORDER BY sv_name").all() as Array<{ species_id: string }>;
      const unseen = all.filter(s => !seenIds.has(s.species_id));
      res.json({ seen, unseen, count: seen.length, total: all.length, year });
    } finally {
      db.close();
    }
  });

  app.get("/api/lists/month", (req: Request, res: Response) => {
    const year = req.query.year || new Date().getFullYear().toString();
    const month = req.query.month || (new Date().getMonth() + 1).toString().padStart(2, "0");
    const db = getDb();
    try {
      const seen = db.prepare(`
        SELECT DISTINCT s.*
        FROM observations o
        JOIN species s ON s.species_id = o.species_id
        WHERE strftime('%Y', o.observed_at) = ?
          AND strftime('%m', o.observed_at) = ?
        ORDER BY s.sv_name
      `).all(year, String(month).padStart(2, "0"));
      const seenIds = new Set((seen as Array<{ species_id: string }>).map(s => s.species_id));
      const all = db.prepare("SELECT * FROM species ORDER BY sv_name").all() as Array<{ species_id: string }>;
      const unseen = all.filter(s => !seenIds.has(s.species_id));
      res.json({ seen, unseen, count: seen.length, total: all.length, year, month });
    } finally {
      db.close();
    }
  });

  app.get("/api/lists/region", (req: Request, res: Response) => {
    const { admin_area, year } = req.query as Record<string, string>;
    if (!admin_area) return res.status(400).json({ message: "admin_area required" });
    const db = getDb();
    try {
      let sql = `
        SELECT DISTINCT s.*
        FROM observations o
        JOIN species s ON s.species_id = o.species_id
        WHERE o.admin_area = ?
      `;
      const params: string[] = [admin_area];
      if (year) { sql += " AND strftime('%Y', o.observed_at) = ?"; params.push(year); }
      sql += " ORDER BY s.sv_name";
      const seen = db.prepare(sql).all(...params);
      const seenIds = new Set((seen as Array<{ species_id: string }>).map(s => s.species_id));
      const all = db.prepare("SELECT * FROM species ORDER BY sv_name").all() as Array<{ species_id: string }>;
      const unseen = all.filter(s => !seenIds.has(s.species_id));
      res.json({ seen, unseen, count: seen.length, total: all.length, admin_area, year });
    } finally {
      db.close();
    }
  });

  // ─── Targets ──────────────────────────────────────────────────────────────
  app.get("/api/targets", (_req: Request, res: Response) => {
    const db = getDb();
    try {
      const rows = db.prepare(`
        SELECT t.*, s.sv_name, s.en_name, s.sci_name, s.rarity_class
        FROM targets t
        JOIN species s ON s.species_id = t.species_id
        ORDER BY t.priority DESC, t.created_at DESC
      `).all();
      res.json(rows);
    } finally {
      db.close();
    }
  });

  app.post("/api/targets", (req: Request, res: Response) => {
    const parse = TargetSchema.safeParse(req.body);
    if (!parse.success) return res.status(400).json({ message: parse.error.message });
    const d = parse.data;
    const db = getDb();
    try {
      const existing = db.prepare("SELECT * FROM targets WHERE species_id = ? AND user_id = 'local'").get(d.species_id);
      if (existing) return res.status(409).json({ message: "Already a target" });
      const id = genId();
      db.prepare("INSERT INTO targets (target_id, user_id, species_id, priority, notes, created_at) VALUES (?, 'local', ?, ?, ?, ?)")
        .run(id, d.species_id, d.priority, d.notes ?? null, now());
      const row = db.prepare(`
        SELECT t.*, s.sv_name, s.en_name, s.sci_name, s.rarity_class
        FROM targets t JOIN species s ON s.species_id = t.species_id
        WHERE t.target_id = ?
      `).get(id);
      res.status(201).json(row);
    } finally {
      db.close();
    }
  });

  app.delete("/api/targets/:id", (req: Request, res: Response) => {
    const db = getDb();
    try {
      const info = db.prepare("DELETE FROM targets WHERE target_id = ?").run(req.params.id);
      if (info.changes === 0) return res.status(404).json({ message: "Not found" });
      res.json({ ok: true });
    } finally {
      db.close();
    }
  });

  // ─── Hotspots ─────────────────────────────────────────────────────────────
  app.get("/api/hotspots", (_req: Request, res: Response) => {
    const db = getDb();
    try {
      const rows = db.prepare("SELECT * FROM hotspots ORDER BY name").all();
      res.json(rows);
    } finally {
      db.close();
    }
  });

  // ─── Stats ────────────────────────────────────────────────────────────────
  app.get("/api/stats/summary", (_req: Request, res: Response) => {
    const db = getDb();
    try {
      const totalObs = (db.prepare("SELECT COUNT(*) as c FROM observations").get() as { c: number }).c;
      const totalSpecies = (db.prepare("SELECT COUNT(DISTINCT species_id) as c FROM observations").get() as { c: number }).c;
      const currentYear = new Date().getFullYear().toString();
      const yearSpecies = (db.prepare("SELECT COUNT(DISTINCT species_id) as c FROM observations WHERE strftime('%Y', observed_at) = ?").get(currentYear) as { c: number }).c;
      const prevYearSpecies = (db.prepare("SELECT COUNT(DISTINCT species_id) as c FROM observations WHERE strftime('%Y', observed_at) = ?").get(String(Number(currentYear) - 1)) as { c: number }).c;
      const newThisYear = (db.prepare(`
        SELECT COUNT(DISTINCT species_id) as c FROM observations
        WHERE strftime('%Y', observed_at) = ?
        AND species_id NOT IN (
          SELECT DISTINCT species_id FROM observations WHERE strftime('%Y', observed_at) < ?
        )
      `).get(currentYear, currentYear) as { c: number }).c;
      const lastObs = db.prepare(`
        SELECT o.*, s.sv_name, s.en_name
        FROM observations o
        JOIN species s ON s.species_id = o.species_id
        ORDER BY o.observed_at DESC
        LIMIT 10
      `).all();
      res.json({ totalObs, totalSpecies, yearSpecies, prevYearSpecies, newThisYear, lastObs });
    } finally {
      db.close();
    }
  });

  app.get("/api/stats/observations-per-month", (req: Request, res: Response) => {
    const year = req.query.year || new Date().getFullYear().toString();
    const db = getDb();
    try {
      const rows = db.prepare(`
        SELECT strftime('%m', observed_at) as month, COUNT(*) as count
        FROM observations
        WHERE strftime('%Y', observed_at) = ?
        GROUP BY month
        ORDER BY month
      `).all(year);
      const data = Array.from({ length: 12 }, (_, i) => {
        const m = String(i + 1).padStart(2, "0");
        const found = (rows as Array<{ month: string; count: number }>).find(r => r.month === m);
        return { month: m, count: found?.count ?? 0 };
      });
      res.json(data);
    } finally {
      db.close();
    }
  });

  app.get("/api/stats/top-species", (req: Request, res: Response) => {
    const { from, to } = req.query as Record<string, string>;
    const limit = Number(req.query.limit) || 10;
    const db = getDb();
    try {
      let sql = `
        SELECT s.sv_name, s.species_id, SUM(o.count) as total, COUNT(*) as sightings
        FROM observations o
        JOIN species s ON s.species_id = o.species_id
        WHERE 1=1
      `;
      const params: (string | number)[] = [];
      if (from) { sql += " AND o.observed_at >= ?"; params.push(from); }
      if (to) { sql += " AND o.observed_at <= ?"; params.push(to); }
      sql += ` GROUP BY o.species_id ORDER BY sightings DESC LIMIT ?`;
      params.push(limit);
      const rows = db.prepare(sql).all(...params);
      res.json(rows);
    } finally {
      db.close();
    }
  });

  app.get("/api/stats/new-species-cumulative", (req: Request, res: Response) => {
    const year = req.query.year || new Date().getFullYear().toString();
    const db = getDb();
    try {
      const rows = db.prepare(`
        SELECT MIN(observed_at) as first_seen, species_id
        FROM observations
        WHERE strftime('%Y', observed_at) = ?
          AND species_id NOT IN (
            SELECT DISTINCT species_id FROM observations WHERE strftime('%Y', observed_at) < ?
          )
        GROUP BY species_id
        ORDER BY first_seen
      `).all(year, year) as Array<{ first_seen: string; species_id: string }>;

      const byMonth: Record<string, number> = {};
      for (const r of rows) {
        const m = r.first_seen.slice(5, 7);
        byMonth[m] = (byMonth[m] || 0) + 1;
      }
      let cumulative = 0;
      const data = Array.from({ length: 12 }, (_, i) => {
        const m = String(i + 1).padStart(2, "0");
        cumulative += byMonth[m] || 0;
        return { month: m, cumulative };
      });
      res.json(data);
    } finally {
      db.close();
    }
  });

  // ─── Export/Import ────────────────────────────────────────────────────────
  app.get("/api/export/json", (_req: Request, res: Response) => {
    const db = getDb();
    try {
      const observations = db.prepare("SELECT * FROM observations ORDER BY observed_at").all();
      res.setHeader("Content-Type", "application/json");
      res.json({ exported_at: now(), observations });
    } finally {
      db.close();
    }
  });

  app.get("/api/export/csv", (_req: Request, res: Response) => {
    const db = getDb();
    try {
      const rows = db.prepare(`
        SELECT o.*, s.sv_name, s.en_name, s.sci_name
        FROM observations o
        JOIN species s ON s.species_id = o.species_id
        ORDER BY o.observed_at
      `).all() as Array<Record<string, unknown>>;
      const headers = ["observation_id","species_id","sv_name","en_name","sci_name","observed_at","lat","lon","accuracy_m","place_name","admin_area","count","notes","created_at"];
      const csv = [headers.join(","), ...rows.map(r => headers.map(h => `"${(r[h] ?? "").toString().replace(/"/g, '""')}"`).join(","))].join("\n");
      res.setHeader("Content-Type", "text/csv");
      res.setHeader("Content-Disposition", "attachment; filename=sverigelistan-export.csv");
      res.send(csv);
    } finally {
      db.close();
    }
  });

  app.post("/api/import/json", (req: Request, res: Response) => {
    const { observations } = req.body;
    if (!Array.isArray(observations)) return res.status(400).json({ message: "observations array required" });
    const db = getDb();
    try {
      const insert = db.prepare(`
        INSERT OR IGNORE INTO observations
          (observation_id, user_id, species_id, observed_at, lat, lon, accuracy_m, place_name, admin_area, count, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      let imported = 0;
      const run = db.transaction(() => {
        for (const o of observations) {
          try {
            insert.run(
              o.observation_id || genId(),
              o.user_id || "local",
              o.species_id,
              o.observed_at,
              o.lat ?? null,
              o.lon ?? null,
              o.accuracy_m ?? null,
              o.place_name ?? null,
              o.admin_area ?? null,
              o.count ?? 1,
              o.notes ?? null,
              o.created_at || now(),
              o.updated_at || now()
            );
            imported++;
          } catch {
            // skip invalid
          }
        }
      });
      run();
      res.json({ imported });
    } finally {
      db.close();
    }
  });

  // ─── User Settings ────────────────────────────────────────────────────────
  app.get("/api/settings", (_req: Request, res: Response) => {
    const db = getDb();
    try {
      const row = db.prepare("SELECT * FROM user_settings WHERE user_id = 'local'").get();
      res.json(row ?? { user_id: "local", home_lat: null, home_lon: null, home_radius_km: 10, quiet_hours_json: '{"start":"22:00","end":"07:00"}' });
    } finally {
      db.close();
    }
  });

  app.put("/api/settings", (req: Request, res: Response) => {
    const parse = SettingsSchema.safeParse(req.body);
    if (!parse.success) return res.status(400).json({ message: parse.error.message });
    const d = parse.data;
    const db = getDb();
    try {
      db.prepare(`
        INSERT INTO user_settings (user_id, home_name, home_lat, home_lon, home_radius_km, quiet_hours_json, created_at, updated_at)
        VALUES ('local', ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
        ON CONFLICT(user_id) DO UPDATE SET
          home_name = excluded.home_name,
          home_lat = excluded.home_lat,
          home_lon = excluded.home_lon,
          home_radius_km = excluded.home_radius_km,
          quiet_hours_json = excluded.quiet_hours_json,
          updated_at = datetime('now')
      `).run(
        d.home_name ?? null,
        d.home_lat ?? null,
        d.home_lon ?? null,
        d.home_radius_km ?? 10,
        d.quiet_hours_json ?? '{"start":"22:00","end":"07:00"}'
      );
      const row = db.prepare("SELECT * FROM user_settings WHERE user_id = 'local'").get();
      res.json(row);
    } finally {
      db.close();
    }
  });

  // ─── Watch Rules ──────────────────────────────────────────────────────────
  app.get("/api/watch-rules", (_req: Request, res: Response) => {
    const db = getDb();
    try {
      const rows = db.prepare(`
        SELECT wr.*, s.sv_name, s.sci_name, s.rarity_class
        FROM watch_rules wr
        JOIN species s ON s.species_id = wr.species_id
        WHERE wr.user_id = 'local'
        ORDER BY wr.created_at DESC
      `).all();
      res.json(rows);
    } finally {
      db.close();
    }
  });

  app.post("/api/watch-rules", (req: Request, res: Response) => {
    const parse = WatchRuleSchema.safeParse(req.body);
    if (!parse.success) return res.status(400).json({ message: parse.error.message });
    const d = parse.data;
    const db = getDb();
    try {
      // If rule already exists for this species, enable it instead
      const existing = db.prepare("SELECT * FROM watch_rules WHERE user_id = 'local' AND species_id = ?").get(d.species_id) as any;
      if (existing) {
        db.prepare("UPDATE watch_rules SET enabled = 1, radius_km = ?, hours_window = ?, updated_at = ? WHERE rule_id = ?")
          .run(d.radius_km ?? existing.radius_km, d.hours_window ?? existing.hours_window, now(), existing.rule_id);
        const row = db.prepare(`SELECT wr.*, s.sv_name, s.sci_name, s.rarity_class FROM watch_rules wr JOIN species s ON s.species_id = wr.species_id WHERE wr.rule_id = ?`).get(existing.rule_id);
        return res.json(row);
      }
      const id = genId();
      db.prepare(`
        INSERT INTO watch_rules (rule_id, user_id, species_id, radius_km, hours_window, quiet_hours_json, enabled, created_at)
        VALUES (?, 'local', ?, ?, ?, ?, 1, ?)
      `).run(id, d.species_id, d.radius_km ?? 10, d.hours_window ?? 48, d.quiet_hours_json ?? null, now());
      const row = db.prepare(`SELECT wr.*, s.sv_name, s.sci_name, s.rarity_class FROM watch_rules wr JOIN species s ON s.species_id = wr.species_id WHERE wr.rule_id = ?`).get(id);
      res.status(201).json(row);
    } finally {
      db.close();
    }
  });

  app.put("/api/watch-rules/:id", (req: Request, res: Response) => {
    const parse = WatchRuleSchema.partial().safeParse(req.body);
    if (!parse.success) return res.status(400).json({ message: parse.error.message });
    const d = parse.data;
    const db = getDb();
    try {
      const existing = db.prepare("SELECT * FROM watch_rules WHERE rule_id = ?").get(req.params.id);
      if (!existing) return res.status(404).json({ message: "Not found" });
      const fields = Object.keys(d);
      if (fields.length > 0) {
        const setClause = fields.map(f => `${f} = ?`).join(", ");
        const values = fields.map(f => (d as Record<string, unknown>)[f] ?? null);
        db.prepare(`UPDATE watch_rules SET ${setClause} WHERE rule_id = ?`).run(...values, req.params.id);
      }
      const row = db.prepare(`SELECT wr.*, s.sv_name, s.sci_name, s.rarity_class FROM watch_rules wr JOIN species s ON s.species_id = wr.species_id WHERE wr.rule_id = ?`).get(req.params.id);
      res.json(row);
    } finally {
      db.close();
    }
  });

  app.delete("/api/watch-rules/:id", (req: Request, res: Response) => {
    const db = getDb();
    try {
      const info = db.prepare("DELETE FROM watch_rules WHERE rule_id = ?").run(req.params.id);
      if (info.changes === 0) return res.status(404).json({ message: "Not found" });
      res.json({ ok: true });
    } finally {
      db.close();
    }
  });

  // ─── Alerts ───────────────────────────────────────────────────────────────
  app.get("/api/alerts/unread-count", (_req: Request, res: Response) => {
    const db = getDb();
    try {
      const row = db.prepare("SELECT COUNT(*) as c FROM alerts WHERE user_id = 'local' AND read = 0").get() as { c: number };
      res.json({ count: row.c });
    } finally {
      db.close();
    }
  });

  app.get("/api/alerts", (req: Request, res: Response) => {
    const db = getDb();
    try {
      const unreadOnly = req.query.unreadOnly === "1";
      let sql = "SELECT a.*, wr.species_id FROM alerts a LEFT JOIN watch_rules wr ON wr.rule_id = a.rule_id WHERE a.user_id = 'local'";
      if (unreadOnly) sql += " AND a.read = 0";
      sql += " ORDER BY a.read ASC, a.created_at DESC LIMIT 50";
      const rows = db.prepare(sql).all();
      res.json(rows);
    } finally {
      db.close();
    }
  });

  app.post("/api/alerts/:id/read", (req: Request, res: Response) => {
    const db = getDb();
    try {
      const info = db.prepare("UPDATE alerts SET read = 1 WHERE alert_id = ?").run(req.params.id);
      if (info.changes === 0) return res.status(404).json({ message: "Not found" });
      res.json({ ok: true });
    } finally {
      db.close();
    }
  });

  app.post("/api/alerts/read-all", (_req: Request, res: Response) => {
    const db = getDb();
    try {
      db.prepare("UPDATE alerts SET read = 1 WHERE user_id = 'local'").run();
      res.json({ ok: true });
    } finally {
      db.close();
    }
  });

  const httpServer = createServer(app);
  return httpServer;
}
