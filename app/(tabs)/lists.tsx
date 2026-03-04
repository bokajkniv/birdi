import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  FlatList,
  Alert,
  Modal,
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
import type { Species, Target, ListResult, WatchRule } from "@/shared/types";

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
}: { species: Species; seen: boolean; onTarget?: () => void; isTarget?: boolean }) {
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

// ─── Watch Config Modal ───────────────────────────────────────────────────────
function WatchModal({
  visible,
  target,
  existingRule,
  onClose,
  onSave,
}: {
  visible: boolean;
  target: Target | null;
  existingRule: WatchRule | undefined;
  onClose: () => void;
  onSave: (radius: number, hours: number) => void;
}) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;

  const [radius, setRadius] = useState(existingRule?.radius_km ?? 10);
  const [hours, setHours] = useState(existingRule?.hours_window ?? 48);

  const radiusSteps = [1, 2, 5, 10, 15, 20, 30, 50];
  const hoursSteps = [6, 12, 24, 48, 72, 168];

  const radIdx = radiusSteps.indexOf(radius);
  const hrsIdx = hoursSteps.indexOf(hours);

  const hoursLabel = (h: number) => h < 24 ? `${h}h` : `${h / 24}d`;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={[styles.modalSheet, { backgroundColor: theme.surface }]}>
          <View style={styles.modalHeader}>
            <View style={[styles.modalIcon, { backgroundColor: "#EF4444" + "20" }]}>
              <Ionicons name="notifications" size={18} color="#EF4444" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.modalTitle, { color: theme.text }]}>Bevakning</Text>
              <Text style={[styles.modalSub, { color: theme.textSecondary }]} numberOfLines={1}>{target?.sv_name}</Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close" size={22} color={theme.textMuted} />
            </TouchableOpacity>
          </View>

          <Text style={[styles.modalLabel, { color: theme.textSecondary }]}>Aviseringsradie</Text>
          <View style={styles.stepperRow}>
            <TouchableOpacity
              style={[styles.stepBtn2, { backgroundColor: theme.surfaceSecondary, opacity: radIdx > 0 ? 1 : 0.3 }]}
              onPress={() => { if (radIdx > 0) setRadius(radiusSteps[radIdx - 1]); }}
            >
              <Ionicons name="remove" size={18} color={theme.text} />
            </TouchableOpacity>
            <Text style={[styles.stepValue2, { color: Colors.primary }]}>{radius} km</Text>
            <TouchableOpacity
              style={[styles.stepBtn2, { backgroundColor: theme.surfaceSecondary, opacity: radIdx < radiusSteps.length - 1 ? 1 : 0.3 }]}
              onPress={() => { if (radIdx < radiusSteps.length - 1) setRadius(radiusSteps[radIdx + 1]); }}
            >
              <Ionicons name="add" size={18} color={theme.text} />
            </TouchableOpacity>
          </View>

          <Text style={[styles.modalLabel, { color: theme.textSecondary }]}>Tidsfönster för fynd</Text>
          <View style={styles.stepperRow}>
            <TouchableOpacity
              style={[styles.stepBtn2, { backgroundColor: theme.surfaceSecondary, opacity: hrsIdx > 0 ? 1 : 0.3 }]}
              onPress={() => { if (hrsIdx > 0) setHours(hoursSteps[hrsIdx - 1]); }}
            >
              <Ionicons name="remove" size={18} color={theme.text} />
            </TouchableOpacity>
            <Text style={[styles.stepValue2, { color: Colors.primary }]}>{hoursLabel(hours)}</Text>
            <TouchableOpacity
              style={[styles.stepBtn2, { backgroundColor: theme.surfaceSecondary, opacity: hrsIdx < hoursSteps.length - 1 ? 1 : 0.3 }]}
              onPress={() => { if (hrsIdx < hoursSteps.length - 1) setHours(hoursSteps[hrsIdx + 1]); }}
            >
              <Ionicons name="add" size={18} color={theme.text} />
            </TouchableOpacity>
          </View>

          <Text style={[styles.modalHint, { color: theme.textMuted }]}>
            Du aviseras när en extern rapportering av denna art sker inom {radius} km från din hemposition, inom {hoursLabel(hours)}.
          </Text>

          <TouchableOpacity
            style={[styles.modalSaveBtn, { backgroundColor: "#EF4444" }]}
            onPress={() => { onSave(radius, hours); onClose(); }}
            activeOpacity={0.85}
          >
            <Ionicons name="notifications" size={16} color="#fff" />
            <Text style={styles.modalSaveBtnText}>Aktivera bevakning</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

