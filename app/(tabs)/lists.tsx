import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  FlatList,
  Alert,
  useColorScheme,
  Platform,
  ActivityIndicator,
} from "react-native";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import Colors from "@/constants/colors";
import { apiRequest } from "@/lib/query-client";
import type { Species, Target, ListResult } from "@/shared/types";

type ListTab = "life" | "year" | "month" | "region" | "targets";

const MONTH_NAMES = ["Jan","Feb","Mar","Apr","Maj","Jun","Jul","Aug","Sep","Okt","Nov","Dec"];
const REGIONS = ["Skåne","Blekinge","Halland","Västra Götaland","Bohuslän","Dalsland","Värmland","Östergötland","Småland","Öland","Gotland","Södermanland","Närke","Västmanland","Uppland","Stockholm","Dalarna","Gästrikland","Hälsingland","Härjedalen","Jämtland","Medelpad","Ångermanland","Västernorrland","Västerbotten","Lappland","Norrbotten"];

function RarityBadge({ rarity }: { rarity?: string | null }) {
  const map: Record<string, { label: string; color: string }> = {
    common: { label: "Vanlig", color: "#10B981" },
    uncommon: { label: "Ovanlig", color: "#F59E0B" },
    rare: { label: "Sällsynt", color: "#EF4444" },
  };
  const info = map[rarity ?? "common"] ?? { label: "–", color: "#9CA3AF" };
  return (
    <View style={[styles.rarityBadge, { backgroundColor: info.color + "20" }]}>
      <Text style={[styles.rarityText, { color: info.color }]}>{info.label}</Text>
    </View>
  );
}

function SpeciesItem({
  species, seen, onTarget, isTarget
}: {
  species: Species;
  seen: boolean;
  onTarget?: () => void;
  isTarget?: boolean;
}) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  return (
    <View style={[styles.speciesRow, { backgroundColor: theme.surface, borderColor: theme.border, opacity: seen ? 1 : 0.7 }]}>
      <View style={[styles.seenDot, { backgroundColor: seen ? Colors.primary : theme.border }]}>
        {seen && <Ionicons name="checkmark" size={10} color="#fff" />}
      </View>
      <View style={styles.speciesInfo}>
        <Text style={[styles.speciesSv, { color: theme.text }]}>{species.sv_name}</Text>
        <Text style={[styles.speciesSci, { color: theme.textSecondary }]} numberOfLines={1}>{species.sci_name}</Text>
      </View>
      <RarityBadge rarity={species.rarity_class} />
      {onTarget && (
        <TouchableOpacity onPress={onTarget} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name={isTarget ? "bookmark" : "bookmark-outline"} size={18} color={isTarget ? Colors.accent : theme.textMuted} />
        </TouchableOpacity>
      )}
    </View>
  );
}

