import Database from "better-sqlite3";
import path from "path";
import fs from "fs";

const DB_PATH = path.resolve(process.cwd(), "data", "sverigelistan.db");

function ensureDir() {
  const dir = path.dirname(DB_PATH);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function getDb() {
  ensureDir();
  const db = new Database(DB_PATH);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  return db;
}

export function initDb() {
  const db = getDb();

  db.exec(`
    CREATE TABLE IF NOT EXISTS species (
      species_id TEXT PRIMARY KEY,
      sv_name TEXT NOT NULL,
      en_name TEXT,
      sci_name TEXT,
      rarity_class TEXT,
      habitats TEXT,
      seasonality_json TEXT
    );

    CREATE TABLE IF NOT EXISTS observations (
      observation_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL DEFAULT 'local',
      species_id TEXT NOT NULL,
      observed_at TEXT NOT NULL,
      lat REAL,
      lon REAL,
      accuracy_m REAL,
      place_name TEXT,
      admin_area TEXT,
      count INTEGER DEFAULT 1,
      notes TEXT,
      created_at TEXT,
      updated_at TEXT,
      FOREIGN KEY(species_id) REFERENCES species(species_id)
    );

    CREATE TABLE IF NOT EXISTS targets (
      target_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL DEFAULT 'local',
      species_id TEXT NOT NULL,
      priority INTEGER DEFAULT 3,
      notes TEXT,
      created_at TEXT,
      FOREIGN KEY(species_id) REFERENCES species(species_id)
    );

    CREATE TABLE IF NOT EXISTS hotspots (
      hotspot_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      center_lat REAL,
      center_lon REAL,
      tags TEXT,
      best_months TEXT
    );

    CREATE TABLE IF NOT EXISTS external_sightings (
      external_id TEXT PRIMARY KEY,
      provider TEXT,
      species_id TEXT,
      species_name TEXT,
      observed_at TEXT,
      lat REAL,
      lon REAL,
      place_name TEXT,
      count INTEGER DEFAULT 1,
      fetched_at TEXT
    );

    CREATE TABLE IF NOT EXISTS user_settings (
      user_id TEXT PRIMARY KEY,
      home_name TEXT,
      home_lat REAL,
      home_lon REAL,
      home_radius_km REAL DEFAULT 10,
      quiet_hours_json TEXT DEFAULT '{"start":"22:00","end":"07:00"}',
      created_at TEXT,
      updated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS watch_rules (
      rule_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      species_id TEXT NOT NULL,
      radius_km REAL DEFAULT 10,
      hours_window INTEGER DEFAULT 48,
      quiet_hours_json TEXT DEFAULT '{"start":"22:00","end":"07:00"}',
      enabled INTEGER DEFAULT 1,
      created_at TEXT
    );

    CREATE TABLE IF NOT EXISTS alert_fires (
      id TEXT PRIMARY KEY,
      rule_id TEXT NOT NULL,
      external_id TEXT NOT NULL,
      fired_at TEXT NOT NULL,
      UNIQUE(rule_id, external_id)
    );

    CREATE TABLE IF NOT EXISTS alerts (
      alert_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      rule_id TEXT NOT NULL,
      external_id TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      lat REAL,
      lon REAL,
      place_name TEXT,
      observed_at TEXT,
      created_at TEXT,
      read INTEGER DEFAULT 0
    );

    CREATE INDEX IF NOT EXISTS idx_ext_species_observed ON external_sightings(species_id, observed_at);
    CREATE INDEX IF NOT EXISTS idx_alerts_user_read ON alerts(user_id, read);
    CREATE INDEX IF NOT EXISTS idx_watch_rules_user ON watch_rules(user_id, enabled);
  `);

  seedSpecies(db);
  seedHotspots(db);
  seedUserSettings(db);
  seedExternalSightings(db);

  db.close();
}

function seedUserSettings(db: Database.Database) {
  db.prepare(`
    INSERT OR IGNORE INTO user_settings (user_id, home_name, home_lat, home_lon, home_radius_km, quiet_hours_json, created_at, updated_at)
    VALUES ('local', NULL, NULL, NULL, 10, '{"start":"22:00","end":"07:00"}', datetime('now'), datetime('now'))
  `).run();
}

function seedExternalSightings(db: Database.Database) {
  const count = (db.prepare("SELECT COUNT(*) as c FROM external_sightings").get() as { c: number }).c;
  if (count > 0) return;

  const insert = db.prepare(`
    INSERT OR IGNORE INTO external_sightings (external_id, provider, species_id, observed_at, lat, lon, place_name, count, fetched_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const ts = new Date().toISOString();
  const yesterday = new Date(Date.now() - 86400000).toISOString();
  const twoDaysAgo = new Date(Date.now() - 2 * 86400000).toISOString();

  const sightings = [
    ["ext_001", "stub", "havsörn",     yesterday,  59.28, 18.12, "Tyresö, Stockholm", 1, ts],
    ["ext_002", "stub", "kungsörn",    twoDaysAgo, 58.40, 15.60, "Östergötland",      1, ts],
    ["ext_003", "stub", "kattuggla",   yesterday,  59.37, 17.95, "Huddinge, Stockholm", 1, ts],
    ["ext_004", "stub", "sparvhök",    ts,         59.32, 18.05, "Södermalm, Stockholm", 2, ts],
    ["ext_005", "stub", "ormvråk",     yesterday,  57.70, 11.97, "Göteborg",           3, ts],
    ["ext_006", "stub", "talgoxe",     ts,         55.60, 13.00, "Malmö",              5, ts],
    ["ext_007", "stub", "koltrast",    yesterday,  59.85, 17.65, "Uppsala",            2, ts],
    ["ext_008", "stub", "lövsångare",  twoDaysAgo, 56.87, 14.81, "Växjö",             1, ts],
    ["ext_009", "stub", "fisktärna",   yesterday,  58.30, 11.40, "Strömstad, Bohuslän", 4, ts],
    ["ext_010", "stub", "gråhäger",    ts,         59.25, 18.00, "Flemingsberg, Huddinge", 1, ts],
  ];

  const run = db.transaction(() => {
    for (const row of sightings) {
      insert.run(...(row as [string, string, string, string, number, number, string, number, string]));
    }
  });
  run();
}

function seedSpecies(db: Database.Database) {
  const count = (db.prepare("SELECT COUNT(*) as c FROM species").get() as { c: number }).c;
  if (count > 0) return;

  const insert = db.prepare(`
    INSERT OR IGNORE INTO species (species_id, sv_name, en_name, sci_name, rarity_class, habitats, seasonality_json)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const species = [
    ["talgoxe", "Talgoxe", "Great Tit", "Parus major", "common", "skog,park,trädgård", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["blåmes", "Blåmes", "Blue Tit", "Cyanistes caeruleus", "common", "skog,park,trädgård", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["koltrast", "Koltrast", "Common Blackbird", "Turdus merula", "common", "skog,park,trädgård,jordbruk", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["hussvala", "Hussvala", "Common House Martin", "Delichon urbicum", "common", "bebyggelse,vatten", '{"may":true,"jun":true,"jul":true,"aug":true,"sep":true}'],
    ["ladusvala", "Ladusvala", "Barn Swallow", "Hirundo rustica", "common", "jordbruk,bebyggelse", '{"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true}'],
    ["stare", "Stare", "Common Starling", "Sturnus vulgaris", "common", "jordbruk,park,bebyggelse", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["gråsparv", "Gråsparv", "House Sparrow", "Passer domesticus", "common", "bebyggelse,jordbruk", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["rödhake", "Rödhake", "European Robin", "Erithacus rubecula", "common", "skog,park,trädgård", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["bofink", "Bofink", "Common Chaffinch", "Fringilla coelebs", "common", "skog,park,trädgård", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["grönfink", "Grönfink", "European Greenfinch", "Chloris chloris", "common", "skog,park,trädgård", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["domherre", "Domherre", "Eurasian Bullfinch", "Pyrrhula pyrrhula", "uncommon", "skog,park", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["steglits", "Steglits", "European Goldfinch", "Carduelis carduelis", "uncommon", "park,jordbruk,trädgård", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["gulsparv", "Gulsparv", "Yellowhammer", "Emberiza citrinella", "common", "jordbruk,ängar", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["sädesärla", "Sädesärla", "White Wagtail", "Motacilla alba", "common", "bebyggelse,vatten,jordbruk", '{"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true}'],
    ["stenskvätta", "Stenskvätta", "Northern Wheatear", "Oenanthe oenanthe", "common", "fjäll,kust,hedar", '{"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true}'],
    ["trädkrypare", "Trädkrypare", "Eurasian Treecreeper", "Certhia familiaris", "common", "skog", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["nötväcka", "Nötväcka", "Eurasian Nuthatch", "Sitta europaea", "common", "skog,park", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["entita", "Entita", "Marsh Tit", "Poecile palustris", "uncommon", "ädellövskog", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["talltita", "Talltita", "Willow Tit", "Poecile montana", "common", "barrskog,blandskog", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["tofsmes", "Tofsmes", "European Crested Tit", "Lophophanes cristatus", "uncommon", "barrskog", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["skogsduva", "Skogsduva", "Stock Dove", "Columba oenas", "common", "skog,jordbruk", '{"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true}'],
    ["ringduva", "Ringduva", "Common Wood Pigeon", "Columba palumbus", "common", "skog,park,jordbruk", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["turkduva", "Turkduva", "Eurasian Collared Dove", "Streptopelia decaocto", "common", "bebyggelse,trädgård", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["svartvit_flugsnappare", "Svartvit flugsnappare", "European Pied Flycatcher", "Ficedula hypoleuca", "common", "skog", '{"may":true,"jun":true,"jul":true,"aug":true}'],
    ["lövsångare", "Lövsångare", "Willow Warbler", "Phylloscopus trochilus", "common", "skog,park,buskage", '{"apr":true,"may":true,"jun":true,"jul":true,"aug":true}'],
    ["gransångare", "Gräshoppsångare", "Common Grasshopper Warbler", "Locustella naevia", "uncommon", "vass,buskage,ängar", '{"may":true,"jun":true,"jul":true,"aug":true}'],
    ["sävsångare", "Sävsångare", "Eurasian Reed Warbler", "Acrocephalus scirpaceus", "common", "vass,vatten", '{"may":true,"jun":true,"jul":true,"aug":true}'],
    ["kattuggla", "Kattuggla", "Tawny Owl", "Strix aluco", "common", "skog,park", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["sparvhök", "Sparvhök", "Eurasian Sparrowhawk", "Accipiter nisus", "common", "skog,jordbruk", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["ormvråk", "Ormvråk", "Common Buzzard", "Buteo buteo", "common", "skog,jordbruk,ängar", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["havsörn", "Havsörn", "White-tailed Eagle", "Haliaeetus albicilla", "uncommon", "kust,sjöar,floder", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["kungsörn", "Kungsörn", "Golden Eagle", "Aquila chrysaetos", "rare", "fjäll,skog", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["fisktärna", "Fisktärna", "Common Tern", "Sterna hirundo", "common", "kust,sjöar", '{"may":true,"jun":true,"jul":true,"aug":true,"sep":true}'],
    ["skrattmås", "Skrattmås", "Black-headed Gull", "Chroicocephalus ridibundus", "common", "kust,sjöar,jordbruk", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["gråtrut", "Gråtrut", "Herring Gull", "Larus argentatus", "common", "kust,städer", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["silltrut", "Silltrut", "Lesser Black-backed Gull", "Larus fuscus", "common", "kust,jordbruk", '{"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true}'],
    ["storskarv", "Storskarv", "Great Cormorant", "Phalacrocorax carbo", "common", "kust,sjöar,floder", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["gråhäger", "Gråhäger", "Grey Heron", "Ardea cinerea", "common", "vatten,kust,sjöar", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
    ["knipa", "Knipa", "Common Goldeneye", "Bucephala clangula", "common", "sjöar,kust", '{"jan":true,"feb":true,"mar":true,"apr":true,"oct":true,"nov":true,"dec":true}'],
    ["storskrake", "Storskrake", "Common Merganser", "Mergus merganser", "common", "sjöar,floder,kust", '{"jan":true,"feb":true,"mar":true,"apr":true,"may":true,"jun":true,"jul":true,"aug":true,"sep":true,"oct":true,"nov":true,"dec":true}'],
  ];

  const insertAll = db.transaction(() => {
    for (const row of species) {
      insert.run(...(row as [string, string, string, string, string, string, string]));
    }
  });
  insertAll();
}

function seedHotspots(db: Database.Database) {
  const count = (db.prepare("SELECT COUNT(*) as c FROM hotspots").get() as { c: number }).c;
  if (count > 0) return;

  const insert = db.prepare(`
    INSERT OR IGNORE INTO hotspots (hotspot_id, name, center_lat, center_lon, tags, best_months)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const hotspots = [
    ["falsterbo", "Falsterbo", 55.3833, 12.8333, "migration,raptor,wader", "apr,aug,sep,oct"],
    ["ottenby", "Ottenby", 56.2000, 16.4000, "migration,wader,seabird", "apr,may,aug,sep,oct"],
    ["hornborgasjon", "Hornborgasjön", 58.3167, 13.5500, "crane,wader,duck", "mar,apr,sep,oct"],
    ["kvismaren", "Kvismaren", 59.1833, 15.4167, "wader,duck,reed", "may,jun,jul,aug"],
    ["hammarsjön", "Hammarsjön", 56.1000, 14.1667, "wader,duck,tern", "may,jun,jul,aug"],
    ["getterön", "Getterön", 57.1167, 12.2500, "wader,seabird,duck", "apr,may,aug,sep"],
    ["rallarsjon", "Rällaren", 59.3333, 16.5167, "osprey,eagle,duck", "may,jun,jul,aug"],
    ["tåkern", "Tåkern", 58.3500, 14.8167, "wader,duck,bittern", "may,jun,jul,aug"],
    ["arjeplog", "Arjeplog fjällmark", 66.0500, 17.8833, "eagle,owl,raptor", "may,jun,jul"],
    ["stockholms_skärgård", "Stockholms skärgård", 59.3333, 18.9333, "seabird,wader,duck", "may,jun,jul,aug"],
    ["muddus", "Muddus nationalpark", 66.9167, 20.2333, "crane,raptor,wader", "may,jun,jul"],
    ["store_mosse", "Stora Mosse", 57.2833, 13.9000, "wader,crane,duck", "apr,may,jun,sep,oct"],
  ];

  const insertAll = db.transaction(() => {
    for (const row of hotspots) {
      insert.run(...(row as [string, string, number, number, string, string]));
    }
  });
  insertAll();
}