// ─── Target item with watch toggle ────────────────────────────────────────────
function TargetItem({
  target,
  onDelete,
  watchRule,
  onToggleWatch,
  onConfigWatch,
}: {
  target: Target;
  onDelete: () => void;
  watchRule: WatchRule | undefined;
  onToggleWatch: () => void;
  onConfigWatch: () => void;
}) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  const stars = Array.from({ length: 5 }, (_, i) => i < target.priority);
  const isWatching = !!watchRule && watchRule.enabled === 1;

  return (
    <View style={[styles.speciesRow, { backgroundColor: theme.surface, borderColor: isWatching ? "#EF444440" : theme.border }]}>
      <View style={styles.starRow}>
        {stars.map((filled, i) => (
          <Ionicons key={i} name={filled ? "star" : "star-outline"} size={10} color={Colors.accent} />
        ))}
      </View>
      <View style={styles.speciesInfo}>
        <Text style={[styles.speciesSv, { color: theme.text }]}>{target.sv_name}</Text>
        <Text style={[styles.speciesSci, { color: theme.textSecondary }]}>{target.sci_name}</Text>
        {isWatching && watchRule && (
          <View style={styles.watchChip}>
            <Ionicons name="notifications" size={10} color="#EF4444" />
            <Text style={styles.watchChipText}>{watchRule.radius_km} km · {watchRule.hours_window < 24 ? `${watchRule.hours_window}h` : `${watchRule.hours_window / 24}d`}</Text>
          </View>
        )}
      </View>
      {/* Bell / config button */}
      <TouchableOpacity
        onPress={isWatching ? onConfigWatch : onToggleWatch}
        onLongPress={isWatching ? onToggleWatch : undefined}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        style={[styles.bellBtn, { backgroundColor: isWatching ? "#EF444418" : "transparent" }]}
      >
        <Ionicons name={isWatching ? "notifications" : "notifications-outline"} size={18} color={isWatching ? "#EF4444" : theme.textMuted} />
      </TouchableOpacity>
      <TouchableOpacity onPress={onDelete} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
        <Ionicons name="trash-outline" size={18} color={theme.danger} />
      </TouchableOpacity>
    </View>
  );
}

