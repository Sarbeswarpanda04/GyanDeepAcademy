import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Feather, Ionicons } from "@expo/vector-icons";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { supabase } from "../lib/supabase";
import AppAlert, { type AppAlertType } from "../components/AppAlert";
import FloatingTabBar from "../components/FloatingTabBar";

const NAVY = "#241344";
const PURPLE = "#611CD0";
const PURPLE_DARK = "#44109D";
const PURPLE_BRIGHT = "#4C02F7";
const LAVENDER = "#EDE7FF";
const BG = "#F3F3FF";
const WHITE = "#FFFFFF";
const MUTED = "#6B7280";
const BORDER = "#E8E3F5";
const GREEN = "#16845D";
const GREEN_SOFT = "#E7F8F0";
const RED = "#D94356";
const RED_SOFT = "#FFF0F2";
const AMBER = "#B7791F";
const AMBER_SOFT = "#FFF5DA";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

const DAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

type DayName = (typeof DAYS)[number];
type StatusCode = "present" | "absent" | "holiday";
type ClassRow = { id: string; name: string };
type Batch = {
  id: string;
  name: string;
  start_time: string | null;
  end_time: string | null;
  days_of_week: string[] | null;
  is_active: boolean;
};
type Period = {
  id: string;
  batch_id: string;
  period_number: number;
  start_time: string;
  end_time: string;
};
type Subject = { id: string; name: string };
type Teacher = { id: string; full_name: string };
type TimetableEntry = {
  id: string;
  class_id: string;
  day_of_week: string;
  batch_id: string;
  period_id: string;
  subject_id: string;
  teacher_id: string;
};
type AttendanceRecord = {
  id: string;
  timetable_entry_id: string;
  student_id: string;
  attendance_date: string;
  status: StatusCode;
};
type BulkOption = {
  code: StatusCode;
  label: string;
  color: string;
  ink: string;
  icon: IoniconName;
};
type AlertState = {
  visible: boolean;
  title: string;
  message: string;
  type: AppAlertType;
};

const BULK_OPTIONS: BulkOption[] = [
  {
    code: "present",
    label: "All Present",
    color: GREEN_SOFT,
    ink: GREEN,
    icon: "checkmark-circle",
  },
  {
    code: "absent",
    label: "All Absent",
    color: RED_SOFT,
    ink: RED,
    icon: "close-circle",
  },
  {
    code: "holiday",
    label: "Holiday",
    color: AMBER_SOFT,
    ink: AMBER,
    icon: "sunny",
  },
];

const pad = (n: number) => String(n).padStart(2, "0");
const isoDate = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseIso = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const timeLabel = (v?: string | null) => {
  if (!v) return "";
  const [h = "0", m = "00"] = v.slice(0, 5).split(":");
  const hour = Number(h);
  return `${hour % 12 || 12}:${m} ${hour >= 12 ? "PM" : "AM"}`;
};
const dateLabel = (d: Date) =>
  d.toLocaleDateString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
const monthLabel = (d: Date) =>
  d.toLocaleDateString("en-IN", { month: "long", year: "numeric" });

