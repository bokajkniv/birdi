import React, { useState, useCallback, useEffect } from "react";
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
} from "react-native";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import * as Haptics from "expo-haptics";
import AsyncStorage from "@react-native-async-storage/async-storage";
import Colors from "@/constants/colors";
import { apiRequest } from "@/lib/query-client";
import type { Species } from "@/shared/types";

const RECENT_KEY = "sverigelistan_recent_species";

function CountStepper({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = isDark ? Colors.dark : Colors.light;
  return (
    <View style={styles.stepper}>
      <TouchableOpacity
        style={[styles.stepBtn, { backgroundColor: theme.surfaceSecondary }]}
        onPress={() => { if (value > 1) { onChange(value - 1); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); } }}
        activeOpacity={0.7}
      >
        <Ionicons name="remove" size={20} color={theme.text} />
      </TouchableOpacity>
      <Text style={[styles.stepValue, { color: theme.text }]}>{value}</Text>
      <TouchableOpacity
        style={[styles.stepBtn, { backgroundColor: theme.surfaceSecondary }]}
        onPress={() => { onChange(value + 1); Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); }}
        activeOpacity={0.7}
      >
        <Ionicons name="add" size={20} color={theme.text} />
      </TouchableOpacity>
    </View>
  );
}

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
  const [showDropdown, setShowDropdown] = useState(false);

  const { data: allSpecies = [] } = useQuery<Species[]>({ queryKey: ["/api/species"] });

  useEffect(() => {
    AsyncStorage.getItem(RECENT_KEY).then(v => {
      if (v) {
        try {
          const ids: string[] = JSON.parse(v);
          const found = ids.map(id => allSpecies.find(s => s.species_id === id)).filter(Boolean) as Species[];
          setRecentSpecies(found.slice(0, 8));
        } catch {}
      }
    });
  }, [allSpecies]);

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
    } catch {}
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
      setLocation(null);
      setObservedAt(new Date().toISOString().slice(0, 16));
      Alert.alert("Sparad!", "Observationen har loggats.");
    },
    onError: (e: Error) => {
      Alert.alert("Fel", e.message);
    },
  });

  const topInset = Platform.OS === "web" ? 67 : insets.top;
  const bottomInset = Platform.OS === "web" ? 34 : 100;

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <ScrollView
        contentContainerStyle={{ paddingTop: topInset + 16, paddingBottom: bottomInset, paddingHorizontal: 16 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={[styles.screenTitle, { color: theme.text }]}>Logga observation</Text>

        {/* Recent quick-log */}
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

        {/* Species Search */}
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
          {selectedSpecies && (
            <Ionicons name="checkmark-circle" size={18} color={Colors.primary} />
          )}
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
          {location && <Ionicons name="close-circle" size={16} color={Colors.primary} onPress={() => setLocation(null)} />}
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

        {/* Save */}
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
  screenTitle: { fontSize: 24, fontFamily: "Inter_700Bold", marginBottom: 20, letterSpacing: -0.5 },
  sectionLabel: { fontSize: 11, fontFamily: "Inter_600SemiBold", letterSpacing: 1, marginBottom: 8 },
  recentSection: { marginBottom: 20 },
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
  stepper: { flexDirection: "row", alignItems: "center", gap: 0, alignSelf: "flex-start" },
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
