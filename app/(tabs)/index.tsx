import React, { useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  useColorScheme,
  Platform,
} from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import Colors from "@/constants/colors";
import type { StatsSummary, Observation } from "@/shared/types";

const MONTH_NAMES = ["Jan","Feb","Mar","Apr","Maj","Jun","Jul","Aug","Sep","Okt","Nov","Dec"];

function RarityDot({ rarity }: { rarity?: string | null }) {
  const colors: Record<string, string> = {
    common: "#10B981",
    uncommon: "#F59E0B",
    rare: "#EF4444",
  };
  return (
    <View style={[styles.rarityDot, { backgroundColor: colors[rarity ?? "common"] ?? "#9CA3AF" }]} />
  );
}

function StatCard({ value, label, accent }: { value: string | number; label: string; accent?: boolean }) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  return (
    <View style={[styles.statCard, { backgroundColor: accent ? Colors.primary : theme.surface, shadowColor: "#000" }]}>
      <Text style={[styles.statValue, { color: accent ? "#fff" : theme.text }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: accent ? "rgba(255,255,255,0.8)" : theme.textSecondary }]}>{label}</Text>
    </View>
  );
}

function ObsRow({ obs }: { obs: Observation & { sv_name?: string } }) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  const date = new Date(obs.observed_at);
  const dateStr = `${date.getDate()} ${MONTH_NAMES[date.getMonth()]}`;
  const timeStr = date.toLocaleTimeString("sv-SE", { hour: "2-digit", minute: "2-digit" });

  return (
    <View style={[styles.obsRow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <RarityDot rarity={obs.rarity_class} />
      <View style={styles.obsMain}>
        <Text style={[styles.obsName, { color: theme.text }]} numberOfLines={1}>
          {obs.sv_name || obs.species_id}
        </Text>
        <Text style={[styles.obsMeta, { color: theme.textSecondary }]}>
          {dateStr} {timeStr}{obs.place_name ? `  ·  ${obs.place_name}` : ""}
        </Text>
      </View>
      <View style={styles.obsCountBadge}>
        <Text style={styles.obsCountText}>{obs.count}</Text>
      </View>
    </View>
  );
}

export default function HomeScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();

  const { data: stats, isLoading, refetch, isRefetching } = useQuery<StatsSummary>({
    queryKey: ["/api/stats/summary"],
  });

  const onRefresh = useCallback(() => { refetch(); }, [refetch]);

  const topInset = Platform.OS === "web" ? 67 : insets.top;
  const bottomInset = Platform.OS === "web" ? 34 : 100;

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <ScrollView
        contentContainerStyle={{ paddingTop: topInset + 16, paddingBottom: bottomInset, paddingHorizontal: 16 }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={onRefresh} tintColor={Colors.primary} />}
      >
        {/* Header */}
        <View style={styles.header}>
          <View>
            <Text style={[styles.appTitle, { color: theme.text }]}>Sverigelistan</Text>
            <Text style={[styles.appSubtitle, { color: theme.textSecondary }]}>Din fältapp för fågelskådning</Text>
          </View>
          <View style={[styles.logoCircle, { backgroundColor: Colors.primary }]}>
            <Ionicons name="eye" size={22} color="#fff" />
          </View>
        </View>

        {/* Stats Row */}
        {isLoading ? (
          <View style={styles.statsRow}>
            {[1,2,3].map(i => <View key={i} style={[styles.statCardSkeleton, { backgroundColor: theme.surfaceSecondary }]} />)}
          </View>
        ) : (
          <View style={styles.statsRow}>
            <StatCard value={stats?.totalObs ?? 0} label="Observationer" />
            <StatCard value={stats?.totalSpecies ?? 0} label="Lifelistar" accent />
            <StatCard value={stats?.newThisYear ?? 0} label="Nya i år" />
          </View>
        )}

        {/* Year progress */}
        {!isLoading && stats && (
          <View style={[styles.progressCard, { backgroundColor: theme.surface }]}>
            <View style={styles.progressHeader}>
              <Text style={[styles.progressTitle, { color: theme.text }]}>Årets lista</Text>
              <Text style={[styles.progressCount, { color: Colors.primary }]}>
                {stats.yearSpecies} / {stats.totalSpecies > 0 ? stats.totalSpecies : "–"} arter
              </Text>
            </View>
            <View style={[styles.progressBarBg, { backgroundColor: theme.surfaceSecondary }]}>
              <View
                style={[
                  styles.progressBarFill,
                  {
                    backgroundColor: Colors.primary,
                    width: stats.totalSpecies > 0 ? `${Math.min(100, (stats.yearSpecies / 40) * 100)}%` : "0%",
                  },
                ]}
              />
            </View>
          </View>
        )}

        {/* Quick Actions */}
        <View style={styles.actionRow}>
          <TouchableOpacity
            style={[styles.actionBtn, { backgroundColor: Colors.primary }]}
            onPress={() => router.push("/(tabs)/field")}
            activeOpacity={0.85}
          >
            <Ionicons name="add" size={20} color="#fff" />
            <Text style={styles.actionBtnText}>Logga observation</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtnSecondary, { backgroundColor: theme.surface, borderColor: theme.border }]}
            onPress={() => router.push("/(tabs)/map")}
            activeOpacity={0.85}
          >
            <Ionicons name="map-outline" size={20} color={Colors.primary} />
            <Text style={[styles.actionBtnSecText, { color: Colors.primary }]}>Öppna karta</Text>
          </TouchableOpacity>
        </View>

        {/* Recent Sightings */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Senaste observationer</Text>
        </View>

        {isLoading ? (
          Array.from({ length: 5 }).map((_, i) => (
            <View key={i} style={[styles.obsRowSkeleton, { backgroundColor: theme.surfaceSecondary }]} />
          ))
        ) : !stats?.lastObs?.length ? (
          <View style={[styles.emptyBox, { backgroundColor: theme.surface }]}>
            <Ionicons name="eye-off-outline" size={32} color={theme.textMuted} />
            <Text style={[styles.emptyText, { color: theme.textMuted }]}>Inga observationer ännu</Text>
            <Text style={[styles.emptyHint, { color: theme.textMuted }]}>Logga din första fågel under Fält</Text>
          </View>
        ) : (
          stats.lastObs.map(obs => <ObsRow key={obs.observation_id} obs={obs} />)
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 20 },
  appTitle: { fontSize: 24, fontFamily: "Inter_700Bold", letterSpacing: -0.5 },
  appSubtitle: { fontSize: 13, fontFamily: "Inter_400Regular", marginTop: 2 },
  logoCircle: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  statsRow: { flexDirection: "row", gap: 10, marginBottom: 12 },
  statCard: {
    flex: 1, borderRadius: 16, padding: 14, alignItems: "center",
    shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.08, shadowRadius: 6, elevation: 3,
  },
  statCardSkeleton: { flex: 1, borderRadius: 16, height: 72 },
  statValue: { fontSize: 28, fontFamily: "Inter_700Bold", letterSpacing: -1 },
  statLabel: { fontSize: 11, fontFamily: "Inter_500Medium", marginTop: 2, textAlign: "center" },
  progressCard: {
    borderRadius: 16, padding: 16, marginBottom: 12,
    shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06, shadowRadius: 4, elevation: 2,
  },
  progressHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
  progressTitle: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  progressCount: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  progressBarBg: { height: 6, borderRadius: 3, overflow: "hidden" },
  progressBarFill: { height: 6, borderRadius: 3 },
  actionRow: { flexDirection: "row", gap: 10, marginBottom: 20, marginTop: 4 },
  actionBtn: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 6, padding: 14, borderRadius: 14,
  },
  actionBtnText: { fontSize: 14, fontFamily: "Inter_600SemiBold", color: "#fff" },
  actionBtnSecondary: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center",
    gap: 6, padding: 14, borderRadius: 14, borderWidth: 1.5,
  },
  actionBtnSecText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  sectionHeader: { marginBottom: 10 },
  sectionTitle: { fontSize: 17, fontFamily: "Inter_700Bold", letterSpacing: -0.3 },
  obsRow: {
    flexDirection: "row", alignItems: "center", gap: 10, padding: 14, borderRadius: 14,
    marginBottom: 8, borderWidth: 1,
    shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.05, shadowRadius: 3, elevation: 1,
  },
  obsRowSkeleton: { height: 60, borderRadius: 14, marginBottom: 8 },
  obsMain: { flex: 1 },
  obsName: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  obsMeta: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2 },
  obsCountBadge: { backgroundColor: Colors.primary + "20", paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  obsCountText: { fontSize: 13, fontFamily: "Inter_600SemiBold", color: Colors.primary },
  rarityDot: { width: 8, height: 8, borderRadius: 4 },
  emptyBox: { borderRadius: 16, padding: 32, alignItems: "center", gap: 8 },
  emptyText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  emptyHint: { fontSize: 13, fontFamily: "Inter_400Regular", textAlign: "center" },
});
