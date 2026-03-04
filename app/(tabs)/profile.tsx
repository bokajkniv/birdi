import React, { useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  useColorScheme,
  Platform,
  ActivityIndicator,
  Linking,
} from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import Colors from "@/constants/colors";
import { apiRequest, getApiUrl } from "@/lib/query-client";
import type { StatsSummary, MonthStat, TopSpecies } from "@/shared/types";

const MONTH_NAMES_SHORT = ["Jan","Feb","Mar","Apr","Maj","Jun","Jul","Aug","Sep","Okt","Nov","Dec"];

function BarChart({ data, maxVal }: { data: { label: string; value: number }[]; maxVal: number }) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  return (
    <View style={styles.chartContainer}>
      {data.map((d, i) => (
        <View key={i} style={styles.barGroup}>
          <View style={[styles.barBg, { backgroundColor: theme.surfaceSecondary }]}>
            <View
              style={[
                styles.barFill,
                {
                  height: maxVal > 0 ? `${(d.value / maxVal) * 100}%` : "0%",
                  backgroundColor: d.value > 0 ? Colors.primary : "transparent",
                },
              ]}
            />
          </View>
          <Text style={[styles.barLabel, { color: theme.textMuted }]}>{d.label}</Text>
        </View>
      ))}
    </View>
  );
}

function SettingRow({ icon, label, subtitle, onPress, danger }: {
  icon: string;
  label: string;
  subtitle?: string;
  onPress: () => void;
  danger?: boolean;
}) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  return (
    <TouchableOpacity
      style={[styles.settingRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
      onPress={onPress}
      activeOpacity={0.75}
    >
      <View style={[styles.settingIcon, { backgroundColor: danger ? theme.dangerLight : Colors.primary + "15" }]}>
        <Ionicons name={icon as any} size={18} color={danger ? theme.danger : Colors.primary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.settingLabel, { color: danger ? theme.danger : theme.text }]}>{label}</Text>
        {subtitle && <Text style={[styles.settingSubtitle, { color: theme.textMuted }]}>{subtitle}</Text>}
      </View>
      <Ionicons name="chevron-forward" size={16} color={theme.textMuted} />
    </TouchableOpacity>
  );
}

