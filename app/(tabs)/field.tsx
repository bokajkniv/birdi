import React, { useState, useCallback, useEffect, useRef, useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
  useColorScheme,
  Platform,
  ActivityIndicator,
  Animated,
} from "react-native";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import * as Haptics from "expo-haptics";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Colors from "@/constants/colors";
import { apiRequest } from "@/lib/query-client";
import type { Species, Observation } from "@/shared/types";

const RECENT_KEY = "sverigelistan_recent_species";

// ─── Haversine distance (km) ──────────────────────────────────────────────────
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

// ─── Month key helpers ────────────────────────────────────────────────────────
const MONTH_KEYS = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];

function isSeasonalThisMonth(species: Species): boolean {
  if (!species.seasonality_json) return true;
  try {
    const s = JSON.parse(species.seasonality_json);
    const key = MONTH_KEYS[new Date().getMonth()];
    return !!s[key];
  } catch {
    return true;
  }
}

// ─── Smart scoring ────────────────────────────────────────────────────────────
export interface SuggestedSpecies {
  species: Species;
  score: number;
  reasons: string[];
  closestKm: number | null;
  lastSeen: string | null;
}

function computeSuggestions(
  allSpecies: Species[],
  observations: Observation[],
  gps: { lat: number; lon: number } | null,
  recentIds: Set<string>
): SuggestedSpecies[] {
  const now = Date.now();
  const sevenDaysAgo = now - 7 * 86400000;
  const thirtyDaysAgo = now - 30 * 86400000;
  const ninetyDaysAgo = now - 90 * 86400000;

  // Build per-species last observation info
  const speciesLastSeen = new Map<string, { ts: number; lat: number | null; lon: number | null }>();
  for (const obs of observations) {
    const ts = new Date(obs.observed_at).getTime();
    const existing = speciesLastSeen.get(obs.species_id);
    if (!existing || ts > existing.ts) {
      speciesLastSeen.set(obs.species_id, { ts, lat: obs.lat, lon: obs.lon });
    }
  }

  // Build per-species closest observed location (all time)
  const speciesLocations = new Map<string, Array<{ lat: number; lon: number }>>();
  for (const obs of observations) {
    if (obs.lat != null && obs.lon != null) {
      const arr = speciesLocations.get(obs.species_id) ?? [];
      arr.push({ lat: obs.lat, lon: obs.lon });
      speciesLocations.set(obs.species_id, arr);
    }
  }

  const scored: SuggestedSpecies[] = allSpecies.map(species => {
    let score = 0;
    const reasons: string[] = [];
    const last = speciesLastSeen.get(species.species_id);

    // ── Seasonality (0–40 pts) ──
    if (isSeasonalThisMonth(species)) {
      score += 40;
      const monthName = new Date().toLocaleString("sv-SE", { month: "long" });
      reasons.push(`Aktiv i ${monthName}`);
    }

    // ── Recency (0–30 pts) ──
    if (last) {
      if (last.ts >= sevenDaysAgo) {
        score += 30;
        reasons.push("Sedd senaste veckan");
      } else if (last.ts >= thirtyDaysAgo) {
        score += 20;
        reasons.push("Sedd senaste månaden");
      } else if (last.ts >= ninetyDaysAgo) {
        score += 10;
        reasons.push("Sedd senaste 3 mån");
      }
    }

    // ── Recently tapped quick-log (from AsyncStorage) ──
    if (recentIds.has(species.species_id)) {
      score += 12;
    }

    // ── GPS proximity (0–30 pts) ──
    let closestKm: number | null = null;
    if (gps) {
      const locs = speciesLocations.get(species.species_id) ?? [];
      for (const loc of locs) {
        const km = haversineKm(gps.lat, gps.lon, loc.lat, loc.lon);
        if (closestKm === null || km < closestKm) closestKm = km;
      }
      if (closestKm !== null) {
        if (closestKm <= 5) {
          score += 30;
          reasons.push("Sedd <5 km bort");
        } else if (closestKm <= 25) {
          score += 20;
          reasons.push("Sedd <25 km bort");
        } else if (closestKm <= 100) {
          score += 10;
          reasons.push("Sedd <100 km bort");
        }
      }
    }

    // ── Rarity class weight (common species slightly boosted) ──
    if (species.rarity_class === "common") score += 6;
    else if (species.rarity_class === "uncommon") score += 3;

    const lastSeen = last ? new Date(last.ts).toLocaleDateString("sv-SE") : null;

    return { species, score, reasons, closestKm, lastSeen };
  });

  // Sort by score desc, then alphabetically
  return scored
    .sort((a, b) => b.score - a.score || a.species.sv_name.localeCompare(b.species.sv_name))
    .slice(0, 10);
}

