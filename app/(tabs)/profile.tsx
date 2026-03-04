import React, { useState, useEffect } from "react";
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
  Linking,
} from "react-native";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import * as Haptics from "expo-haptics";
import Colors from "@/constants/colors";
import { apiRequest, getApiUrl } from "@/lib/query-client";
import type { StatsSummary, MonthStat, TopSpecies, UserSettings, BirdAlert } from "@/shared/types";

const MONTH_NAMES_SHORT = ["Jan","Feb","Mar","Apr","Maj","Jun","Jul","Aug","Sep","Okt","Nov","Dec"];

// ─── Bar chart ────────────────────────────────────────────────────────────────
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
              style={[styles.barFill, { height: maxVal > 0 ? `${(d.value / maxVal) * 100}%` : "0%", backgroundColor: d.value > 0 ? Colors.primary : "transparent" }]}
            />
          </View>
          <Text style={[styles.barLabel, { color: theme.textMuted }]}>{d.label}</Text>
        </View>
      ))}
    </View>
  );
}

// ─── Setting row ──────────────────────────────────────────────────────────────
function SettingRow({ icon, label, subtitle, onPress, danger }: {
  icon: string; label: string; subtitle?: string; onPress: () => void; danger?: boolean;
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

// ─── Radius stepper ───────────────────────────────────────────────────────────
function RadiusStepper({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  const steps = [1, 2, 5, 10, 15, 20, 30, 50];
  const idx = steps.indexOf(value);
  const canDec = idx > 0;
  const canInc = idx < steps.length - 1;
  return (
    <View style={styles.radiusStepper}>
      <TouchableOpacity
        style={[styles.radBtn, { backgroundColor: theme.surfaceSecondary, opacity: canDec ? 1 : 0.3 }]}
        onPress={() => { if (canDec) { onChange(steps[idx - 1]); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); } }}
        activeOpacity={0.7}
      >
        <Ionicons name="remove" size={18} color={theme.text} />
      </TouchableOpacity>
      <Text style={[styles.radValue, { color: Colors.primary }]}>{value} km</Text>
      <TouchableOpacity
        style={[styles.radBtn, { backgroundColor: theme.surfaceSecondary, opacity: canInc ? 1 : 0.3 }]}
        onPress={() => { if (canInc) { onChange(steps[idx + 1]); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); } }}
        activeOpacity={0.7}
      >
        <Ionicons name="add" size={18} color={theme.text} />
      </TouchableOpacity>
    </View>
  );
}

// ─── Home location card ───────────────────────────────────────────────────────
function HomeLocationCard({ settings, onSaved }: { settings: UserSettings | undefined; onSaved: () => void }) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  const qc = useQueryClient();

  const [homeName, setHomeName] = useState("");
  const [homeLat, setHomeLat] = useState("");
  const [homeLon, setHomeLon] = useState("");
  const [radiusKm, setRadiusKm] = useState(10);
  const [quietStart, setQuietStart] = useState("22:00");
  const [quietEnd, setQuietEnd] = useState("07:00");
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setHomeName(settings.home_name ?? "");
    setHomeLat(settings.home_lat != null ? String(settings.home_lat) : "");
    setHomeLon(settings.home_lon != null ? String(settings.home_lon) : "");
    setRadiusKm(settings.home_radius_km ?? 10);
    try {
      const q = JSON.parse(settings.quiet_hours_json);
      setQuietStart(q.start ?? "22:00");
      setQuietEnd(q.end ?? "07:00");
    } catch {}
  }, [settings]);

  const { mutate: saveSettings, isPending } = useMutation({
    mutationFn: async () => {
      const lat = homeLat ? parseFloat(homeLat) : null;
      const lon = homeLon ? parseFloat(homeLon) : null;
      if (homeLat && (isNaN(lat!) || lat! < -90 || lat! > 90)) throw new Error("Ogiltig lat");
      if (homeLon && (isNaN(lon!) || lon! < -180 || lon! > 180)) throw new Error("Ogiltig lon");
      const res = await apiRequest("PUT", "/api/settings", {
        home_name: homeName || null,
        home_lat: lat,
        home_lon: lon,
        home_radius_km: radiusKm,
        quiet_hours_json: JSON.stringify({ start: quietStart, end: quietEnd }),
      });
      return res.json();
    },
    onSuccess: () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      qc.invalidateQueries({ queryKey: ["/api/settings"] });
      onSaved();
    },
    onError: (e: Error) => Alert.alert("Fel", e.message),
  });

  const handleGPS = async () => {
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") { Alert.alert("Plats nekad", "Tillåt platsåtkomst i inställningar."); return; }
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setHomeLat(loc.coords.latitude.toFixed(6));
      setHomeLon(loc.coords.longitude.toFixed(6));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch { Alert.alert("Fel", "Kunde inte hämta plats."); }
    finally { setLocating(false); }
  };

  const hasHome = settings?.home_lat != null && settings?.home_lon != null;

  return (
    <View style={[styles.homeCard, { backgroundColor: theme.surface, borderColor: hasHome ? Colors.primary + "50" : theme.border }]}>
      <View style={styles.homeCardHeader}>
        <View style={[styles.homeIcon, { backgroundColor: Colors.primary }]}>
          <Ionicons name="home" size={16} color="#fff" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.homeCardTitle, { color: theme.text }]}>Hemposition</Text>
          <Text style={[styles.homeCardSub, { color: theme.textSecondary }]}>
            {hasHome ? `${settings!.home_lat!.toFixed(4)}, ${settings!.home_lon!.toFixed(4)}` : "Inte inställd"}
          </Text>
        </View>
        {hasHome && (
          <View style={[styles.homePill, { backgroundColor: Colors.primary + "20" }]}>
            <Ionicons name="checkmark-circle" size={14} color={Colors.primary} />
            <Text style={[styles.homePillText, { color: Colors.primary }]}>Aktiv</Text>
          </View>
        )}
      </View>

      {/* GPS button */}
      <TouchableOpacity style={[styles.gpsBtn2, { backgroundColor: Colors.primary + "15", borderColor: Colors.primary + "40" }]} onPress={handleGPS} activeOpacity={0.8}>
        {locating ? <ActivityIndicator size="small" color={Colors.primary} /> : <Ionicons name="location" size={16} color={Colors.primary} />}
        <Text style={[styles.gpsBtn2Text, { color: Colors.primary }]}>Använd GPS som hemposition</Text>
      </TouchableOpacity>

      {/* Manual inputs */}
      <View style={styles.latLonRow}>
        <View style={[styles.coordInput, { backgroundColor: theme.surfaceSecondary, borderColor: theme.border }]}>
          <Text style={[styles.coordLabel, { color: theme.textMuted }]}>Lat</Text>
          <TextInput
            style={[styles.coordField, { color: theme.text }]}
            value={homeLat}
            onChangeText={setHomeLat}
            placeholder="59.3293"
            placeholderTextColor={theme.textMuted}
            keyboardType="decimal-pad"
          />
        </View>
        <View style={[styles.coordInput, { backgroundColor: theme.surfaceSecondary, borderColor: theme.border }]}>
          <Text style={[styles.coordLabel, { color: theme.textMuted }]}>Lon</Text>
          <TextInput
            style={[styles.coordField, { color: theme.text }]}
            value={homeLon}
            onChangeText={setHomeLon}
            placeholder="18.0686"
            placeholderTextColor={theme.textMuted}
            keyboardType="decimal-pad"
          />
        </View>
      </View>

      {/* Name */}
      <View style={[styles.nameInput, { backgroundColor: theme.surfaceSecondary, borderColor: theme.border }]}>
        <Ionicons name="location-outline" size={14} color={theme.textMuted} />
        <TextInput
          style={[styles.nameField, { color: theme.text }]}
          value={homeName}
          onChangeText={setHomeName}
          placeholder="Valfritt ortnamn (t.ex. Stockholm)"
          placeholderTextColor={theme.textMuted}
        />
      </View>

      {/* Radius */}
      <View style={styles.radiusRow}>
        <Text style={[styles.settingSubLabel, { color: theme.textSecondary }]}>Standardradie</Text>
        <RadiusStepper value={radiusKm} onChange={setRadiusKm} />
      </View>

      {/* Quiet hours */}
      <View style={styles.quietRow}>
        <Text style={[styles.settingSubLabel, { color: theme.textSecondary }]}>Stilla timmar</Text>
        <View style={styles.quietInputs}>
          <View style={[styles.quietInput, { backgroundColor: theme.surfaceSecondary, borderColor: theme.border }]}>
            <Text style={[styles.quietLabel, { color: theme.textMuted }]}>Från</Text>
            <TextInput
              style={[styles.quietField, { color: theme.text }]}
              value={quietStart}
              onChangeText={setQuietStart}
              placeholder="22:00"
              placeholderTextColor={theme.textMuted}
            />
          </View>
          <Text style={[{ color: theme.textMuted, fontSize: 16 }]}>→</Text>
          <View style={[styles.quietInput, { backgroundColor: theme.surfaceSecondary, borderColor: theme.border }]}>
            <Text style={[styles.quietLabel, { color: theme.textMuted }]}>Till</Text>
            <TextInput
              style={[styles.quietField, { color: theme.text }]}
              value={quietEnd}
              onChangeText={setQuietEnd}
              placeholder="07:00"
              placeholderTextColor={theme.textMuted}
            />
          </View>
        </View>
      </View>

      {/* Save */}
      <TouchableOpacity
        style={[styles.saveHomeBtn, { backgroundColor: Colors.primary }]}
        onPress={() => saveSettings()}
        disabled={isPending}
        activeOpacity={0.85}
      >
        {isPending ? <ActivityIndicator color="#fff" size="small" /> : (
          <>
            <Ionicons name="checkmark" size={16} color="#fff" />
            <Text style={styles.saveHomeBtnText}>Spara hemposition</Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );
}

