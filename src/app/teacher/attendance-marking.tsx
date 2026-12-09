import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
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
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../../lib/supabase";
import AppAlert, { type AppAlertType } from "../../components/AppAlert";

const PURPLE = "#611CD0";
const PURPLE_DARK = "#44109D";
const PINK = "#E94D88";
const PINK_DARK = "#C82D69";
const PINK_SOFT = "#FCE8F1";
const LAVENDER = "#EFE7FF";
const NAVY = "#241344";
const BG = "#F4F3FF";
const WHITE = "#FFFFFF";
const MUTED = "#6B7280";
const BORDER = "#E8E3F5";
const GREEN = "#16845D";
const GREEN_SOFT = "#E7F8F0";
const RED = "#D94356";
const RED_SOFT = "#FFF0F2";
const AMBER = "#B7791F";
const AMBER_SOFT = "#FFF5DA";

const HEADER_GRADIENT = ["#D93877", "#8B1EC4", PURPLE_DARK] as const;

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

const OPTIONS = [
  {
    code: "present",
    short: "P",
    label: "Present",
    icon: "checkmark-circle" as IoniconName,
    color: GREEN_SOFT,
    ink: GREEN,
  },
  {
    code: "absent",
    short: "A",
    label: "Absent",
    icon: "close-circle" as IoniconName,
    color: RED_SOFT,
    ink: RED,
  },
  {
    code: "holiday",
    short: "H",
    label: "Holiday",
    icon: "sunny" as IoniconName,
    color: AMBER_SOFT,
    ink: AMBER,
  },
] as const;

type StatusCode = (typeof OPTIONS)[number]["code"];
type FilterKey = "all" | "unmarked" | StatusCode;

type Student = {
  id: string;
  full_name: string;
  roll_number: string | null;
  photo_path: string | null;
  photo_url?: string | null;
  class_id: string;
  status: string;
};

type RecordRow = {
  id: string;
  student_id: string;
  status: StatusCode;
  attendance_date: string;
  timetable_entry_id: string;
  institute_id: string;
};

type AlertState = {
  visible: boolean;
  title: string;
  message: string;
  type: AppAlertType;
};

const asText = (v: unknown) => (typeof v === "string" ? v : "");

const rollSort = (a: Student, b: Student) => {
  const x = Number(a.roll_number),
    y = Number(b.roll_number);
  if (Number.isFinite(x) && Number.isFinite(y)) return x - y;
  return (a.roll_number ?? "").localeCompare(b.roll_number ?? "", undefined, {
    numeric: true,
    sensitivity: "base",
  });
};

