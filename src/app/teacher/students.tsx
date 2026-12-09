import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Animated,
  Easing,
  Image,
  Linking,
  Modal,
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

const PURPLE = "#611CD0";
const PURPLE_DARK = "#44109D";
const NAVY = "#241344";
const LAVENDER = "#EDE7FF";
const BG = "#F6F3FF";
const MUTED = "#6B7280";
const WHITE = "#FFFFFF";
const BORDER = "#E8E0F7";
const PINK = "#E94D88";
const PINK_DARK = "#C82D69";
const PINK_SOFT = "#FCE8F1";
const GREEN = "#159A82";
const SKELETON_BASE = "#EAE4F8";
const SKELETON_HIGHLIGHT = "#F7F4FF";
const HEADER_GRADIENT = ["#D93877", "#8B1EC4", PURPLE_DARK] as const;

type Teacher = {
  institute_id: string;
  full_name: string;
  staff_id: string | null;
};

type Student = {
  id: string;
  full_name: string;
  roll_number: string | number | null;
  photo_path: string | null;
  class_id: string | null;
  status: string | null;
  phone?: string | null;
  school_name?: string | null;
  father_name?: string | null;
  blood_group?: string | null;
  address?: string | null;
  photo_url?: string | null;
};

type InstituteClass = {
  id: string;
  name: string;
};

function rollSort(a: Student, b: Student) {
  const left = String(a.roll_number ?? "").trim();
  const right = String(b.roll_number ?? "").trim();
  const leftNumber = Number(left);
  const rightNumber = Number(right);

  if (
    left &&
    right &&
    Number.isFinite(leftNumber) &&
    Number.isFinite(rightNumber)
  ) {
    return leftNumber - rightNumber || a.full_name.localeCompare(b.full_name);
  }

  return (
    left.localeCompare(right, undefined, {
      numeric: true,
      sensitivity: "base",
    }) || a.full_name.localeCompare(b.full_name)
  );
}

function initials(name: string) {
  return (
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "S"
  );
}

function getPublicStudentPhoto(pathValue: string | null, instituteId: string) {
  if (!pathValue?.trim()) return null;
  const raw = pathValue.trim();

  if (/^https?:\/\//i.test(raw)) {
    try {
      const parsed = new URL(raw);
      const markers = [
        "/storage/v1/object/public/student-photos/",
        "/storage/v1/object/sign/student-photos/",
        "/storage/v1/object/authenticated/student-photos/",
      ];
      const marker = markers.find((item) => parsed.pathname.includes(item));
      if (!marker) return raw;

      let objectPath = decodeURIComponent(
        parsed.pathname.slice(parsed.pathname.indexOf(marker) + marker.length),
      )
        .replace(/^\/+/, "")
        .replace(/^student-photos\/+/, "");

      if (!objectPath.startsWith(`${instituteId}/`)) {
        objectPath = `${instituteId}/${objectPath}`;
      }

      return supabase.storage.from("student-photos").getPublicUrl(objectPath)
        .data.publicUrl;
    } catch {
      return null;
    }
  }

  let objectPath = decodeURIComponent(raw.split("?")[0])
    .replace(/^\/+/, "")
    .replace(/^student-photos\/+/, "");

  if (!objectPath.startsWith(`${instituteId}/`)) {
    objectPath = `${instituteId}/${objectPath}`;
  }

  return supabase.storage.from("student-photos").getPublicUrl(objectPath).data
    .publicUrl;
}

function normalizePhone(value: string | null | undefined) {
  const digits = (value ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) {
    return `91${digits.slice(1)}`;
  }
  return digits;
}

async function openCall(phone: string | null | undefined) {
  const number = normalizePhone(phone);
  if (!number) {
    Alert.alert(
      "Phone number unavailable",
      "No phone number has been saved for this student.",
    );
    return;
  }
  await Linking.openURL(`tel:+${number}`);
}

async function openWhatsApp(
  phone: string | null | undefined,
  studentName: string,
) {
  const number = normalizePhone(phone);
  if (!number) {
    Alert.alert(
      "Phone number unavailable",
      "No phone number has been saved for this student.",
    );
    return;
  }
  const message = `Hello, I am contacting you regarding ${studentName} from the institute.`;
  await Linking.openURL(
    `https://wa.me/${number}?text=${encodeURIComponent(message)}`,
  );
}