// ─── Toast component ──────────────────────────────────────────────────────────
function QuickLogToast({ name, visible }: { name: string; visible: boolean }) {
  const opacityAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      Animated.sequence([
        Animated.timing(opacityAnim, { toValue: 1, duration: 200, useNativeDriver: true }),
        Animated.delay(1400),
        Animated.timing(opacityAnim, { toValue: 0, duration: 300, useNativeDriver: true }),
      ]).start();
    }
  }, [visible, name]);

  return (
    <Animated.View style={[styles.toast, { opacity: opacityAnim }]}>
      <Ionicons name="checkmark-circle" size={18} color="#fff" />
      <Text style={styles.toastText}>{name} loggad!</Text>
    </Animated.View>
  );
}

// ─── Suggestion card ──────────────────────────────────────────────────────────
function SuggestionCard({
  suggestion,
  onQuickLog,
  isLogging,
}: {
  suggestion: SuggestedSpecies;
  onQuickLog: (s: Species) => void;
  isLogging: boolean;
}) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  const { species, reasons, closestKm, lastSeen } = suggestion;

  const rarityColor: Record<string, string> = {
    common: Colors.primaryLight,
    uncommon: Colors.accent,
    rare: "#EF4444",
  };
  const dotColor = rarityColor[species.rarity_class ?? "common"] ?? Colors.primaryLight;

  return (
    <View style={[styles.suggCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.suggLeft}>
        <View style={[styles.suggDot, { backgroundColor: dotColor }]} />
        <View style={styles.suggInfo}>
          <Text style={[styles.suggName, { color: theme.text }]} numberOfLines={1}>
            {species.sv_name}
          </Text>
          <Text style={[styles.suggSci, { color: theme.textMuted }]} numberOfLines={1}>
            {species.sci_name}
          </Text>
          <View style={styles.suggReasons}>
            {reasons.slice(0, 2).map((r, i) => (
              <View key={i} style={[styles.reasonChip, { backgroundColor: Colors.primary + "18" }]}>
                <Text style={[styles.reasonText, { color: Colors.primary }]}>{r}</Text>
              </View>
            ))}
            {closestKm !== null && closestKm <= 25 && (
              <View style={[styles.reasonChip, { backgroundColor: Colors.accent + "22" }]}>
                <Ionicons name="location" size={10} color={Colors.accentDark} />
                <Text style={[styles.reasonText, { color: Colors.accentDark }]}>
                  {closestKm < 1 ? "<1 km" : `${Math.round(closestKm)} km`}
                </Text>
              </View>
            )}
          </View>
          {lastSeen && (
            <Text style={[styles.suggLastSeen, { color: theme.textMuted }]}>Senast: {lastSeen}</Text>
          )}
        </View>
      </View>
      <TouchableOpacity
        style={[styles.quickLogBtn, { backgroundColor: Colors.primary }]}
        onPress={() => onQuickLog(species)}
        disabled={isLogging}
        activeOpacity={0.8}
      >
        {isLogging ? (
          <ActivityIndicator size="small" color="#fff" />
        ) : (
          <Ionicons name="add" size={22} color="#fff" />
        )}
      </TouchableOpacity>
    </View>
  );
}

