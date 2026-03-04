import React, { useState } from "react";
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, useColorScheme } from "react-native";
import MapView, { Marker, Circle } from "react-native-maps";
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
  const [selectedObs, setSelectedObs] = useState<Observation | null>(null);
  const obsWith = observations.filter(o => o.lat != null && o.lon != null);

  const timeFilters: { key: TimeFilter; label: string }[] = [
    { key: "7d", label: "7 dagar" },
    { key: "30d", label: "30 dagar" },
    { key: "year", label: "I år" },
    { key: "all", label: "Alla" },
  ];

  return (
    <View style={styles.container}>
      <MapView
        style={styles.map}
        initialRegion={{ latitude: 62.0, longitude: 15.0, latitudeDelta: 12, longitudeDelta: 12 }}
        mapType={isDark ? "mutedStandard" : "standard"}
        showsUserLocation
        onPress={() => setSelectedObs(null)}
      >
        {obsWith.map(obs => (
          <Marker
            key={obs.observation_id}
            coordinate={{ latitude: obs.lat!, longitude: obs.lon! }}
            pinColor={Colors.primary}
            onPress={() => setSelectedObs(obs)}
          />
        ))}
        {showHotspots && hotspots.map(h => (
          <React.Fragment key={h.hotspot_id}>
            <Marker
              coordinate={{ latitude: h.center_lat, longitude: h.center_lon }}
              pinColor={Colors.accent}
            />
            <Circle
              center={{ latitude: h.center_lat, longitude: h.center_lon }}
              radius={8000}
              fillColor={Colors.accent + "20"}
              strokeColor={Colors.accent}
              strokeWidth={1}
            />
          </React.Fragment>
        ))}
      </MapView>

      {/* Top filter controls */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterBar}
        contentContainerStyle={styles.filterRow}
      >
        {timeFilters.map(f => (
          <TouchableOpacity
            key={f.key}
            style={[styles.filterChip, { backgroundColor: timeFilter === f.key ? Colors.primary : "rgba(255,255,255,0.92)" }]}
            onPress={() => setTimeFilter(f.key)}
          >
            <Text style={[styles.filterText, { color: timeFilter === f.key ? "#fff" : "#1a1a1a" }]}>{f.label}</Text>
          </TouchableOpacity>
        ))}
        <TouchableOpacity
          style={[styles.filterChip, { backgroundColor: showHotspots ? Colors.accent : "rgba(255,255,255,0.92)" }]}
          onPress={() => setShowHotspots(!showHotspots)}
        >
          <Ionicons name="star" size={13} color={showHotspots ? "#fff" : "#1a1a1a"} />
          <Text style={[styles.filterText, { color: showHotspots ? "#fff" : "#1a1a1a" }]}>Hotspots</Text>
        </TouchableOpacity>
      </ScrollView>

      <View style={styles.statsChipWrap}>
        <View style={styles.statsChip}>
          <Text style={styles.statsChipText}>{obsWith.length} obs med plats</Text>
        </View>
      </View>

      {/* Popup */}
      {selectedObs && (
        <View style={[styles.popup, { backgroundColor: theme.surface, bottom: bottomInset + 8 }]}>
          <View style={styles.popupHeader}>
            <Text style={[styles.popupSpecies, { color: theme.text }]}>{selectedObs.sv_name || selectedObs.species_id}</Text>
            <TouchableOpacity onPress={() => setSelectedObs(null)}>
              <Ionicons name="close" size={20} color={theme.textSecondary} />
            </TouchableOpacity>
          </View>
          <Text style={[styles.popupMeta, { color: theme.textSecondary }]}>
            {selectedObs.observed_at.slice(0, 16).replace("T", "  ")}
          </Text>
          <Text style={[styles.popupMeta, { color: theme.textSecondary }]}>
            Antal: {selectedObs.count}{selectedObs.place_name ? `  ·  ${selectedObs.place_name}` : ""}
          </Text>
          {selectedObs.notes ? (
            <Text style={[styles.popupNotes, { color: theme.textSecondary }]}>{selectedObs.notes}</Text>
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  map: { ...StyleSheet.absoluteFillObject },
  filterBar: { position: "absolute", left: 0, right: 0, top: 8 },
  filterRow: { gap: 8, paddingHorizontal: 16 },
  filterChip: {
    flexDirection: "row", alignItems: "center", gap: 5,
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20,
    shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.15, shadowRadius: 4, elevation: 3,
  },
  filterText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  statsChipWrap: { position: "absolute", left: 16, top: 52 },
  statsChip: {
    backgroundColor: "rgba(255,255,255,0.92)", paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12,
    shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.1, shadowRadius: 3, elevation: 2,
  },
  statsChipText: { fontSize: 12, fontFamily: "Inter_500Medium", color: "#1a1a1a" },
  popup: {
    position: "absolute", left: 16, right: 16, borderRadius: 16, padding: 16,
    shadowColor: "#000", shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.15, shadowRadius: 12, elevation: 8,
  },
  popupHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 },
  popupSpecies: { fontSize: 17, fontFamily: "Inter_700Bold" },
  popupMeta: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 2 },
  popupNotes: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 4, fontStyle: "italic" },
});
