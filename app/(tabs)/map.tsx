import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  useColorScheme,
  Platform,
} from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Colors from "@/constants/colors";
import BirdMap from "@/components/BirdMap";
import type { Observation, Hotspot } from "@/shared/types";

type TimeFilter = "7d" | "30d" | "year" | "all";

function getFromDate(filter: TimeFilter): string | undefined {
  if (filter === "all") return undefined;
  const d = new Date();
  if (filter === "7d") d.setDate(d.getDate() - 7);
  else if (filter === "30d") d.setDate(d.getDate() - 30);
  else if (filter === "year") d.setMonth(0, 1);
  return d.toISOString();
}

export default function MapScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();

  const [timeFilter, setTimeFilter] = useState<TimeFilter>("30d");
  const [showHotspots, setShowHotspots] = useState(true);

  const fromDate = getFromDate(timeFilter);
  const obsQuery = fromDate
    ? `/api/observations?from=${encodeURIComponent(fromDate)}`
    : "/api/observations";

  const { data: observations = [] } = useQuery<Observation[]>({ queryKey: [obsQuery] });
  const { data: hotspots = [] } = useQuery<Hotspot[]>({ queryKey: ["/api/hotspots"] });

  const topInset = Platform.OS === "web" ? 67 : insets.top;
  const bottomInset = Platform.OS === "web" ? 34 : 100;

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* Title bar (only for web, native map fills the screen) */}
      {Platform.OS === "web" && (
        <View style={[styles.header, { paddingTop: topInset + 16 }]}>
          <Text style={[styles.screenTitle, { color: theme.text }]}>Karta</Text>
        </View>
      )}

      {Platform.OS !== "web" ? (
        // Native: map fills full screen with overlay controls
        <View style={[styles.mapContainer, { paddingTop: topInset }]}>
          <BirdMap
            observations={observations}
            hotspots={hotspots}
            timeFilter={timeFilter}
            setTimeFilter={setTimeFilter}
            showHotspots={showHotspots}
            setShowHotspots={setShowHotspots}
            bottomInset={bottomInset}
          />
        </View>
      ) : (
        // Web: scrollable list view
        <ScrollView
          contentContainerStyle={{ paddingBottom: bottomInset + 16, paddingTop: 0 }}
          showsVerticalScrollIndicator={false}
        >
          <BirdMap
            observations={observations}
            hotspots={hotspots}
            timeFilter={timeFilter}
            setTimeFilter={setTimeFilter}
            showHotspots={showHotspots}
            setShowHotspots={setShowHotspots}
            bottomInset={bottomInset}
          />
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 16, paddingBottom: 8 },
  screenTitle: { fontSize: 24, fontFamily: "Inter_700Bold", letterSpacing: -0.5, marginBottom: 4 },
  mapContainer: { flex: 1 },
});