// ─── Main Lists Screen ────────────────────────────────────────────────────────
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
  const [watchModalTarget, setWatchModalTarget] = useState<Target | null>(null);

  const { data: lifeList, isLoading: loadingLife } = useQuery<ListResult>({ queryKey: ["/api/lists/life"], enabled: activeTab === "life" });
  const { data: yearList, isLoading: loadingYear } = useQuery<ListResult>({ queryKey: [`/api/lists/year?year=${year}`], enabled: activeTab === "year" });
  const { data: monthList, isLoading: loadingMonth } = useQuery<ListResult>({ queryKey: [`/api/lists/month?year=${year}&month=${month}`], enabled: activeTab === "month" });
  const { data: regionList, isLoading: loadingRegion } = useQuery<ListResult>({ queryKey: [`/api/lists/region?admin_area=${encodeURIComponent(region)}&year=${year}`], enabled: activeTab === "region" });
  const { data: targets = [], isLoading: loadingTargets } = useQuery<Target[]>({ queryKey: ["/api/targets"], enabled: activeTab === "targets" });
  const { data: watchRules = [] } = useQuery<WatchRule[]>({ queryKey: ["/api/watch-rules"], enabled: activeTab === "targets" });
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
    mutationFn: async (id: string) => { await apiRequest("DELETE", `/api/targets/${id}`); },
    onSuccess: () => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      qc.invalidateQueries({ queryKey: ["/api/targets"] });
    },
  });

  const createWatch = useMutation({
    mutationFn: async ({ species_id, radius_km, hours_window }: { species_id: string; radius_km: number; hours_window: number }) => {
      const res = await apiRequest("POST", "/api/watch-rules", { species_id, radius_km, hours_window });
      return res.json();
    },
    onSuccess: () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      qc.invalidateQueries({ queryKey: ["/api/watch-rules"] });
    },
  });

  const updateWatch = useMutation({
    mutationFn: async ({ rule_id, radius_km, hours_window, enabled }: { rule_id: string; radius_km?: number; hours_window?: number; enabled?: number }) => {
      const res = await apiRequest("PUT", `/api/watch-rules/${rule_id}`, { radius_km, hours_window, enabled });
      return res.json();
    },
    onSuccess: () => {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      qc.invalidateQueries({ queryKey: ["/api/watch-rules"] });
    },
  });

  const handleToggleWatch = (target: Target) => {
    const existing = watchRules.find(w => w.species_id === target.species_id);
    if (existing && existing.enabled === 1) {
      // Disable
      updateWatch.mutate({ rule_id: existing.rule_id, enabled: 0 });
    } else if (existing) {
      // Re-enable
      updateWatch.mutate({ rule_id: existing.rule_id, enabled: 1 });
    } else {
      // Show modal to configure new rule
      setWatchModalTarget(target);
    }
  };

  const handleSaveWatch = (radius: number, hours: number) => {
    if (!watchModalTarget) return;
    const existing = watchRules.find(w => w.species_id === watchModalTarget.species_id);
    if (existing) {
      updateWatch.mutate({ rule_id: existing.rule_id, radius_km: radius, hours_window: hours, enabled: 1 });
    } else {
      createWatch.mutate({ species_id: watchModalTarget.species_id, radius_km: radius, hours_window: hours });
    }
  };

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

  const watchModalExisting = watchModalTarget ? watchRules.find(w => w.species_id === watchModalTarget.species_id) : undefined;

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
              {t.key === "targets" && watchRules.filter(w => w.enabled === 1).length > 0 && (
                <View style={styles.miniDot}/>
              )}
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

        {/* Target hint */}
        {activeTab === "targets" && targets.length > 0 && (
          <View style={[styles.watchHint, { backgroundColor: "#EF444410", borderColor: "#EF444430" }]}>
            <Ionicons name="notifications-outline" size={13} color="#EF4444" />
            <Text style={[styles.watchHintText, { color: "#EF4444" }]}>
              Tryck på klockan för att bevaka · Håll inne för att stänga av
            </Text>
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
              watchRule={watchRules.find(w => w.species_id === item.species_id)}
              onToggleWatch={() => handleToggleWatch(item)}
              onConfigWatch={() => setWatchModalTarget(item)}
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

      {/* Watch config modal */}
      <WatchModal
        visible={watchModalTarget !== null}
        target={watchModalTarget}
        existingRule={watchModalExisting}
        onClose={() => setWatchModalTarget(null)}
        onSave={handleSaveWatch}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 16, paddingBottom: 8 },
  screenTitle: { fontSize: 24, fontFamily: "Inter_700Bold", letterSpacing: -0.5, marginBottom: 14 },
  tabScroll: { gap: 8, paddingBottom: 12 },
  tabChip: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20, backgroundColor: "transparent" },
  tabChipText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  miniDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#EF4444" },
  filterScroll: { gap: 8, paddingBottom: 10 },
  filterChip: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 16, borderWidth: 1, borderColor: "transparent" },
  filterChipText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  statsBar: { flexDirection: "row", alignItems: "center", borderRadius: 14, padding: 12, marginBottom: 8, gap: 8, flexWrap: "wrap" },
  statsBarItem: { alignItems: "center", flex: 1 },
  statsBarValue: { fontSize: 20, fontFamily: "Inter_700Bold" },
  statsBarLabel: { fontSize: 11, fontFamily: "Inter_400Regular" },
  statsBarDivider: { width: 1, height: 30 },
  progressBarMini: { width: "100%", height: 4, borderRadius: 2, marginTop: 4 },
  progressFillMini: { height: 4, borderRadius: 2 },
  watchHint: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, marginBottom: 6 },
  watchHintText: { fontSize: 12, fontFamily: "Inter_500Medium", flex: 1 },
  toggleRow: { flexDirection: "row", gap: 8, marginBottom: 4 },
  toggleBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12 },
  toggleText: { fontSize: 13, fontFamily: "Inter_500Medium" },
  speciesRow: { flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 12, marginBottom: 6, borderWidth: 1 },
  seenDot: { width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  starRow: { flexDirection: "row", gap: 1, width: 54 },
  speciesInfo: { flex: 1 },
  speciesSv: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  speciesSci: { fontSize: 11, fontFamily: "Inter_400Regular", fontStyle: "italic", marginTop: 1 },
  rarityBadge: { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 8 },
  rarityText: { fontSize: 10, fontFamily: "Inter_600SemiBold" },
  bellBtn: { width: 32, height: 32, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  watchChip: { flexDirection: "row", alignItems: "center", gap: 3, marginTop: 4 },
  watchChipText: { fontSize: 10, fontFamily: "Inter_500Medium", color: "#EF4444" },
  loadingBox: { flex: 1, alignItems: "center", justifyContent: "center" },
  emptyBox: { alignItems: "center", paddingTop: 60, gap: 8 },
  emptyText: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  emptyHint: { fontSize: 13, fontFamily: "Inter_400Regular" },

  // Modal
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)", justifyContent: "flex-end" },
  modalSheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, gap: 16 },
  modalHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  modalIcon: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  modalTitle: { fontSize: 18, fontFamily: "Inter_700Bold" },
  modalSub: { fontSize: 13, fontFamily: "Inter_400Regular" },
  modalLabel: { fontSize: 12, fontFamily: "Inter_600SemiBold", letterSpacing: 0.5 },
  stepperRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  stepBtn2: { width: 44, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  stepValue2: { flex: 1, textAlign: "center", fontSize: 20, fontFamily: "Inter_700Bold" },
  modalHint: { fontSize: 12, fontFamily: "Inter_400Regular", lineHeight: 18 },
  modalSaveBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, padding: 14, borderRadius: 14 },
  modalSaveBtnText: { color: "#fff", fontSize: 16, fontFamily: "Inter_700Bold" },
});