export default function AttendanceScreen() {
  const insets = useSafeAreaInsets();
  const [instituteId, setInstituteId] = useState<string | null>(null);
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [selectedClassId, setSelectedClassId] = useState("all");
  const [batches, setBatches] = useState<Batch[]>([]);
  const [periods, setPeriods] = useState<Period[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [entries, setEntries] = useState<TimetableEntry[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<
    AttendanceRecord[]
  >([]);
  const [selectedDate, setSelectedDate] = useState(isoDate(new Date()));
  const [monthCursor, setMonthCursor] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const [calendarVisible, setCalendarVisible] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [bulkStatus, setBulkStatus] = useState<StatusCode | null>(null);
  const [confirmBulkVisible, setConfirmBulkVisible] = useState(false);
  const [bulkSaving, setBulkSaving] = useState(false);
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
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();
        if (authError) throw authError;
        if (!user) {
          router.replace("/login");
          return;
        }
        const { data: memberships, error: memberError } = await supabase
          .from("institute_members")
          .select("institute_id")
          .eq("user_id", user.id)
          .limit(2);
        if (memberError) throw memberError;
        if (!memberships?.length)
          throw new Error("Your account is not linked to an institute.");
        if (memberships.length > 1)
          throw new Error(
            "Your account belongs to multiple institutes. Select an active institute first.",
          );
        const iid = memberships[0].institute_id as string;
        setInstituteId(iid);
        const [
          classRes,
          batchRes,
          periodRes,
          subjectRes,
          teacherRes,
          entryRes,
        ] = await Promise.all([
          supabase
            .from("institute_classes")
            .select("id,name")
            .eq("institute_id", iid)
            .order("name"),
          supabase
            .from("institute_batches")
            .select("id,name,start_time,end_time,days_of_week,is_active")
            .eq("institute_id", iid)
            .eq("is_active", true)
            .order("start_time"),
          supabase
            .from("institute_batch_periods")
            .select("id,batch_id,period_number,start_time,end_time")
            .eq("institute_id", iid)
            .order("period_number"),
          supabase
            .from("institute_subjects")
            .select("id,name")
            .eq("institute_id", iid)
            .order("name"),
          supabase
            .from("institute_staff")
            .select("id,full_name")
            .eq("institute_id", iid)
            .eq("status", "active")
            .order("full_name"),
          supabase
            .from("institute_timetable_entries")
            .select(
              "id,class_id,day_of_week,batch_id,period_id,subject_id,teacher_id",
            )
            .eq("institute_id", iid),
        ]);
        for (const result of [
          classRes,
          batchRes,
          periodRes,
          subjectRes,
          teacherRes,
          entryRes,
        ])
          if (result.error) throw result.error;
        setClasses((classRes.data ?? []) as ClassRow[]);
        setBatches((batchRes.data ?? []) as Batch[]);
        setPeriods((periodRes.data ?? []) as Period[]);
        setSubjects((subjectRes.data ?? []) as Subject[]);
        setTeachers((teacherRes.data ?? []) as Teacher[]);
        setEntries((entryRes.data ?? []) as TimetableEntry[]);
        const { data: records, error: recordsError } = await supabase
          .from("institute_attendance_records")
          .select("id,timetable_entry_id,student_id,attendance_date,status")
          .eq("institute_id", iid)
          .eq("attendance_date", selectedDate);
        if (recordsError) throw recordsError;
        setAttendanceRecords((records ?? []) as AttendanceRecord[]);
      } catch (e: unknown) {
        showAlert(
          "Unable to load attendance",
          e instanceof Error
            ? e.message
            : "Please check your connection and Supabase setup.",
          "error",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedDate],
  );

  useFocusEffect(
    useCallback(() => {
      void load(true);
    }, [load]),
  );

  const todayIso = isoDate(new Date());
  const isTodaySelected = selectedDate === todayIso;
  const chosenDate = parseIso(selectedDate);
  const selectedDay: DayName = DAYS[chosenDate.getDay()];

  const weekDates = useMemo(() => {
    const start = new Date(chosenDate);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [selectedDate]);

  const scheduled = useMemo(
    () =>
      entries
        .filter(
          (e) => e.day_of_week.toLowerCase() === selectedDay.toLowerCase(),
        )
        .map((e) => {
          const cls = classes.find((x) => x.id === e.class_id);
          const batch = batches.find((x) => x.id === e.batch_id);
          const period = periods.find((x) => x.id === e.period_id);
          const subject = subjects.find((x) => x.id === e.subject_id);
          const teacher = teachers.find((x) => x.id === e.teacher_id);
          if (!cls || !batch || !period) return null;
          const records = attendanceRecords.filter(
            (r) =>
              r.timetable_entry_id === e.id &&
              r.attendance_date === selectedDate,
          );
          return {
            ...e,
            className: cls.name,
            batchName: batch.name,
            periodNumber: period.period_number,
            start: period.start_time,
            end: period.end_time,
            subjectName: subject?.name ?? "Subject",
            teacherName: teacher?.full_name ?? "Teacher not assigned",
            attendanceCount: records.length,
            presentCount: records.filter((r) => r.status === "present").length,
            attendanceComplete: records.length > 0,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .sort(
          (a, b) =>
            a.start.localeCompare(b.start) ||
            a.className.localeCompare(b.className) ||
            a.periodNumber - b.periodNumber,
        ),
    [
      entries,
      classes,
      batches,
      periods,
      subjects,
      teachers,
      selectedDay,
      attendanceRecords,
      selectedDate,
    ],
  );

  const filteredScheduled = useMemo(
    () =>
      selectedClassId === "all"
        ? scheduled
        : scheduled.filter((row) => row.class_id === selectedClassId),
    [scheduled, selectedClassId],
  );

  const markedCount = filteredScheduled.filter(
    (row) => row.attendanceComplete,
  ).length;
  const completionPct = filteredScheduled.length
    ? Math.round((markedCount / filteredScheduled.length) * 100)
    : 0;

  const calendarCells = useMemo(() => {
    const first = new Date(
      monthCursor.getFullYear(),
      monthCursor.getMonth(),
      1,
    );
    const offset = first.getDay();
    const total = new Date(
      monthCursor.getFullYear(),
      monthCursor.getMonth() + 1,
      0,
    ).getDate();
    return [
      ...Array(offset).fill(null),
      ...Array.from({ length: total }, (_, i) => i + 1),
    ];
  }, [monthCursor]);

  const selectDate = (day: number) => {
    const d = new Date(monthCursor.getFullYear(), monthCursor.getMonth(), day);
    setSelectedDate(isoDate(d));
    setCalendarVisible(false);
    setBulkStatus(null);
  };

  const openMark = (row: (typeof scheduled)[number]) =>
    router.push({
      pathname: "/attendance-marking" as never,
      params: {
        timetableEntryId: row.id,
        classId: row.class_id,
        className: row.className,
        batchId: row.batch_id,
        batchName: row.batchName,
        periodId: row.period_id,
        periodNumber: String(row.periodNumber),
        subjectName: row.subjectName,
        date: selectedDate,
      },
    } as never);

  const selectedBulkOption = BULK_OPTIONS.find((o) => o.code === bulkStatus);

  const applyBulkAttendance = async () => {
    if (!instituteId || !bulkStatus || !scheduled.length) return;
    setBulkSaving(true);
    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!user)
        throw new Error("Your session has expired. Please sign in again.");
      const classIds = [...new Set(scheduled.map((e) => e.class_id))];
      const batchIds = [...new Set(scheduled.map((e) => e.batch_id))];
      const { data: activeStudents, error: studentError } = await supabase
        .from("institute_students")
        .select("id,class_id")
        .eq("institute_id", instituteId)
        .eq("status", "active")
        .in("class_id", classIds);
      if (studentError) throw studentError;
      const studentRows = activeStudents ?? [];
      if (!studentRows.length)
        throw new Error(
          "There are no active students in the classes scheduled for this date.",
        );
      const studentIds = studentRows.map((s) => s.id as string);
      const { data: enrollments, error: enrollmentError } = await supabase
        .from("institute_student_batches")
        .select("student_id,batch_id")
        .in("student_id", studentIds)
        .in("batch_id", batchIds);
      if (enrollmentError) throw enrollmentError;
      const classByStudent = new Map<string, string>(
        studentRows.map((s) => [s.id as string, s.class_id as string]),
      );
      const enrolledPairs = new Set(
        (enrollments ?? []).map((x) => `${x.student_id}:${x.batch_id}`),
      );
      const rows: {
        institute_id: string;
        timetable_entry_id: string;
        student_id: string;
        class_id: string;
        batch_id: string;
        attendance_date: string;
        status: StatusCode;
        marked_by: string;
      }[] = [];
      for (const entry of scheduled) {
        for (const studentId of studentIds) {
          if (
            classByStudent.get(studentId) === entry.class_id &&
            enrolledPairs.has(`${studentId}:${entry.batch_id}`)
          ) {
            rows.push({
              institute_id: instituteId,
              timetable_entry_id: entry.id,
              student_id: studentId,
              class_id: entry.class_id,
              batch_id: entry.batch_id,
              attendance_date: selectedDate,
              status: bulkStatus,
              marked_by: user.id,
            });
          }
        }
      }
      if (!rows.length)
        throw new Error(
          "No active students are enrolled in the scheduled class and batch combinations.",
        );
      const { error: upsertError } = await supabase
        .from("institute_attendance_records")
        .upsert(rows, {
          onConflict: "timetable_entry_id,attendance_date,student_id",
        });
      if (upsertError) throw upsertError;
      setConfirmBulkVisible(false);
      setBulkStatus(null);
      await load(false);
      showAlert(
        "Bulk attendance saved",
        `${selectedBulkOption?.label ?? "Attendance"} applied to ${new Set(rows.map((r) => r.student_id)).size} student(s) across ${classIds.length} scheduled class(es) for ${dateLabel(chosenDate)}.`,
        "success",
      );
    } catch (error: unknown) {
      showAlert(
        "Unable to apply bulk attendance",
        error instanceof Error ? error.message : "Please try again.",
        "error",
      );
    } finally {
      setBulkSaving(false);
    }
  };

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor={PURPLE_DARK} />
      <LinearGradient
        colors={[PURPLE, PURPLE_DARK, PURPLE_BRIGHT]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.topPanel, { paddingTop: Math.max(insets.top, 12) + 8 }]}
      >
        <View style={styles.topHeading}>
          <View style={{ flex: 1 }}>
            <Text style={styles.eyebrow}>STUDENT REGISTER</Text>
            <Text style={styles.heading}>Attendance</Text>
            <Text style={styles.headerSubtitle}>
              {monthLabel(chosenDate)} · Track daily class attendance
            </Text>
          </View>
          <View style={styles.topActions}>
            {!isTodaySelected && (
              <TouchableOpacity
                activeOpacity={0.8}
                style={styles.todayChipBtn}
                onPress={() => {
                  setSelectedDate(todayIso);
                  setBulkStatus(null);
                }}
              >
                <Ionicons name="today-outline" size={14} color={WHITE} />
                <Text style={styles.todayChipText}>Today</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              activeOpacity={0.8}
              style={styles.roundAction}
              accessibilityLabel="Attendance reports"
              onPress={() => router.push("/attendance-reports" as never)}
            >
              <Ionicons name="bar-chart-outline" size={20} color={WHITE} />
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={0.8}
              style={styles.roundAction}
              accessibilityLabel="Open calendar"
              onPress={() => {
                setMonthCursor(
                  new Date(
                    chosenDate.getFullYear(),
                    chosenDate.getMonth(),
                    1,
                  ),
                );
                setCalendarVisible(true);
              }}
            >
              <Ionicons name="calendar-outline" size={20} color={WHITE} />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.weekStrip}>
          {weekDates.map((d) => {
            const value = isoDate(d);
            const active = value === selectedDate;
            const isToday = value === todayIso;
            const future = value > todayIso;
            return (
              <Pressable
                key={value}
                onPress={() => {
                  setSelectedDate(value);
                  setBulkStatus(null);
                }}
                style={[styles.dayCell, active && styles.dayCellActive]}
              >
                <Text
                  style={[styles.dayShort, active && styles.dayShortActive]}
                >
                  {d.toLocaleDateString("en-IN", { weekday: "short" })}
                </Text>
                <Text
                  style={[
                    styles.dayNumber,
                    active && styles.dayNumberActive,
                    future && !active && styles.futureDate,
                  ]}
                >
                  {d.getDate()}
                </Text>
                <View
                  style={[
                    styles.dayDot,
                    active
                      ? { backgroundColor: PURPLE }
                      : isToday
                        ? { backgroundColor: "#6EE7B7" }
                        : { backgroundColor: "transparent" },
                  ]}
                />
              </Pressable>
            );
          })}
        </View>
      </LinearGradient>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 16) + 115 },
        ]}
        showsVerticalScrollIndicator={false}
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
        {/* Summary Card with Progress Bar */}
        <View style={styles.summaryCard}>
          <View style={styles.summaryTopRow}>
            <View>
              <View style={styles.summaryDateBadge}>
                <Ionicons name="calendar" size={12} color={PURPLE} />
                <Text style={styles.summaryDate}>{dateLabel(chosenDate)}</Text>
              </View>
              <Text style={styles.summaryCount}>
                {markedCount} of {filteredScheduled.length} periods marked
              </Text>
            </View>
            <View style={styles.summaryRight}>
              <Text style={styles.summaryPercent}>{completionPct}%</Text>
              <Text style={styles.summaryPresent}>completed</Text>
            </View>
          </View>
          <View style={styles.summaryProgressTrack}>
            <View
              style={[
                styles.summaryProgressFill,
                { width: `${completionPct}%` },
              ]}
            />
          </View>
        </View>

        {/* Horizontal Class Filter Pills */}
        <View style={styles.filterSection}>
          <View style={styles.filterHeadingRow}>
            <Text style={styles.filterTitle}>Filter by class</Text>
            <Text style={styles.filterCount}>{classes.length} classes</Text>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.classFilterRow}
          >
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => setSelectedClassId("all")}
              style={[
                styles.classFilterPill,
                selectedClassId === "all" && styles.classFilterActive,
              ]}
            >
              <Text
                style={[
                  styles.classFilterText,
                  selectedClassId === "all" && styles.classFilterTextActive,
                ]}
              >
                All ({scheduled.length})
              </Text>
            </TouchableOpacity>
            {classes.map((cls) => {
              const active = selectedClassId === cls.id;
              const classPeriodCount = scheduled.filter(
                (s) => s.class_id === cls.id,
              ).length;
              return (
                <TouchableOpacity
                  key={cls.id}
                  activeOpacity={0.8}
                  onPress={() => setSelectedClassId(cls.id)}
                  style={[
                    styles.classFilterPill,
                    active && styles.classFilterActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.classFilterText,
                      active && styles.classFilterTextActive,
                    ]}
                  >
                    {cls.name} ({classPeriodCount})
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* Bulk Attendance Card */}
        <View style={styles.bulkCard}>
          <View style={styles.bulkHeadingRow}>
            <View style={styles.bulkIcon}>
              <Ionicons name="layers" size={18} color={PURPLE} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.bulkTitle}>Bulk attendance</Text>
              <Text style={styles.bulkSubtitle}>
                Apply one status to all scheduled classes
              </Text>
            </View>
            <View style={styles.bulkAllTag}>
              <Text style={styles.bulkAllTagText}>ALL CLASSES</Text>
            </View>
          </View>

          <View style={styles.bulkOptions}>
            {BULK_OPTIONS.map((option) => {
              const active = bulkStatus === option.code;
              return (
                <Pressable
                  key={option.code}
                  disabled={loading || bulkSaving || scheduled.length === 0}
                  onPress={() => setBulkStatus(active ? null : option.code)}
                  style={[
                    styles.bulkOption,
                    active && {
                      backgroundColor: option.color,
                      borderColor: option.ink,
                      borderWidth: 1.5,
                    },
                    (loading || scheduled.length === 0) &&
                      styles.bulkOptionDisabled,
                  ]}
                  accessibilityRole="button"
                  accessibilityState={{
                    selected: active,
                    disabled: loading || scheduled.length === 0,
                  }}
                >
                  <Ionicons
                    name={option.icon}
                    size={16}
                    color={active ? option.ink : MUTED}
                  />
                  <Text
                    style={[
                      styles.bulkOptionText,
                      active && { color: option.ink },
                    ]}
                  >
                    {option.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.bulkFooter}>
            <Text style={styles.bulkHint}>
              {bulkStatus
                ? `${selectedBulkOption?.label} selected for ${dateLabel(chosenDate)}.`
                : "Choose Present, Absent or Holiday, then confirm."}
            </Text>
            <TouchableOpacity
              activeOpacity={0.85}
              disabled={
                !bulkStatus || loading || bulkSaving || scheduled.length === 0
              }
              onPress={() => setConfirmBulkVisible(true)}
              style={[
                styles.bulkApplyButton,
                (!bulkStatus || loading || scheduled.length === 0) &&
                  styles.bulkApplyDisabled,
              ]}
            >
              <Text style={styles.bulkApplyText}>Apply to all</Text>
              <Feather name="arrow-right" size={14} color={WHITE} />
            </TouchableOpacity>
          </View>
          <Text style={styles.bulkFootnote}>
            Covers every class and batch scheduled on {selectedDay}, regardless
            of class filter.
          </Text>
        </View>

        {/* Scheduled Classes Header */}
        <View style={styles.sectionHeaderRow}>
          <View>
            <Text style={styles.sectionTitle}>Classes scheduled</Text>
            <Text style={styles.sectionSubtitle}>
              {selectedDay} · {filteredScheduled.length} scheduled{" "}
              {filteredScheduled.length === 1 ? "period" : "periods"}
            </Text>
          </View>
        </View>

        {loading ? (
          <View style={styles.skeletonList}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={styles.classCard}>
                <View style={styles.skeletonBadge} />
                <View style={styles.skeletonInfo}>
                  <View style={styles.skeletonTitle} />
                  <View style={styles.skeletonLine} />
                  <View style={styles.skeletonLineShort} />
                </View>
              </View>
            ))}
          </View>
        ) : filteredScheduled.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="calendar-outline" size={28} color={PURPLE} />
            </View>
            <Text style={styles.emptyTitle}>No classes scheduled</Text>
            <Text style={styles.emptyText}>
              There are no timetable entries for {selectedDay} in the selected
              class. Choose another date to view its classes.
            </Text>
          </View>
        ) : (
          filteredScheduled.map((row) => (
            <Pressable
              key={row.id}
              style={[
                styles.classCard,
                row.attendanceComplete && styles.classCardMarked,
              ]}
              onPress={() => openMark(row)}
              accessibilityRole="button"
              accessibilityLabel={
                row.attendanceComplete
                  ? `Edit attendance for ${row.className}, ${row.subjectName}. ${row.presentCount} of ${row.attendanceCount} present`
                  : `Mark attendance for ${row.className}, ${row.subjectName}`
              }
            >
              <LinearGradient
                colors={
                  row.attendanceComplete
                    ? [GREEN_SOFT, "#D2F4E4"]
                    : [LAVENDER, "#DFD3FF"]
                }
                style={styles.subjectBadge}
              >
                <Text
                  style={[
                    styles.subjectInitial,
                    { color: row.attendanceComplete ? GREEN : PURPLE },
                  ]}
                >
                  {row.subjectName.slice(0, 1).toUpperCase()}
                </Text>
              </LinearGradient>

              <View style={styles.classInfo}>
                <View style={styles.classTitleRow}>
                  <Text style={styles.classTitle} numberOfLines={1}>
                    {row.subjectName}
                  </Text>
                  <View style={styles.periodTag}>
                    <Text style={styles.periodTagText}>
                      P{row.periodNumber}
                    </Text>
                  </View>
                </View>

                <Text style={styles.classMeta} numberOfLines={1}>
                  {row.className} · {row.batchName}
                </Text>

                <View style={styles.classSubRow}>
                  <Ionicons name="time-outline" size={12} color={MUTED} />
                  <Text style={styles.classTime}>
                    {timeLabel(row.start)} – {timeLabel(row.end)}
                  </Text>
                  <Text style={styles.dotSep}>•</Text>
                  <Ionicons name="person-outline" size={12} color={MUTED} />
                  <Text style={styles.teacherName} numberOfLines={1}>
                    {row.teacherName}
                  </Text>
                </View>
              </View>

              {row.attendanceComplete ? (
                <View style={styles.savedAttendance}>
                  <View style={styles.savedTopRow}>
                    <Ionicons
                      name="checkmark-circle"
                      size={13}
                      color={GREEN}
                    />
                    <Text style={styles.savedAttendanceCount}>
                      {row.presentCount}/{row.attendanceCount}
                    </Text>
                  </View>
                  <Text style={styles.savedAttendanceLabel}>present</Text>
                </View>
              ) : (
                <View style={styles.markButton}>
                  <Text style={styles.markButtonText}>Mark</Text>
                  <Feather name="chevron-right" size={14} color={WHITE} />
                </View>
              )}
            </Pressable>
          ))
        )}

        <Text style={styles.note}>
          Only classes scheduled for the selected weekday are shown. Use the
          calendar to choose another date.
        </Text>
      </ScrollView>

      <FloatingTabBar />

      {/* Confirm Bulk Modal */}
      <Modal
        visible={confirmBulkVisible}
        transparent
        animationType="fade"
        onRequestClose={() => !bulkSaving && setConfirmBulkVisible(false)}
      >
        <View style={styles.confirmBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => !bulkSaving && setConfirmBulkVisible(false)}
          />
          <View style={styles.confirmCard}>
            <View
              style={[
                styles.confirmIcon,
                { backgroundColor: selectedBulkOption?.color ?? LAVENDER },
              ]}
            >
              <Ionicons
                name={selectedBulkOption?.icon ?? "people"}
                size={26}
                color={selectedBulkOption?.ink ?? PURPLE}
              />
            </View>
            <Text style={styles.confirmTitle}>Confirm bulk attendance</Text>
            <Text style={styles.confirmMessage}>
              {selectedBulkOption?.label} will be saved for all active students
              enrolled in every class and batch scheduled on{" "}
              {dateLabel(chosenDate)} ({selectedDate}). Existing attendance for
              these timetable periods will be overwritten.
            </Text>
            <View style={styles.confirmActions}>
              <TouchableOpacity
                activeOpacity={0.8}
                disabled={bulkSaving}
                style={styles.cancelButton}
                onPress={() => setConfirmBulkVisible(false)}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                activeOpacity={0.85}
                disabled={bulkSaving}
                style={styles.confirmButton}
                onPress={() => void applyBulkAttendance()}
              >
                {bulkSaving ? (
                  <ActivityIndicator color={WHITE} />
                ) : (
                  <Text style={styles.confirmButtonText}>Confirm & save</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Calendar Modal */}
      <Modal
        visible={calendarVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setCalendarVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setCalendarVisible(false)}
          />
          <View
            style={[
              styles.calendarSheet,
              { paddingBottom: Math.max(insets.bottom, 18) },
            ]}
          >
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Select date</Text>
              <TouchableOpacity
                activeOpacity={0.8}
                style={styles.closeButton}
                onPress={() => setCalendarVisible(false)}
              >
                <Ionicons name="close" size={20} color={NAVY} />
              </TouchableOpacity>
            </View>
            <View style={styles.monthNav}>
              <TouchableOpacity
                activeOpacity={0.8}
                style={styles.monthButton}
                onPress={() =>
                  setMonthCursor(
                    new Date(
                      monthCursor.getFullYear(),
                      monthCursor.getMonth() - 1,
                      1,
                    ),
                  )
                }
              >
                <Ionicons name="chevron-back" size={20} color={NAVY} />
              </TouchableOpacity>
              <Text style={styles.monthTitle}>{monthLabel(monthCursor)}</Text>
              <TouchableOpacity
                activeOpacity={0.8}
                style={styles.monthButton}
                onPress={() =>
                  setMonthCursor(
                    new Date(
                      monthCursor.getFullYear(),
                      monthCursor.getMonth() + 1,
                      1,
                    ),
                  )
                }
              >
                <Ionicons name="chevron-forward" size={20} color={NAVY} />
              </TouchableOpacity>
            </View>
            <View style={styles.calendarGrid}>
              {["S", "M", "T", "W", "T", "F", "S"].map((d, i) => (
                <Text key={`${d}${i}`} style={styles.weekdayLabel}>
                  {d}
                </Text>
              ))}
              {calendarCells.map((day, i) => {
                if (day === null)
                  return (
                    <View key={`blank-${i}`} style={styles.calendarDayBlank} />
                  );
                const value = isoDate(
                  new Date(
                    monthCursor.getFullYear(),
                    monthCursor.getMonth(),
                    day,
                  ),
                );
                const active = value === selectedDate;
                const isToday = value === todayIso;
                return (
                  <Pressable
                    key={value}
                    style={[
                      styles.calendarDay,
                      active && styles.calendarDayActive,
                      !active && isToday && styles.calendarDayToday,
                    ]}
                    onPress={() => selectDate(day)}
                  >
                    <Text
                      style={[
                        styles.calendarDayText,
                        active && styles.calendarDayTextActive,
                        !active && isToday && styles.calendarDayTextToday,
                      ]}
                    >
                      {day}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <TouchableOpacity
              activeOpacity={0.85}
              style={styles.selectDateButton}
              onPress={() => {
                setSelectedDate(todayIso);
                setMonthCursor(
                  new Date(new Date().getFullYear(), new Date().getMonth(), 1),
                );
                setBulkStatus(null);
                setCalendarVisible(false);
              }}
            >
              <Ionicons name="today-outline" size={17} color={WHITE} />
              <Text style={styles.selectDateText}>Jump to Today</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <AppAlert
        visible={alert.visible}
        title={alert.title}
        message={alert.message}
        type={alert.type}
        confirmLabel="OK"
        onConfirm={() => setAlert((a) => ({ ...a, visible: false }))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },

  topPanel: {
    paddingHorizontal: 18,
    paddingBottom: 18,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
  },
  topHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 18,
    gap: 10,
  },
  eyebrow: {
    color: "#E2D5FF",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.5,
    marginBottom: 3,
  },
  heading: {
    color: WHITE,
    fontSize: 26,
    fontWeight: "900",
    letterSpacing: -0.5,
  },
  headerSubtitle: { color: "#ECE4FF", fontSize: 11.5, marginTop: 2 },
  topActions: { flexDirection: "row", alignItems: "center", gap: 8 },
  todayChipBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(255,255,255,0.2)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 13,
  },
  todayChipText: { color: WHITE, fontSize: 11.5, fontWeight: "800" },
  roundAction: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.24)",
    alignItems: "center",
    justifyContent: "center",
  },

  weekStrip: { flexDirection: "row", justifyContent: "space-between", gap: 4 },
  dayCell: {
    flex: 1,
    minWidth: 0,
    height: 66,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  dayCellActive: { backgroundColor: WHITE },
  dayShort: { color: "#E2D5FF", fontSize: 11, fontWeight: "700" },
  dayShortActive: { color: PURPLE_DARK },
  dayNumber: { color: WHITE, fontSize: 18, fontWeight: "900" },
  dayNumberActive: { color: PURPLE },
  futureDate: { color: "#D5C6FF" },
  dayDot: { width: 5, height: 5, borderRadius: 3 },

  content: {
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 12,
  },

  // Summary Card
  summaryCard: {
    backgroundColor: WHITE,
    borderRadius: 21,
    padding: 16,
    borderWidth: 1,
    borderColor: BORDER,
    shadowColor: PURPLE_DARK,
    shadowOpacity: 0.045,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  summaryTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  summaryDateBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    alignSelf: "flex-start",
    backgroundColor: LAVENDER,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  summaryDate: { color: PURPLE, fontSize: 11.5, fontWeight: "800" },
  summaryCount: {
    color: NAVY,
    fontSize: 18,
    fontWeight: "900",
    marginTop: 7,
  },
  summaryRight: { alignItems: "flex-end" },
  summaryPercent: { color: PURPLE, fontSize: 26, fontWeight: "900" },
  summaryPresent: { color: MUTED, fontSize: 10.5, fontWeight: "700" },
  summaryProgressTrack: {
    height: 7,
    borderRadius: 5,
    backgroundColor: "#EFEAFD",
    overflow: "hidden",
    marginTop: 12,
  },
  summaryProgressFill: {
    height: "100%",
    borderRadius: 5,
    backgroundColor: PURPLE,
  },

  // Class Filter
  filterSection: {
    backgroundColor: WHITE,
    borderRadius: 20,
    padding: 14,
    borderWidth: 1,
    borderColor: BORDER,
    gap: 10,
  },
  filterHeadingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  filterTitle: { color: NAVY, fontSize: 14, fontWeight: "900" },
  filterCount: { color: MUTED, fontSize: 11.5, fontWeight: "700" },
  classFilterRow: { gap: 8 },
  classFilterPill: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BORDER,
    backgroundColor: "#FAF9FF",
  },
  classFilterActive: { backgroundColor: PURPLE, borderColor: PURPLE },
  classFilterText: {
    color: MUTED,
    fontSize: 12,
    fontWeight: "800",
  },
  classFilterTextActive: { color: WHITE },

  // Bulk Attendance
  bulkCard: {
    backgroundColor: WHITE,
    borderRadius: 21,
    padding: 15,
    borderWidth: 1,
    borderColor: BORDER,
    gap: 12,
    shadowColor: PURPLE_DARK,
    shadowOpacity: 0.04,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 1,
  },
  bulkHeadingRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  bulkIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: LAVENDER,
    alignItems: "center",
    justifyContent: "center",
  },
  bulkTitle: { color: NAVY, fontSize: 15, fontWeight: "900" },
  bulkSubtitle: { color: MUTED, fontSize: 11.5, marginTop: 2 },
  bulkAllTag: {
    backgroundColor: LAVENDER,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  bulkAllTagText: {
    color: PURPLE,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  bulkOptions: { flexDirection: "row", gap: 8 },
  bulkOption: {
    flex: 1,
    minHeight: 44,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: BORDER,
    backgroundColor: "#FAF9FF",
    paddingHorizontal: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
  },
  bulkOptionDisabled: { opacity: 0.45 },
  bulkOptionText: { color: NAVY, fontSize: 11, fontWeight: "800" },
  bulkFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  bulkHint: { flex: 1, color: MUTED, fontSize: 11, lineHeight: 15 },
  bulkApplyButton: {
    backgroundColor: PURPLE,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  bulkApplyDisabled: { opacity: 0.4 },
  bulkApplyText: { color: WHITE, fontSize: 11.5, fontWeight: "900" },
  bulkFootnote: { color: MUTED, fontSize: 10, lineHeight: 14 },

  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
    paddingHorizontal: 2,
  },
  sectionTitle: { color: NAVY, fontSize: 18, fontWeight: "900" },
  sectionSubtitle: { color: MUTED, fontSize: 12, marginTop: 2 },

  // Class Cards
  classCard: {
    backgroundColor: WHITE,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 13,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    shadowColor: PURPLE_DARK,
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  classCardMarked: {
    borderColor: "#B7E4CE",
  },
  subjectBadge: {
    width: 50,
    height: 50,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  subjectInitial: { fontSize: 20, fontWeight: "900" },
  classInfo: { flex: 1, minWidth: 0 },
  classTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  classTitle: { color: NAVY, fontSize: 15.5, fontWeight: "900", flexShrink: 1 },
  periodTag: {
    backgroundColor: LAVENDER,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  periodTagText: {
    color: PURPLE,
    fontSize: 10,
    fontWeight: "900",
  },
  classMeta: { color: "#4B5563", fontSize: 12, fontWeight: "700", marginTop: 3 },
  classSubRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 4,
  },
  classTime: { color: MUTED, fontSize: 11, fontWeight: "600" },
  dotSep: { color: MUTED, fontSize: 10 },
  teacherName: { color: MUTED, fontSize: 11, fontWeight: "600", flexShrink: 1 },

  markButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: PURPLE,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  markButtonText: { color: WHITE, fontSize: 12, fontWeight: "900" },
  savedAttendance: {
    minWidth: 64,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: GREEN_SOFT,
    borderWidth: 1,
    borderColor: "#C8ECDA",
  },
  savedTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  savedAttendanceCount: { color: GREEN, fontSize: 14, fontWeight: "900" },
  savedAttendanceLabel: {
    color: GREEN,
    fontSize: 10,
    fontWeight: "800",
    marginTop: 1,
  },

  emptyCard: {
    backgroundColor: WHITE,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 28,
    alignItems: "center",
  },
  emptyIconCircle: {
    width: 58,
    height: 58,
    borderRadius: 20,
    backgroundColor: LAVENDER,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  emptyTitle: { color: NAVY, fontSize: 16, fontWeight: "900" },
  emptyText: {
    color: MUTED,
    fontSize: 12.5,
    textAlign: "center",
    lineHeight: 19,
    marginTop: 5,
  },
  note: {
    color: MUTED,
    fontSize: 11,
    lineHeight: 16,
    textAlign: "center",
    marginTop: 4,
  },

  skeletonList: { gap: 10 },
  skeletonBadge: {
    width: 50,
    height: 50,
    borderRadius: 16,
    backgroundColor: LAVENDER,
  },
  skeletonInfo: { flex: 1, gap: 8 },
  skeletonTitle: {
    width: "65%",
    height: 14,
    borderRadius: 7,
    backgroundColor: "#E5DDF8",
  },
  skeletonLine: {
    width: "88%",
    height: 10,
    borderRadius: 6,
    backgroundColor: "#EEEAF7",
  },
  skeletonLineShort: {
    width: "55%",
    height: 10,
    borderRadius: 6,
    backgroundColor: "#EEEAF7",
  },

  // Confirm Modal
  confirmBackdrop: {
    flex: 1,
    backgroundColor: "rgba(24,12,48,0.52)",
    alignItems: "center",
    justifyContent: "center",
    padding: 22,
  },
  confirmCard: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: WHITE,
    borderRadius: 26,
    padding: 22,
    alignItems: "center",
  },
  confirmIcon: {
    width: 58,
    height: 58,
    borderRadius: 19,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 13,
  },
  confirmTitle: {
    color: NAVY,
    fontSize: 19,
    fontWeight: "900",
    textAlign: "center",
  },
  confirmMessage: {
    color: MUTED,
    fontSize: 13,
    lineHeight: 20,
    textAlign: "center",
    marginTop: 10,
  },
  confirmActions: {
    flexDirection: "row",
    gap: 10,
    width: "100%",
    marginTop: 20,
  },
  cancelButton: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: "#F3F4F6",
    alignItems: "center",
    justifyContent: "center",
  },
  cancelText: { color: NAVY, fontSize: 13.5, fontWeight: "800" },
  confirmButton: {
    flex: 1.4,
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: PURPLE,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmButtonText: { color: WHITE, fontSize: 13.5, fontWeight: "900" },

  // Calendar Modal
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(24,12,48,0.52)",
    justifyContent: "flex-end",
  },
  calendarSheet: {
    backgroundColor: WHITE,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  sheetHandle: {
    width: 42,
    height: 5,
    borderRadius: 3,
    backgroundColor: "#DDD6F3",
    alignSelf: "center",
    marginBottom: 12,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sheetTitle: { color: NAVY, fontSize: 20, fontWeight: "900" },
  closeButton: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: BG,
    alignItems: "center",
    justifyContent: "center",
  },
  monthNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 16,
    marginBottom: 12,
  },
  monthButton: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: BG,
    alignItems: "center",
    justifyContent: "center",
  },
  monthTitle: { color: NAVY, fontSize: 16.5, fontWeight: "900" },
  calendarGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  weekdayLabel: {
    width: "14.285%",
    textAlign: "center",
    color: MUTED,
    fontWeight: "800",
    paddingVertical: 10,
  },
  calendarDayBlank: { width: "14.285%", height: 44 },
  calendarDay: {
    width: "14.285%",
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
  },
  calendarDayActive: { backgroundColor: PURPLE },
  calendarDayToday: {
    borderWidth: 1.5,
    borderColor: PURPLE,
  },
  calendarDayText: { color: NAVY, fontSize: 14.5, fontWeight: "800" },
  calendarDayTextActive: { color: WHITE },
  calendarDayTextToday: { color: PURPLE },
  selectDateButton: {
    marginTop: 16,
    height: 50,
    borderRadius: 15,
    backgroundColor: PURPLE,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  selectDateText: { color: WHITE, fontSize: 14.5, fontWeight: "900" },
});