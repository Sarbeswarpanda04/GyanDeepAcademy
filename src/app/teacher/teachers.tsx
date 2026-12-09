import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Feather, Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../../lib/supabase";

const NAVY = "#241344";
const PURPLE = "#611CD0";
const PURPLE_DARK = "#44109D";
const PINK = "#E94D88";
const PINK_DARK = "#C82D69";
const PINK_SOFT = "#FCE8F1";
const LAVENDER = "#EDE7FF";
const BG = "#F6F3FF";
const MUTED = "#6B7280";
const WHITE = "#FFFFFF";
const BORDER = "#E8E0F7";
const GREEN = "#16845D";
const GREEN_SOFT = "#EAF8F1";
const HEADER_GRADIENT = ["#D93877", "#8B1EC4", PURPLE_DARK] as const;

type Teacher = {
  id: string;
  institute_id: string;
  full_name: string | null;
  phone: string | null;
  staff_type: string;
  status: string;
  email?: string | null;
  qualification?: string | null;
  subject?: string | null;
  joining_date?: string | null;
  staff_id?: string | null;
  photo_path?: string | null;
  photo_url?: string | null;
};

const normalizePhone = (value: string | null | undefined) =>
  (value ?? "").replace(/[^0-9+]/g, "");

function formatDisplayPhone(value: string | null | undefined): string {
  const digits = (value ?? "").replace(/\D/g, "");
  if (!digits) return "Phone number not added";
  if (digits.length === 10) return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  if (digits.length === 12 && digits.startsWith("91")) {
    return `+91 ${digits.slice(2, 7)} ${digits.slice(7)}`;
  }
  return value!.trim();
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "T";
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

async function getPhotoUrl(
  value: string | null | undefined,
): Promise<string | null> {
  if (!value?.trim()) return null;

  const raw = value.trim();

  if (/^https?:\/\//i.test(raw)) {
    const marker = "/storage/v1/object/";
    if (!raw.includes(marker)) return raw;

    const match = raw.match(
      /\/storage\/v1\/object\/(sign|authenticated|public)\/([^/]+)\/(.+?)(?:\?|$)/,
    );
    if (!match) return null;

    const [, visibility, bucket, encodedPath] = match;
    if (visibility === "public") return raw;

    const path = encodedPath
      .split("/")
      .map((part) => {
        try {
          return decodeURIComponent(part);
        } catch {
          return part;
        }
      })
      .join("/");

    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrl(path, 3600);

    return !error && data?.signedUrl ? data.signedUrl : null;
  }

  const path = raw.replace(/^\/+/, "").replace(/^staff-photos?\/+/, "");

  const { data, error } = await supabase.storage
    .from("staff-photos")
    .createSignedUrl(path, 3600);

  return !error && data?.signedUrl ? data.signedUrl : null;
}

export default function TeachersDirectoryScreen() {
  const insets = useSafeAreaInsets();

  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [selectedTeacher, setSelectedTeacher] = useState<Teacher | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const loadTeachers = useCallback(async () => {
    setErrorMessage("");

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError || !user) {
        router.replace("/teacher/teacher-login" as never);
        return;
      }

      const { data: current, error: currentError } = await supabase
        .from("institute_team_members")
        .select(
          "id,user_id,institute_id,full_name,phone,role,is_active,staff_id",
        )
        .eq("user_id", user.id)
        .eq("role", "teacher")
        .eq("is_active", true)
        .maybeSingle();

      if (currentError) throw currentError;
      if (!current?.institute_id) {
        throw new Error(
          "Your active teacher profile could not be found. Please contact your institute owner.",
        );
      }

      const { data: staffRows, error: staffError } = await supabase
        .from("institute_staff")
        .select("*")
        .eq("institute_id", current.institute_id)
        .eq("staff_type", "teacher")
        .eq("status", "active")
        .order("full_name", { ascending: true });

      if (staffError) throw staffError;

      const staffList = (staffRows ?? []) as Teacher[];
      const currentStaffId = current.staff_id ?? null;
      const currentPhone = normalizePhone(current.phone);
      const currentName = (current.full_name ?? "").trim().toLowerCase();

      const colleagues = staffList.filter((staff) => {
        if (currentStaffId) return staff.id !== currentStaffId;
        const samePhone =
          currentPhone && normalizePhone(staff.phone) === currentPhone;
        const sameName =
          currentName &&
          (staff.full_name ?? "").trim().toLowerCase() === currentName;
        return !(samePhone || sameName);
      });

      const result = await Promise.all(
        colleagues.map(async (staff) => {
          let photo_url: string | null = null;
          try {
            photo_url = await getPhotoUrl(staff.photo_path ?? null);
          } catch (photoError) {
            console.warn("[teachers] Photo URL resolution failed:", photoError);
          }
          return {
            ...staff,
            staff_id: staff.id,
            photo_url,
          };
        }),
      );

      setTeachers(result);
    } catch (error) {
      console.error("[teachers] Load failed:", error);
      setErrorMessage(
        error instanceof Error ? error.message : "Unable to load teachers.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadTeachers();
  }, [loadTeachers]);

  const filteredTeachers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return teachers;
    return teachers.filter((t) => {
      const name = (t.full_name ?? "").toLowerCase();
      const phone = normalizePhone(t.phone);
      const subject = (t.subject ?? "").toLowerCase();
      return name.includes(q) || phone.includes(q) || subject.includes(q);
    });
  }, [teachers, search]);

  const callTeacher = async (phone: string | null) => {
    const number = normalizePhone(phone);

    if (!number) {
      Alert.alert(
        "Phone unavailable",
        "No phone number is saved for this teacher.",
      );
      return;
    }

    try {
      const url = `tel:${number}`;
      if (!(await Linking.canOpenURL(url))) {
        throw new Error("Calling is not supported on this device.");
      }
      await Linking.openURL(url);
    } catch (e) {
      Alert.alert(
        "Unable to call",
        e instanceof Error ? e.message : "Please try again.",
      );
    }
  };

  const whatsappTeacher = async (phone: string | null) => {
    let number = normalizePhone(phone).replace(/\D/g, "");

    if (!number) {
      Alert.alert(
        "Phone unavailable",
        "No phone number is saved for this teacher.",
      );
      return;
    }

    if (number.length === 10) number = `91${number}`;

    try {
      await Linking.openURL(`https://wa.me/${number}`);
    } catch {
      Alert.alert(
        "Unable to open WhatsApp",
        "Check that WhatsApp is installed and try again.",
      );
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <StatusBar barStyle="dark-content" backgroundColor={BG} />
        <View style={styles.loaderBadge}>
          <ActivityIndicator size="large" color={PINK} />
        </View>
        <Text style={styles.loadingText}>Loading teaching team…</Text>
      </View>
    );
  }

  const modalName = selectedTeacher?.full_name?.trim() || "Teacher";
  const modalHasPhone = Boolean(normalizePhone(selectedTeacher?.phone));

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor={PINK_DARK} />

      {/* Header */}
      <LinearGradient
        colors={HEADER_GRADIENT}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 10 }]}
      >
        <View style={styles.headerTopRow}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            activeOpacity={0.8}
          >
            <Feather name="arrow-left" size={20} color={WHITE} />
          </TouchableOpacity>

          <View style={styles.headerText}>
            <Text style={styles.eyebrow}>YOUR INSTITUTE</Text>
            <Text style={styles.title}>Teachers</Text>
            <Text style={styles.subtitle}>
              Tap any colleague to view profile details
            </Text>
          </View>

          <View style={styles.headerIcon}>
            <Feather name="users" size={20} color={WHITE} />
          </View>
        </View>

        {/* Search Input */}
        {teachers.length > 0 ? (
          <View style={styles.searchBox}>
            <Feather name="search" size={16} color={PURPLE} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search by name, subject, or phone…"
              placeholderTextColor="#9CA3AF"
              style={styles.searchInput}
            />
            {search.length > 0 ? (
              <TouchableOpacity
                onPress={() => setSearch("")}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel="Clear search"
              >
                <Feather name="x-circle" size={16} color={MUTED} />
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
      </LinearGradient>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 24) + 12 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadTeachers();
            }}
            tintColor={PINK}
          />
        }
      >
        <View style={styles.sectionHeading}>
          <View style={styles.sectionHeadingLeft}>
            <View style={styles.sectionIconBox}>
              <Feather name="user-check" size={16} color={PINK_DARK} />
            </View>
            <View>
              <Text style={styles.sectionTitle}>Teaching team</Text>
              <Text style={styles.sectionSubtitle}>
                Active educators in your institute
              </Text>
            </View>
          </View>

          <View style={styles.countPill}>
            <Feather name="users" size={12} color={PINK_DARK} />
            <Text style={styles.countText}>
              {filteredTeachers.length}{" "}
              {filteredTeachers.length === 1 ? "Member" : "Members"}
            </Text>
          </View>
        </View>

        {errorMessage ? (
          <View style={styles.emptyCard}>
            <View style={[styles.emptyIcon, { backgroundColor: "#FFF0F2" }]}>
              <Feather name="alert-circle" size={26} color="#D94356" />
            </View>
            <Text style={styles.emptyTitle}>Unable to load teachers</Text>
            <Text style={styles.emptyText}>{errorMessage}</Text>
            <TouchableOpacity
              style={styles.retryButton}
              onPress={() => {
                setLoading(true);
                void loadTeachers();
              }}
            >
              <Feather name="refresh-cw" size={14} color={WHITE} />
              <Text style={styles.retryText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : teachers.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIcon}>
              <Feather name="users" size={26} color={PINK_DARK} />
            </View>
            <Text style={styles.emptyTitle}>No other teachers yet</Text>
            <Text style={styles.emptyText}>
              No colleagues were returned. Once other active teachers are added
              to your institute, they will appear here.
            </Text>
          </View>
        ) : filteredTeachers.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIcon}>
              <Feather name="search" size={26} color={PINK_DARK} />
            </View>
            <Text style={styles.emptyTitle}>No matching teachers</Text>
            <Text style={styles.emptyText}>
              Try searching with a different name, subject, or phone number.
            </Text>
          </View>
        ) : (
          filteredTeachers.map((teacher) => {
            const name = teacher.full_name?.trim() || "Teacher";
            const initials = getInitials(name);
            const hasPhone = Boolean(normalizePhone(teacher.phone));

            return (
              <TouchableOpacity
                key={teacher.id}
                style={styles.teacherCard}
                onPress={() => setSelectedTeacher(teacher)}
                activeOpacity={0.86}
                accessibilityRole="button"
                accessibilityLabel={`View ${name}'s profile`}
              >
                <View style={styles.teacherTop}>
                  <View style={styles.avatar}>
                    {teacher.photo_url ? (
                      <Image
                        source={{ uri: teacher.photo_url }}
                        style={styles.photo}
                        resizeMode="cover"
                      />
                    ) : (
                      <LinearGradient
                        colors={[PINK_SOFT, LAVENDER]}
                        style={styles.avatarGradient}
                      >
                        <Text style={styles.initials}>{initials}</Text>
                      </LinearGradient>
                    )}
                  </View>

                  <View style={styles.teacherInfo}>
                    <View style={styles.nameRow}>
                      <Text style={styles.teacherName} numberOfLines={1}>
                        {name}
                      </Text>
                      <View style={styles.viewHintBadge}>
                        <Feather
                          name="chevron-right"
                          size={15}
                          color={PINK_DARK}
                        />
                      </View>
                    </View>

                    <View style={styles.badgeRow}>
                      <View style={styles.rolePill}>
                        <View style={styles.activeDot} />
                        <Text style={styles.roleText}>Teacher</Text>
                      </View>

                      {teacher.subject ? (
                        <View style={styles.subjectPill}>
                          <Feather name="book-open" size={11} color={PURPLE} />
                          <Text style={styles.subjectPillText} numberOfLines={1}>
                            {teacher.subject}
                          </Text>
                        </View>
                      ) : null}
                    </View>

                    <View style={styles.phoneRow}>
                      <Feather name="phone" size={12} color={MUTED} />
                      <Text style={styles.phoneText} numberOfLines={1}>
                        {formatDisplayPhone(teacher.phone)}
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={styles.actions}>
                  <TouchableOpacity
                    style={[
                      styles.actionButton,
                      styles.callButton,
                      !hasPhone && styles.disabledButton,
                    ]}
                    onPress={(e) => {
                      e.stopPropagation();
                      void callTeacher(teacher.phone);
                    }}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel={`Call ${name}`}
                  >
                    <Feather
                      name="phone-call"
                      size={14}
                      color={hasPhone ? PURPLE : MUTED}
                    />
                    <Text
                      style={[
                        styles.actionText,
                        { color: hasPhone ? PURPLE : MUTED },
                      ]}
                    >
                      Call
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.actionButton,
                      styles.whatsappButton,
                      !hasPhone && styles.disabledButton,
                    ]}
                    onPress={(e) => {
                      e.stopPropagation();
                      void whatsappTeacher(teacher.phone);
                    }}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityLabel={`WhatsApp ${name}`}
                  >
                    <Ionicons
                      name="logo-whatsapp"
                      size={16}
                      color={hasPhone ? GREEN : MUTED}
                    />
                    <Text
                      style={[
                        styles.actionText,
                        { color: hasPhone ? GREEN : MUTED },
                      ]}
                    >
                      WhatsApp
                    </Text>
                  </TouchableOpacity>
                </View>
              </TouchableOpacity>
            );
          })
        )}
      </ScrollView>

      {/* Teacher Details Popup Modal */}
      <Modal
        visible={Boolean(selectedTeacher)}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedTeacher(null)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setSelectedTeacher(null)}
        >
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <TouchableOpacity
              style={styles.modalClose}
              onPress={() => setSelectedTeacher(null)}
              accessibilityLabel="Close teacher profile"
            >
              <Feather name="x" size={19} color={NAVY} />
            </TouchableOpacity>

            {/* Large Framed Profile Image */}
            <LinearGradient
              colors={HEADER_GRADIENT}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.modalPhotoRing}
            >
              {selectedTeacher?.photo_url ? (
                <Image
                  source={{ uri: selectedTeacher.photo_url }}
                  style={styles.modalPhoto}
                  resizeMode="cover"
                />
              ) : (
                <View style={styles.modalPhotoFallback}>
                  <Text style={styles.modalInitials}>
                    {getInitials(modalName)}
                  </Text>
                </View>
              )}
            </LinearGradient>

            <Text style={styles.modalName}>{modalName}</Text>

            <View style={styles.modalBadgeRow}>
              <View style={styles.rolePill}>
                <View style={styles.activeDot} />
                <Text style={styles.roleText}>Active Teacher</Text>
              </View>

              {selectedTeacher?.subject ? (
                <View style={styles.subjectPill}>
                  <Feather name="book-open" size={11} color={PURPLE} />
                  <Text style={styles.subjectPillText}>
                    {selectedTeacher.subject}
                  </Text>
                </View>
              ) : null}
            </View>

            {/* Details List */}
            <View style={styles.modalDetailsBox}>
              <View style={styles.detailRow}>
                <View style={styles.detailIcon}>
                  <Feather name="phone" size={15} color={PINK_DARK} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.detailLabel}>Mobile Number</Text>
                  <Text style={styles.detailValue}>
                    {formatDisplayPhone(selectedTeacher?.phone)}
                  </Text>
                </View>
              </View>

              {selectedTeacher?.qualification ? (
                <View style={styles.detailRow}>
                  <View style={styles.detailIcon}>
                    <Feather name="award" size={15} color={PINK_DARK} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.detailLabel}>Qualification</Text>
                    <Text style={styles.detailValue}>
                      {selectedTeacher.qualification}
                    </Text>
                  </View>
                </View>
              ) : null}

              {selectedTeacher?.email ? (
                <View style={styles.detailRow}>
                  <View style={styles.detailIcon}>
                    <Feather name="mail" size={15} color={PINK_DARK} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.detailLabel}>Email Address</Text>
                    <Text style={styles.detailValue} numberOfLines={1}>
                      {selectedTeacher.email}
                    </Text>
                  </View>
                </View>
              ) : null}

              <View style={[styles.detailRow, { borderBottomWidth: 0 }]}>
                <View style={styles.detailIcon}>
                  <Feather name="briefcase" size={15} color={PINK_DARK} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.detailLabel}>Designation</Text>
                  <Text style={styles.detailValue}>Faculty Member</Text>
                </View>
              </View>
            </View>

            {/* Modal Quick Contact Actions */}
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[
                  styles.modalActionBtn,
                  styles.modalCallBtn,
                  !modalHasPhone && styles.disabledButton,
                ]}
                onPress={() => {
                  const phone = selectedTeacher?.phone ?? null;
                  setSelectedTeacher(null);
                  void callTeacher(phone);
                }}
                activeOpacity={0.85}
              >
                <Feather name="phone-call" size={15} color={WHITE} />
                <Text style={styles.modalPrimaryActionText}>Call Now</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.modalActionBtn,
                  styles.modalWaBtn,
                  !modalHasPhone && styles.disabledButton,
                ]}
                onPress={() => {
                  const phone = selectedTeacher?.phone ?? null;
                  setSelectedTeacher(null);
                  void whatsappTeacher(phone);
                }}
                activeOpacity={0.85}
              >
                <Ionicons name="logo-whatsapp" size={17} color={WHITE} />
                <Text style={styles.modalPrimaryActionText}>WhatsApp</Text>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },

  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: BG,
    padding: 24,
    gap: 12,
  },
  loaderBadge: {
    width: 60,
    height: 60,
    borderRadius: 18,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },
  loadingText: { color: MUTED, fontSize: 13, fontWeight: "600" },

  header: {
    paddingHorizontal: 18,
    paddingBottom: 20,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },
  headerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerText: { flex: 1 },
  eyebrow: {
    color: "#FFE0EC",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.5,
  },
  title: { color: WHITE, fontSize: 24, fontWeight: "900", marginTop: 2 },
  subtitle: { color: "#F7E6FF", fontSize: 12, fontWeight: "600", marginTop: 2 },
  headerIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.26)",
    alignItems: "center",
    justifyContent: "center",
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: WHITE,
    borderRadius: 14,
    paddingHorizontal: 13,
    height: 44,
    marginTop: 15,
    gap: 9,
  },
  searchInput: {
    flex: 1,
    color: NAVY,
    fontSize: 13,
    fontWeight: "600",
    paddingVertical: 0,
  },

  content: { paddingHorizontal: 18, paddingTop: 20 },

  sectionHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
    gap: 10,
  },
  sectionHeadingLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
  },
  sectionIconBox: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionTitle: { color: NAVY, fontSize: 18, fontWeight: "900" },
  sectionSubtitle: { color: MUTED, fontSize: 11.5, fontWeight: "600", marginTop: 2 },
  countPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: PINK_SOFT,
    borderRadius: 11,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  countText: { color: PINK_DARK, fontSize: 11.5, fontWeight: "900" },

  teacherCard: {
    backgroundColor: WHITE,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 14,
    marginBottom: 12,
    shadowColor: PURPLE_DARK,
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  teacherTop: { flexDirection: "row", alignItems: "center", gap: 13 },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: LAVENDER,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderWidth: 1.5,
    borderColor: PINK_SOFT,
  },
  avatarGradient: {
    width: "100%",
    height: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  photo: { width: "100%", height: "100%" },
  initials: { color: PINK_DARK, fontSize: 20, fontWeight: "900" },
  teacherInfo: { flex: 1, minWidth: 0 },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  teacherName: { flex: 1, color: NAVY, fontSize: 15.5, fontWeight: "900" },
  viewHintBadge: {
    width: 28,
    height: 28,
    borderRadius: 9,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 6,
  },
  rolePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: GREEN_SOFT,
    borderRadius: 9,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  activeDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: GREEN },
  roleText: { color: GREEN, fontSize: 10.5, fontWeight: "800" },
  subjectPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: LAVENDER,
    borderRadius: 9,
    paddingHorizontal: 8,
    paddingVertical: 4,
    maxWidth: 145,
  },
  subjectPillText: {
    color: PURPLE,
    fontSize: 10.5,
    fontWeight: "800",
  },
  phoneRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 7,
  },
  phoneText: { flex: 1, color: MUTED, fontSize: 12, fontWeight: "600" },

  actions: { flexDirection: "row", gap: 10, marginTop: 13 },
  actionButton: {
    flex: 1,
    minHeight: 40,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    borderWidth: 1,
  },
  callButton: { backgroundColor: "#F4F0FF", borderColor: "#DFD3FF" },
  whatsappButton: { backgroundColor: GREEN_SOFT, borderColor: "#C8ECDA" },
  disabledButton: { opacity: 0.5 },
  actionText: { fontSize: 12, fontWeight: "900" },

  emptyCard: {
    alignItems: "center",
    backgroundColor: WHITE,
    borderRadius: 20,
    padding: 28,
    borderWidth: 1,
    borderColor: BORDER,
    marginTop: 6,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: {
    color: NAVY,
    fontSize: 16,
    fontWeight: "900",
    marginTop: 14,
    textAlign: "center",
  },
  emptyText: {
    color: MUTED,
    fontSize: 13,
    lineHeight: 20,
    marginTop: 6,
    textAlign: "center",
  },
  retryButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: PINK,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 12,
    marginTop: 14,
  },
  retryText: { color: WHITE, fontSize: 12, fontWeight: "800" },

  // Profile Popup Modal
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(24, 12, 48, 0.68)",
    alignItems: "center",
    justifyContent: "center",
    padding: 22,
  },
  modalCard: {
    width: "100%",
    maxWidth: 365,
    borderRadius: 28,
    backgroundColor: WHITE,
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 20,
    alignItems: "center",
    borderWidth: 1,
    borderColor: BORDER,
    shadowColor: PURPLE_DARK,
    shadowOpacity: 0.22,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 14,
  },
  modalClose: {
    position: "absolute",
    top: 13,
    right: 13,
    zIndex: 2,
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: BG,
    alignItems: "center",
    justifyContent: "center",
  },
  modalPhotoRing: {
    width: 168,
    height: 168,
    borderRadius: 34,
    padding: 4,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  modalPhoto: {
    width: "100%",
    height: "100%",
    borderRadius: 30,
    backgroundColor: LAVENDER,
  },
  modalPhotoFallback: {
    width: "100%",
    height: "100%",
    borderRadius: 30,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },
  modalInitials: {
    color: PINK_DARK,
    fontSize: 44,
    fontWeight: "900",
  },
  modalName: {
    color: NAVY,
    fontSize: 20,
    fontWeight: "900",
    marginTop: 16,
    textAlign: "center",
  },
  modalBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 8,
  },
  modalDetailsBox: {
    width: "100%",
    backgroundColor: BG,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: BORDER,
    paddingHorizontal: 14,
    paddingVertical: 4,
    marginTop: 16,
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: BORDER,
  },
  detailIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },
  detailLabel: {
    color: MUTED,
    fontSize: 10.5,
    fontWeight: "700",
  },
  detailValue: {
    color: NAVY,
    fontSize: 13.5,
    fontWeight: "800",
    marginTop: 2,
  },
  modalActions: {
    flexDirection: "row",
    gap: 10,
    width: "100%",
    marginTop: 18,
  },
  modalActionBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  modalCallBtn: {
    backgroundColor: PURPLE,
  },
  modalWaBtn: {
    backgroundColor: GREEN,
  },
  modalPrimaryActionText: {
    color: WHITE,
    fontSize: 13,
    fontWeight: "900",
  },
});