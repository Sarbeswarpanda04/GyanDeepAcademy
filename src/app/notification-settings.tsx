import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../lib/supabase";

type Slot = "morning" | "afternoon";

type Template = {
  slot: Slot;
  greeting_template: string;
  title_template: string;
  message_template: string;
  is_enabled: boolean;
};

const C = {
  purple: "#611CD0",
  purpleDark: "#44109D",
  purpleBright: "#4C02F7",
  background: "#F3F3FF",
  white: "#FFFFFF",
  text: "#1F2937",
  muted: "#718096",
  border: "#E8E3F5",
  lavender: "#C4B5FD",
  green: "#168568",
  red: "#D14343",
};

const DEFAULTS: Record<Slot, Template> = {
  morning: {
    slot: "morning",
    greeting_template: "Good Morning, {firstName}! ☀️",
    title_template: "Your teaching schedule for today",
    message_template: "You have {classCount} classes today: {classes}.",
    is_enabled: true,
  },
  afternoon: {
    slot: "afternoon",
    greeting_template: "Good Afternoon, {firstName}! 🌤️",
    title_template: "Your afternoon teaching schedule",
    message_template: "You have {classCount} classes today: {classes}.",
    is_enabled: true,
  },
};

const PREVIEW_VALUES: Record<string, string> = {
  firstName: "Sarbeswar",
  academyName: "GyanDeep Academy",
  date: "7 Nov 2026",
  classCount: "3",
  classes: "Class VI, Class VIII, Class X",
  slot: "Morning",
};

function renderPreview(template: string) {
  return template.replace(
    /\{(firstName|academyName|date|classCount|classes|slot)\}/g,
    (_, key: string) => PREVIEW_VALUES[key] ?? `{${key}}`,
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  multiline = false,
  hint,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  multiline?: boolean;
  hint?: string;
}) {
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#A6A1B5"
        multiline={multiline}
        textAlignVertical={multiline ? "top" : "center"}
        style={[styles.input, multiline && styles.multilineInput]}
        maxLength={multiline ? 500 : 160}
      />
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
}

