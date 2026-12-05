import React, { useCallback, useMemo, useState } from "react";
import {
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
import { router, useFocusEffect } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import FloatingTabBar from "../components/FloatingTabBar";
import { supabase } from "../lib/supabase";
import AppAlert, { type AppAlertType } from "../components/AppAlert";

// ============================================================
// GYANDEEP ACADEMY — STANDARD UI PALETTE
// ============================================================

const PURPLE_DARK = "#44109D";
const PURPLE = "#611CD0";
const PURPLE_BRIGHT = "#4C02F7";
const LAVENDER = "#EDE7FF";
const NAVY = "#241344";
const BG = "#F3F3FF";
const WHITE = "#FFFFFF";
const TEXT = "#1F2937";
const MUTED = "#6B7280";
const BORDER = "#E8E3F5";
const GREEN = "#16845D";
const GREEN_SOFT = "#E7F8F0";
const RED = "#D94356";
const RED_SOFT = "#FFF0F2";

type Student = {
  id: string;
  institute_id: string;
  full_name: string;
  roll_number: string;
  phone: string | null;
  photo_path: string | null;
  status: string;
  class_id: string;
  className: string;
  batches: string[];
  fee_frequency?: string;
  fee_amount?: number;
};

type ClassOption = {
  id: string;
  name: string;
};

type BatchOption = {
  id: string;
  name: string;
};

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "S";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function formatFrequency(freq?: string): string {
  if (!freq) return "Fee";
  return freq
    .replace(/_/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

// ============================================================
// SKELETON LOADING
// ============================================================

function SkeletonBlock({ style }: { style?: object }) {
  return <View style={[skeletonStyles.block, style]} />;
}

function StudentSkeleton() {
  return (
    <View style={skeletonStyles.card}>
      <View style={skeletonStyles.studentRow}>
        <SkeletonBlock style={skeletonStyles.avatar} />

        <View style={skeletonStyles.details}>
          <SkeletonBlock style={skeletonStyles.name} />
          <SkeletonBlock style={skeletonStyles.meta} />
          <SkeletonBlock style={skeletonStyles.className} />
          <SkeletonBlock style={skeletonStyles.fee} />
        </View>

        <SkeletonBlock style={skeletonStyles.badge} />
      </View>

      <SkeletonBlock style={skeletonStyles.batch} />

      <View style={skeletonStyles.actions}>
        <SkeletonBlock style={skeletonStyles.actionButton} />
        <SkeletonBlock style={skeletonStyles.actionButton} />
      </View>
    </View>
  );
}

function StudentListSkeleton() {
  return (
    <View style={skeletonStyles.list}>
      {[0, 1, 2, 3].map((item) => (
        <StudentSkeleton key={item} />
      ))}
    </View>
  );
}

const skeletonStyles = StyleSheet.create({
  list: {
    gap: 12,
    paddingBottom: 160,
  },
  card: {
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 22,
    padding: 14,
  },
  studentRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  block: {
    backgroundColor: "#E8E3F5",
    borderRadius: 8,
  },
  avatar: {
    width: 68,
    height: 76,
    borderRadius: 18,
  },
  details: {
    flex: 1,
    minWidth: 0,
    gap: 8,
    paddingTop: 2,
  },
  name: {
    width: "80%",
    height: 16,
  },
  meta: {
    width: "58%",
    height: 12,
  },
  className: {
    width: "46%",
    height: 20,
  },
  fee: {
    width: "70%",
    height: 12,
  },
  badge: {
    width: 58,
    height: 24,
    borderRadius: 12,
  },
  batch: {
    width: "65%",
    height: 12,
    marginTop: 12,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 14,
  },
  actionButton: {
    flex: 1,
    height: 42,
    borderRadius: 13,
  },
});

// ============================================================
// STUDENTS SCREEN
// ============================================================

export default function StudentsScreen() {
  const insets = useSafeAreaInsets();

  const [rows, setRows] = useState<Student[]>([]);
  const [classes, setClasses] = useState<ClassOption[]>([]);
  const [batches, setBatches] = useState<BatchOption[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"active" | "inactive" | "all">(
    "active",
  );
  const [classFilter, setClassFilter] = useState("");
  const [batchFilter, setBatchFilter] = useState("");
  const [filters, setFilters] = useState(false);
  const [openTopFilter, setOpenTopFilter] = useState<
    "class" | "batch" | null
  >(null);
  const [previewStudent, setPreviewStudent] = useState<Student | null>(null);

  const [alert, setAlert] = useState<{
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

  const warn = (
    title: string,
    message: string,
    type: AppAlertType = "info",
  ) => {
    setAlert({ visible: true, title, message, type });
  };

  // ----------------------------------------------------------
  // LOAD STUDENTS AND RELATED DATA FROM SUPABASE
  // ----------------------------------------------------------

  const load = useCallback(async (showSkeleton = true) => {
    if (showSkeleton) setLoading(true);

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) throw authError;
      if (!user) throw new Error("Please sign in.");

      const { data: memberships, error: membershipError } = await supabase
        .from("institute_members")
        .select("institute_id")
        .eq("user_id", user.id);

      if (membershipError) throw membershipError;

      if (!memberships?.length) {
        throw new Error("Your account is not linked to an institute.");
      }

      if (memberships.length !== 1) {
        throw new Error("Select an active institute first.");
      }

      const instituteId = memberships[0].institute_id;

      const [studentResult, classResult, batchResult] = await Promise.all([
        supabase
          .from("institute_students")
          .select(
            "id,institute_id,full_name,roll_number,phone,photo_path,status,class_id",
          )
          .eq("institute_id", instituteId)
          .order("created_at", { ascending: false }),

        supabase
          .from("institute_classes")
          .select("id,name")
          .eq("institute_id", instituteId)
          .order("name"),

        supabase
          .from("institute_batches")
          .select("id,name")
          .eq("institute_id", instituteId)
          .eq("is_active", true)
          .order("name"),
      ]);

      if (studentResult.error) throw studentResult.error;
      if (classResult.error) throw classResult.error;
      if (batchResult.error) throw batchResult.error;

      const rawStudents = studentResult.data ?? [];
      const classData = classResult.data ?? [];
      const batchData = batchResult.data ?? [];

      setClasses(classData);
      setBatches(batchData);

      const studentIds = rawStudents.map((student) => student.id);

      let batchLinks: { student_id: string; batch_id: string }[] = [];
      let feeRows: {
        student_id: string;
        fee_frequency: string;
        fee_amount: number;
      }[] = [];

      if (studentIds.length > 0) {
        const [linkResult, feeResult] = await Promise.all([
          supabase
            .from("institute_student_batches")
            .select("student_id,batch_id")
            .in("student_id", studentIds),

          supabase
            .from("institute_student_fees")
            .select("student_id,fee_frequency,fee_amount")
            .eq("institute_id", instituteId),
        ]);

        if (linkResult.error) throw linkResult.error;
        if (feeResult.error) throw feeResult.error;

        batchLinks = linkResult.data ?? [];
        feeRows = feeResult.data ?? [];
      }

      const classNames = new Map(
        classData.map((item) => [item.id, item.name]),
      );

      const batchNames = new Map(
        batchData.map((item) => [item.id, item.name]),
      );

      const feeMap = new Map(feeRows.map((item) => [item.student_id, item]));

      const fullStudents: Student[] = await Promise.all(
        rawStudents.map(async (student) => {
          let photoUrl: string | null = null;

          if (student.photo_path) {
            const { data: photoData, error: photoError } =
              await supabase.storage
                .from("student-photos")
                .createSignedUrl(student.photo_path, 3600);

            if (!photoError) {
              photoUrl = photoData?.signedUrl ?? null;
            }
          }

          const fee = feeMap.get(student.id);

          return {
            ...student,
            photo_path: photoUrl,
            className: classNames.get(student.class_id) ?? "Class",
            batches: batchLinks
              .filter((link) => link.student_id === student.id)
              .map((link) => batchNames.get(link.batch_id))
              .filter((name): name is string => Boolean(name)),
            fee_frequency: fee?.fee_frequency,
            fee_amount:
              fee?.fee_amount == null ? undefined : Number(fee.fee_amount),
          };
        }),
      );

      setRows(fullStudents);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Please try again.";

      warn("Unable to load students", message, "error");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // ----------------------------------------------------------
  // SEARCH AND FILTERS
  // ----------------------------------------------------------

  const filtered = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();

    const selectedBatchName =
      batches.find((batch) => batch.id === batchFilter)?.name ?? "";

    return rows.filter((student) => {
      const matchesStatus = status === "all" || student.status === status;
      const matchesClass = !classFilter || student.class_id === classFilter;
      const matchesBatch =
        !batchFilter || student.batches.includes(selectedBatchName);

      const searchableText =
        `${student.full_name} ${student.roll_number} ${student.phone ?? ""}`.toLowerCase();

      const matchesQuery = searchableText.includes(normalizedQuery);

      return matchesStatus && matchesClass && matchesBatch && matchesQuery;
    });
  }, [rows, status, classFilter, batchFilter, batches, query]);

  const count = (value: string) =>
    rows.filter((student) => student.status === value).length;

  // ----------------------------------------------------------
  // PHONE AND WHATSAPP ACTIONS
  // ----------------------------------------------------------

  const contact = async (phone: string | null, kind: "tel" | "wa") => {
    if (!phone?.trim()) {
      warn("Phone unavailable", "No phone number is saved for this student.");
      return;
    }

    let digits = phone.replace(/\D/g, "");
    if (kind === "wa" && digits.length === 10) {
      digits = `91${digits}`;
    }

    const url =
      kind === "tel" ? `tel:${phone.trim()}` : `https://wa.me/${digits}`;

    try {
      await Linking.openURL(url);
    } catch {
      warn("Cannot open app", "No compatible app was found.");
    }
  };

  const hasActiveFilters = Boolean(classFilter || batchFilter || query.trim());

  // ----------------------------------------------------------
  // SCREEN UI
  // ----------------------------------------------------------

  return (
    <View style={styles.screen}>
      <StatusBar
        barStyle="light-content"
        backgroundColor={PURPLE_DARK}
        translucent={false}
      />

      {/* Purple gradient header */}
      <LinearGradient
        colors={[PURPLE, PURPLE_DARK, PURPLE_BRIGHT]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.top, { paddingTop: Math.max(insets.top, 12) + 12 }]}
      >
        <View style={styles.titleRow}>
          <View style={styles.headerText}>
            <Text style={styles.eyebrow}>GYANDEEP ACADEMY</Text>
            <Text style={styles.title}>Students</Text>
            <Text style={styles.headerSubtitle}>
              {rows.length} enrolled · Manage classes & batches
            </Text>
          </View>

          <TouchableOpacity
            style={styles.circle}
            onPress={() => router.push("/add-students")}
            accessibilityRole="button"
            accessibilityLabel="Add student"
            activeOpacity={0.8}
          >
            <Ionicons name="person-add" size={19} color={WHITE} />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.circle, filters && styles.circleActive]}
            onPress={() => setFilters((current) => !current)}
            accessibilityRole="button"
            accessibilityLabel="Toggle filters"
            activeOpacity={0.8}
          >
            <Ionicons
              name="options"
              size={20}
              color={filters ? PURPLE_DARK : WHITE}
            />
          </TouchableOpacity>
        </View>

        {/* Quick class and batch filters */}
        <View style={styles.topFilters}>
          <Pressable
            style={styles.topChip}
            onPress={() =>
              setOpenTopFilter((current) =>
                current === "batch" ? null : "batch",
              )
            }
          >
            <Ionicons name="layers" size={16} color={LAVENDER} />

            <Text style={styles.topChipText} numberOfLines={1}>
              {batches.find((batch) => batch.id === batchFilter)?.name ??
                "All Batches"}
            </Text>

            <Feather
              name={openTopFilter === "batch" ? "chevron-up" : "chevron-down"}
              size={16}
              color={WHITE}
            />
          </Pressable>

          <Pressable
            style={styles.topChip}
            onPress={() =>
              setOpenTopFilter((current) =>
                current === "class" ? null : "class",
              )
            }
          >
            <Ionicons name="school" size={16} color={LAVENDER} />

            <Text style={styles.topChipText} numberOfLines={1}>
              {classes.find((item) => item.id === classFilter)?.name ??
                "All Classes"}
            </Text>

            <Feather
              name={openTopFilter === "class" ? "chevron-up" : "chevron-down"}
              size={16}
              color={WHITE}
            />
          </Pressable>
        </View>

        {/* Dropdown menu */}
        {openTopFilter && (
          <View style={styles.topFilterMenu}>
            <ScrollView
              style={styles.topFilterOptions}
              nestedScrollEnabled
              keyboardShouldPersistTaps="handled"
            >
              {[
                {
                  id: "",
                  name:
                    openTopFilter === "batch" ? "All Batches" : "All Classes",
                },
                ...(openTopFilter === "batch" ? batches : classes),
              ].map((option) => (
                <Pressable
                  key={option.id || "all"}
                  style={styles.topFilterOption}
                  onPress={() => {
                    if (openTopFilter === "batch") {
                      setBatchFilter(option.id);
                    } else {
                      setClassFilter(option.id);
                    }
                    setOpenTopFilter(null);
                  }}
                >
                  <Text style={styles.topFilterOptionText}>{option.name}</Text>

                  {((openTopFilter === "batch" &&
                    batchFilter === option.id) ||
                    (openTopFilter === "class" &&
                      classFilter === option.id)) && (
                    <Ionicons
                      name="checkmark-circle"
                      size={18}
                      color={PURPLE}
                    />
                  )}
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}
      </LinearGradient>

      {/* Main content */}
      <View style={styles.body}>
        {/* Search */}
        <View style={styles.search}>
          <Ionicons name="search" size={18} color={MUTED} />

          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search by name, roll no. or phone…"
            placeholderTextColor="#9CA3AF"
            style={styles.searchInput}
            returnKeyType="search"
            accessibilityLabel="Search students"
          />

          {query.length > 0 && (
            <Pressable
              onPress={() => setQuery("")}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={19} color={MUTED} />
            </Pressable>
          )}
        </View>

        {/* Expanded filters */}
        {filters && (
          <View style={styles.filterBox}>
            <View style={styles.filterHeadingRow}>
              <Ionicons name="funnel" size={15} color={PURPLE} />
              <Text style={styles.filterHeading}>Filter students</Text>
              {hasActiveFilters ? (
                <Pressable
                  style={styles.clearFilters}
                  onPress={() => {
                    setClassFilter("");
                    setBatchFilter("");
                    setQuery("");
                  }}
                >
                  <Text style={styles.clearFiltersText}>Clear all</Text>
                </Pressable>
              ) : null}
            </View>

            <Text style={styles.filterTitle}>Class</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {[{ id: "", name: "All Classes" }, ...classes].map((item) => (
                <Pressable
                  key={item.id || "all-classes"}
                  onPress={() => setClassFilter(item.id)}
                  style={[
                    styles.filterChip,
                    classFilter === item.id && styles.filterOn,
                  ]}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      classFilter === item.id && styles.filterTextOn,
                    ]}
                  >
                    {item.name}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            <Text style={styles.filterTitle}>Batch</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {[{ id: "", name: "All Batches" }, ...batches].map((item) => (
                <Pressable
                  key={item.id || "all-batches"}
                  onPress={() => setBatchFilter(item.id)}
                  style={[
                    styles.filterChip,
                    batchFilter === item.id && styles.filterOn,
                  ]}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      batchFilter === item.id && styles.filterTextOn,
                    ]}
                  >
                    {item.name}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Status tabs */}
        <View style={styles.tabs}>
          {(["active", "inactive", "all"] as const).map((value) => {
            const activeTab = status === value;
            const tabIcon: React.ComponentProps<typeof Ionicons>["name"] =
              value === "active"
                ? "checkmark-circle"
                : value === "inactive"
                  ? "pause-circle"
                  : "people";

            return (
              <Pressable
                key={value}
                onPress={() => setStatus(value)}
                style={[styles.tab, activeTab && styles.tabOn]}
              >
                <Ionicons
                  name={tabIcon}
                  size={14}
                  color={activeTab ? WHITE : MUTED}
                />
                <Text style={[styles.tabText, activeTab && styles.tabTextOn]}>
                  {value === "active"
                    ? `Active (${count("active")})`
                    : value === "inactive"
                      ? `Inactive (${count("inactive")})`
                      : `All (${rows.length})`}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Skeleton, empty state, or student list */}
        {loading ? (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.skeletonContent}
          >
            <StudentListSkeleton />
          </ScrollView>
        ) : filtered.length === 0 ? (
          <View style={styles.center}>
            <View style={styles.emptyIcon}>
              <Ionicons name="people" size={32} color={PURPLE} />
            </View>

            <Text style={styles.emptyTitle}>No students found</Text>

            <Text style={styles.emptyText}>
              {rows.length
                ? "Try changing your search or filters."
                : "Add your first student to get started."}
            </Text>

            {rows.length === 0 && (
              <Pressable
                style={styles.addButton}
                onPress={() => router.push("/add-students")}
              >
                <Ionicons name="person-add" size={17} color={WHITE} />
                <Text style={styles.addText}>Add Student</Text>
              </Pressable>
            )}
          </View>
        ) : (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.studentList}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  void load(false);
                }}
                tintColor={PURPLE}
              />
            }
          >
            {filtered.map((student) => {
              const isActive = student.status === "active";
              const hasPhone = Boolean(student.phone?.trim());

              return (
                <Pressable
                  key={student.id}
                  style={({ pressed }) => [
                    styles.card,
                    pressed && styles.cardPressed,
                  ]}
                  onPress={() =>
                    router.push({
                      pathname: "/student-details",
                      params: { id: student.id },
                    })
                  }
                  accessibilityRole="button"
                  accessibilityLabel={`View ${student.full_name} details`}
                >
                  {/* Top Profile Row */}
                  <View style={styles.studentRow}>
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={(e) => {
                        e.stopPropagation();
                        setPreviewStudent(student);
                      }}
                      style={styles.avatarWrap}
                      accessibilityLabel={`Preview ${student.full_name}'s photo`}
                    >
                      {student.photo_path ? (
                        <Image
                          source={{ uri: student.photo_path }}
                          style={styles.avatar}
                          resizeMode="cover"
                        />
                      ) : (
                        <LinearGradient
                          colors={["#F2ECFF", "#DFD3FF"]}
                          style={styles.avatarEmpty}
                        >
                          <Text style={styles.avatarInitials}>
                            {getInitials(student.full_name)}
                          </Text>
                        </LinearGradient>
                      )}
                    </TouchableOpacity>

                    <View style={styles.studentDetails}>
                      <View style={styles.nameHeaderRow}>
                        <Text style={styles.name} numberOfLines={1}>
                          {student.full_name}
                        </Text>

                        <View
                          style={[
                            styles.badge,
                            isActive ? styles.active : styles.inactive,
                          ]}
                        >
                          <View
                            style={[
                              styles.badgeDot,
                              isActive
                                ? styles.activeDot
                                : styles.inactiveDot,
                            ]}
                          />
                          <Text
                            style={[
                              styles.badgeText,
                              !isActive && styles.inactiveBadgeText,
                            ]}
                          >
                            {isActive ? "Active" : "Inactive"}
                          </Text>
                        </View>
                      </View>

                      {/* Roll Number & Class Tag Row */}
                      <View style={styles.tagCluster}>
                        <View style={styles.rollPill}>
                          <Ionicons
                            name="id-card-outline"
                            size={12}
                            color={MUTED}
                          />
                          <Text style={styles.rollText}>
                            Roll {student.roll_number || "N/A"}
                          </Text>
                        </View>

                        <View style={styles.classPill}>
                          <Ionicons
                            name="school-outline"
                            size={12}
                            color={PURPLE}
                          />
                          <Text style={styles.className} numberOfLines={1}>
                            {student.className}
                          </Text>
                        </View>
                      </View>

                      {/* Phone & Fee Info */}
                      <View style={styles.infoLine}>
                        <Ionicons
                          name="call-outline"
                          size={13}
                          color={hasPhone ? NAVY : MUTED}
                        />
                        <Text
                          style={[
                            styles.infoText,
                            !hasPhone && { color: MUTED },
                          ]}
                          numberOfLines={1}
                        >
                          {hasPhone ? student.phone : "No phone number"}
                        </Text>
                      </View>

                      <View style={styles.infoLine}>
                        <Ionicons
                          name="wallet-outline"
                          size={13}
                          color={student.fee_amount != null ? GREEN : MUTED}
                        />
                        <Text
                          style={[
                            styles.feeText,
                            student.fee_amount != null && {
                              color: NAVY,
                              fontWeight: "700",
                            },
                          ]}
                          numberOfLines={1}
                        >
                          {student.fee_amount != null
                            ? `₹${Number(student.fee_amount).toLocaleString(
                                "en-IN",
                              )} · ${formatFrequency(student.fee_frequency)}`
                            : "Fee not configured"}
                        </Text>
                      </View>
                    </View>
                  </View>

                  {/* Batches Strip */}
                  {student.batches.length > 0 && (
                    <View style={styles.batchContainer}>
                      <Ionicons
                        name="layers-outline"
                        size={14}
                        color={PURPLE}
                      />
                      <Text style={styles.batchText} numberOfLines={1}>
                        {student.batches.join("  •  ")}
                      </Text>
                    </View>
                  )}

                  {/* Bottom Quick Action Bar */}
                  <View style={styles.actions}>
                    <TouchableOpacity
                      style={[styles.wa, !hasPhone && styles.actionDisabled]}
                      onPress={(event) => {
                        event.stopPropagation();
                        void contact(student.phone, "wa");
                      }}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={`WhatsApp ${student.full_name}`}
                    >
                      <Ionicons
                        name="logo-whatsapp"
                        size={16}
                        color={hasPhone ? GREEN : MUTED}
                      />
                      <Text
                        style={[
                          styles.waText,
                          !hasPhone && { color: MUTED },
                        ]}
                      >
                        WhatsApp
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.call, !hasPhone && styles.actionDisabled]}
                      onPress={(event) => {
                        event.stopPropagation();
                        void contact(student.phone, "tel");
                      }}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel={`Call ${student.full_name}`}
                    >
                      <Ionicons
                        name="call"
                        size={15}
                        color={hasPhone ? PURPLE : MUTED}
                      />
                      <Text
                        style={[
                          styles.callText,
                          !hasPhone && { color: MUTED },
                        ]}
                      >
                        Call
                      </Text>
                    </TouchableOpacity>

                    <View style={styles.profileChevron}>
                      <Feather name="chevron-right" size={18} color={PURPLE} />
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </View>

      {/* Persistent bottom navigation */}
      <FloatingTabBar />

      {/* Floating add button */}
      {!loading && rows.length > 0 && (
        <TouchableOpacity
          style={styles.fab}
          onPress={() => router.push("/add-students")}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Add a student"
        >
          <Ionicons name="person-add" size={18} color={WHITE} />
          <Text style={styles.fabText}>Add Student</Text>
        </TouchableOpacity>
      )}

      {/* Student Photo Preview Popup */}
      <Modal
        visible={Boolean(previewStudent)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewStudent(null)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setPreviewStudent(null)}
        >
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <TouchableOpacity
              style={styles.modalClose}
              onPress={() => setPreviewStudent(null)}
            >
              <Ionicons name="close" size={20} color={NAVY} />
            </TouchableOpacity>

            <LinearGradient
              colors={[PURPLE, PURPLE_DARK, PURPLE_BRIGHT]}
              style={styles.modalPhotoFrame}
            >
              {previewStudent?.photo_path ? (
                <Image
                  source={{ uri: previewStudent.photo_path }}
                  style={styles.modalPhoto}
                  resizeMode="cover"
                />
              ) : (
                <View style={styles.modalPhotoFallback}>
                  <Text style={styles.modalInitials}>
                    {getInitials(previewStudent?.full_name ?? "S")}
                  </Text>
                </View>
              )}
            </LinearGradient>

            <Text style={styles.modalName}>
              {previewStudent?.full_name}
            </Text>
            <Text style={styles.modalSub}>
              Roll {previewStudent?.roll_number || "N/A"} ·{" "}
              {previewStudent?.className}
            </Text>

            <TouchableOpacity
              style={styles.modalPrimaryBtn}
              onPress={() => {
                const id = previewStudent?.id;
                setPreviewStudent(null);
                if (id) {
                  router.push({
                    pathname: "/student-details",
                    params: { id },
                  });
                }
              }}
            >
              <Ionicons name="person-circle-outline" size={19} color={WHITE} />
              <Text style={styles.modalPrimaryText}>Open Full Profile</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>

      <AppAlert
        visible={alert.visible}
        title={alert.title}
        message={alert.message}
        type={alert.type}
        onConfirm={() =>
          setAlert((current) => ({ ...current, visible: false }))
        }
        onCancel={() =>
          setAlert((current) => ({ ...current, visible: false }))
        }
      />
    </View>
  );
}

// ============================================================
// STYLES
// ============================================================

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: BG,
  },

  top: {
    paddingHorizontal: 18,
    paddingBottom: 18,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    overflow: "hidden",
  },

  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 16,
  },

  headerText: {
    flex: 1,
    minWidth: 0,
  },

  eyebrow: {
    color: LAVENDER,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.5,
    marginBottom: 3,
  },

  title: {
    color: WHITE,
    fontSize: 25,
    fontWeight: "900",
  },

  headerSubtitle: {
    color: "#F3EFFF",
    fontSize: 11.5,
    marginTop: 2,
  },

  circle: {
    width: 41,
    height: 41,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.26)",
    alignItems: "center",
    justifyContent: "center",
  },

  circleActive: {
    backgroundColor: WHITE,
    borderColor: WHITE,
  },

  topFilters: {
    flexDirection: "row",
    gap: 10,
  },

  topChip: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },

  topChipText: {
    flex: 1,
    color: WHITE,
    fontWeight: "700",
    fontSize: 12.5,
  },

  topFilterMenu: {
    backgroundColor: WHITE,
    borderRadius: 15,
    marginTop: 10,
    overflow: "hidden",
  },

  topFilterOptions: {
    maxHeight: 220,
  },

  topFilterOption: {
    minHeight: 44,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: BORDER,
  },

  topFilterOptionText: {
    color: TEXT,
    fontSize: 14,
    fontWeight: "600",
  },

  body: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 14,
  },

  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    paddingHorizontal: 13,
    backgroundColor: WHITE,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: BORDER,
    marginBottom: 11,
  },

  searchInput: {
    flex: 1,
    minHeight: 44,
    color: TEXT,
    fontSize: 13.5,
  },

  filterBox: {
    backgroundColor: WHITE,
    padding: 13,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: BORDER,
    marginBottom: 11,
    gap: 6,
  },

  filterHeadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginBottom: 2,
  },

  filterHeading: {
    flex: 1,
    color: NAVY,
    fontSize: 13,
    fontWeight: "900",
  },

  clearFilters: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    backgroundColor: LAVENDER,
    borderRadius: 8,
  },

  clearFiltersText: {
    color: PURPLE,
    fontSize: 11,
    fontWeight: "800",
  },

  filterTitle: {
    fontSize: 11.5,
    fontWeight: "800",
    color: MUTED,
    marginTop: 4,
  },

  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: BORDER,
    marginRight: 7,
    marginVertical: 4,
    backgroundColor: WHITE,
  },

  filterOn: {
    backgroundColor: PURPLE,
    borderColor: PURPLE,
  },

  filterChipText: {
    fontSize: 12,
    color: MUTED,
    fontWeight: "700",
  },

  filterTextOn: {
    color: WHITE,
  },

  tabs: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 13,
  },

  tab: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 14,
    paddingHorizontal: 6,
    paddingVertical: 9,
  },

  tabOn: {
    backgroundColor: PURPLE,
    borderColor: PURPLE,
  },

  tabText: {
    fontSize: 11.5,
    color: MUTED,
    fontWeight: "800",
  },

  tabTextOn: {
    color: WHITE,
  },

  skeletonContent: {
    paddingBottom: 160,
  },

  studentList: {
    paddingBottom: 165,
    gap: 12,
  },

  // Enhanced Student Card
  card: {
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 22,
    padding: 14,
    shadowColor: PURPLE_DARK,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },

  cardPressed: {
    opacity: 0.94,
  },

  studentRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },

  avatarWrap: {
    width: 68,
    height: 76,
    borderRadius: 18,
    overflow: "hidden",
    borderWidth: 1.5,
    borderColor: "#DFD5FA",
    backgroundColor: LAVENDER,
  },

  avatar: {
    width: "100%",
    height: "100%",
  },

  avatarEmpty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },

  avatarInitials: {
    color: PURPLE,
    fontSize: 22,
    fontWeight: "900",
  },

  studentDetails: {
    flex: 1,
    minWidth: 0,
  },

  nameHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },

  name: {
    flex: 1,
    fontSize: 16,
    fontWeight: "900",
    color: NAVY,
  },

  tagCluster: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 6,
  },

  rollPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#F3F4F6",
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 3.5,
  },

  rollText: {
    fontSize: 11,
    fontWeight: "700",
    color: TEXT,
  },

  classPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: LAVENDER,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    maxWidth: "62%",
  },

  className: {
    fontSize: 11,
    color: PURPLE,
    fontWeight: "800",
    flexShrink: 1,
  },

  infoLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 6,
  },

  infoText: {
    flex: 1,
    fontSize: 12,
    color: NAVY,
    fontWeight: "600",
  },

  feeText: {
    flex: 1,
    fontSize: 11.5,
    color: MUTED,
  },

  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },

  active: {
    backgroundColor: GREEN_SOFT,
  },

  inactive: {
    backgroundColor: RED_SOFT,
  },

  badgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },

  activeDot: {
    backgroundColor: GREEN,
  },

  inactiveDot: {
    backgroundColor: RED,
  },

  badgeText: {
    fontSize: 10,
    fontWeight: "800",
    color: GREEN,
  },

  inactiveBadgeText: {
    color: RED,
  },

  batchContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: "#F8F6FF",
    borderWidth: 1,
    borderColor: "#ECE6FF",
    borderRadius: 11,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginTop: 11,
  },

  batchText: {
    flex: 1,
    fontSize: 11.5,
    color: NAVY,
    fontWeight: "700",
  },

  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    marginTop: 12,
  },

  wa: {
    flex: 1,
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    borderRadius: 12,
    backgroundColor: GREEN_SOFT,
    borderWidth: 1,
    borderColor: "#C8ECDA",
  },

  waText: {
    color: GREEN,
    fontSize: 12,
    fontWeight: "900",
  },

  call: {
    flex: 1,
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    borderRadius: 12,
    backgroundColor: "#F3EFFF",
    borderWidth: 1,
    borderColor: "#DDD1FF",
  },

  callText: {
    color: PURPLE,
    fontSize: 12,
    fontWeight: "900",
  },

  actionDisabled: {
    opacity: 0.55,
  },

  profileChevron: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: BG,
    borderWidth: 1,
    borderColor: BORDER,
    alignItems: "center",
    justifyContent: "center",
  },

  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },

  emptyIcon: {
    width: 68,
    height: 68,
    borderRadius: 22,
    backgroundColor: LAVENDER,
    alignItems: "center",
    justifyContent: "center",
  },

  emptyTitle: {
    fontSize: 18,
    fontWeight: "900",
    color: NAVY,
    marginTop: 14,
  },

  emptyText: {
    fontSize: 13,
    color: MUTED,
    marginTop: 8,
    textAlign: "center",
    lineHeight: 19,
  },

  addButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    backgroundColor: PURPLE,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 13,
    marginTop: 16,
  },

  addText: {
    color: WHITE,
    fontWeight: "800",
    fontSize: 13,
  },

  fab: {
    position: "absolute",
    right: 18,
    bottom: 102,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: PURPLE,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 24,
    elevation: 6,
    shadowColor: PURPLE_DARK,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.28,
    shadowRadius: 8,
  },

  fabText: {
    color: WHITE,
    fontSize: 13,
    fontWeight: "900",
  },

  // Photo Preview Modal
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(24, 12, 48, 0.68)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  modalCard: {
    width: "100%",
    maxWidth: 340,
    borderRadius: 28,
    backgroundColor: WHITE,
    padding: 22,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E7E0FA",
  },
  modalClose: {
    position: "absolute",
    top: 13,
    right: 13,
    zIndex: 2,
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: "#F4F1FC",
    alignItems: "center",
    justifyContent: "center",
  },
  modalPhotoFrame: {
    width: 176,
    height: 192,
    borderRadius: 28,
    padding: 4,
    marginTop: 10,
  },
  modalPhoto: {
    width: "100%",
    height: "100%",
    borderRadius: 24,
    backgroundColor: LAVENDER,
  },
  modalPhotoFallback: {
    width: "100%",
    height: "100%",
    borderRadius: 24,
    backgroundColor: LAVENDER,
    alignItems: "center",
    justifyContent: "center",
  },
  modalInitials: {
    color: PURPLE,
    fontSize: 44,
    fontWeight: "900",
  },
  modalName: {
    color: NAVY,
    fontSize: 19,
    fontWeight: "900",
    marginTop: 16,
    textAlign: "center",
  },
  modalSub: {
    color: MUTED,
    fontSize: 12.5,
    fontWeight: "600",
    marginTop: 4,
  },
  modalPrimaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    width: "100%",
    backgroundColor: PURPLE,
    paddingVertical: 14,
    borderRadius: 14,
    marginTop: 18,
  },
  modalPrimaryText: {
    color: WHITE,
    fontSize: 13.5,
    fontWeight: "900",
  },
});