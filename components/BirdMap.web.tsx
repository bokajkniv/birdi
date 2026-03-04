import React from "react";
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, useColorScheme } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import Colors from "@/constants/colors";
import type { Observation, Hotspot } from "@/shared/types";

type TimeFilter = "7d" | "30d" | "year" | "all";

export default function BirdMap({
  observations,
  hotspots,
  timeFilter,
  setTimeFilter,
  showHotspots,
  setShowHotspots,
  bottomInset,
}: {
  observations: Observation[];
  hotspots: Hotspot[];
  timeFilter: TimeFilter;
  setTimeFilter: (f: TimeFilter) => void;
  showHotspots: boolean;
  setShowHotspots: (v: boolean) => void;
  bottomInset: number;
}) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;

  const timeFilters: { key: TimeFilter; label: string }[] = [
    { key: "7d", label: "7 dagar" },
    { key: "30d", label: "30 dagar" },
    { key: "year", label: "I år" },
    { key: "all", label: "Alla" },
  ];

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* Filter chips */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
        {timeFilters.map(f => (
          <TouchableOpacity
            key={f.key}
            style={[styles.filterChip, { backgroundColor: timeFilter === f.key ? Colors.primary : theme.surface, borderColor: theme.border }]}
            onPress={() => setTimeFilter(f.key)}
          >
            <Text style={[styles.filterText, { color: timeFilter === f.key ? "#fff" : theme.textSecondary }]}>{f.label}</Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity
          style={[styles.filterChip, { backgroundColor: showHotspots ? Colors.accent : theme.surface, borderColor: theme.border }]}
          onPress={() => setShowHotspots(!showHotspots)}
        >
          <Ionicons name="star" size={13} color={showHotspots ? "#fff" : theme.textSecondary} />
          <Text style={[styles.filterText, { color: showHotspots ? "#fff" : theme.textSecondary }]}>Hotspots</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* Web notice */}
      <View style={[styles.noticeCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Ionicons name="phone-portrait-outline" size={24} color={Colors.primary} />
        <Text style={[styles.noticeTitle, { color: theme.text }]}>Karta på mobilen</Text>
        <Text style={[styles.noticeText, { color: theme.textSecondary }]}>
          Interaktiv karta är tillgänglig i Expo Go på din iPhone eller Android-enhet.
        </Text>
      </View>

      {/* Hotspots list */}
      {showHotspots && (
        <View>
          <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>HOTSPOTS ({hotspots.length})</Text>
          {hotspots.map(h => (
            <View key={h.hotspot_id} style={[styles.listRow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              <View style={[styles.rowDot, { backgroundColor: Colors.accent }]} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.rowTitle, { color: theme.text }]}>{h.name}</Text>
                <Text style={[styles.rowMeta, { color: theme.textSecondary }]}>
                  {h.center_lat.toFixed(3)}, {h.center_lon.toFixed(3)}
                  {h.tags ? `  ·  ${h.tags}` : ""}
                </Text>
                {h.best_months && (
                  <Text style={[styles.rowMeta, { color: theme.textMuted }]}>Bäst: {h.best_months}</Text>
                )}
              </View>
            </View>
          ))}
        </View>
      )}

      {/* Observations list */}
      <Text style={[styles.sectionLabel, { color: theme.textSecondary, marginTop: 16 }]}>
        OBSERVATIONER ({observations.length})
      </Text>
      {observations.length === 0 ? (
        <View style={styles.emptyBox}>
          <Ionicons name="eye-off-outline" size={28} color={theme.textMuted} />
          <Text style={[styles.emptyText, { color: theme.textMuted }]}>Inga observationer ännu</Text>
        </View>
      ) : (
        observations.slice(0, 30).map(obs => (
          <View key={obs.observation_id} style={[styles.listRow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <View style={[styles.rowDot, { backgroundColor: Colors.primaryLight }]} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: theme.text }]}>{obs.sv_name || obs.species_id}</Text>
              <Text style={[styles.rowMeta, { color: theme.textSecondary }]}>
                {obs.lat ? `${obs.lat.toFixed(3)}, ${obs.lon?.toFixed(3)}` : "Ingen plats"}
                {" ·  "}
                {obs.observed_at.slice(0, 10)}
              </Text>
            </View>
            <Text style={[styles.countText, { color: Colors.primary }]}>×{obs.count}</Text>
          </View>
        ))
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 16 },
  filterRow: { gap: 8, paddingBottom: 12 },
  filterChip: {
    flexDirection: "row", alignItems: "center", gap: 5,
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20, borderWidth: 1,
  },
  filterText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  noticeCard: {
    borderRadius: 16, padding: 20, alignItems: "center", gap: 8, borderWidth: 1, marginBottom: 16,
  },
  noticeTitle: { fontSize: 16, fontFamily: "Inter_700Bold" },
  noticeText: { fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 20 },
  sectionLabel: { fontSize: 11, fontFamily: "Inter_600SemiBold", letterSpacing: 1, marginBottom: 8 },
  listRow: {
    flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 12, marginBottom: 6, borderWidth: 1,
  },
  rowDot: { width: 8, height: 8, borderRadius: 4 },
  rowTitle: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  rowMeta: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 1 },
  countText: { fontSize: 14, fontFamily: "Inter_700Bold" },
  emptyBox: { alignItems: "center", paddingTop: 32, gap: 8 },
  emptyText: { fontSize: 14, fontFamily: "Inter_500Medium" },
});