function TargetItem({ target, onDelete }: { target: Target; onDelete: () => void }) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  const stars = Array.from({ length: 5 }, (_, i) => i < target.priority);
  return (
    <View style={[styles.speciesRow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <View style={styles.starRow}>
        {stars.map((filled, i) => (
          <Ionicons key={i} name={filled ? "star" : "star-outline"} size={10} color={Colors.accent} />
        ))}
      </View>
      <View style={styles.speciesInfo}>
        <Text style={[styles.speciesSv, { color: theme.text }]}>{target.sv_name}</Text>
        <Text style={[styles.speciesSci, { color: theme.textSecondary }]}>{target.sci_name}</Text>
      </View>
      <TouchableOpacity onPress={onDelete} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
        <Ionicons name="trash-outline" size={18} color={theme.danger} />
      </TouchableOpacity>
    </View>
  );
}

export default function ListsScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();

  const [activeTab, setActiveTab] = useState<ListTab>("life");
  const [year, setYear] = useState(new Date().getFullYear().toString());
  const [month, setMonth] = useState(String(new Date().getMonth() + 1).padStart(2, "0"));
  const [region, setRegion] = useState("Skåne");
  const [showSeen, setShowSeen] = useState(true);
  const [showUnseen, setShowUnseen] = useState(false);

  const { data: lifeList, isLoading: loadingLife } = useQuery<ListResult>({ queryKey: ["/api/lists/life"], enabled: activeTab === "life" });
  const { data: yearList, isLoading: loadingYear } = useQuery<ListResult>({ queryKey: [`/api/lists/year?year=${year}`], enabled: activeTab === "year" });
  const { data: monthList, isLoading: loadingMonth } = useQuery<ListResult>({ queryKey: [`/api/lists/month?year=${year}&month=${month}`], enabled: activeTab === "month" });
  const { data: regionList, isLoading: loadingRegion } = useQuery<ListResult>({ queryKey: [`/api/lists/region?admin_area=${encodeURIComponent(region)}&year=${year}`], enabled: activeTab === "region" });
  const { data: targets = [], isLoading: loadingTargets } = useQuery<Target[]>({ queryKey: ["/api/targets"], enabled: activeTab === "targets" });

  const { data: allSpecies = [] } = useQuery<Species[]>({ queryKey: ["/api/species"] });

  const addTarget = useMutation({
    mutationFn: async (species_id: string) => {
      const res = await apiRequest("POST", "/api/targets", { species_id, priority: 3 });
      return res.json();
    },
    onSuccess: () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      qc.invalidateQueries({ queryKey: ["/api/targets"] });
    },
    onError: () => { Alert.alert("Redan tillagd"); },
  });

  const deleteTarget = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/targets/${id}`);
    },
    onSuccess: () => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      qc.invalidateQueries({ queryKey: ["/api/targets"] });
    },
  });

  const currentList = activeTab === "life" ? lifeList : activeTab === "year" ? yearList : activeTab === "month" ? monthList : activeTab === "region" ? regionList : null;
  const targetIds = new Set(targets.map(t => t.species_id));
  const isLoading = activeTab === "life" ? loadingLife : activeTab === "year" ? loadingYear : activeTab === "month" ? loadingMonth : activeTab === "region" ? loadingRegion : loadingTargets;

  const topInset = Platform.OS === "web" ? 67 : insets.top;
  const bottomInset = Platform.OS === "web" ? 34 : 100;

  const tabs: { key: ListTab; label: string; icon: string }[] = [
    { key: "life", label: "Life", icon: "trophy-outline" },
    { key: "year", label: "År", icon: "calendar-outline" },
    { key: "month", label: "Månad", icon: "today-outline" },
    { key: "region", label: "Region", icon: "location-outline" },
    { key: "targets", label: "Mål", icon: "bookmark-outline" },
  ];

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={[styles.header, { paddingTop: topInset + 16 }]}>
        <Text style={[styles.screenTitle, { color: theme.text }]}>Listor</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabScroll}>
          {tabs.map(t => (
            <TouchableOpacity
              key={t.key}
              style={[styles.tabChip, activeTab === t.key && { backgroundColor: Colors.primary }]}
              onPress={() => { setActiveTab(t.key); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
              activeOpacity={0.75}
            >
              <Ionicons name={t.icon as any} size={14} color={activeTab === t.key ? "#fff" : theme.textSecondary} />
              <Text style={[styles.tabChipText, { color: activeTab === t.key ? "#fff" : theme.textSecondary }]}>{t.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Sub-filters */}
        {(activeTab === "year" || activeTab === "month" || activeTab === "region") && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
            {activeTab === "year" && [2023, 2024, 2025, 2026].map(y => (
              <TouchableOpacity
                key={y}
                style={[styles.filterChip, year === String(y) && { backgroundColor: Colors.primary + "20", borderColor: Colors.primary }]}
                onPress={() => setYear(String(y))}
              >
                <Text style={[styles.filterChipText, { color: year === String(y) ? Colors.primary : theme.textSecondary }]}>{y}</Text>
              </TouchableOpacity>
            ))}
            {activeTab === "month" && MONTH_NAMES.map((m, i) => (
              <TouchableOpacity
                key={m}
                style={[styles.filterChip, month === String(i + 1).padStart(2, "0") && { backgroundColor: Colors.primary + "20", borderColor: Colors.primary }]}
                onPress={() => setMonth(String(i + 1).padStart(2, "0"))}
              >
                <Text style={[styles.filterChipText, { color: month === String(i + 1).padStart(2, "0") ? Colors.primary : theme.textSecondary }]}>{m}</Text>
              </TouchableOpacity>
            ))}
            {activeTab === "region" && REGIONS.map(r => (
              <TouchableOpacity
                key={r}
                style={[styles.filterChip, region === r && { backgroundColor: Colors.primary + "20", borderColor: Colors.primary }]}
                onPress={() => setRegion(r)}
              >
                <Text style={[styles.filterChipText, { color: region === r ? Colors.primary : theme.textSecondary }]}>{r}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        {/* Stats bar */}
        {currentList && (
          <View style={[styles.statsBar, { backgroundColor: theme.surface }]}>
            <View style={styles.statsBarItem}>
              <Text style={[styles.statsBarValue, { color: Colors.primary }]}>{currentList.count}</Text>
              <Text style={[styles.statsBarLabel, { color: theme.textSecondary }]}>sett</Text>
            </View>
            <View style={[styles.statsBarDivider, { backgroundColor: theme.border }]} />
            <View style={styles.statsBarItem}>
              <Text style={[styles.statsBarValue, { color: theme.text }]}>{currentList.total - currentList.count}</Text>
              <Text style={[styles.statsBarLabel, { color: theme.textSecondary }]}>kvar</Text>
            </View>
            <View style={[styles.statsBarDivider, { backgroundColor: theme.border }]} />
            <View style={styles.statsBarItem}>
              <Text style={[styles.statsBarValue, { color: theme.text }]}>{currentList.total}</Text>
              <Text style={[styles.statsBarLabel, { color: theme.textSecondary }]}>totalt</Text>
            </View>
            <View style={[styles.progressBarMini, { backgroundColor: theme.surfaceSecondary }]}>
              <View style={[styles.progressFillMini, { width: `${(currentList.count / Math.max(1, currentList.total)) * 100}%`, backgroundColor: Colors.primary }]} />
            </View>
          </View>
        )}

        {/* Toggle seen/unseen */}
        {activeTab !== "targets" && currentList && (
          <View style={styles.toggleRow}>
            <TouchableOpacity
              style={[styles.toggleBtn, showSeen && { backgroundColor: Colors.primary }]}
              onPress={() => setShowSeen(s => !s)}
            >
              <Text style={[styles.toggleText, { color: showSeen ? "#fff" : theme.textSecondary }]}>Sett ({currentList.count})</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.toggleBtn, showUnseen && { backgroundColor: theme.surfaceSecondary }]}
              onPress={() => setShowUnseen(s => !s)}
            >
              <Text style={[styles.toggleText, { color: showUnseen ? theme.text : theme.textMuted }]}>Ej sett ({currentList.total - currentList.count})</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {isLoading ? (
        <View style={styles.loadingBox}><ActivityIndicator color={Colors.primary} /></View>
      ) : activeTab === "targets" ? (
        <FlatList
          data={targets}
          keyExtractor={t => t.target_id}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottomInset, paddingTop: 8 }}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="bookmark-outline" size={32} color={theme.textMuted} />
              <Text style={[styles.emptyText, { color: theme.textMuted }]}>Inga målarter ännu</Text>
              <Text style={[styles.emptyHint, { color: theme.textMuted }]}>Lägg till mål från Life-listan</Text>
            </View>
          }
          renderItem={({ item }) => (
            <TargetItem
              target={item}
              onDelete={() => deleteTarget.mutate(item.target_id)}
            />
          )}
        />
      ) : (
        <FlatList
          data={[
            ...(showSeen ? (currentList?.seen ?? []).map(s => ({ ...s, _seen: true })) : []),
            ...(showUnseen ? (currentList?.unseen ?? []).map(s => ({ ...s, _seen: false })) : []),
          ]}
          keyExtractor={s => s.species_id}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: bottomInset, paddingTop: 8 }}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <View style={styles.emptyBox}>
              <Ionicons name="list-outline" size={32} color={theme.textMuted} />
              <Text style={[styles.emptyText, { color: theme.textMuted }]}>Inga observationer</Text>
            </View>
          }
          renderItem={({ item }) => (
            <SpeciesItem
              species={item}
              seen={(item as any)._seen}
              isTarget={targetIds.has(item.species_id)}
              onTarget={() => {
                if (targetIds.has(item.species_id)) {
                  const t = targets.find(t => t.species_id === item.species_id);
                  if (t) deleteTarget.mutate(t.target_id);
                } else {
                  addTarget.mutate(item.species_id);
                }
              }}
            />
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 16, paddingBottom: 8 },
  screenTitle: { fontSize: 24, fontFamily: "Inter_700Bold", letterSpacing: -0.5, marginBottom: 14 },
  tabScroll: { gap: 8, paddingBottom: 12 },
  tabChip: {
    flexDirection: "row", alignItems: "center", gap: 5,
    paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20,
    backgroundColor: "transparent",
  },
  tabChipText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  filterScroll: { gap: 8, paddingBottom: 10 },
  filterChip: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 16, borderWidth: 1, borderColor: "transparent" },
  filterChipText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  statsBar: {
    flexDirection: "row", alignItems: "center", borderRadius: 14, padding: 12,
    marginBottom: 8, gap: 8, flexWrap: "wrap",
  },
  statsBarItem: { alignItems: "center", flex: 1 },
  statsBarValue: { fontSize: 20, fontFamily: "Inter_700Bold" },
  statsBarLabel: { fontSize: 11, fontFamily: "Inter_400Regular" },
  statsBarDivider: { width: 1, height: 30 },
  progressBarMini: { width: "100%", height: 4, borderRadius: 2, marginTop: 4 },
  progressFillMini: { height: 4, borderRadius: 2 },
  toggleRow: { flexDirection: "row", gap: 8, marginBottom: 4 },
  toggleBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12 },
  toggleText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  speciesRow: {
    flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 12, marginBottom: 6, borderWidth: 1,
  },
  seenDot: { width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  starRow: { flexDirection: "row", gap: 1, width: 54 },
  speciesInfo: { flex: 1 },
  speciesSv: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  speciesSci: { fontSize: 11, fontFamily: "Inter_400Regular", fontStyle: "italic", marginTop: 1 },
  rarityBadge: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 8 },
  rarityText: { fontSize: 10, fontFamily: "Inter_600SemiBold" },
  loadingBox: { flex: 1, alignItems: "center", justifyContent: "center" },
  emptyBox: { alignItems: "center", paddingTop: 60, gap: 8 },
  emptyText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  emptyHint: { fontSize: 13, fontFamily: "Inter_400Regular" },
});