export default function ProfileScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();

  const [exporting, setExporting] = useState(false);
  const [statsYear] = useState(new Date().getFullYear().toString());

  const { data: stats } = useQuery<StatsSummary>({ queryKey: ["/api/stats/summary"] });
  const { data: monthStats = [] } = useQuery<MonthStat[]>({ queryKey: [`/api/stats/observations-per-month?year=${statsYear}`] });
  const { data: topSpecies = [] } = useQuery<TopSpecies[]>({ queryKey: ["/api/stats/top-species?limit=5"] });

  const chartData = monthStats.map((m, i) => ({ label: MONTH_NAMES_SHORT[i], value: m.count }));
  const maxCount = Math.max(1, ...chartData.map(d => d.value));

  const handleExportJSON = async () => {
    setExporting(true);
    try {
      const base = getApiUrl();
      const url = new URL("/api/export/json", base).toString();
      if (Platform.OS === "web") {
        Linking.openURL(url);
      } else {
        const res = await apiRequest("GET", "/api/export/json");
        const data = await res.json();
        Alert.alert("Export", `${data.observations.length} observationer exporterade.\n\nÖppna URL i browser:\n${url}`);
      }
    } catch (e: any) {
      Alert.alert("Fel", e.message);
    } finally {
      setExporting(false);
    }
  };

  const handleExportCSV = async () => {
    setExporting(true);
    try {
      const base = getApiUrl();
      const url = new URL("/api/export/csv", base).toString();
      Linking.openURL(url);
    } catch (e: any) {
      Alert.alert("Fel", e.message);
    } finally {
      setExporting(false);
    }
  };

  const handleImport = () => {
    Alert.alert(
      "Importera observationer",
      "Klistra in din JSON-export URL eller skicka data via API:\n\nPOST /api/import/json\n{ \"observations\": [...] }",
      [{ text: "OK" }]
    );
  };

  const topInset = Platform.OS === "web" ? 67 : insets.top;
  const bottomInset = Platform.OS === "web" ? 34 : 100;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.background }}
      contentContainerStyle={{ paddingTop: topInset + 16, paddingBottom: bottomInset, paddingHorizontal: 16 }}
      showsVerticalScrollIndicator={false}
    >
      <Text style={[styles.screenTitle, { color: theme.text }]}>Statistik & Profil</Text>

      {/* Summary chips */}
      {stats && (
        <View style={styles.summaryRow}>
          {[
            { label: "Totalt obs", value: stats.totalObs },
            { label: "Lifearter", value: stats.totalSpecies },
            { label: "Nya i år", value: stats.newThisYear },
          ].map((s, i) => (
            <View key={i} style={[styles.summaryChip, { backgroundColor: theme.surface }]}>
              <Text style={[styles.summaryValue, { color: Colors.primary }]}>{s.value}</Text>
              <Text style={[styles.summaryLabel, { color: theme.textSecondary }]}>{s.label}</Text>
            </View>
          ))}
        </View>
      )}

      {/* Monthly bar chart */}
      <View style={[styles.card, { backgroundColor: theme.surface }]}>
        <Text style={[styles.cardTitle, { color: theme.text }]}>Observationer per månad {statsYear}</Text>
        <BarChart data={chartData} maxVal={maxCount} />
      </View>

      {/* Top species */}
      {topSpecies.length > 0 && (
        <View style={[styles.card, { backgroundColor: theme.surface }]}>
          <Text style={[styles.cardTitle, { color: theme.text }]}>Vanligaste arterna</Text>
          {topSpecies.map((s, i) => (
            <View key={s.species_id} style={[styles.topRow, i > 0 && { borderTopWidth: 1, borderTopColor: theme.border }]}>
              <Text style={[styles.topRank, { color: theme.textMuted }]}>#{i + 1}</Text>
              <Text style={[styles.topName, { color: theme.text }]} numberOfLines={1}>{s.sv_name}</Text>
              <View style={styles.topStats}>
                <Text style={[styles.topCount, { color: Colors.primary }]}>{s.sightings}</Text>
                <Text style={[styles.topCountLabel, { color: theme.textMuted }]}>obs</Text>
              </View>
            </View>
          ))}
        </View>
      )}

      {/* Export section */}
      <Text style={[styles.sectionLabel, { color: theme.textSecondary }]}>EXPORTERA DATA</Text>
      <SettingRow
        icon="download-outline"
        label="Exportera som JSON"
        subtitle="Alla dina observationer som JSON"
        onPress={handleExportJSON}
      />
      <SettingRow
        icon="document-text-outline"
        label="Exportera som CSV"
        subtitle="Öppna i Excel eller Google Sheets"
        onPress={handleExportCSV}
      />

      <Text style={[styles.sectionLabel, { color: theme.textSecondary, marginTop: 16 }]}>IMPORTERA DATA</Text>
      <SettingRow
        icon="cloud-upload-outline"
        label="Importera från JSON"
        subtitle="Hämta in observationer från backup"
        onPress={handleImport}
      />

      <Text style={[styles.sectionLabel, { color: theme.textSecondary, marginTop: 16 }]}>OM APPEN</Text>
      <View style={[styles.aboutCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <View style={[styles.aboutLogo, { backgroundColor: Colors.primary }]}>
          <Ionicons name="eye" size={28} color="#fff" />
        </View>
        <Text style={[styles.aboutTitle, { color: theme.text }]}>Sverigelistan</Text>
        <Text style={[styles.aboutDesc, { color: theme.textSecondary }]}>
          Din personliga fältapp för fågelskådning i Sverige.{"\n"}
          Logga, lista och kartlägg dina observationer.
        </Text>
        <Text style={[styles.aboutVersion, { color: theme.textMuted }]}>Version 1.0.0</Text>
      </View>

      {exporting && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator color={Colors.primary} />
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screenTitle: { fontSize: 24, fontFamily: "Inter_700Bold", letterSpacing: -0.5, marginBottom: 16 },
  summaryRow: { flexDirection: "row", gap: 10, marginBottom: 16 },
  summaryChip: {
    flex: 1, borderRadius: 14, padding: 14, alignItems: "center",
    shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06, shadowRadius: 3, elevation: 2,
  },
  summaryValue: { fontSize: 24, fontFamily: "Inter_700Bold" },
  summaryLabel: { fontSize: 11, fontFamily: "Inter_500Medium", marginTop: 2, textAlign: "center" },
  card: {
    borderRadius: 16, padding: 16, marginBottom: 14,
    shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06, shadowRadius: 4, elevation: 2,
  },
  cardTitle: { fontSize: 15, fontFamily: "Inter_600SemiBold", marginBottom: 12 },
  chartContainer: { flexDirection: "row", alignItems: "flex-end", gap: 4, height: 80 },
  barGroup: { flex: 1, alignItems: "center", gap: 4 },
  barBg: { flex: 1, width: "100%", borderRadius: 4, justifyContent: "flex-end", overflow: "hidden" },
  barFill: { width: "100%", borderRadius: 4 },
  barLabel: { fontSize: 9, fontFamily: "Inter_500Medium" },
  topRow: { flexDirection: "row", alignItems: "center", paddingVertical: 10, gap: 10 },
  topRank: { fontSize: 13, fontFamily: "Inter_700Bold", width: 24 },
  topName: { flex: 1, fontSize: 14, fontFamily: "Inter_600SemiBold" },
  topStats: { alignItems: "flex-end" },
  topCount: { fontSize: 16, fontFamily: "Inter_700Bold" },
  topCountLabel: { fontSize: 10, fontFamily: "Inter_400Regular" },
  sectionLabel: { fontSize: 11, fontFamily: "Inter_600SemiBold", letterSpacing: 1, marginBottom: 8, marginTop: 4 },
  settingRow: {
    flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 14, marginBottom: 8, borderWidth: 1,
    shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 3, elevation: 1,
  },
  settingIcon: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  settingLabel: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  settingSubtitle: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 1 },
  aboutCard: {
    borderRadius: 16, padding: 20, borderWidth: 1, alignItems: "center", gap: 8, marginBottom: 8,
  },
  aboutLogo: { width: 56, height: 56, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  aboutTitle: { fontSize: 20, fontFamily: "Inter_700Bold" },
  aboutDesc: { fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 20 },
  aboutVersion: { fontSize: 12, fontFamily: "Inter_400Regular" },
  loadingOverlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
});
