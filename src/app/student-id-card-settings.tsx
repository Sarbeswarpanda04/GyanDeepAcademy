import { Feather } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../lib/supabase";
import {
  DEFAULT_STUDENT_ID_CARD_SETTINGS,
  loadStudentIdCardSettings,
  saveStudentIdCardSettings,
  type StudentIdCardSettings,
} from "../lib/student-id-card-settings";

const NAVY = "#241344";
const PURPLE = "#611CD0";
const PURPLE_DARK = "#44109D";
const LAVENDER = "#EDE7FF";
const BG = "#F6F3FF";
const WHITE = "#FFFFFF";
const MUTED = "#6B7280";
const BORDER = "#E8E0F7";
const PINK = "#E94D88";
const PINK_DARK = "#C82D69";
const PINK_SOFT = "#FCE8F1";
const HEADER_GRADIENT = ["#D93877", "#8B1EC4", PURPLE_DARK] as const;

type BooleanSettingKey = {
  [Key in keyof StudentIdCardSettings]: StudentIdCardSettings[Key] extends boolean
    ? Key
    : never;
}[keyof StudentIdCardSettings];

const fieldOptions: {
  key: BooleanSettingKey;
  label: string;
}[] = [
  { key: "showFatherName", label: "Father's name" },
  { key: "showBloodGroup", label: "Blood group" },
  { key: "showAddress", label: "Address" },
  { key: "showDateOfBirth", label: "Date of birth" },
  { key: "showGender", label: "Gender" },
  { key: "showAdmissionDate", label: "Admission date" },
];

function TemplatePreview({ horizontal }: { horizontal: boolean }) {
  return (
    <View
      style={[
        styles.templateCanvas,
        horizontal && styles.templateCanvasHorizontal,
      ]}
    >
      <View
        style={[
          styles.templateCard,
          horizontal && styles.templateCardHorizontal,
        ]}
      >
        <LinearGradient
          colors={HEADER_GRADIENT}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={[
            styles.templateTop,
            horizontal && styles.templateTopHorizontal,
          ]}
        />
        <View
          style={[
            styles.templatePhoto,
            horizontal && styles.templatePhotoHorizontal,
          ]}
        />
        <View
          style={[
            styles.templateLines,
            horizontal && styles.templateLinesHorizontal,
          ]}
        >
          <View style={styles.templateLineAccent} />
          <View style={styles.templateLine} />
          <View style={[styles.templateLine, styles.templateLineShort]} />
        </View>
        <View
          style={[
            styles.templateBottom,
            horizontal && styles.templateBottomHorizontal,
          ]}
        />
      </View>
    </View>
  );
}