// ─── Alert card ───────────────────────────────────────────────────────────────
function AlertCard({ alert, onRead }: { alert: BirdAlert; onRead: (id: string) => void }) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  const isUnread = alert.read === 0;

  const handleOpenMaps = () => {
    if (!alert.lat || !alert.lon) return;
    const url = Platform.OS === "ios"
      ? `maps://?q=${alert.lat},${alert.lon}`
      : `geo:${alert.lat},${alert.lon}?q=${alert.lat},${alert.lon}`;
    Linking.openURL(url).catch(() =>
      Linking.openURL(`https://maps.google.com/?q=${alert.lat},${alert.lon}`)
    );
  };

  return (
    <TouchableOpacity
      style={[
        styles.alertCard,
        { backgroundColor: isUnread ? (isDark ? "#1A2E22" : "#EAF5EE") : theme.surface, borderColor: isUnread ? Colors.primary + "60" : theme.border }
      ]}
      onPress={() => { if (isUnread) onRead(alert.alert_id); }}
      activeOpacity={0.85}
    >
      <View style={styles.alertLeft}>
        <View style={[styles.alertDot, { backgroundColor: isUnread ? Colors.primary : theme.border }]} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.alertTitle, { color: theme.text }]} numberOfLines={1}>{alert.title}</Text>
          <Text style={[styles.alertMsg, { color: theme.textSecondary }]} numberOfLines={2}>{alert.message}</Text>
          <Text style={[styles.alertTime, { color: theme.textMuted }]}>
            {new Date(alert.created_at).toLocaleString("sv-SE", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
          </Text>
        </View>
      </View>
      {alert.lat && alert.lon && (
        <TouchableOpacity style={[styles.mapBtn, { backgroundColor: Colors.accent + "25" }]} onPress={handleOpenMaps} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
          <Ionicons name="map" size={16} color={Colors.accentDark} />
        </TouchableOpacity>
      )}
    </TouchableOpacity>
  );
}