// ─── Smart suggestions panel ──────────────────────────────────────────────────
function SmartSuggestionsPanel({
  allSpecies,
  observations,
  gps,
  recentIds,
  onQuickLog,
  loggingId,
  onSelectForForm,
}: {
  allSpecies: Species[];
  observations: Observation[];
  gps: { lat: number; lon: number } | null;
  recentIds: Set<string>;
  onQuickLog: (s: Species) => void;
  loggingId: string | null;
  onSelectForForm: (s: Species) => void;
}) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  const [expanded, setExpanded] = useState(true);

  const suggestions = useMemo(
    () => computeSuggestions(allSpecies, observations, gps, recentIds),
    [allSpecies, observations, gps, recentIds]
  );

  return (
    <View style={[styles.smartPanel, { backgroundColor: isDark ? "#162D22" : "#EAF5EE", borderColor: Colors.primary + "40" }]}>
      {/* Header */}
      <TouchableOpacity
        style={styles.smartHeader}
        onPress={() => setExpanded(e => !e)}
        activeOpacity={0.85}
      >
        <View style={styles.smartHeaderLeft}>
          <View style={[styles.smartIcon, { backgroundColor: Colors.primary }]}>
            <Ionicons name="sparkles" size={15} color="#fff" />
          </View>
          <View>
            <Text style={[styles.smartTitle, { color: Colors.primary }]}>Smart fältläge</Text>
            <Text style={[styles.smartSubtitle, { color: theme.textSecondary }]}>
              {gps ? "Baserat på säsong, GPS & historik" : "Baserat på säsong & historik"}
            </Text>
          </View>
        </View>
        <View style={styles.smartHeaderRight}>
          {gps && (
            <View style={[styles.gpsPill, { backgroundColor: Colors.primary + "20" }]}>
              <Ionicons name="location" size={11} color={Colors.primary} />
              <Text style={[styles.gpsPillText, { color: Colors.primary }]}>GPS</Text>
            </View>
          )}
          <Ionicons
            name={expanded ? "chevron-up" : "chevron-down"}
            size={18}
            color={theme.textSecondary}
          />
        </View>
      </TouchableOpacity>

      {expanded && (
        <View style={styles.smartList}>
          {suggestions.length === 0 ? (
            <Text style={[styles.emptyText, { color: theme.textMuted }]}>Logga fler observationer för bättre förslag</Text>
          ) : (
            suggestions.map((s, i) => (
              <SuggestionCard
                key={s.species.species_id}
                suggestion={s}
                onQuickLog={onQuickLog}
                isLogging={loggingId === s.species.species_id}
              />
            ))
          )}
          <Text style={[styles.smartHint, { color: theme.textMuted }]}>
            Tryck + för att logga direkt · Tryck på kortet för att fylla i formuläret
          </Text>
        </View>
      )}
    </View>
  );
}