export default function NotificationSettingsScreen() {
  const insets = useSafeAreaInsets();
  const [slot, setSlot] = useState<Slot>("morning");
  const [templates, setTemplates] = useState<Record<Slot, Template>>(DEFAULTS);
  const [instituteId, setInstituteId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const current = templates[slot];

  const updateCurrent = useCallback(
    (patch: Partial<Template>) => {
      setTemplates((previous) => ({
        ...previous,
        [slot]: { ...previous[slot], ...patch },
      }));
    },
    [slot],
  );

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!user) {
        router.replace("/login" as never);
        return;
      }

      const { data: memberships, error: membershipError } = await supabase
        .from("institute_members")
        .select("institute_id,role")
        .eq("user_id", user.id)
        .limit(2);

      if (membershipError) throw membershipError;
      if (!memberships?.length)
        throw new Error("No institute is linked to this account.");
      if (memberships.length > 1)
        throw new Error(
          "This account is linked to multiple institutes. Select an institute first.",
        );

      const id = memberships[0].institute_id as string;
      setInstituteId(id);

      const { data, error: queryError } = await supabase
        .from("institute_notification_templates")
        .select(
          "slot,greeting_template,title_template,message_template,is_enabled",
        )
        .eq("institute_id", id);

      if (queryError) throw queryError;

      const next: Record<Slot, Template> = {
        morning: { ...DEFAULTS.morning },
        afternoon: { ...DEFAULTS.afternoon },
      };

      (data ?? []).forEach((row: any) => {
        if (row.slot === "morning" || row.slot === "afternoon") {
          const key = row.slot as Slot;
          next[key] = {
            slot: key,
            greeting_template:
              row.greeting_template ?? DEFAULTS[key].greeting_template,
            title_template: row.title_template ?? DEFAULTS[key].title_template,
            message_template:
              row.message_template ?? DEFAULTS[key].message_template,
            is_enabled: row.is_enabled ?? true,
          };
        }
      });

      setTemplates(next);
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Unable to load notification settings.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadSettings();
    }, [loadSettings]),
  );

  const preview = useMemo(
    () => ({
      greeting: renderPreview(current.greeting_template),
      title: renderPreview(current.title_template),
      message: renderPreview(current.message_template),
    }),
    [current],
  );

  const saveSettings = async () => {
    if (!instituteId) {
      Alert.alert(
        "Institute not found",
        "Please reload this screen and try again.",
      );
      return;
    }

    if (
      !current.greeting_template.trim() ||
      !current.title_template.trim() ||
      !current.message_template.trim()
    ) {
      Alert.alert(
        "Required fields",
        "Greeting, title, and message cannot be empty.",
      );
      return;
    }

    setSaving(true);
    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!user)
        throw new Error("Your session has expired. Please sign in again.");

      const { error: upsertError } = await supabase
        .from("institute_notification_templates")
        .upsert(
          {
            institute_id: instituteId,
            slot,
            greeting_template: current.greeting_template.trim(),
            title_template: current.title_template.trim(),
            message_template: current.message_template.trim(),
            is_enabled: current.is_enabled,
            updated_by: user.id,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "institute_id,slot" },
        );

      if (upsertError) throw upsertError;
      Alert.alert(
        "Saved",
        `${slot === "morning" ? "Morning" : "Afternoon"} notification settings have been saved.`,
      );
    } catch (e) {
      Alert.alert(
        "Unable to save",
        e instanceof Error ? e.message : "Please try again.",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor={C.purpleDark} />
      <LinearGradient
        colors={[C.purple, C.purpleDark, C.purpleBright]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: Math.max(insets.top, 14) + 10 }]}
      >
        <Pressable
          onPress={() => router.back()}
          style={styles.backButton}
          hitSlop={10}
        >
          <Feather name="arrow-left" size={21} color={C.white} />
        </Pressable>
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerEyebrow}>OWNER SETTINGS</Text>
          <Text style={styles.headerTitle}>Teacher Notifications</Text>
          <Text style={styles.headerSubtitle}>
            Customize daily timetable messages
          </Text>
        </View>
        <View style={styles.headerIcon}>
          <Feather name="bell" size={22} color={C.white} />
        </View>
      </LinearGradient>

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {loading ? (
          <View style={styles.centerState}>
            <ActivityIndicator color={C.purple} size="large" />
            <Text style={styles.stateText}>Loading notification settings…</Text>
          </View>
        ) : error ? (
          <View style={styles.centerState}>
            <View style={styles.errorIcon}>
              <Feather name="alert-circle" size={25} color={C.red} />
            </View>
            <Text style={styles.errorTitle}>Could not load settings</Text>
            <Text style={styles.stateText}>{error}</Text>
            <Pressable
              style={styles.retryButton}
              onPress={() => void loadSettings()}
            >
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : (
          <ScrollView
            contentContainerStyle={[
              styles.content,
              { paddingBottom: Math.max(insets.bottom, 18) + 28 },
            ]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.introCard}>
              <View style={styles.introIcon}>
                <Feather name="sliders" size={19} color={C.purple} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.introTitle}>
                  Personalize timetable alerts
                </Text>
                <Text style={styles.introText}>
                  These templates are saved for this institute and used for its
                  teachers.
                </Text>
              </View>
            </View>

            <View style={styles.tabs}>
              {(["morning", "afternoon"] as Slot[]).map((item) => {
                const active = slot === item;
                return (
                  <Pressable
                    key={item}
                    onPress={() => setSlot(item)}
                    style={[styles.tab, active && styles.activeTab]}
                  >
                    <Feather
                      name={item === "morning" ? "sunrise" : "sun"}
                      size={16}
                      color={active ? C.white : C.muted}
                    />
                    <Text
                      style={[styles.tabText, active && styles.activeTabText]}
                    >
                      {item === "morning" ? "Morning" : "Afternoon"}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={styles.sectionCard}>
              <View style={styles.sectionHeader}>
                <View style={styles.sectionTitleWrap}>
                  <Text style={styles.sectionTitle}>
                    {slot === "morning"
                      ? "Morning template"
                      : "Afternoon template"}
                  </Text>
                  <Text style={styles.sectionSubtitle}>
                    Edit the message sent to teachers
                  </Text>
                </View>
                <Switch
                  value={current.is_enabled}
                  onValueChange={(value) =>
                    updateCurrent({ is_enabled: value })
                  }
                  trackColor={{ false: "#D9D5E4", true: "#BCA6F2" }}
                  thumbColor={current.is_enabled ? C.purple : "#FFFFFF"}
                />
              </View>
              <View
                style={[
                  styles.statusPill,
                  current.is_enabled ? styles.enabledPill : styles.disabledPill,
                ]}
              >
                <View
                  style={[
                    styles.statusDot,
                    { backgroundColor: current.is_enabled ? C.green : C.muted },
                  ]}
                />
                <Text
                  style={[
                    styles.statusText,
                    { color: current.is_enabled ? C.green : C.muted },
                  ]}
                >
                  {current.is_enabled
                    ? "Notifications enabled"
                    : "Notifications paused"}
                </Text>
              </View>

              <Field
                label="Greeting"
                value={current.greeting_template}
                onChangeText={(value) =>
                  updateCurrent({ greeting_template: value })
                }
                placeholder="Good Morning, {firstName}!"
                hint="Example: Good Morning, {firstName}! ☀️"
              />
              <Field
                label="Notification title"
                value={current.title_template}
                onChangeText={(value) =>
                  updateCurrent({ title_template: value })
                }
                placeholder="Your teaching schedule for today"
              />
              <Field
                label="Notification message"
                value={current.message_template}
                onChangeText={(value) =>
                  updateCurrent({ message_template: value })
                }
                placeholder="You have {classCount} classes today: {classes}."
                multiline
                hint="Keep the message concise so it is easy to read on a phone."
              />
            </View>

            <View style={styles.sectionCard}>
              <View style={styles.previewHeading}>
                <View>
                  <Text style={styles.sectionTitle}>Live preview</Text>
                  <Text style={styles.sectionSubtitle}>
                    Sample teacher notification
                  </Text>
                </View>
                <View style={styles.previewBadge}>
                  <Feather name="eye" size={13} color={C.purple} />
                  <Text style={styles.previewBadgeText}>PREVIEW</Text>
                </View>
              </View>
              <View style={styles.notificationPreview}>
                <View style={styles.previewTopRow}>
                  <View style={styles.previewAppIcon}>
                    <Feather name="book-open" size={17} color={C.white} />
                  </View>
                  <View style={styles.flex}>
                    <Text style={styles.previewAppName}>GyanDeep Academy</Text>
                    <Text style={styles.previewTime}>
                      Daily timetable · Now
                    </Text>
                  </View>
                  <Feather name="more-horizontal" size={18} color={C.muted} />
                </View>
                <Text style={styles.previewGreeting}>{preview.greeting}</Text>
                <Text style={styles.previewTitle}>{preview.title}</Text>
                <Text style={styles.previewMessage}>{preview.message}</Text>
                <View style={styles.previewAction}>
                  <Text style={styles.previewActionText}>Check Timetable</Text>
                </View>
              </View>
              <Text style={styles.previewNote}>
                Preview values are examples. The notification will use each
                teacher’s name and actual timetable.
              </Text>
            </View>

            <View style={styles.sectionCard}>
              <Text style={styles.sectionTitle}>Available placeholders</Text>
              <Text style={styles.sectionSubtitle}>
                Insert these exact tokens in your templates.
              </Text>
              <View style={styles.tokenList}>
                {[
                  ["{firstName}", "Teacher’s first name"],
                  ["{academyName}", "Institute name"],
                  ["{date}", "Current date"],
                  ["{classCount}", "Number of scheduled classes"],
                  ["{classes}", "Class names in the timetable"],
                  ["{slot}", "Morning or Afternoon"],
                ].map(([token, description]) => (
                  <View key={token} style={styles.tokenRow}>
                    <Text style={styles.token}>{token}</Text>
                    <Text style={styles.tokenDescription}>{description}</Text>
                  </View>
                ))}
              </View>
            </View>

            <Pressable
              disabled={saving}
              onPress={saveSettings}
              style={({ pressed }) => [
                styles.saveButton,
                pressed && styles.pressed,
                saving && styles.savingButton,
              ]}
            >
              {saving ? (
                <ActivityIndicator color={C.white} />
              ) : (
                <Feather name="save" size={18} color={C.white} />
              )}
              <Text style={styles.saveButtonText}>
                {saving
                  ? "Saving…"
                  : `Save ${slot === "morning" ? "Morning" : "Afternoon"} Settings`}
              </Text>
            </Pressable>
            <Text style={styles.footerNote}>
              Changes apply to future scheduled notifications after the
              notification service is updated to read these templates.
            </Text>
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.background },
  flex: { flex: 1 },
  header: {
    paddingHorizontal: 18,
    paddingBottom: 22,
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    borderBottomLeftRadius: 25,
    borderBottomRightRadius: 25,
  },
  backButton: {
    width: 39,
    height: 39,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTextWrap: { flex: 1 },
  headerEyebrow: {
    color: "#E3D8FF",
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.5,
  },
  headerTitle: {
    color: C.white,
    fontSize: 20,
    fontWeight: "900",
    marginTop: 3,
  },
  headerSubtitle: { color: "#E8DEFF", fontSize: 11, marginTop: 4 },
  headerIcon: {
    width: 43,
    height: 43,
    borderRadius: 15,
    backgroundColor: "rgba(255,255,255,0.17)",
    alignItems: "center",
    justifyContent: "center",
  },
  content: { padding: 16, gap: 14 },
  centerState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 28,
  },
  stateText: {
    color: C.muted,
    fontSize: 13,
    textAlign: "center",
    lineHeight: 20,
    marginTop: 10,
  },
  errorIcon: {
    width: 52,
    height: 52,
    borderRadius: 18,
    backgroundColor: "#FFF0F0",
    alignItems: "center",
    justifyContent: "center",
  },
  errorTitle: { color: C.text, fontSize: 17, fontWeight: "800", marginTop: 14 },
  retryButton: {
    marginTop: 18,
    backgroundColor: C.purple,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 13,
  },
  retryText: { color: C.white, fontWeight: "800", fontSize: 13 },
  introCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 15,
    backgroundColor: C.white,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: C.border,
  },
  introIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: "#F0EAFE",
    alignItems: "center",
    justifyContent: "center",
  },
  introTitle: { color: C.text, fontSize: 14, fontWeight: "800" },
  introText: { color: C.muted, fontSize: 11, lineHeight: 17, marginTop: 3 },
  tabs: {
    flexDirection: "row",
    backgroundColor: "#EAE5F6",
    borderRadius: 15,
    padding: 4,
    gap: 4,
  },
  tab: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingVertical: 12,
    borderRadius: 12,
  },
  activeTab: {
    backgroundColor: C.purple,
    shadowColor: C.purpleDark,
    shadowOpacity: 0.18,
    shadowRadius: 5,
    elevation: 2,
  },
  tabText: { color: C.muted, fontSize: 12, fontWeight: "800" },
  activeTabText: { color: C.white },
  sectionCard: {
    backgroundColor: C.white,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: C.border,
    padding: 16,
    gap: 14,
    shadowColor: C.purpleDark,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.035,
    shadowRadius: 10,
    elevation: 1,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  sectionTitleWrap: { flex: 1 },
  sectionTitle: { color: C.text, fontSize: 16, fontWeight: "900" },
  sectionSubtitle: {
    color: C.muted,
    fontSize: 11,
    marginTop: 4,
    lineHeight: 16,
  },
  statusPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 20,
  },
  enabledPill: { backgroundColor: "#E5F7EF" },
  disabledPill: { backgroundColor: "#F1F1F5" },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: 10, fontWeight: "800" },
  fieldWrap: { gap: 7 },
  fieldLabel: { color: C.text, fontSize: 12, fontWeight: "800" },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: "#FCFBFF",
    borderRadius: 13,
    paddingHorizontal: 12,
    paddingVertical: 11,
    color: C.text,
    fontSize: 13,
  },
  multilineInput: { minHeight: 92, paddingTop: 12 },
  hint: { color: C.muted, fontSize: 10, lineHeight: 15 },
  previewHeading: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  previewBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#F0EAFE",
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  previewBadgeText: {
    color: C.purple,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  notificationPreview: {
    backgroundColor: "#F8F8FC",
    borderWidth: 1,
    borderColor: "#E8E8F0",
    borderRadius: 16,
    padding: 13,
  },
  previewTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    marginBottom: 13,
  },
  previewAppIcon: {
    width: 33,
    height: 33,
    borderRadius: 11,
    backgroundColor: C.purple,
    alignItems: "center",
    justifyContent: "center",
  },
  previewAppName: { color: C.text, fontSize: 11, fontWeight: "800" },
  previewTime: { color: C.muted, fontSize: 9, marginTop: 2 },
  previewGreeting: {
    color: C.text,
    fontSize: 14,
    fontWeight: "900",
    marginBottom: 6,
  },
  previewTitle: { color: C.text, fontSize: 12, fontWeight: "800" },
  previewMessage: {
    color: "#555D70",
    fontSize: 11,
    lineHeight: 17,
    marginTop: 4,
  },
  previewAction: {
    alignSelf: "flex-start",
    backgroundColor: "#EEE7FF",
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 9,
    marginTop: 11,
  },
  previewActionText: { color: C.purple, fontSize: 10, fontWeight: "900" },
  previewNote: { color: C.muted, fontSize: 10, lineHeight: 15 },
  tokenList: { gap: 10, marginTop: 2 },
  tokenRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  token: {
    color: C.purpleDark,
    backgroundColor: "#F0EAFE",
    overflow: "hidden",
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 7,
    fontSize: 10,
    fontWeight: "900",
  },
  tokenDescription: { color: C.muted, fontSize: 11, flex: 1 },
  saveButton: {
    minHeight: 51,
    backgroundColor: C.purple,
    borderRadius: 15,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    shadowColor: C.purpleDark,
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 3,
  },
  pressed: { opacity: 0.88, transform: [{ scale: 0.99 }] },
  savingButton: { opacity: 0.7 },
  saveButtonText: { color: C.white, fontSize: 13, fontWeight: "900" },
  footerNote: {
    color: C.muted,
    textAlign: "center",
    fontSize: 10,
    lineHeight: 16,
    paddingHorizontal: 8,
  },
});
