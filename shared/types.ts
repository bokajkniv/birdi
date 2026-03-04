export interface Species {
  species_id: string;
  sv_name: string;
  en_name: string | null;
  sci_name: string | null;
  rarity_class: string | null;
  habitats: string | null;
  seasonality_json: string | null;
}

export interface Observation {
  observation_id: string;
  user_id: string;
  species_id: string;
  observed_at: string;
  lat: number | null;
  lon: number | null;
  accuracy_m: number | null;
  place_name: string | null;
  admin_area: string | null;
  count: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
  sv_name?: string;
  en_name?: string | null;
  sci_name?: string | null;
  rarity_class?: string | null;
}

export interface Target {
  target_id: string;
  user_id: string;
  species_id: string;
  priority: number;
  notes: string | null;
  created_at: string;
  sv_name: string;
  en_name: string | null;
  sci_name: string | null;
  rarity_class: string | null;
}

export interface Hotspot {
  hotspot_id: string;
  name: string;
  center_lat: number;
  center_lon: number;
  tags: string | null;
  best_months: string | null;
}

export interface StatsSummary {
  totalObs: number;
  totalSpecies: number;
  yearSpecies: number;
  prevYearSpecies: number;
  newThisYear: number;
  lastObs: Observation[];
}

export interface ListResult {
  seen: Species[];
  unseen: Species[];
  count: number;
  total: number;
  year?: string;
  month?: string;
  admin_area?: string;
}

export interface MonthStat {
  month: string;
  count: number;
}

export interface CumulativeStat {
  month: string;
  cumulative: number;
}

export interface TopSpecies {
  species_id: string;
  sv_name: string;
  total: number;
  sightings: number;
}
