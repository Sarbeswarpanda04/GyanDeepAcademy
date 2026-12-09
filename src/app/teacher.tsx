import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Easing,
  Image,
  Linking,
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
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../lib/supabase";
import AppAlert, { AppAlertType } from "../components/AppAlert";
import FloatingTabBar from "../components/FloatingTabBar";

const NAVY = "#241344";
const PURPLE = "#611CD0";
const PURPLE_DARK = "#44109D";
const PURPLE_BRIGHT = "#4C02F7";
const LAVENDER = "#EDE7FF";
const LAVENDER_SOFT = "#F6F2FF";
const BG = "#F3F3FF";
const MUTED = "#6B7280";
const BORDER = "#E8E3F5";
const WHITE = "#FFFFFF";
const GREEN = "#16845D";
const GREEN_SOFT = "#E7F8F0";
const WHATSAPP = "#168A52";
const SKELETON_BASE = "#E8E1F8";
const SKELETON_HIGHLIGHT = "#F7F4FF";

type Staff = {
  id: string;
  full_name: string;
  phone: string | null;
  photo_path: string | null;
  staff_type: string;
  salary_type: string;
  salary_amount: number;
  date_of_birth: string | null;
  weekly_holidays: string[] | null;
  status: string;
  photo_url?: string | null;
};

type SalaryFilter = "all" | "monthly" | "daily" | "batch";

const money = (n: number) => `₹${Number(n || 0).toLocaleString("en-IN")}`;

const titleCase = (s: string) =>
  s ? s.charAt(0).toUpperCase() + s.slice(1) : "";

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "T";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function TeacherSkeletonList({ bottomInset }: { bottomInset: number }) {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 750,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 750,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [pulse]);

  const highlightOpacity = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.35, 0.9],
  });

  const renderBone = (style: object) => (
    <View style={[styles.skeletonBone, style]}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          styles.skeletonHighlight,
          { opacity: highlightOpacity },
        ]}
      />
    </View>
  );

  return (
    <ScrollView
      scrollEnabled={false}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        paddingBottom: Math.max(bottomInset, 16) + 175,
      }}
    >
      {[0, 1, 2, 3].map((idx) => (
        <View key={idx} style={styles.staffCard}>
          <View style={styles.staffHeader}>
            {renderBone({ width: 58, height: 58, borderRadius: 19 })}
            <View style={{ flex: 1, gap: 7 }}>
              {renderBone({ width: "62%", height: 16, borderRadius: 6 })}
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                {renderBone({ width: 68, height: 20, borderRadius: 7 })}
                {renderBone({ width: 92, height: 13, borderRadius: 5 })}
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                {renderBone({ width: 108, height: 22, borderRadius: 8 })}
                {renderBone({ width: 72, height: 22, borderRadius: 8 })}
              </View>
            </View>
            {renderBone({ width: 32, height: 32, borderRadius: 11 })}
          </View>
          <View style={styles.contactActions}>
            {renderBone({ flex: 1, height: 42, borderRadius: 13 })}
            {renderBone({ flex: 1, height: 42, borderRadius: 13 })}
          </View>
        </View>
      ))}
    </ScrollView>
  );
}