export default function TeacherAttendanceMarkingScreen() {
  const params = useLocalSearchParams<{
    timetableEntryId?: string;
    classId?: string;
    className?: string;
    batchId?: string;
    batchName?: string;
    periodId?: string;
    periodNumber?: string;
    subjectName?: string;
    date?: string;
  }>();

  const insets = useSafeAreaInsets();
  const entryId = asText(params.timetableEntryId);
  const classId = asText(params.classId);
  const batchId = asText(params.batchId);

  const now = new Date();
  const localToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const date = asText(params.date) || localToday;

  const [instituteId, setInstituteId] = useState("");
  const [studentLoadInfo, setStudentLoadInfo] = useState("");
  const [students, setStudents] = useState<Student[]>([]);
  const [failedPhotos, setFailedPhotos] = useState<Record<string, boolean>>({});
  const [attendance, setAttendance] = useState<Record<string, StatusCode>>({});
  const [original, setOriginal] = useState<Record<string, StatusCode>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [returnToAttendanceAfterAlert, setReturnToAttendanceAfterAlert] =
    useState(false);

  const [alert, setAlert] = useState<AlertState>({
    visible: false,
    title: "",
    message: "",
    type: "info",
  });

  const showAlert = (
    title: string,
    message: string,
    type: AppAlertType = "info",
  ) => setAlert({ visible: true, title, message, type });

  const load = useCallback(
    async (showLoader = true) => {
      if (showLoader) setLoading(true);
      try {
        if (!entryId || !classId || !batchId)
          throw new Error(
            "Timetable details are missing. Return to Attendance and tap Mark now again.",
          );

        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError) throw authError;
        if (!user) {
          router.replace("/login");
          return;
        }

        const { data: teacherProfile, error: teacherProfileError } =
          await supabase
            .from("institute_team_members")
            .select("id,institute_id,staff_id,role,is_active")
            .eq("user_id", user.id)
            .eq("role", "teacher")
            .eq("is_active", true)
            .maybeSingle();

        if (teacherProfileError) throw teacherProfileError;

        if (!teacherProfile) {
          throw new Error(
            "Your active teacher profile was not found. Ask the institute owner to check your teacher account.",
          );
        }

        if (!teacherProfile.staff_id) {
          throw new Error(
            "Your teacher account is not linked to a staff record. Ask the institute owner to link your staff profile.",
          );
        }

        const iid = teacherProfile.institute_id as string;
        setInstituteId(iid);

        const { data: rawStudents, error: studentError } = await supabase
          .from("institute_students")
          .select("id,full_name,roll_number,photo_path,class_id,status")
          .eq("institute_id", iid)
          .eq("class_id", classId)
          .eq("status", "active");

        if (studentError) throw studentError;

        const activeStudents = (rawStudents ?? []) as Student[];
        const studentIds = activeStudents.map((s) => s.id);

        setStudentLoadInfo(
          `Active students in this class: ${activeStudents.length}.`,
        );

        let links: { student_id: string; batch_id: string }[] = [];

        if (studentIds.length) {
          const { data, error } = await supabase
            .from("institute_student_batches")
            .select("student_id,batch_id")
            .in("student_id", studentIds)
            .eq("batch_id", batchId);

          if (error) throw error;
          links = data ?? [];
        }

        setStudentLoadInfo(
          `Active students in class: ${activeStudents.length}. Students linked to this batch: ${links.length}.`,
        );

        const enrolledIds = new Set(links.map((x) => x.student_id));
        const enrolled = activeStudents
          .filter((s) => enrolledIds.has(s.id))
          .sort(rollSort);

        const normalizeStudentPhotoPath = (rawPath: string): string | null => {
          let path = rawPath.trim();
          if (!path) return null;

          if (/^https?:\/\//i.test(path)) {
            try {
              const parsed = new URL(path);
              const markers = [
                "/storage/v1/object/sign/student-photos/",
                "/storage/v1/object/public/student-photos/",
                "/storage/v1/object/authenticated/student-photos/",
              ];
              const marker = markers.find((item) =>
                parsed.pathname.includes(item),
              );
              if (!marker) return null;
              path = parsed.pathname.slice(
                parsed.pathname.indexOf(marker) + marker.length,
              );
              path = decodeURIComponent(path);
            } catch {
              return null;
            }
          }

          path = decodeURIComponent(path.split("?")[0])
            .replace(/^\/+/, "")
            .replace(/^student-photos\/+/, "");

          if (!path.startsWith(`${iid}/`)) path = `${iid}/${path}`;
          return path;
        };

        const withPhotoUrls = enrolled.map((student) => {
          const storedPath = student.photo_path?.trim();
          if (!storedPath) return { ...student, photo_url: null };

          const objectPath = normalizeStudentPhotoPath(storedPath);
          if (!objectPath) {
            console.warn(
              `Unrecognized student photo path for ${student.id}:`,
              storedPath,
            );
            return { ...student, photo_url: null };
          }

          const { data } = supabase.storage
            .from("student-photos")
            .getPublicUrl(objectPath);

          return { ...student, photo_url: data.publicUrl };
        });

        setFailedPhotos({});
        setStudents(withPhotoUrls);

        const { data: existing, error: attendanceError } = await supabase
          .from("institute_attendance_records")
          .select(
            "id,student_id,status,attendance_date,timetable_entry_id,institute_id",
          )
          .eq("institute_id", iid)
          .eq("timetable_entry_id", entryId)
          .eq("attendance_date", date);

        if (attendanceError) throw attendanceError;

        const validStatuses = new Set<string>(OPTIONS.map((o) => o.code));
        const state: Record<string, StatusCode> = {};

        for (const row of (existing ?? []) as RecordRow[]) {
          const normalized = String(row.status ?? "")
            .toLowerCase()
            .trim();
          if (validStatuses.has(normalized)) {
            state[row.student_id] = normalized as StatusCode;
          }
        }

        setAttendance(state);
        setOriginal({ ...state });
      } catch (e: any) {
        showAlert(
          "Unable to load students",
          e?.message ?? "Please try again.",
          "error",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [entryId, classId, batchId, date],
  );

  useFocusEffect(
    useCallback(() => {
      void load(true);
    }, [load]),
  );

  const counts = useMemo(
    () =>
      OPTIONS.reduce(
        (acc, o) => {
          acc[o.code] = students.filter(
            (s) => attendance[s.id] === o.code,
          ).length;
          return acc;
        },
        {} as Record<StatusCode, number>,
      ),
    [students, attendance],
  );

  const markedTotal = counts.present + counts.absent + counts.holiday;
  const unmarkedTotal = Math.max(0, students.length - markedTotal);
  const progressPct = students.length
    ? Math.round((markedTotal / students.length) * 100)
    : 0;

  const filteredStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students.filter((s) => {
      const status = attendance[s.id];
      if (filter === "unmarked" && status) return false;
      if (
        (filter === "present" || filter === "absent" || filter === "holiday") &&
        status !== filter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        s.full_name.toLowerCase().includes(q) ||
        (s.roll_number ?? "").toLowerCase().includes(q)
      );
    });
  }, [students, attendance, filter, query]);

  const choose = (studentId: string, status: StatusCode) =>
    setAttendance((prev) => ({
      ...prev,
      [studentId]:
        prev[studentId] === status
          ? (undefined as unknown as StatusCode)
          : status,
    }));

  const markAllPresent = () =>
    setAttendance((prev) => {
      const next = { ...prev };
      students.forEach((s) => {
        next[s.id] = "present";
      });
      return next;
    });

  const save = async () => {
    if (!instituteId || !entryId) return;

    const unmarked = students.filter((s) => !attendance[s.id]);
    if (unmarked.length) {
      showAlert(
        "Attendance incomplete",
        `${unmarked.length} student(s) still need an attendance status. Choose P, A or H for each student.`,
        "warning",
      );
      return;
    }

    setSaving(true);
    try {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();
      if (authError) throw authError;

      const userId = authData.user?.id;
      if (!userId)
        throw new Error("Your session has expired. Please sign in again.");

      const rows = students.map((s) => ({
        institute_id: instituteId,
        timetable_entry_id: entryId,
        student_id: s.id,
        class_id: classId,
        batch_id: batchId,
        attendance_date: date,
        status: attendance[s.id],
        marked_by: userId,
      }));

      const { error } = await supabase
        .from("institute_attendance_records")
        .upsert(rows, {
          onConflict: "timetable_entry_id,attendance_date,student_id",
        });

      if (error) throw error;

      setOriginal({ ...attendance });
      setReturnToAttendanceAfterAlert(true);

      showAlert(
        "Attendance saved",
        `Saved attendance for ${students.length} student(s).`,
        "success",
      );
    } catch (e: any) {
      showAlert(
        "Unable to save attendance",
        e?.message ?? "Run the attendance SQL migration and try again.",
        "error",
      );
    } finally {
      setSaving(false);
    }
  };

  const dateLabel = new Date(`${date}T00:00:00`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  const changed = students.some((s) => attendance[s.id] !== original[s.id]);

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor={PINK_DARK} />

      <LinearGradient
        colors={HEADER_GRADIENT}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 8 }]}
      >
        <TouchableOpacity
          activeOpacity={0.8}
          style={styles.back}
          onPress={() => router.back()}
          accessibilityLabel="Go back"
        >
          <Feather name="arrow-left" size={20} color={WHITE} />
        </TouchableOpacity>

        <View style={styles.headerText}>
          <Text style={styles.eyebrow}>TEACHER ATTENDANCE REGISTER</Text>
          <Text style={styles.title} numberOfLines={1}>
            {asText(params.subjectName) || "Mark Attendance"}
          </Text>
          <Text style={styles.submeta} numberOfLines={1}>
            {asText(params.className)} · {asText(params.batchName)} · Period{" "}
            {asText(params.periodNumber)} · {dateLabel}
          </Text>
        </View>
      </LinearGradient>

      {/* Stats + Progress + Search + Filter */}
      <View style={styles.topSummaryWrap}>
        <View style={styles.statsRow}>
          {OPTIONS.map((o) => {
            const isSelectedFilter = filter === o.code;
            return (
              <Pressable
                key={o.code}
                onPress={() =>
                  setFilter((prev) => (prev === o.code ? "all" : o.code))
                }
                style={[
                  styles.statCard,
                  { backgroundColor: o.color },
                  isSelectedFilter && {
                    borderColor: o.ink,
                    borderWidth: 1.6,
                  },
                ]}
              >
                <View style={styles.statTopRow}>
                  <Ionicons name={o.icon} size={15} color={o.ink} />
                  <Text style={[styles.statNumber, { color: o.ink }]}>
                    {counts[o.code]}
                  </Text>
                </View>
                <Text style={[styles.statLabel, { color: o.ink }]}>
                  {o.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.progressBarCard}>
          <View style={styles.progressLabels}>
            <Text style={styles.progressText}>
              Marked: {markedTotal} / {students.length}
            </Text>
            <View style={styles.progressPctBadge}>
              <Text style={styles.progressPct}>{progressPct}%</Text>
            </View>
          </View>
          <View style={styles.progressTrack}>
            <LinearGradient
              colors={[PINK, PURPLE]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={[styles.progressFill, { width: `${progressPct}%` }]}
            />
          </View>
        </View>

        <View style={styles.searchBox}>
          <Ionicons name="search" size={16} color={PINK_DARK} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search student name or roll no…"
            placeholderTextColor="#9CA3AF"
            style={styles.searchInput}
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={() => setQuery("")}>
              <Ionicons name="close-circle" size={17} color={MUTED} />
            </TouchableOpacity>
          )}
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterPillsRow}
        >
          {(
            [
              { key: "all", label: `All (${students.length})` },
              { key: "unmarked", label: `Unmarked (${unmarkedTotal})` },
              { key: "present", label: `Present (${counts.present})` },
              { key: "absent", label: `Absent (${counts.absent})` },
              { key: "holiday", label: `Holiday (${counts.holiday})` },
            ] as const
          ).map((tab) => {
            const active = filter === tab.key;
            return (
              <TouchableOpacity
                key={tab.key}
                activeOpacity={0.8}
                onPress={() => setFilter(tab.key)}
                style={[styles.filterPill, active && styles.filterPillActive]}
              >
                <Text
                  style={[
                    styles.filterPillText,
                    active && styles.filterPillTextActive,
                  ]}
                >
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <ScrollView
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void load(false);
            }}
            tintColor={PINK}
          />
        }
      >
        {loading ? (
          <View style={styles.loader}>
            <ActivityIndicator size="large" color={PINK} />
            <Text style={styles.emptyText}>Loading enrolled students…</Text>
          </View>
        ) : filteredStudents.length === 0 ? (
          <View style={styles.empty}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="people" size={28} color={PINK_DARK} />
            </View>
            <Text style={styles.emptyTitle}>
              {students.length === 0
                ? "No students in this batch"
                : "No matching students"}
            </Text>
            <Text style={styles.emptyText}>
              {students.length === 0
                ? `${studentLoadInfo || "No active students were returned for this class."}\nThis screen shows only active students assigned to the selected class and batch.`
                : "Try clearing your search or switching the status filter."}
            </Text>
          </View>
        ) : (
          filteredStudents.map((s) => {
            const selected = attendance[s.id];
            const activeOpt = OPTIONS.find((o) => o.code === selected);

            return (
              <View
                key={s.id}
                style={[
                  styles.studentCard,
                  activeOpt && {
                    borderColor: `${activeOpt.ink}38`,
                    borderLeftWidth: 4,
                    borderLeftColor: activeOpt.ink,
                  },
                ]}
              >
                <View style={styles.avatar}>
                  {s.photo_url && !failedPhotos[s.id] ? (
                    <Image
                      source={{ uri: s.photo_url }}
                      style={styles.avatarImage}
                      onError={() =>
                        setFailedPhotos((prev) => ({ ...prev, [s.id]: true }))
                      }
                    />
                  ) : (
                    <Text style={styles.avatarText}>
                      {(s.full_name || "?").slice(0, 1).toUpperCase()}
                    </Text>
                  )}
                </View>

                <View style={styles.studentInfo}>
                  <Text style={styles.studentName} numberOfLines={1}>
                    {s.full_name}
                  </Text>

                  <View style={styles.metaLine}>
                    <View style={styles.rollPill}>
                      <Text style={styles.roll}>
                        Roll {s.roll_number || "—"}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.currentStatus,
                        activeOpt ? { color: activeOpt.ink } : null,
                      ]}
                    >
                      {activeOpt ? activeOpt.label : "Unmarked"}
                    </Text>
                  </View>
                </View>

                {/* Circular P / A / H Buttons */}
                <View style={styles.optionsRow}>
                  {OPTIONS.map((o) => {
                    const active = selected === o.code;

                    return (
                      <Pressable
                        key={o.code}
                        accessibilityRole="button"
                        accessibilityLabel={`${s.full_name}: ${o.label}`}
                        onPress={() => choose(s.id, o.code)}
                        style={({ pressed }) => [
                          styles.optionCircle,
                          active
                            ? {
                                backgroundColor: o.ink,
                                borderColor: o.ink,
                                shadowColor: o.ink,
                                shadowOpacity: 0.28,
                                shadowRadius: 6,
                                shadowOffset: { width: 0, height: 2 },
                                elevation: 3,
                              }
                            : {
                                backgroundColor: WHITE,
                                borderColor: "#DDD4F5",
                              },
                          pressed && { transform: [{ scale: 0.93 }] },
                        ]}
                      >
                        <Text
                          style={[
                            styles.optionCircleText,
                            active
                              ? { color: WHITE, fontWeight: "900" }
                              : { color: NAVY, fontWeight: "800" },
                          ]}
                        >
                          {o.short}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      <View
        style={[
          styles.bottomBar,
          { paddingBottom: Math.max(insets.bottom, 12) },
        ]}
      >
        <TouchableOpacity
          activeOpacity={0.8}
          style={styles.markAll}
          onPress={markAllPresent}
          disabled={loading || !students.length}
        >
          <Ionicons name="checkmark-done" size={17} color={PURPLE} />
          <Text style={styles.markAllText}>All Present</Text>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.85}
          style={[
            styles.saveButton,
            (saving || loading || !changed) && styles.disabledButton,
          ]}
          onPress={save}
          disabled={saving || loading || !changed}
        >
          <LinearGradient
            colors={HEADER_GRADIENT}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.saveButtonGradient}
          >
            {saving ? (
              <ActivityIndicator color={WHITE} />
            ) : (
              <>
                <Ionicons name="checkmark-circle" size={19} color={WHITE} />
                <Text style={styles.saveText}>
                  Save{unmarkedTotal > 0 ? ` (${unmarkedTotal} left)` : ""}
                </Text>
              </>
            )}
          </LinearGradient>
        </TouchableOpacity>
      </View>

      <AppAlert
        visible={alert.visible}
        title={alert.title}
        message={alert.message}
        type={alert.type}
        confirmLabel="OK"
        onConfirm={() => {
          setAlert((a) => ({ ...a, visible: false }));
          if (returnToAttendanceAfterAlert) {
            setReturnToAttendanceAfterAlert(false);
            router.back();
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },

  header: {
    paddingHorizontal: 18,
    paddingBottom: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    overflow: "hidden",
  },
  back: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: "rgba(255,255,255,0.18)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerText: { flex: 1, minWidth: 0 },
  eyebrow: {
    color: "#FFE0EC",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.4,
  },
  title: {
    color: WHITE,
    fontSize: 22,
    fontWeight: "900",
    letterSpacing: -0.4,
    marginTop: 2,
  },
  submeta: { color: "#F7E6FF", fontSize: 11.5, marginTop: 3 },

  topSummaryWrap: {
    paddingHorizontal: 14,
    paddingTop: 14,
    gap: 10,
  },
  statsRow: {
    flexDirection: "row",
    gap: 8,
  },
  statCard: {
    flex: 1,
    minWidth: 0,
    borderRadius: 18,
    minHeight: 62,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: "rgba(97, 28, 208, 0.08)",
  },
  statTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  statNumber: { fontSize: 20, fontWeight: "900" },
  statLabel: { fontSize: 11, fontWeight: "800", marginTop: 2 },

  progressBarCard: {
    backgroundColor: WHITE,
    borderRadius: 16,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: BORDER,
    shadowColor: PINK_DARK,
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  progressLabels: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 7,
  },
  progressText: { color: NAVY, fontSize: 12, fontWeight: "800" },
  progressPctBadge: {
    backgroundColor: PINK_SOFT,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  progressPct: { color: PINK_DARK, fontSize: 11, fontWeight: "900" },
  progressTrack: {
    height: 7,
    borderRadius: 5,
    backgroundColor: "#F1ECFF",
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: 5,
  },

  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: WHITE,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: BORDER,
    paddingHorizontal: 12,
    height: 43,
  },
  searchInput: {
    flex: 1,
    color: NAVY,
    fontSize: 13.5,
    paddingVertical: 0,
  },

  filterPillsRow: {
    gap: 7,
    paddingBottom: 2,
  },
  filterPill: {
    backgroundColor: WHITE,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BORDER,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  filterPillActive: {
    backgroundColor: PINK,
    borderColor: PINK,
  },
  filterPillText: {
    color: MUTED,
    fontSize: 11.5,
    fontWeight: "800",
  },
  filterPillTextActive: {
    color: WHITE,
  },

  listContent: {
    paddingHorizontal: 14,
    paddingTop: 10,
    gap: 10,
    paddingBottom: 28,
  },
  studentCard: {
    backgroundColor: WHITE,
    borderRadius: 21,
    padding: 12,
    borderWidth: 1,
    borderColor: BORDER,
    shadowColor: PINK_DARK,
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: LAVENDER,
    borderWidth: 1,
    borderColor: "#E0D4FF",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarImage: { width: "100%", height: "100%" },
  avatarText: { color: PURPLE, fontSize: 18, fontWeight: "900" },
  studentInfo: { flex: 1, minWidth: 65 },
  studentName: { color: NAVY, fontSize: 15, fontWeight: "900" },
  metaLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 5,
  },
  rollPill: {
    backgroundColor: PINK_SOFT,
    paddingHorizontal: 7.5,
    paddingVertical: 2.5,
    borderRadius: 7,
  },
  roll: { color: PINK_DARK, fontSize: 10.5, fontWeight: "800" },
  currentStatus: {
    color: MUTED,
    fontSize: 11,
    fontWeight: "800",
  },

  optionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: "#F8F5FF",
    borderWidth: 1,
    borderColor: "#ECE4FF",
    paddingHorizontal: 7,
    paddingVertical: 5,
    borderRadius: 999,
  },
  optionCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
  },
  optionCircleText: {
    fontSize: 13.5,
    letterSpacing: 0.2,
  },

  empty: {
    backgroundColor: WHITE,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 28,
    alignItems: "center",
  },
  emptyIconCircle: {
    width: 58,
    height: 58,
    borderRadius: 20,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  emptyTitle: { color: NAVY, fontSize: 17, fontWeight: "900" },
  emptyText: {
    color: MUTED,
    fontSize: 12.5,
    textAlign: "center",
    lineHeight: 19,
    marginTop: 5,
  },
  loader: { padding: 36, alignItems: "center", gap: 10 },

  bottomBar: {
    backgroundColor: WHITE,
    borderTopWidth: 1,
    borderTopColor: BORDER,
    paddingHorizontal: 14,
    paddingTop: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  markAll: {
    borderWidth: 1.5,
    borderColor: "#DECFFF",
    backgroundColor: LAVENDER,
    borderRadius: 15,
    paddingHorizontal: 13,
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  markAllText: { color: PURPLE, fontSize: 13, fontWeight: "900" },
  saveButton: {
    flex: 1,
    borderRadius: 15,
    overflow: "hidden",
  },
  saveButtonGradient: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 12,
  },
  disabledButton: { opacity: 0.5 },
  saveText: { color: WHITE, fontSize: 15.5, fontWeight: "900" },
});