// ─── Count stepper ────────────────────────────────────────────────────────────
function CountStepper({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  return (
    <View style={styles.stepper}>
      <TouchableOpacity
        style={[styles.stepBtn, { backgroundColor: theme.surfaceSecondary }]}
        onPress={() => {
          if (value > 1) {
            onChange(value - 1);
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
          }
        }}
        activeOpacity={0.7}
      >
        <Ionicons name="remove" size={20} color={theme.text} />
      </TouchableOpacity>
      <Text style={[styles.stepValue, { color: theme.text }]}>{value}</Text>
      <TouchableOpacity
        style={[styles.stepBtn, { backgroundColor: theme.surfaceSecondary }]}
        onPress={() => {
          onChange(value + 1);
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        }}
        activeOpacity={0.7}
      >
        <Ionicons name="add" size={20} color={theme.text} />
      </TouchableOpacity>
    </View>
  );
}

// ─── Main Field Screen ────────────────────────────────────────────────────────
export default function FieldScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();

  const [search, setSearch] = useState("");
  const [selectedSpecies, setSelectedSpecies] = useState<Species | null>(null);
  const [count, setCount] = useState(1);
  const [notes, setNotes] = useState("");
  const [observedAt, setObservedAt] = useState(() => new Date().toISOString().slice(0, 16));
  const [location, setLocation] = useState<{ lat: number; lon: number; accuracy_m: number } | null>(null);
  const [locLoading, setLocLoading] = useState(false);
  const [recentSpecies, setRecentSpecies] = useState<Species[]>([]);
  const [recentIds, setRecentIds] = useState<Set<string>>(new Set());
  const [showDropdown, setShowDropdown] = useState(false);
  const [quickLoggingId, setQuickLoggingId] = useState<string | null>(null);
  const [toastName, setToastName] = useState("");
  const [toastVisible, setToastVisible] = useState(false);

  const { data: allSpecies = [] } = useQuery<Species[]>({ queryKey: ["/api/species"] });
  const { data: recentObservations = [] } = useQuery<Observation[]>({
    queryKey: ["/api/observations?from=" + new Date(Date.now() - 90 * 86400000).toISOString()],
  });

  // Load recent species from AsyncStorage
  useEffect(() => {
    AsyncStorage.getItem(RECENT_KEY).then(v => {
      if (v) {
        try {
          const ids: string[] = JSON.parse(v);
          const idsSet = new Set(ids);
          setRecentIds(idsSet);
          const found = ids.map(id => allSpecies.find(s => s.species_id === id)).filter(Boolean) as Species[];
          setRecentSpecies(found.slice(0, 8));
        } catch {}
      }
    });
  }, [allSpecies]);

  // Auto-fetch GPS on mount (silent, for suggestions)
  useEffect(() => {
    Location.getForegroundPermissionsAsync().then(({ status }) => {
      if (status === "granted") {
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).then(loc => {
          setLocation({ lat: loc.coords.latitude, lon: loc.coords.longitude, accuracy_m: loc.coords.accuracy ?? 0 });
        }).catch(() => {});
      }
    });
  }, []);

  const filtered = search.length > 1
    ? allSpecies.filter(s =>
        s.sv_name.toLowerCase().includes(search.toLowerCase()) ||
        (s.en_name || "").toLowerCase().includes(search.toLowerCase()) ||
        (s.sci_name || "").toLowerCase().includes(search.toLowerCase())
      ).slice(0, 8)
    : [];

  const saveRecent = async (s: Species) => {
    try {
      const existing = await AsyncStorage.getItem(RECENT_KEY);
      let ids: string[] = existing ? JSON.parse(existing) : [];
      ids = [s.species_id, ...ids.filter(id => id !== s.species_id)].slice(0, 8);
      await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(ids));
      setRecentIds(new Set(ids));
    } catch {}
  };

  const showToast = (name: string) => {
    setToastName(name);
    setToastVisible(v => !v); // toggle to re-trigger animation
    setTimeout(() => setToastVisible(false), 2000);
  };

  const handleSelectSpecies = (s: Species) => {
    setSelectedSpecies(s);
    setSearch(s.sv_name);
    setShowDropdown(false);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  };

  const handleGetLocation = async () => {
    setLocLoading(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        Alert.alert("Plats nekad", "Tillåt platsåtkomst i inställningar.");
        return;
      }
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setLocation({ lat: loc.coords.latitude, lon: loc.coords.longitude, accuracy_m: loc.coords.accuracy ?? 0 });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch {
      Alert.alert("Fel", "Kunde inte hämta plats.");
    } finally {
      setLocLoading(false);
    }
  };

  // Quick log mutation (1-tap, no confirmation)
  const quickLogMutation = useMutation({
    mutationFn: async (species: Species) => {
      const res = await apiRequest("POST", "/api/observations", {
        species_id: species.species_id,
        observed_at: new Date().toISOString(),
        lat: location?.lat ?? null,
        lon: location?.lon ?? null,
        accuracy_m: location?.accuracy_m ?? null,
        count: 1,
        notes: null,
        place_name: null,
        admin_area: null,
      });
      return { data: await res.json(), species };
    },
    onSuccess: ({ species }) => {
      saveRecent(species);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      qc.invalidateQueries();
      showToast(species.sv_name);
      setQuickLoggingId(null);
    },
    onError: () => {
      setQuickLoggingId(null);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    },
  });

  const handleQuickLog = useCallback((species: Species) => {
    setQuickLoggingId(species.species_id);
    quickLogMutation.mutate(species);
  }, [location]);

  // Full form save mutation
  const { mutate: saveObs, isPending } = useMutation({
    mutationFn: async () => {
      if (!selectedSpecies) throw new Error("Välj en art");
      const res = await apiRequest("POST", "/api/observations", {
        species_id: selectedSpecies.species_id,
        observed_at: new Date(observedAt).toISOString(),
        lat: location?.lat ?? null,
        lon: location?.lon ?? null,
        accuracy_m: location?.accuracy_m ?? null,
        count,
        notes: notes || null,
        place_name: null,
        admin_area: null,
      });
      return res.json();
    },
    onSuccess: () => {
      if (selectedSpecies) saveRecent(selectedSpecies);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      qc.invalidateQueries();
      setSelectedSpecies(null);
      setSearch("");
      setCount(1);
      setNotes("");
      setObservedAt(new Date().toISOString().slice(0, 16));
      Alert.alert("Sparad!", "Observationen har loggats.");
    },
    onError: (e: Error) => Alert.alert("Fel", e.message),
  });

  const topInset = Platform.OS === "web" ? 67 : insets.top;
  const bottomInset = Platform.OS === "web" ? 34 : 100;

  const gpsForSuggestions = location ? { lat: location.lat, lon: location.lon } : null;

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* Toast notification */}
      <View style={styles.toastContainer} pointerEvents="none">
        <QuickLogToast name={toastName} visible={toastVisible} />
      </View>

      <ScrollView
        contentContainerStyle={{ paddingTop: topInset + 16, paddingBottom: bottomInset, paddingHorizontal: 16 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Screen title */}
        <View style={styles.titleRow}>
          <Text style={[styles.screenTitle, { color: theme.text }]}>Fältlogg</Text>
          {location && (
            <View style={[styles.gpsActivePill, { backgroundColor: Colors.primary + "20" }]}>
              <Ionicons name="location" size={12} color={Colors.primary} />
              <Text style={[styles.gpsActivePillText, { color: Colors.primary }]}>GPS aktiv</Text>
            </View>
          )}
        </View>

        {/* ── SMART SUGGESTIONS ─────────────────────────────────────── */}
        <SmartSuggestionsPanel
          allSpecies={allSpecies}
          observations={recentObservations}
          gps={gpsForSuggestions}
          recentIds={recentIds}
          onQuickLog={handleQuickLog}
          loggingId={quickLoggingId}
          onSelectForForm={handleSelectSpecies}
        />

        {/* ── DIVIDER ───────────────────────────────────────────────── */}
        <View style={styles.dividerRow}>
          <View style={[styles.divider, { backgroundColor: theme.border }]} />
          <Text style={[styles.dividerLabel, { color: theme.textMuted }]}>DETALJERAD LOGG</Text>
          <View style={[styles.divider, { backgroundColor: theme.border }]} />
        </View>

        {/* Recent quick-log chips */}
        {recentSpecies.length > 0 && (
          <View style={styles.recentSection}>
            <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>SNABBLOGG</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.recentScroll}>
              {recentSpecies.map(s => (
                <TouchableOpacity
                  key={s.species_id}
                  style={[styles.recentChip, { backgroundColor: theme.surface, borderColor: theme.border }]}
                  onPress={() => handleSelectSpecies(s)}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.recentChipText, { color: theme.text }]} numberOfLines={1}>{s.sv_name}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Species search */}
        <Text style={[styles.label, { color: theme.textSecondary }]}>Art *</Text>
        <View style={[styles.inputWrap, { backgroundColor: theme.surface, borderColor: selectedSpecies ? Colors.primary : theme.border }]}>
          <Ionicons name="search-outline" size={18} color={theme.textMuted} />
          <TextInput
            style={[styles.textInput, { color: theme.text }]}
            placeholder="Sök art (svenska, engelska, latin)..."
            placeholderTextColor={theme.textMuted}
            value={search}
            onChangeText={t => { setSearch(t); setShowDropdown(true); if (!t) setSelectedSpecies(null); }}
            onFocus={() => setShowDropdown(true)}
          />
          {selectedSpecies && <Ionicons name="checkmark-circle" size={18} color={Colors.primary} />}
        </View>

        {showDropdown && filtered.length > 0 && (
          <View style={[styles.dropdown, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            {filtered.map((s, i) => (
              <TouchableOpacity
                key={s.species_id}
                style={[styles.dropdownItem, i < filtered.length - 1 && { borderBottomWidth: 1, borderBottomColor: theme.border }]}
                onPress={() => handleSelectSpecies(s)}
                activeOpacity={0.75}
              >
                <Text style={[styles.dropdownSv, { color: theme.text }]}>{s.sv_name}</Text>
                <Text style={[styles.dropdownSci, { color: theme.textSecondary }]}>{s.sci_name}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {/* Count */}
        <Text style={[styles.label, { color: theme.textSecondary }]}>Antal</Text>
        <CountStepper value={count} onChange={setCount} />

        {/* Date/time */}
        <Text style={[styles.label, { color: theme.textSecondary }]}>Datum och tid</Text>
        <View style={[styles.inputWrap, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <Ionicons name="time-outline" size={18} color={theme.textMuted} />
          <TextInput
            style={[styles.textInput, { color: theme.text }]}
            value={observedAt}
            onChangeText={setObservedAt}
            placeholder="YYYY-MM-DDTHH:MM"
            placeholderTextColor={theme.textMuted}
          />
        </View>

        {/* GPS */}
        <Text style={[styles.label, { color: theme.textSecondary }]}>Plats</Text>
        <TouchableOpacity
          style={[styles.gpsBtn, { backgroundColor: location ? Colors.primary + "20" : theme.surface, borderColor: location ? Colors.primary : theme.border }]}
          onPress={handleGetLocation}
          activeOpacity={0.8}
        >
          {locLoading ? (
            <ActivityIndicator size="small" color={Colors.primary} />
          ) : (
            <Ionicons name={location ? "location" : "location-outline"} size={18} color={location ? Colors.primary : theme.textSecondary} />
          )}
          <Text style={[styles.gpsBtnText, { color: location ? Colors.primary : theme.textSecondary }]}>
            {location ? `${location.lat.toFixed(5)}, ${location.lon.toFixed(5)}` : "Hämta GPS-position"}
          </Text>
          {location && (
            <TouchableOpacity onPress={() => setLocation(null)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close-circle" size={16} color={Colors.primary} />
            </TouchableOpacity>
          )}
        </TouchableOpacity>

        {/* Notes */}
        <Text style={[styles.label, { color: theme.textSecondary }]}>Anteckningar</Text>
        <View style={[styles.notesWrap, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <TextInput
            style={[styles.notesInput, { color: theme.text }]}
            placeholder="Beteende, fjäderdräkt, ljud..."
            placeholderTextColor={theme.textMuted}
            value={notes}
            onChangeText={setNotes}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
          />
        </View>

        {/* Save button */}
        <TouchableOpacity
          style={[styles.saveBtn, { backgroundColor: selectedSpecies ? Colors.primary : theme.surfaceSecondary }]}
          onPress={() => saveObs()}
          disabled={!selectedSpecies || isPending}
          activeOpacity={0.85}
        >
          {isPending ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Ionicons name="checkmark" size={20} color={selectedSpecies ? "#fff" : theme.textMuted} />
              <Text style={[styles.saveBtnText, { color: selectedSpecies ? "#fff" : theme.textMuted }]}>Spara observation</Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  titleRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 14 },
  screenTitle: { fontSize: 24, fontFamily: "Inter_700Bold", letterSpacing: -0.5 },
  gpsActivePill: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14 },
  gpsActivePillText: { fontSize: 12, fontFamily: "Inter_600SemiBold" },

  // ── Smart suggestions ──
  smartPanel: {
    borderRadius: 18, borderWidth: 1.5, marginBottom: 20, overflow: "hidden",
  },
  smartHeader: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 14, paddingVertical: 13,
  },
  smartHeaderLeft: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1 },
  smartIcon: { width: 32, height: 32, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  smartTitle: { fontSize: 15, fontFamily: "Inter_700Bold" },
  smartSubtitle: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 1 },
  smartHeaderRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  gpsPill: { flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  gpsPillText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  smartList: { paddingHorizontal: 12, paddingBottom: 12 },
  smartHint: { fontSize: 11, fontFamily: "Inter_400Regular", textAlign: "center", marginTop: 8 },
  emptyText: { fontSize: 13, fontFamily: "Inter_400Regular", textAlign: "center", padding: 16 },

  // ── Suggestion card ──
  suggCard: {
    flexDirection: "row", alignItems: "center", borderRadius: 14, borderWidth: 1,
    padding: 12, marginBottom: 8, gap: 10,
  },
  suggLeft: { flex: 1, flexDirection: "row", alignItems: "flex-start", gap: 10 },
  suggDot: { width: 10, height: 10, borderRadius: 5, marginTop: 5 },
  suggInfo: { flex: 1 },
  suggName: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  suggSci: { fontSize: 11, fontFamily: "Inter_400Regular", fontStyle: "italic", marginTop: 1 },
  suggReasons: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 6 },
  reasonChip: { flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 },
  reasonText: { fontSize: 10, fontFamily: "Inter_600SemiBold" },
  suggLastSeen: { fontSize: 10, fontFamily: "Inter_400Regular", marginTop: 4 },
  quickLogBtn: {
    width: 40, height: 40, borderRadius: 12, alignItems: "center", justifyContent: "center",
    shadowColor: Colors.primary, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.3, shadowRadius: 4, elevation: 3,
  },

  // ── Divider ──
  dividerRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 16, marginTop: 4 },
  divider: { flex: 1, height: 1 },
  dividerLabel: { fontSize: 10, fontFamily: "Inter_600SemiBold", letterSpacing: 1 },

  // ── Toast ──
  toastContainer: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "flex-end", zIndex: 100, paddingBottom: 120 },
  toast: {
    flexDirection: "row", alignItems: "center", gap: 8,
    backgroundColor: Colors.primaryDark, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 30,
    shadowColor: "#000", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8, elevation: 8,
  },
  toastText: { color: "#fff", fontSize: 15, fontFamily: "Inter_600SemiBold" },

  // ── Form ──
  sectionLabel: { fontSize: 11, fontFamily: "Inter_600SemiBold", letterSpacing: 1, marginBottom: 8 },
  recentSection: { marginBottom: 16 },
  recentScroll: { gap: 8, paddingRight: 16 },
  recentChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, borderWidth: 1, maxWidth: 130 },
  recentChipText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  label: { fontSize: 12, fontFamily: "Inter_600SemiBold", letterSpacing: 0.5, marginBottom: 6, marginTop: 14 },
  inputWrap: {
    flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 12,
    borderRadius: 12, borderWidth: 1.5,
  },
  textInput: { flex: 1, fontSize: 15, fontFamily: "Inter_400Regular" },
  dropdown: {
    borderRadius: 12, borderWidth: 1, marginTop: 4, marginBottom: 4, overflow: "hidden",
    shadowColor: "#000", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.1, shadowRadius: 8, elevation: 4,
  },
  dropdownItem: { paddingHorizontal: 14, paddingVertical: 12 },
  dropdownSv: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  dropdownSci: { fontSize: 12, fontFamily: "Inter_400Regular", fontStyle: "italic", marginTop: 1 },
  stepper: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start" },
  stepBtn: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  stepValue: { width: 56, textAlign: "center", fontSize: 22, fontFamily: "Inter_700Bold" },
  gpsBtn: {
    flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 12,
    borderRadius: 12, borderWidth: 1.5,
  },
  gpsBtnText: { flex: 1, fontSize: 14, fontFamily: "Inter_500Medium" },
  notesWrap: { borderRadius: 12, borderWidth: 1.5, padding: 12 },
  notesInput: { fontSize: 15, fontFamily: "Inter_400Regular", minHeight: 72 },
  saveBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    padding: 16, borderRadius: 16, marginTop: 20,
  },
  saveBtnText: { fontSize: 16, fontFamily: "Inter_700Bold" },
});