export default function TeacherScreen() {
  const insets = useSafeAreaInsets();

  const [rows, setRows] = useState<Staff[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState("");
  const [salaryFilter, setSalaryFilter] = useState<SalaryFilter>("all");

  const [appAlert, setAppAlert] = useState<{
    visible: boolean;
    title: string;
    message: string;
    type: AppAlertType;
  }>({
    visible: false,
    title: "",
    message: "",
    type: "info",
  });

  const load = useCallback(async () => {
    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) throw authError;
      if (!user) throw new Error("Please sign in.");

      const { data: members, error: memberError } = await supabase
        .from("institute_members")
        .select("institute_id, role")
        .eq("user_id", user.id);

      if (memberError) throw memberError;

      if (!members?.length) {
        throw new Error("Your account is not linked to an institute.");
      }

      if (members.length !== 1) {
        throw new Error("Select one active institute first.");
      }

      const instituteId = members[0].institute_id;

      const staffResult = await supabase
        .from("institute_staff")
        .select(
          "id,full_name,phone,photo_path,staff_type,salary_type,salary_amount,date_of_birth,weekly_holidays,status",
        )
        .eq("institute_id", instituteId)
        .eq("status", "active")
        .order("full_name");

      if (staffResult.error) throw staffResult.error;

      const staff = (staffResult.data ?? []) as Staff[];

      const staffWithPhotos = await Promise.all(
        staff.map(async (person) => {
          if (!person.photo_path) {
            return { ...person, photo_url: null };
          }

          const { data, error } = await supabase.storage
            .from("staff-photos")
            .createSignedUrl(person.photo_path, 3600);

          if (error) {
            return { ...person, photo_url: null };
          }

          return {
            ...person,
            photo_url: data?.signedUrl ?? null,
          };
        }),
      );

      setRows(staffWithPhotos);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Please try again.";

      setAppAlert({
        visible: true,
        title: "Unable to load teachers",
        message,
        type: "error",
      });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load();
    }, [load]),
  );

  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();

    return rows.filter((person) => {
      const matchesType =
        salaryFilter === "all" || person.salary_type === salaryFilter;
      if (!matchesType) return false;

      if (!search) return true;
      return (
        person.full_name.toLowerCase().includes(search) ||
        (person.phone ?? "").toLowerCase().includes(search) ||
        (person.staff_type ?? "").toLowerCase().includes(search)
      );
    });
  }, [rows, query, salaryFilter]);

  const monthlyPayrollEstimate = useMemo(
    () =>
      rows
        .filter((r) => r.salary_type === "monthly")
        .reduce((sum, r) => sum + Number(r.salary_amount || 0), 0),
    [rows],
  );

  const filterTabs = useMemo(
    () =>
      [
        { key: "all", label: "All", count: rows.length },
        {
          key: "monthly",
          label: "Monthly",
          count: rows.filter((r) => r.salary_type === "monthly").length,
        },
        {
          key: "daily",
          label: "Daily",
          count: rows.filter((r) => r.salary_type === "daily").length,
        },
        {
          key: "batch",
          label: "Per Batch",
          count: rows.filter((r) => r.salary_type === "batch").length,
        },
      ] as const,
    [rows],
  );

  const hasActiveFilter = query.trim().length > 0 || salaryFilter !== "all";

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor={PURPLE_DARK} />

      <LinearGradient
        colors={[PURPLE, PURPLE_DARK, PURPLE_BRIGHT]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.top, { paddingTop: Math.max(insets.top, 12) + 10 }]}
      >
        <View style={styles.heading}>
          <View style={styles.headingCopy}>
            <Text style={styles.eyebrow}>FACULTY & STAFF</Text>
            <Text style={styles.title}>Teachers</Text>
            <Text style={styles.subtitle}>
              Manage faculty profiles, attendance & payroll
            </Text>
          </View>

          <TouchableOpacity
            activeOpacity={0.82}
            style={styles.attendance}
            onPress={() => router.push("/staff-attendance" as never)}
          >
            <Ionicons name="checkmark-done-circle" size={17} color={WHITE} />
            <Text style={styles.attendanceText}>Attendance</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.headerStats}>
          <View style={styles.statBlock}>
            <View style={styles.statIcon}>
              <Ionicons name="people" size={17} color={WHITE} />
            </View>
            <View>
              <Text style={styles.statValue}>{loading ? "—" : rows.length}</Text>
              <Text style={styles.statLabel}>Active staff</Text>
            </View>
          </View>

          <View style={styles.statDivider} />

          <View style={styles.statBlock}>
            <View style={styles.statIcon}>
              <Ionicons name="wallet-outline" size={17} color="#A7F3D0" />
            </View>
            <View>
              <Text style={styles.statValue}>
                {loading ? "—" : money(monthlyPayrollEstimate)}
              </Text>
              <Text style={styles.statLabel}>Monthly fixed base</Text>
            </View>
          </View>
        </View>
      </LinearGradient>

      <View style={styles.body}>
        {/* Search Input */}
        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={PURPLE} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search by teacher name, role, or phone…"
            placeholderTextColor="#9CA3AF"
            style={styles.searchInput}
          />
          {query.length > 0 && (
            <TouchableOpacity
              onPress={() => setQuery("")}
              hitSlop={8}
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={18} color={MUTED} />
            </TouchableOpacity>
          )}
        </View>

        {/* Fixed-Height Filter Row */}
        <View style={styles.filterWrap}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterPillsRow}
          >
            {filterTabs.map((tab) => {
              const active = salaryFilter === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  activeOpacity={0.8}
                  onPress={() => setSalaryFilter(tab.key)}
                  style={[styles.pill, active && styles.pillActive]}
                >
                  <Text
                    numberOfLines={1}
                    style={[styles.pillText, active && styles.pillTextActive]}
                  >
                    {tab.label}
                  </Text>
                  <View
                    style={[
                      styles.pillCountBadge,
                      active && styles.pillCountBadgeActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.pillCountText,
                        active && styles.pillCountTextActive,
                      ]}
                    >
                      {tab.count}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {!loading && filtered.length > 0 ? (
          <View style={styles.resultsBar}>
            <Text style={styles.resultsText}>
              Showing {filtered.length} of {rows.length}{" "}
              {rows.length === 1 ? "teacher" : "teachers"}
            </Text>
            {hasActiveFilter ? (
              <TouchableOpacity
                onPress={() => {
                  setQuery("");
                  setSalaryFilter("all");
                }}
                hitSlop={6}
              >
                <Text style={styles.resetFilterText}>Reset filters</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {loading ? (
          <TeacherSkeletonList bottomInset={insets.bottom} />
        ) : filtered.length === 0 ? (
          <ScrollView
            contentContainerStyle={styles.empty}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  void load();
                }}
                tintColor={PURPLE}
              />
            }
          >
            <View style={styles.emptyIcon}>
              <Ionicons name="people" size={32} color={PURPLE} />
            </View>

            <Text style={styles.emptyTitle}>
              {hasActiveFilter
                ? "No matching teachers"
                : "No teachers added yet"}
            </Text>

            <Text style={styles.emptyText}>
              {hasActiveFilter
                ? "Try clearing your search or switching salary filters."
                : "Add your first teacher to manage attendance and salary."}
            </Text>

            {hasActiveFilter ? (
              <TouchableOpacity
                style={styles.emptyResetBtn}
                onPress={() => {
                  setQuery("");
                  setSalaryFilter("all");
                }}
                activeOpacity={0.82}
              >
                <Text style={styles.emptyResetBtnText}>Show all teachers</Text>
              </TouchableOpacity>
            ) : null}
          </ScrollView>
        ) : (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{
              paddingBottom: Math.max(insets.bottom, 16) + 175,
            }}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  void load();
                }}
                tintColor={PURPLE}
              />
            }
          >
            {filtered.map((item) => {
              const rateLabel =
                item.salary_type === "monthly"
                  ? "month"
                  : item.salary_type === "daily"
                    ? "day"
                    : "batch";

              return (
                <View key={item.id} style={styles.staffCard}>
                  <Pressable
                    style={styles.staffHeader}
                    onPress={() =>
                      router.push(`/teacher-details/${item.id}` as never)
                    }
                  >
                    <View style={styles.avatarContainer}>
                      {item.photo_url ? (
                        <Image
                          source={{ uri: item.photo_url }}
                          style={styles.avatar}
                        />
                      ) : (
                        <LinearGradient
                          colors={["#F2ECFF", "#DFD3FF"]}
                          style={styles.avatarFallback}
                        >
                          <Text style={styles.avatarInitials}>
                            {getInitials(item.full_name)}
                          </Text>
                        </LinearGradient>
                      )}
                      <View style={styles.activeDot} />
                    </View>

                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.staffName} numberOfLines={1}>
                        {item.full_name}
                      </Text>

                      <View style={styles.metaRow}>
                        <View style={styles.roleBadge}>
                          <Text style={styles.roleBadgeText}>
                            {titleCase(item.staff_type || "Teacher")}
                          </Text>
                        </View>
                        {item.phone ? (
                          <View style={styles.phoneInline}>
                            <Feather name="phone" size={11} color={MUTED} />
                            <Text style={styles.staffPhone} numberOfLines={1}>
                              {item.phone}
                            </Text>
                          </View>
                        ) : null}
                      </View>

                      <View style={styles.salaryRow}>
                        <View style={styles.salaryBadge}>
                          <Ionicons
                            name="cash-outline"
                            size={13}
                            color={GREEN}
                          />
                          <Text style={styles.salary}>
                            {money(item.salary_amount)} / {rateLabel}
                          </Text>
                        </View>

                        {item.weekly_holidays &&
                        item.weekly_holidays.length > 0 ? (
                          <View style={styles.holidayBadge}>
                            <Text style={styles.holidayBadgeText}>
                              Off: {item.weekly_holidays.slice(0, 2).join(", ")}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </View>

                    <View style={styles.chevronCircle}>
                      <Feather name="chevron-right" size={18} color={PURPLE} />
                    </View>
                  </Pressable>

                  <View style={styles.contactActions}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Call ${item.full_name}`}
                      disabled={!item.phone}
                      onPress={() => {
                        if (item.phone) {
                          void Linking.openURL(
                            `tel:${item.phone.replace(/[^+\d]/g, "")}`,
                          );
                        }
                      }}
                      style={({ pressed }) => [
                        styles.contactButton,
                        styles.callButton,
                        !item.phone && styles.disabledButton,
                        pressed && item.phone ? styles.pressedButton : null,
                      ]}
                    >
                      <Ionicons
                        name="call"
                        size={16}
                        color={item.phone ? PURPLE : MUTED}
                      />
                      <Text
                        style={[
                          styles.contactButtonText,
                          { color: item.phone ? PURPLE : MUTED },
                        ]}
                      >
                        Call
                      </Text>
                    </Pressable>

                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`WhatsApp ${item.full_name}`}
                      disabled={!item.phone}
                      onPress={() => {
                        if (item.phone) {
                          const digits = item.phone.replace(/\D/g, "");
                          const internationalNumber =
                            digits.length === 10 ? `91${digits}` : digits;
                          void Linking.openURL(
                            `https://wa.me/${internationalNumber}`,
                          );
                        }
                      }}
                      style={({ pressed }) => [
                        styles.contactButton,
                        styles.whatsappButton,
                        !item.phone && styles.disabledButton,
                        pressed && item.phone ? styles.pressedButton : null,
                      ]}
                    >
                      <Ionicons
                        name="logo-whatsapp"
                        size={16}
                        color={item.phone ? WHITE : MUTED}
                      />
                      <Text
                        style={[
                          styles.contactButtonText,
                          { color: item.phone ? WHITE : MUTED },
                        ]}
                      >
                        WhatsApp
                      </Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </ScrollView>
        )}
      </View>

      <Pressable
        accessibilityRole="button"
        style={({ pressed }) => [
          styles.addButton,
          { bottom: Math.max(insets.bottom, 12) + 86 },
          pressed && styles.pressedButton,
        ]}
        onPress={() => router.push("/add-teacher" as never)}
      >
        <LinearGradient
          colors={[PURPLE, PURPLE_DARK, PURPLE_BRIGHT]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.addButtonGradient}
        >
          <Ionicons name="person-add" size={18} color={WHITE} />
          <Text style={styles.addText}>Add Teacher</Text>
        </LinearGradient>
      </Pressable>

      <FloatingTabBar />

      <AppAlert
        {...appAlert}
        onCancel={() =>
          setAppAlert((current) => ({
            ...current,
            visible: false,
          }))
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },

  skeletonBone: {
    backgroundColor: SKELETON_BASE,
    overflow: "hidden",
  },
  skeletonHighlight: {
    backgroundColor: SKELETON_HIGHLIGHT,
  },

  top: {
    paddingBottom: 20,
    paddingHorizontal: 18,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    overflow: "hidden",
  },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  headingCopy: { flex: 1 },
  eyebrow: {
    color: "#E2D5FF",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.5,
  },
  title: {
    fontSize: 26,
    fontWeight: "900",
    color: WHITE,
    letterSpacing: -0.5,
    marginTop: 2,
  },
  subtitle: {
    color: "#ECE4FF",
    fontSize: 11.5,
    marginTop: 2,
  },
  attendance: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "rgba(255,255,255,0.18)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  attendanceText: { color: WHITE, fontSize: 12, fontWeight: "800" },

  headerStats: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 18,
    padding: 13,
    borderRadius: 19,
    backgroundColor: "rgba(255,255,255,0.13)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
  },
  statBlock: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  statDivider: {
    width: 1,
    height: 30,
    backgroundColor: "rgba(255,255,255,0.18)",
    marginHorizontal: 8,
  },
  statIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  statValue: { color: WHITE, fontSize: 17, fontWeight: "900" },
  statLabel: {
    color: "#E2D5FF",
    fontSize: 10.5,
    fontWeight: "600",
    marginTop: 1,
  },

  body: { flex: 1, paddingHorizontal: 16, paddingTop: 14 },

  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: BORDER,
    backgroundColor: WHITE,
    paddingHorizontal: 14,
    marginBottom: 12,
    shadowColor: PURPLE_DARK,
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  searchInput: { flex: 1, height: 46, color: NAVY, fontSize: 14 },

  filterWrap: {
    height: 38,
    marginBottom: 10,
    justifyContent: "center",
  },
  filterPillsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingRight: 8,
  },
  pill: {
    height: 36,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: WHITE,
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: BORDER,
  },
  pillActive: {
    backgroundColor: PURPLE,
    borderColor: PURPLE,
  },
  pillText: {
    color: NAVY,
    fontSize: 12.5,
    fontWeight: "800",
  },
  pillTextActive: { color: WHITE },
  pillCountBadge: {
    minWidth: 20,
    height: 20,
    borderRadius: 7,
    paddingHorizontal: 5,
    backgroundColor: LAVENDER,
    alignItems: "center",
    justifyContent: "center",
  },
  pillCountBadgeActive: {
    backgroundColor: "rgba(255,255,255,0.22)",
  },
  pillCountText: {
    color: PURPLE,
    fontSize: 11,
    fontWeight: "900",
  },
  pillCountTextActive: {
    color: WHITE,
  },

  resultsBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  resultsText: {
    color: MUTED,
    fontSize: 11.5,
    fontWeight: "700",
  },
  resetFilterText: {
    color: PURPLE,
    fontSize: 11.5,
    fontWeight: "800",
  },

  staffCard: {
    backgroundColor: WHITE,
    borderRadius: 21,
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
  staffHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatarContainer: {
    position: "relative",
    width: 58,
    height: 58,
  },
  activeDot: {
    position: "absolute",
    right: -1,
    bottom: -1,
    width: 13,
    height: 13,
    borderRadius: 7,
    backgroundColor: "#10B981",
    borderWidth: 2,
    borderColor: WHITE,
  },
  avatar: {
    width: 58,
    height: 58,
    borderRadius: 19,
    backgroundColor: BG,
    borderWidth: 1.5,
    borderColor: "#E4DCFC",
  },
  avatarFallback: {
    width: 58,
    height: 58,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: "#DFD3FF",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitials: {
    color: PURPLE,
    fontSize: 19,
    fontWeight: "900",
  },
  staffName: {
    fontSize: 16,
    fontWeight: "900",
    color: NAVY,
    letterSpacing: -0.2,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 5,
  },
  roleBadge: {
    backgroundColor: LAVENDER,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 7,
  },
  roleBadgeText: {
    color: PURPLE,
    fontSize: 10.5,
    fontWeight: "800",
  },
  phoneInline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    flexShrink: 1,
  },
  staffPhone: {
    fontSize: 12,
    color: MUTED,
    fontWeight: "600",
    flexShrink: 1,
  },
  salaryRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 7,
  },
  salaryBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: GREEN_SOFT,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  salary: { fontSize: 12, fontWeight: "800", color: GREEN },
  holidayBadge: {
    backgroundColor: LAVENDER_SOFT,
    borderWidth: 1,
    borderColor: BORDER,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  holidayBadgeText: {
    color: NAVY,
    fontSize: 10.5,
    fontWeight: "700",
  },
  chevronCircle: {
    width: 32,
    height: 32,
    borderRadius: 11,
    backgroundColor: LAVENDER_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },

  contactActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 13,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: BORDER,
  },
  contactButton: {
    flex: 1,
    minHeight: 42,
    borderRadius: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 10,
  },
  callButton: {
    backgroundColor: LAVENDER,
    borderWidth: 1,
    borderColor: "#DDD0FF",
  },
  whatsappButton: { backgroundColor: WHATSAPP },
  contactButtonText: { fontSize: 13.5, fontWeight: "800" },
  disabledButton: {
    backgroundColor: "#F3F4F6",
    borderColor: "#E5E7EB",
    opacity: 0.75,
  },
  pressedButton: { opacity: 0.8, transform: [{ scale: 0.98 }] },

  empty: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingTop: 32,
    paddingBottom: 190,
  },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 24,
    backgroundColor: LAVENDER,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: "900",
    color: NAVY,
    textAlign: "center",
  },
  emptyText: {
    fontSize: 13,
    color: MUTED,
    textAlign: "center",
    lineHeight: 20,
    marginTop: 6,
  },
  emptyResetBtn: {
    marginTop: 14,
    backgroundColor: LAVENDER,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
  },
  emptyResetBtnText: {
    color: PURPLE,
    fontSize: 12.5,
    fontWeight: "800",
  },

  addButton: {
    position: "absolute",
    right: 18,
    borderRadius: 17,
    overflow: "hidden",
    shadowColor: PURPLE,
    shadowOpacity: 0.25,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 6,
    zIndex: 5,
  },
  addButtonGradient: {
    minHeight: 50,
    borderRadius: 17,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  addText: { color: WHITE, fontSize: 14, fontWeight: "900" },
});