function StudentsSkeleton({ bottomInset }: { bottomInset: number }) {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const loop = Animated.loop(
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
    loop.start();
    return () => loop.stop();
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
      style={styles.body}
      scrollEnabled={false}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{
        paddingBottom: Math.max(bottomInset, 16) + 24,
      }}
    >
      <View style={styles.classSection}>
        <View style={styles.compactHeading}>
          {renderBone({ width: 112, height: 15, borderRadius: 6 })}
          {renderBone({ width: 68, height: 22, borderRadius: 9 })}
        </View>
        <View style={styles.skeletonChipRow}>
          {[74, 96, 88, 92].map((w, idx) =>
            renderBone({ width: w, height: 36, borderRadius: 999, key: idx }),
          )}
        </View>
      </View>

      <View style={styles.listHeading}>
        <View style={{ gap: 5 }}>
          {renderBone({ width: 120, height: 18, borderRadius: 6 })}
          {renderBone({ width: 96, height: 12, borderRadius: 5 })}
        </View>
        {renderBone({ width: 64, height: 22, borderRadius: 9 })}
      </View>

      {renderBone({
        height: 46,
        borderRadius: 14,
        marginHorizontal: 18,
        marginBottom: 12,
      })}

      <View style={styles.studentList}>
        {[0, 1, 2, 3].map((idx) => (
          <View key={idx} style={styles.studentCard}>
            <View style={styles.studentMainRow}>
              {renderBone({ width: 54, height: 54, borderRadius: 17 })}
              <View style={{ flex: 1, gap: 7 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  {renderBone({ width: "56%", height: 15, borderRadius: 6 })}
                  {renderBone({ width: 34, height: 18, borderRadius: 6 })}
                </View>
                {renderBone({ width: "44%", height: 12, borderRadius: 5 })}
                {renderBone({ width: "38%", height: 12, borderRadius: 5 })}
              </View>
              {renderBone({ width: 52, height: 22, borderRadius: 8 })}
            </View>
            <View style={styles.contactActions}>
              {renderBone({ flex: 1, height: 38, borderRadius: 12 })}
              {renderBone({ flex: 1, height: 38, borderRadius: 12 })}
            </View>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

export default function TeacherStudentsScreen() {
  const insets = useSafeAreaInsets();

  const [teacher, setTeacher] = useState<Teacher | null>(null);
  const [classes, setClasses] = useState<InstituteClass[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [selectedClassId, setSelectedClassId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [failedPhotos, setFailedPhotos] = useState<Record<string, boolean>>({});

  const load = useCallback(async () => {
    setError("");

    try {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();
      if (authError) throw authError;

      if (!authData.user) {
        router.replace("/teacher/teacher-login" as never);
        return;
      }

      const { data: member, error: memberError } = await supabase
        .from("institute_team_members")
        .select("institute_id,full_name,staff_id,role,is_active")
        .eq("user_id", authData.user.id)
        .eq("role", "teacher")
        .eq("is_active", true)
        .maybeSingle();

      if (memberError) throw memberError;
      if (!member) {
        throw new Error("No active teacher profile is linked to this login.");
      }

      setTeacher(member as Teacher);

      const { data: classRows, error: classError } = await supabase
        .from("institute_classes")
        .select("id,name")
        .eq("institute_id", member.institute_id)
        .order("name", { ascending: true });

      if (classError) throw classError;
      setClasses((classRows ?? []) as InstituteClass[]);

      const { data: studentRows, error: studentError } = await supabase
        .from("institute_students")
        .select(
          "id,full_name,roll_number,school_name,phone,father_name,blood_group,address,photo_path,class_id,status",
        )
        .eq("institute_id", member.institute_id)
        .order("full_name", { ascending: true });

      if (studentError) throw studentError;

      const enriched = ((studentRows ?? []) as Student[])
        .map((student) => ({
          ...student,
          photo_url: getPublicStudentPhoto(
            student.photo_path,
            member.institute_id,
          ),
        }))
        .sort(rollSort);

      setStudents(enriched);
      setFailedPhotos({});
    } catch (e) {
      console.error("[teacher-students] Load failed:", e);
      setError(e instanceof Error ? e.message : "Unable to load students.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredStudents = useMemo(() => {
    const term = search.trim().toLowerCase();

    return students
      .filter(
        (student) => !selectedClassId || student.class_id === selectedClassId,
      )
      .filter((student) => {
        if (!term) return true;
        return (
          student.full_name.toLowerCase().includes(term) ||
          String(student.roll_number ?? "")
            .toLowerCase()
            .includes(term)
        );
      })
      .sort(rollSort);
  }, [students, selectedClassId, search]);

  const selectedClassName = selectedClassId
    ? (classes.find((item) => item.id === selectedClassId)?.name ??
      "Selected class")
    : "All students";

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor={PINK_DARK} />

      <LinearGradient
        colors={HEADER_GRADIENT}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 10 }]}
      >
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => router.back()}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Feather name="arrow-left" size={20} color={WHITE} />
          </TouchableOpacity>

          <View style={styles.headerText}>
            <Text style={styles.eyebrow}>TEACHER PORTAL</Text>
            <Text style={styles.title}>Students</Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {teacher?.full_name
                ? `Welcome, ${teacher.full_name}`
                : "Student directory"}
            </Text>
          </View>

          <View style={styles.headerIcon}>
            <Feather name="users" size={20} color={WHITE} />
          </View>
        </View>

        <View style={styles.summaryCard}>
          <View style={styles.summaryIcon}>
            <Feather name="user-check" size={19} color={PINK_DARK} />
          </View>

          <View style={styles.summaryCopy}>
            <Text style={styles.summaryLabel}>{selectedClassName}</Text>
            <Text style={styles.summaryNumber}>
              {loading
                ? "Loading…"
                : `${filteredStudents.length} ${filteredStudents.length === 1 ? "student" : "students"}`}
            </Text>
          </View>

          <View style={styles.summaryTotal}>
            <Text style={styles.summaryTotalNumber}>
              {loading ? "—" : students.length}
            </Text>
            <Text style={styles.summaryTotalLabel}>TOTAL</Text>
          </View>
        </View>
      </LinearGradient>

      {loading ? (
        <StudentsSkeleton bottomInset={insets.bottom} />
      ) : (
        <ScrollView
          style={styles.body}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void load();
              }}
              tintColor={PINK}
            />
          }
          contentContainerStyle={{
            paddingBottom: Math.max(insets.bottom, 16) + 24,
          }}
        >
          {/* Compact Browse by Class Pills */}
          <View style={styles.classSection}>
            <View style={styles.compactHeading}>
              <Text style={styles.compactTitle}>Browse by class</Text>
              <Text style={styles.countPill}>{classes.length} classes</Text>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.classChipRow}
            >
              <TouchableOpacity
                style={[
                  styles.classChip,
                  !selectedClassId && styles.classChipSelected,
                ]}
                onPress={() => setSelectedClassId(null)}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ selected: !selectedClassId }}
              >
                <Feather
                  name="layers"
                  size={13}
                  color={!selectedClassId ? WHITE : PINK_DARK}
                />
                <Text
                  style={[
                    styles.classChipText,
                    !selectedClassId && styles.classChipTextSelected,
                  ]}
                >
                  All
                </Text>
                <View
                  style={[
                    styles.classChipCount,
                    !selectedClassId && styles.classChipCountSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.classChipCountText,
                      !selectedClassId && styles.classChipCountTextSelected,
                    ]}
                  >
                    {students.length}
                  </Text>
                </View>
              </TouchableOpacity>

              {classes.map((item) => {
                const active = selectedClassId === item.id;
                const count = students.filter(
                  (student) => student.class_id === item.id,
                ).length;

                return (
                  <TouchableOpacity
                    key={item.id}
                    style={[
                      styles.classChip,
                      active && styles.classChipSelected,
                    ]}
                    onPress={() => setSelectedClassId(active ? null : item.id)}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Feather
                      name="book-open"
                      size={13}
                      color={active ? WHITE : PURPLE}
                    />
                    <Text
                      style={[
                        styles.classChipText,
                        active && styles.classChipTextSelected,
                      ]}
                      numberOfLines={1}
                    >
                      {item.name}
                    </Text>
                    <View
                      style={[
                        styles.classChipCount,
                        active && styles.classChipCountSelected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.classChipCountText,
                          active && styles.classChipCountTextSelected,
                        ]}
                      >
                        {count}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {/* Search & Student List */}
          <View style={styles.listHeading}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>{selectedClassName}</Text>
              <Text style={styles.sectionCaption}>Sorted by roll number</Text>
            </View>

            <Text style={styles.countPill}>{filteredStudents.length} shown</Text>
          </View>

          <View style={styles.searchBox}>
            <Feather name="search" size={17} color={PURPLE} />

            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search name or roll number"
              placeholderTextColor="#9CA3AF"
              style={styles.searchInput}
              returnKeyType="search"
              accessibilityLabel="Search students by name or roll number"
            />

            {search.length > 0 ? (
              <TouchableOpacity
                onPress={() => setSearch("")}
                accessibilityLabel="Clear search"
              >
                <Feather name="x-circle" size={17} color={MUTED} />
              </TouchableOpacity>
            ) : null}
          </View>

          {error ? (
            <View style={styles.errorCard}>
              <Feather name="alert-circle" size={20} color="#C94F5B" />
              <View style={{ flex: 1 }}>
                <Text style={styles.errorTitle}>Could not load students</Text>
                <Text style={styles.errorText}>{error}</Text>
                <TouchableOpacity
                  onPress={() => {
                    setLoading(true);
                    void load();
                  }}
                  style={styles.retryButton}
                >
                  <Text style={styles.retryText}>Try again</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : filteredStudents.length === 0 ? (
            <View style={styles.emptyState}>
              <View style={styles.emptyIcon}>
                <Feather name="users" size={26} color={PINK_DARK} />
              </View>
              <Text style={styles.emptyTitle}>No students found</Text>
              <Text style={styles.emptyText}>
                {search
                  ? "Try a different name or roll number."
                  : "There are no students matching this filter."}
              </Text>
            </View>
          ) : (
            <View style={styles.studentList}>
              {filteredStudents.map((student) => {
                const className =
                  classes.find((item) => item.id === student.class_id)?.name ??
                  "Class not assigned";
                const showPhoto =
                  !!student.photo_url && !failedPhotos[student.id];
                const hasPhone = Boolean(normalizePhone(student.phone));
                const rollLabel =
                  student.roll_number === null || student.roll_number === ""
                    ? "—"
                    : String(student.roll_number);
                const statusLabel = String(
                  student.status ?? "Status unavailable",
                ).replaceAll("_", " ");

                return (
                  <View key={student.id} style={styles.studentCard}>
                    <TouchableOpacity
                      style={styles.studentMainRow}
                      onPress={() => setSelectedStudent(student)}
                      activeOpacity={0.78}
                      accessibilityRole="button"
                      accessibilityLabel={`View details for ${student.full_name}`}
                    >
                      <View style={styles.avatarWrap}>
                        <View style={styles.avatar}>
                          {showPhoto ? (
                            <Image
                              source={{ uri: student.photo_url! }}
                              style={styles.avatarImage}
                              onError={() =>
                                setFailedPhotos((current) => ({
                                  ...current,
                                  [student.id]: true,
                                }))
                              }
                            />
                          ) : (
                            <Text style={styles.avatarInitials}>
                              {initials(student.full_name)}
                            </Text>
                          )}
                        </View>
                      </View>

                      <View style={styles.studentInfo}>
                        <View style={styles.nameRow}>
                          <Text style={styles.studentName} numberOfLines={1}>
                            {student.full_name}
                          </Text>
                          <View style={styles.rollChip}>
                            <Feather name="hash" size={10} color={PINK_DARK} />
                            <Text style={styles.rollChipText}>{rollLabel}</Text>
                          </View>
                        </View>

                        <View style={styles.metaLine}>
                          <Feather name="book-open" size={11.5} color={PURPLE} />
                          <Text style={styles.studentClass} numberOfLines={1}>
                            {className}
                          </Text>
                        </View>

                        <View style={styles.metaLine}>
                          <Feather name="phone" size={11.5} color={MUTED} />
                          <Text style={styles.studentPhone} numberOfLines={1}>
                            {student.phone?.trim() || "No phone saved"}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.rightMeta}>
                        <View style={styles.studentStatus}>
                          <View style={styles.statusDot} />
                          <Text style={styles.statusText} numberOfLines={1}>
                            {statusLabel}
                          </Text>
                        </View>
                        <Feather
                          name="chevron-right"
                          size={16}
                          color={MUTED}
                        />
                      </View>
                    </TouchableOpacity>

                    <View style={styles.contactActions}>
                      <TouchableOpacity
                        style={[
                          styles.contactButton,
                          styles.callButton,
                          !hasPhone && styles.contactButtonDisabled,
                        ]}
                        onPress={() => void openCall(student.phone)}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel={`Call ${student.full_name}`}
                      >
                        <Feather
                          name="phone-call"
                          size={14}
                          color={hasPhone ? WHITE : MUTED}
                        />
                        <Text
                          style={[
                            styles.contactButtonText,
                            !hasPhone && styles.contactButtonTextDisabled,
                          ]}
                        >
                          Call
                        </Text>
                      </TouchableOpacity>

                      <TouchableOpacity
                        style={[
                          styles.contactButton,
                          styles.whatsappButton,
                          !hasPhone && styles.contactButtonDisabled,
                        ]}
                        onPress={() =>
                          void openWhatsApp(student.phone, student.full_name)
                        }
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityLabel={`WhatsApp ${student.full_name}`}
                      >
                        <Ionicons
                          name="logo-whatsapp"
                          size={15}
                          color={hasPhone ? WHITE : MUTED}
                        />
                        <Text
                          style={[
                            styles.contactButtonText,
                            !hasPhone && styles.contactButtonTextDisabled,
                          ]}
                        >
                          WhatsApp
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </ScrollView>
      )}

      {/* Student Details Modal */}
      <Modal
        visible={selectedStudent !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setSelectedStudent(null)}
      >
        <View style={styles.modalOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setSelectedStudent(null)}
            accessibilityLabel="Close student details"
          />
          <View style={styles.studentModal} accessibilityViewIsModal>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalEyebrow}>STUDENT PROFILE</Text>
                <Text style={styles.modalTitle}>Student details</Text>
              </View>
              <TouchableOpacity
                onPress={() => setSelectedStudent(null)}
                style={styles.modalCloseButton}
                accessibilityRole="button"
                accessibilityLabel="Close student details"
              >
                <Feather name="x" size={20} color={NAVY} />
              </TouchableOpacity>
            </View>

            {selectedStudent ? (
              <>
                <View style={styles.modalProfile}>
                  <View style={styles.modalAvatar}>
                    {selectedStudent.photo_url &&
                    !failedPhotos[selectedStudent.id] ? (
                      <Image
                        source={{ uri: selectedStudent.photo_url }}
                        style={styles.modalAvatarImage}
                        onError={() =>
                          setFailedPhotos((current) => ({
                            ...current,
                            [selectedStudent.id]: true,
                          }))
                        }
                      />
                    ) : (
                      <Text style={styles.modalAvatarInitials}>
                        {initials(selectedStudent.full_name)}
                      </Text>
                    )}
                  </View>

                  <Text style={styles.modalStudentName}>
                    {selectedStudent.full_name}
                  </Text>

                  <Text style={styles.modalStudentClass}>
                    {classes.find(
                      (item) => item.id === selectedStudent.class_id,
                    )?.name ?? "Class not assigned"}
                  </Text>

                  <View style={styles.modalStatusPill}>
                    <View style={styles.statusDot} />
                    <Text style={styles.statusText}>
                      {String(
                        selectedStudent.status ?? "Status unavailable",
                      ).replaceAll("_", " ")}
                    </Text>
                  </View>
                </View>

                <ScrollView
                  style={styles.detailsScroll}
                  showsVerticalScrollIndicator={false}
                  nestedScrollEnabled
                >
                  <View style={styles.detailsList}>
                    <DetailRow
                      icon="hash"
                      label="Roll number"
                      value={
                        selectedStudent.roll_number == null ||
                        selectedStudent.roll_number === ""
                          ? "Not provided"
                          : String(selectedStudent.roll_number)
                      }
                    />
                    <DetailRow
                      icon="award"
                      label="School name"
                      value={selectedStudent.school_name?.trim() || "Not provided"}
                    />
                    <DetailRow
                      icon="phone"
                      label="Phone number"
                      value={selectedStudent.phone?.trim() || "Not provided"}
                    />
                    <DetailRow
                      icon="user"
                      label="Father's name"
                      value={selectedStudent.father_name?.trim() || "Not provided"}
                    />
                    <DetailRow
                      icon="heart"
                      label="Blood group"
                      value={selectedStudent.blood_group?.trim() || "Not provided"}
                    />
                    <DetailRow
                      icon="map-pin"
                      label="Address"
                      value={selectedStudent.address?.trim() || "Not provided"}
                    />
                    <DetailRow
                      icon="book-open"
                      label="Class"
                      value={
                        classes.find(
                          (item) => item.id === selectedStudent.class_id,
                        )?.name ?? "Class not assigned"
                      }
                    />
                    <DetailRow
                      icon="check-circle"
                      label="Status"
                      value={String(
                        selectedStudent.status ?? "Status unavailable",
                      ).replaceAll("_", " ")}
                    />
                  </View>
                </ScrollView>

                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={[
                      styles.modalActionButton,
                      styles.callButton,
                      !normalizePhone(selectedStudent.phone) &&
                        styles.contactButtonDisabled,
                    ]}
                    onPress={() => void openCall(selectedStudent.phone)}
                    activeOpacity={0.8}
                  >
                    <Feather
                      name="phone-call"
                      size={15}
                      color={
                        normalizePhone(selectedStudent.phone) ? WHITE : MUTED
                      }
                    />
                    <Text
                      style={[
                        styles.contactButtonText,
                        !normalizePhone(selectedStudent.phone) &&
                          styles.contactButtonTextDisabled,
                      ]}
                    >
                      Call
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.modalActionButton,
                      styles.whatsappButton,
                      !normalizePhone(selectedStudent.phone) &&
                        styles.contactButtonDisabled,
                    ]}
                    onPress={() =>
                      void openWhatsApp(
                        selectedStudent.phone,
                        selectedStudent.full_name,
                      )
                    }
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name="logo-whatsapp"
                      size={16}
                      color={
                        normalizePhone(selectedStudent.phone) ? WHITE : MUTED
                      }
                    />
                    <Text
                      style={[
                        styles.contactButtonText,
                        !normalizePhone(selectedStudent.phone) &&
                          styles.contactButtonTextDisabled,
                      ]}
                    >
                      WhatsApp
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

function DetailRow({
  icon,
  label,
  value,
}: {
  icon: keyof typeof Feather.glyphMap;
  label: string;
  value: string;
}) {
  return (
    <View style={styles.detailRow}>
      <View style={styles.detailIcon}>
        <Feather name={icon} size={15} color={PINK_DARK} />
      </View>
      <View style={styles.detailCopy}>
        <Text style={styles.detailLabel}>{label}</Text>
        <Text style={styles.detailValue}>{value}</Text>
      </View>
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
  },

  loadingText: { color: MUTED, marginTop: 12, fontSize: 14, fontWeight: "600" },

  skeletonBone: {
    backgroundColor: SKELETON_BASE,
    overflow: "hidden",
  },

  skeletonHighlight: {
    backgroundColor: SKELETON_HIGHLIGHT,
  },

  skeletonChipRow: {
    flexDirection: "row",
    paddingHorizontal: 18,
    gap: 8,
  },

  header: {
    paddingHorizontal: 18,
    paddingBottom: 18,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },

  headerRow: { flexDirection: "row", alignItems: "center", gap: 12 },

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

  subtitle: { color: "#F7E6FF", fontSize: 11.5, marginTop: 2 },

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

  summaryCard: {
    marginTop: 16,
    borderRadius: 18,
    backgroundColor: WHITE,
    paddingHorizontal: 14,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },

  summaryIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },

  summaryCopy: { flex: 1 },

  summaryLabel: { color: MUTED, fontSize: 11, fontWeight: "700" },

  summaryNumber: { color: NAVY, fontSize: 18, fontWeight: "900", marginTop: 1 },

  summaryTotal: {
    alignItems: "center",
    borderLeftWidth: 1,
    borderLeftColor: BORDER,
    paddingLeft: 14,
  },

  summaryTotalNumber: { color: PINK_DARK, fontSize: 18, fontWeight: "900" },

  summaryTotalLabel: {
    color: MUTED,
    fontSize: 8.5,
    fontWeight: "900",
    letterSpacing: 1,
    marginTop: 2,
  },

  body: { flex: 1 },

  classSection: {
    paddingTop: 16,
  },

  compactHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 18,
    marginBottom: 10,
  },

  compactTitle: {
    color: NAVY,
    fontSize: 14,
    fontWeight: "900",
    letterSpacing: 0.1,
  },

  countPill: {
    color: PINK_DARK,
    backgroundColor: PINK_SOFT,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 9,
    fontSize: 10,
    fontWeight: "900",
    overflow: "hidden",
  },

  classChipRow: {
    paddingHorizontal: 18,
    gap: 8,
    paddingBottom: 2,
  },

  classChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 36,
    paddingLeft: 11,
    paddingRight: 8,
    borderRadius: 999,
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: BORDER,
  },

  classChipSelected: {
    backgroundColor: PINK,
    borderColor: PINK,
  },

  classChipText: {
    color: NAVY,
    fontSize: 12,
    fontWeight: "800",
    maxWidth: 130,
  },

  classChipTextSelected: {
    color: WHITE,
  },

  classChipCount: {
    minWidth: 22,
    height: 22,
    paddingHorizontal: 6,
    borderRadius: 999,
    backgroundColor: LAVENDER,
    alignItems: "center",
    justifyContent: "center",
  },

  classChipCountSelected: {
    backgroundColor: "rgba(255,255,255,0.24)",
  },

  classChipCountText: {
    color: PURPLE,
    fontSize: 10.5,
    fontWeight: "900",
  },

  classChipCountTextSelected: {
    color: WHITE,
  },

  listHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    paddingHorizontal: 18,
    marginTop: 18,
    marginBottom: 10,
  },

  sectionTitle: { color: NAVY, fontSize: 18, fontWeight: "900" },

  sectionCaption: { color: MUTED, fontSize: 11, lineHeight: 15, marginTop: 2 },

  searchBox: {
    marginHorizontal: 18,
    marginBottom: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 14,
    paddingHorizontal: 13,
    minHeight: 46,
  },

  searchInput: {
    flex: 1,
    color: NAVY,
    fontSize: 13,
    fontWeight: "600",
    paddingVertical: 10,
  },

  studentList: { paddingHorizontal: 18, gap: 11 },

  studentCard: {
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 20,
    padding: 13,
    gap: 11,
    shadowColor: PURPLE_DARK,
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },

  studentMainRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },

  avatarWrap: {
    flexShrink: 0,
  },

  avatar: {
    width: 54,
    height: 54,
    borderRadius: 17,
    overflow: "hidden",
    backgroundColor: LAVENDER,
    borderWidth: 1.5,
    borderColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },

  avatarImage: { width: "100%", height: "100%" },

  avatarInitials: { color: PURPLE, fontSize: 16, fontWeight: "900" },

  studentInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },

  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },

  studentName: {
    flexShrink: 1,
    color: NAVY,
    fontSize: 14,
    fontWeight: "900",
  },

  rollChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    backgroundColor: PINK_SOFT,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    flexShrink: 0,
  },

  rollChipText: {
    color: PINK_DARK,
    fontSize: 9.5,
    fontWeight: "900",
  },

  metaLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },

  studentClass: {
    flex: 1,
    color: PURPLE,
    fontSize: 11,
    fontWeight: "700",
  },

  studentPhone: {
    flex: 1,
    color: MUTED,
    fontSize: 10.5,
    fontWeight: "600",
  },

  rightMeta: {
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 6,
    flexShrink: 0,
  },

  studentStatus: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#E7F8F0",
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 8,
  },

  statusDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: GREEN },

  statusText: { color: "#16845D", fontSize: 9, fontWeight: "800" },

  contactActions: {
    flexDirection: "row",
    gap: 9,
    borderTopWidth: 1,
    borderTopColor: BORDER,
    paddingTop: 10,
  },

  contactButton: {
    flex: 1,
    minHeight: 38,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },

  callButton: { backgroundColor: PURPLE },

  whatsappButton: { backgroundColor: "#159A55" },

  contactButtonDisabled: { backgroundColor: "#F3EFFC" },

  contactButtonText: { color: WHITE, fontSize: 11.5, fontWeight: "900" },

  contactButtonTextDisabled: { color: MUTED },

  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(24, 12, 48, 0.62)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },

  studentModal: {
    width: "100%",
    maxWidth: 440,
    maxHeight: "88%",
    backgroundColor: WHITE,
    borderRadius: 24,
    padding: 20,
    borderWidth: 1,
    borderColor: BORDER,
    elevation: 12,
    shadowColor: PURPLE_DARK,
    shadowOpacity: 0.2,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },

  modalHeader: { flexDirection: "row", alignItems: "center", gap: 12 },

  modalEyebrow: {
    color: PINK_DARK,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.5,
  },

  modalTitle: { color: NAVY, fontSize: 20, fontWeight: "900", marginTop: 2 },

  modalCloseButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: BG,
    alignItems: "center",
    justifyContent: "center",
  },

  modalProfile: {
    alignItems: "center",
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: BORDER,
  },

  modalAvatar: {
    width: 124,
    height: 124,
    borderRadius: 24,
    overflow: "hidden",
    backgroundColor: PINK_SOFT,
    borderWidth: 2,
    borderColor: PINK,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },

  modalAvatarImage: { width: "100%", height: "100%" },

  modalAvatarInitials: { color: PINK_DARK, fontSize: 26, fontWeight: "900" },

  modalStudentName: {
    color: NAVY,
    fontSize: 18,
    fontWeight: "900",
    textAlign: "center",
  },

  modalStudentClass: {
    color: PURPLE,
    fontSize: 13.5,
    fontWeight: "800",
    marginTop: 4,
  },

  modalStatusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#E7F8F0",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9,
    marginTop: 8,
  },

  detailsScroll: { maxHeight: 280, flexGrow: 0 },

  detailsList: { paddingTop: 6 },

  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingVertical: 6,
  },

  detailIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },

  detailCopy: { flex: 1 },

  detailLabel: { color: MUTED, fontSize: 10, fontWeight: "700" },

  detailValue: { color: NAVY, fontSize: 13, fontWeight: "800", marginTop: 2 },

  modalActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 10,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: BORDER,
  },

  modalActionButton: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },

  emptyState: {
    alignItems: "center",
    padding: 26,
    marginHorizontal: 18,
    marginTop: 6,
    backgroundColor: WHITE,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: BORDER,
  },

  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },

  emptyTitle: { color: NAVY, fontSize: 15, fontWeight: "900", marginTop: 12 },

  emptyText: {
    color: MUTED,
    fontSize: 12,
    textAlign: "center",
    lineHeight: 18,
    marginTop: 5,
  },

  errorCard: {
    marginHorizontal: 18,
    padding: 16,
    borderRadius: 16,
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: "#F2D7DA",
    flexDirection: "row",
    gap: 10,
  },

  errorTitle: { color: NAVY, fontSize: 14, fontWeight: "900" },

  errorText: { color: MUTED, fontSize: 12, lineHeight: 18, marginTop: 4 },

  retryButton: {
    alignSelf: "flex-start",
    marginTop: 10,
    backgroundColor: PINK,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 10,
  },

  retryText: { color: WHITE, fontSize: 11.5, fontWeight: "800" },
});