// ─── Main Profile Screen ──────────────────────────────────────────────────────
export default function ProfileScreen() {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();

  const [exporting, setExporting] = useState(false);
  const [statsYear] = useState(new Date().getFullYear().toString());
  const [alertsExpanded, setAlertsExpanded] = useState(true);
  const [homeExpanded, setHomeExpanded] = useState(false);

  const { data: stats } = useQuery<StatsSummary>({ queryKey: ["/api/stats/summary"] });
  const { data: monthStats = [] } = useQuery<MonthStat[]>({ queryKey: [`/api/stats/observations-per-month?year=${statsYear}`] });
  const { data: topSpecies = [] } = useQuery<TopSpecies[]>({ queryKey: ["/api/stats/top-species?limit=5"] });
  const { data: settings } = useQuery<UserSettings>({ queryKey: ["/api/settings"] });
  const { data: alerts = [] } = useQuery<BirdAlert[]>({ queryKey: ["/api/alerts"], refetchInterval: 60000 });
  const { data: unreadData } = useQuery<{ count: number }>({ queryKey: ["/api/alerts/unread-count"], refetchInterval: 30000 });

  const unreadCount = unreadData?.count ?? 0;
  const chartData = monthStats.map((m, i) => ({ label: MONTH_NAMES_SHORT[i], value: m.count }));
  const maxCount = Math.max(1, ...chartData.map(d => d.value));

  const { mutate: markRead } = useMutation({
    mutationFn: async (id: string) => { await apiRequest("POST", `/api/alerts/${id}/read`); },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/alerts"] });
      qc.invalidateQueries({ queryKey: ["/api/alerts/unread-count"] });
    },
  });

  const { mutate: markAllRead } = useMutation({
    mutationFn: async () => { await apiRequest("POST", "/api/alerts/read-all"); },
    onSuccess: () => {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      qc.invalidateQueries({ queryKey: ["/api/alerts"] });
      qc.invalidateQueries({ queryKey: ["/api/alerts/unread-count"] });
    },
  });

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
    } catch (e: any) { Alert.alert("Fel", e.message); }
    finally { setExporting(false); }
  };

  const handleExportCSV = async () => {
    setExporting(true);
    try {
      const base = getApiUrl();
      const url = new URL("/api/export/csv", base).toString();
      Linking.openURL(url);
    } catch (e: any) { Alert.alert("Fel", e.message); }
    finally { setExporting(false); }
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

      {/* ── ALERTS SECTION ──────────────────────────────────────────── */}
      <TouchableOpacity
        style={[styles.sectionHeader, { backgroundColor: theme.surface, borderColor: theme.border }]}
        onPress={() => setAlertsExpanded(e => !e)}
        activeOpacity={0.85}
      >
        <View style={[styles.sectionIcon, { backgroundColor: "#EF4444" + "20" }]}>
          <Ionicons name="notifications" size={16} color="#EF4444" />
        </View>
        <Text style={[styles.sectionHeaderTitle, { color: theme.text }]}>Bevakningsaviseringar</Text>
        {unreadCount > 0 && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{unreadCount}</Text>
          </View>
        )}
        <Ionicons name={alertsExpanded ? "chevron-up" : "chevron-down"} size={16} color={theme.textMuted} />
      </TouchableOpacity>

      {alertsExpanded && (
        <View style={{ marginBottom: 8 }}>
          {alerts.length === 0 ? (
            <View style={[styles.emptyAlerts, { borderColor: theme.border }]}>
              <Ionicons name="notifications-off-outline" size={28} color={theme.textMuted} />
              <Text style={[styles.emptyAlertsText, { color: theme.textMuted }]}>Inga aviseringar ännu</Text>
              <Text style={[styles.emptyAlertsHint, { color: theme.textMuted }]}>
                Ställ in hemposition och lägg till bevakningar i Mål-listan
              </Text>
            </View>
          ) : (
            <>
              {unreadCount > 0 && (
                <TouchableOpacity
                  style={[styles.markAllBtn, { borderColor: theme.border }]}
                  onPress={() => markAllRead()}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.markAllText, { color: Colors.primary }]}>Markera alla som lästa</Text>
                </TouchableOpacity>
              )}
              {alerts.map(a => (
                <AlertCard key={a.alert_id} alert={a} onRead={id => markRead(id)} />
              ))}
            </>
          )}
        </View>
      )}

      {/* ── HOME LOCATION ────────────────────────────────────────────── */}
      <TouchableOpacity
        style={[styles.sectionHeader, { backgroundColor: theme.surface, borderColor: theme.border, marginTop: 4 }]}
        onPress={() => setHomeExpanded(e => !e)}
        activeOpacity={0.85}
      >
        <View style={[styles.sectionIcon, { backgroundColor: Colors.primary + "20" }]}>
          <Ionicons name="home" size={16} color={Colors.primary} />
        </View>
        <Text style={[styles.sectionHeaderTitle, { color: theme.text }]}>Hemposition & bevakningszon</Text>
        {settings?.home_lat != null && (
          <View style={[styles.homePill, { backgroundColor: Colors.primary + "20" }]}>
            <Ionicons name="checkmark-circle" size={12} color={Colors.primary} />
            <Text style={[styles.homePillText, { color: Colors.primary }]}>Inställd</Text>
          </View>
        )}
        <Ionicons name={homeExpanded ? "chevron-up" : "chevron-down"} size={16} color={theme.textMuted} />
      </TouchableOpacity>

      {homeExpanded && (
        <HomeLocationCard
          settings={settings}
          onSaved={() => setHomeExpanded(false)}
        />
      )}

      {/* Export */}
      <Text style={[styles.sectionLabel, { color: theme.textSecondary, marginTop: 16 }]}>EXPORTERA DATA</Text>
      <SettingRow icon="download-outline" label="Exportera som JSON" subtitle="Alla dina observationer som JSON" onPress={handleExportJSON} />
      <SettingRow icon="document-text-outline" label="Exportera som CSV" subtitle="Öppna i Excel eller Google Sheets" onPress={handleExportCSV} />

      <Text style={[styles.sectionLabel, { color: theme.textSecondary, marginTop: 16 }]}>IMPORTERA DATA</Text>
      <SettingRow icon="cloud-upload-outline" label="Importera från JSON" subtitle="Hämta in observationer från backup" onPress={handleImport} />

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
        <Text style={[styles.aboutVersion, { color: theme.textMuted }]}>Version 2.0.0</Text>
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
  summaryChip: { flex: 1, borderRadius: 14, padding: 14, alignItems: "center", shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06, shadowRadius: 3, elevation: 2 },
  summaryValue: { fontSize: 24, fontFamily: "Inter_700Bold" },
  summaryLabel: { fontSize: 11, fontFamily: "Inter_500Medium", marginTop: 2, textAlign: "center" },
  card: { borderRadius: 16, padding: 16, marginBottom: 14, shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06, shadowRadius: 4, elevation: 2 },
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

  // Section headers
  sectionHeader: {
    flexDirection: "row", alignItems: "center", gap: 10, padding: 14, borderRadius: 14, marginBottom: 8, borderWidth: 1,
  },
  sectionIcon: { width: 32, height: 32, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  sectionHeaderTitle: { flex: 1, fontSize: 15, fontFamily: "Inter_600SemiBold" },
  badge: { backgroundColor: "#EF4444", borderRadius: 10, minWidth: 20, height: 20, alignItems: "center", justifyContent: "center", paddingHorizontal: 5 },
  badgeText: { color: "#fff", fontSize: 11, fontFamily: "Inter_700Bold" },

  // Alerts
  alertCard: {
    flexDirection: "row", alignItems: "flex-start", borderRadius: 14, borderWidth: 1,
    padding: 12, marginBottom: 8, gap: 10,
  },
  alertLeft: { flex: 1, flexDirection: "row", alignItems: "flex-start", gap: 10 },
  alertDot: { width: 8, height: 8, borderRadius: 4, marginTop: 5 },
  alertTitle: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  alertMsg: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 2, lineHeight: 17 },
  alertTime: { fontSize: 10, fontFamily: "Inter_400Regular", marginTop: 4 },
  mapBtn: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  markAllBtn: { paddingVertical: 10, borderRadius: 10, borderWidth: 1, alignItems: "center", marginBottom: 8 },
  markAllText: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  emptyAlerts: { borderRadius: 14, borderWidth: 1, padding: 24, alignItems: "center", gap: 6, marginBottom: 8 },
  emptyAlertsText: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  emptyAlertsHint: { fontSize: 12, fontFamily: "Inter_400Regular", textAlign: "center" },

  // Home location card
  homeCard: { borderRadius: 14, borderWidth: 1, padding: 16, marginBottom: 8, gap: 12 },
  homeCardHeader: { flexDirection: "row", alignItems: "center", gap: 10 },
  homeIcon: { width: 32, height: 32, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  homeCardTitle: { fontSize: 14, fontFamily: "Inter_600SemiBold" },
  homeCardSub: { fontSize: 11, fontFamily: "Inter_400Regular" },
  homePill: { flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10 },
  homePillText: { fontSize: 11, fontFamily: "Inter_600SemiBold" },
  gpsBtn2: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, borderWidth: 1 },
  gpsBtn2Text: { fontSize: 14, fontFamily: "Inter_500Medium", flex: 1 },
  latLonRow: { flexDirection: "row", gap: 10 },
  coordInput: { flex: 1, borderRadius: 10, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8 },
  coordLabel: { fontSize: 10, fontFamily: "Inter_600SemiBold", marginBottom: 2 },
  coordField: { fontSize: 14, fontFamily: "Inter_400Regular" },
  nameInput: { flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 10, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 10 },
  nameField: { flex: 1, fontSize: 14, fontFamily: "Inter_400Regular" },
  radiusRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  settingSubLabel: { fontSize: 13, fontFamily: "Inter_600SemiBold" },
  radiusStepper: { flexDirection: "row", alignItems: "center", gap: 6 },
  radBtn: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  radValue: { fontSize: 16, fontFamily: "Inter_700Bold", minWidth: 56, textAlign: "center" },
  quietRow: { gap: 8 },
  quietInputs: { flexDirection: "row", alignItems: "center", gap: 8 },
  quietInput: { flex: 1, borderRadius: 10, borderWidth: 1, paddingHorizontal: 10, paddingVertical: 8 },
  quietLabel: { fontSize: 10, fontFamily: "Inter_600SemiBold", marginBottom: 2 },
  quietField: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  saveHomeBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, padding: 12, borderRadius: 12 },
  saveHomeBtnText: { color: "#fff", fontSize: 15, fontFamily: "Inter_700Bold" },

  // Existing styles
  sectionLabel: { fontSize: 11, fontFamily: "Inter_600SemiBold", letterSpacing: 1, marginBottom: 8, marginTop: 4 },
  settingRow: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderRadius: 14, marginBottom: 8, borderWidth: 1, shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 3, elevation: 1 },
  settingIcon: { width: 36, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  settingLabel: { fontSize: 15, fontFamily: "Inter_600SemiBold" },
  settingSubtitle: { fontSize: 12, fontFamily: "Inter_400Regular", marginTop: 1 },
  aboutCard: { borderRadius: 16, padding: 20, borderWidth: 1, alignItems: "center", gap: 8, marginBottom: 8 },
  aboutLogo: { width: 56, height: 56, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  aboutTitle: { fontSize: 20, fontFamily: "Inter_700Bold" },
  aboutDesc: { fontSize: 14, fontFamily: "Inter_400Regular", textAlign: "center", lineHeight: 20 },
  aboutVersion: { fontSize: 12, fontFamily: "Inter_400Regular" },
  loadingOverlay: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" },
});
