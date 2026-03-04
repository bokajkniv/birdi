import type { Express, Request, Response } from "express";
import { createServer, type Server } from "node:http";
import { initDb, getDb } from "./db";
import { z } from "zod";

function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
}

const now = () => new Date().toISOString();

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

export async function registerRoutes(app: Express): Promise<Server> {
  initDb();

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

  const httpServer = createServer(app);
  return httpServer;
}