export default function StudentIdCardSettingsScreen() {
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ instituteId?: string }>();
  const passedInstituteId = Array.isArray(params.instituteId)
    ? params.instituteId[0]
    : params.instituteId;
  const [instituteId, setInstituteId] = useState(passedInstituteId ?? "");
  const [settings, setSettings] = useState<StudentIdCardSettings>(
    DEFAULT_STUDENT_ID_CARD_SETTINGS,
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let mounted = true;

    async function load() {
      try {
        let currentInstituteId = passedInstituteId;
        if (!currentInstituteId) {
          const {
            data: { user },
            error: authError,
          } = await supabase.auth.getUser();
          if (authError) throw authError;
          if (!user) throw new Error("Please sign in to edit ID card settings.");

          const { data: membership, error: membershipError } = await supabase
            .from("institute_members")
            .select("institute_id")
            .eq("user_id", user.id)
            .limit(1)
            .maybeSingle();
          if (membershipError) throw membershipError;
          if (!membership) {
            throw new Error("Your account is not linked to an institute.");
          }
          currentInstituteId = membership.institute_id;
        }

        const savedSettings =
          await loadStudentIdCardSettings(currentInstituteId);
        if (!mounted) return;
        setInstituteId(currentInstituteId);
        setSettings(savedSettings);
      } catch (error) {
        if (mounted) {
          Alert.alert(
            "Unable to load settings",
            error instanceof Error ? error.message : "Please try again.",
          );
        }
      } finally {
        if (mounted) setLoading(false);
      }
    }

    void load();
    return () => {
      mounted = false;
    };
  }, [passedInstituteId]);

  const update = <K extends keyof StudentIdCardSettings>(
    key: K,
    value: StudentIdCardSettings[K],
  ) => setSettings((current) => ({ ...current, [key]: value }));

  async function save() {
    if (!instituteId) {
      Alert.alert("Institute unavailable", "Could not find your institute.");
      return;
    }

    setSaving(true);
    try {
      await saveStudentIdCardSettings(instituteId, settings);
      router.back();
    } catch (error) {
      Alert.alert(
        "Unable to save settings",
        error instanceof Error ? error.message : "Please try again.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor={PINK_DARK} />

      <LinearGradient
        colors={HEADER_GRADIENT}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 8 }]}
      >
        <Pressable
          style={styles.backButton}
          onPress={() => router.back()}
          accessibilityLabel="Go back"
        >
          <Feather name="chevron-left" size={24} color={WHITE} />
        </Pressable>

        <View style={styles.headerTextWrap}>
          <Text style={styles.headerEyebrow}>CARD CUSTOMIZATION</Text>
          <Text style={styles.headerTitle}>ID card settings</Text>
        </View>
      </LinearGradient>

      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color={PINK} />
          <Text style={styles.helper}>Loading your ID card settings...</Text>
        </View>
      ) : (
        <>
          <ScrollView
            contentContainerStyle={[
              styles.content,
              { paddingBottom: Math.max(insets.bottom, 16) + 92 },
            ]}
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.sectionTitle}>Template</Text>
            <View style={styles.templates}>
              {(["vertical", "horizontal"] as const).map((template) => {
                const selected = settings.template === template;
                const horizontal = template === "horizontal";
                return (
                  <Pressable
                    key={template}
                    style={[
                      styles.templateOption,
                      selected && styles.templateSelected,
                    ]}
                    onPress={() => update("template", template)}
                  >
                    <TemplatePreview horizontal={horizontal} />
                    <View style={styles.templateLabelRow}>
                      <View>
                        <Text style={styles.templateTitle}>
                          {horizontal ? "Horizontal" : "Vertical"}
                        </Text>
                        <Text style={styles.templateSubtitle}>
                          {horizontal ? "Landscape" : "Default"}
                        </Text>
                      </View>
                      {selected && (
                        <Feather
                          name="check-circle"
                          size={22}
                          color={PINK}
                        />
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.sectionTitle, styles.fieldsHeading]}>
              Fields
            </Text>
            <Text style={styles.description}>
              Choose which optional details print on every student&apos;s ID card.
              Name, phone, class, roll number, and batch are always shown.
            </Text>
            <View style={styles.fieldsCard}>
              {fieldOptions.map((field, index) => {
                return (
                  <View
                    key={field.key}
                    style={[
                      styles.fieldRow,
                      index === fieldOptions.length - 1 &&
                        styles.fieldRowLast,
                    ]}
                  >
                    <Text style={styles.fieldLabel}>{field.label}</Text>
                    <Switch
                      value={settings[field.key]}
                      onValueChange={(value) => update(field.key, value)}
                      trackColor={{ false: "#DDD6FE", true: PINK }}
                      thumbColor={WHITE}
                    />
                  </View>
                );
              })}
            </View>
          </ScrollView>

          <Pressable
            style={[
              styles.saveButton,
              { bottom: Math.max(insets.bottom, 14) },
            ]}
            onPress={() => void save()}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator color={WHITE} />
            ) : (
              <Text style={styles.saveText}>Save settings</Text>
            )}
          </Pressable>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },
  header: {
    minHeight: 74,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 14,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.18)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.26)",
  },
  headerTextWrap: { flex: 1 },
  headerEyebrow: {
    color: "#FFE0EC",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.4,
  },
  headerTitle: { color: WHITE, fontSize: 21, fontWeight: "900", marginTop: 1 },

  content: { padding: 18 },
  loading: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12 },
  sectionTitle: { color: NAVY, fontSize: 19, fontWeight: "900" },
  templates: { flexDirection: "row", gap: 12, marginTop: 14 },
  templateOption: {
    flex: 1,
    padding: 12,
    borderRadius: 22,
    borderWidth: 1.5,
    borderColor: BORDER,
    backgroundColor: WHITE,
  },
  templateSelected: {
    borderWidth: 2.5,
    borderColor: PINK,
    backgroundColor: "#FFFBFD",
  },
  templateCanvas: {
    height: 156,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: BG,
    borderRadius: 17,
  },
  templateCanvasHorizontal: { height: 156 },
  templateCard: {
    width: 74,
    height: 132,
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: "#E2D5F7",
    borderRadius: 10,
    alignItems: "center",
    overflow: "hidden",
  },
  templateCardHorizontal: { width: 158, height: 100 },
  templateTop: {
    height: 22,
    width: "100%",
  },
  templateTopHorizontal: { height: 18 },
  templatePhoto: {
    width: 29,
    height: 34,
    borderRadius: 8,
    backgroundColor: PINK_SOFT,
    borderWidth: 1.5,
    borderColor: PINK,
    marginTop: 9,
  },
  templatePhotoHorizontal: {
    position: "absolute",
    left: 10,
    top: 24,
    width: 28,
    height: 36,
    marginTop: 0,
  },
  templateLines: { alignItems: "center", gap: 4, marginTop: 7 },
  templateLinesHorizontal: {
    alignItems: "flex-start",
    marginTop: 8,
    marginLeft: 32,
  },
  templateLineAccent: {
    width: 38,
    height: 5,
    borderRadius: 4,
    backgroundColor: PINK_SOFT,
  },
  templateLine: {
    width: 48,
    height: 5,
    borderRadius: 4,
    backgroundColor: LAVENDER,
  },
  templateLineShort: {
    width: 32,
    height: 5,
    borderRadius: 4,
    backgroundColor: LAVENDER,
  },
  templateBottom: {
    position: "absolute",
    bottom: 0,
    width: "100%",
    height: 15,
    backgroundColor: PURPLE_DARK,
  },
  templateBottomHorizontal: { height: 12 },
  templateLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 11,
  },
  templateTitle: { color: NAVY, fontSize: 15.5, fontWeight: "900" },
  templateSubtitle: { color: MUTED, fontSize: 11.5, fontWeight: "600", marginTop: 2 },

  fieldsHeading: { marginTop: 28 },
  description: {
    color: MUTED,
    fontSize: 13.5,
    lineHeight: 20,
    marginTop: 8,
    marginBottom: 14,
  },
  fieldsCard: {
    backgroundColor: WHITE,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: BORDER,
    overflow: "hidden",
  },
  fieldRow: {
    minHeight: 62,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 17,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: BORDER,
  },
  fieldRowLast: { borderBottomWidth: 0 },
  fieldLabel: {
    flex: 1,
    color: NAVY,
    fontSize: 14.5,
    fontWeight: "800",
    paddingRight: 8,
  },
  saveButton: {
    position: "absolute",
    left: 18,
    right: 18,
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 16,
    backgroundColor: PINK,
    shadowColor: PURPLE_DARK,
    shadowOpacity: 0.18,
    shadowRadius: 8,
    elevation: 5,
  },
  saveText: { color: WHITE, fontSize: 15, fontWeight: "900" },
  helper: { color: MUTED, fontSize: 13, fontWeight: "600" },
});