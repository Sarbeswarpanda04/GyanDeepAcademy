import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { LinearGradient } from "expo-linear-gradient";
import { supabase } from "../lib/supabase";
import AppAlert, { type AppAlertType } from "../components/AppAlert";
import FloatingTabBar from "../components/FloatingTabBar";

const NAVY = "#351078",
  PURPLE = "#611CD0",
  PURPLE_DARK = "#44109D";
const PURPLE_BRIGHT = "#4C02F7",
  BG = "#F5F2FF",
  WHITE = "#FFFFFF";
const MUTED = "#718096",
  BORDER = "#E9E2F7",
  GREEN = "#397D40";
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
  icon: React.ComponentProps<typeof Feather>["name"];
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
    color: "#E5F4E5",
    ink: "#397D40",
    icon: "check-circle",
  },
  {
    code: "absent",
    label: "All Absent",
    color: "#FBE5E5",
    ink: "#C62828",
    icon: "x-circle",
  },
  {
    code: "holiday",
    label: "Holiday",
    color: "#FBF3CC",
    ink: "#8B7000",
    icon: "sun",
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
  d.toLocaleDateString("en-IN", { weekday: "short", day: "numeric" });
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

  const load = useCallback(async () => {
    setLoading(true);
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
      const [classRes, batchRes, periodRes, subjectRes, teacherRes, entryRes] =
        await Promise.all([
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
    }
  }, [selectedDate]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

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
          const cls = classes.find((x) => x.id === e.class_id),
            batch = batches.find((x) => x.id === e.batch_id);
          const period = periods.find((x) => x.id === e.period_id),
            subject = subjects.find((x) => x.id === e.subject_id);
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
  const calendarCells = useMemo(() => {
    const first = new Date(
        monthCursor.getFullYear(),
        monthCursor.getMonth(),
        1,
      ),
      offset = first.getDay();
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

  // Bulk update follows the same roster, batch-enrolment and upsert rules as
  // attendance-marking.tsx, but repeats the rows for every timetable entry
  // scheduled on the selected weekday (not merely the visible class filter).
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
      await load();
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
        style={[styles.topPanel, { paddingTop: Math.max(insets.top, 10) + 8 }]}
      >
        <View style={styles.topHeading}>
          <View>
            <Text style={styles.eyebrow}>ACADEMY MANAGEMENT</Text>
            <Text style={styles.heading}>Attendance</Text>
            <Text style={styles.headerSubtitle}>
              Track daily class attendance
            </Text>
          </View>
          <View style={styles.topActions}>
            <Pressable
              style={styles.roundAction}
              onPress={() => router.push("/attendance-reports" as never)}
            >
              <Feather name="bar-chart-2" size={21} color={WHITE} />
            </Pressable>
            <Pressable
              style={styles.roundAction}
              onPress={() => setCalendarVisible(true)}
            >
              <Feather name="calendar" size={21} color={WHITE} />
            </Pressable>
          </View>
        </View>
        <View style={styles.weekStrip}>
          {weekDates.map((d) => {
            const value = isoDate(d),
              active = value === selectedDate,
              future = value > isoDate(new Date());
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
              </Pressable>
            );
          })}
        </View>
      </LinearGradient>

      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.filterSection}>
          <View style={styles.filterHeadingRow}>
            <Text style={styles.filterTitle}>Filter by class</Text>
            <Text style={styles.filterCount}>{classes.length} classes</Text>
          </View>
          <View style={styles.classFilterGrid}>
            <Pressable
              onPress={() => setSelectedClassId("all")}
              style={[
                styles.classFilterItem,
                selectedClassId === "all" && styles.classFilterActive,
              ]}
            >
              <Text
                style={[
                  styles.classFilterText,
                  selectedClassId === "all" && styles.classFilterTextActive,
                ]}
              >
                All
              </Text>
            </Pressable>
            {classes.map((cls) => {
              const active = selectedClassId === cls.id;
              return (
                <Pressable
                  key={cls.id}
                  onPress={() => setSelectedClassId(cls.id)}
                  style={[
                    styles.classFilterItem,
                    active && styles.classFilterActive,
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.classFilterText,
                      active && styles.classFilterTextActive,
                    ]}
                  >
                    {cls.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={styles.bulkCard}>
          <View style={styles.bulkHeadingRow}>
            <View style={styles.bulkIcon}>
              <Feather name="layers" size={17} color={PURPLE} />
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
                  <Feather
                    name={option.icon}
                    size={15}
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
                  {active ? (
                    <Feather name="check" size={14} color={option.ink} />
                  ) : null}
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
            <Pressable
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
              <Feather name="arrow-right" size={15} color={WHITE} />
            </Pressable>
          </View>
          <Text style={styles.bulkFootnote}>
            Bulk action ignores the class filter and covers every class/batch
            scheduled on this date.
          </Text>
        </View>

        <View style={styles.summaryCard}>
          <View>
            <Text style={styles.summaryDate}>{dateLabel(chosenDate)}</Text>
            <Text style={styles.summaryCount}>
              {markedCount} of {filteredScheduled.length} marked
            </Text>
          </View>
          <View style={styles.summaryRight}>
            <Text style={styles.summaryPercent}>
              {filteredScheduled.length
                ? Math.round((markedCount / filteredScheduled.length) * 100)
                : 0}
              %
            </Text>
            <Text style={styles.summaryPresent}>periods marked</Text>
          </View>
        </View>
        <Text style={styles.sectionTitle}>Classes scheduled</Text>
        <Text style={styles.sectionSubtitle}>
          {selectedDay} · {filteredScheduled.length} scheduled{" "}
          {filteredScheduled.length === 1 ? "period" : "periods"}
        </Text>

        {loading ? (
          <View style={styles.skeletonList}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={styles.classCard}>
                <View style={styles.skeletonBadge} />
                <View style={styles.skeletonInfo}>
                  <View style={styles.skeletonTitle} />
                  <View style={styles.skeletonLine} />
                  <View style={styles.skeletonLineShort} />
                  <View style={styles.skeletonLineTiny} />
                </View>
              </View>
            ))}
          </View>
        ) : filteredScheduled.length === 0 ? (
          <View style={styles.emptyCard}>
            <Feather name="calendar" size={30} color={MUTED} />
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
              style={styles.classCard}
              onPress={() => openMark(row)}
              accessibilityRole="button"
              accessibilityLabel={
                row.attendanceComplete
                  ? `Edit attendance for ${row.className}, ${row.subjectName}. ${row.presentCount} of ${row.attendanceCount} present`
                  : `Mark attendance for ${row.className}, ${row.subjectName}`
              }
            >
              <View style={styles.subjectBadge}>
                <Text style={styles.subjectInitial}>
                  {row.subjectName.slice(0, 1).toUpperCase()}
                </Text>
              </View>
              <View style={styles.classInfo}>
                <Text style={styles.classTitle} numberOfLines={1}>
                  {row.subjectName}
                </Text>
                <Text style={styles.classMeta} numberOfLines={1}>
                  {row.className} · {row.batchName}
                </Text>
                <Text style={styles.classTime}>
                  {timeLabel(row.start)} – {timeLabel(row.end)} · Period{" "}
                  {row.periodNumber}
                </Text>
                <Text style={styles.teacherName} numberOfLines={1}>
                  {row.teacherName}
                </Text>
              </View>
              {row.attendanceComplete ? (
                <View style={styles.savedAttendance}>
                  <Text style={styles.savedAttendanceCount}>
                    {row.presentCount}/{row.attendanceCount}
                  </Text>
                  <Text style={styles.savedAttendanceLabel}>present</Text>
                </View>
              ) : (
                <View style={styles.markButton}>
                  <Text style={styles.markButtonText}>Mark now</Text>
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
                { backgroundColor: selectedBulkOption?.color ?? "#EEE7FF" },
              ]}
            >
              <Feather
                name={selectedBulkOption?.icon ?? "users"}
                size={25}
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
              <Pressable
                disabled={bulkSaving}
                style={styles.cancelButton}
                onPress={() => setConfirmBulkVisible(false)}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={bulkSaving}
                style={styles.confirmButton}
                onPress={() => void applyBulkAttendance()}
              >
                {bulkSaving ? (
                  <ActivityIndicator color={WHITE} />
                ) : (
                  <Text style={styles.confirmButtonText}>Confirm & save</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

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
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Select date</Text>
              <Pressable
                style={styles.closeButton}
                onPress={() => setCalendarVisible(false)}
              >
                <Feather name="x" size={22} color={NAVY} />
              </Pressable>
            </View>
            <View style={styles.monthNav}>
              <Pressable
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
                <Feather name="chevron-left" size={24} color={NAVY} />
              </Pressable>
              <Text style={styles.monthTitle}>{monthLabel(monthCursor)}</Text>
              <Pressable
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
                <Feather name="chevron-right" size={24} color={NAVY} />
              </Pressable>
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
                  ),
                  active = value === selectedDate;
                return (
                  <Pressable
                    key={value}
                    style={[
                      styles.calendarDay,
                      active && styles.calendarDayActive,
                    ]}
                    onPress={() => selectDate(day)}
                  >
                    <Text
                      style={[
                        styles.calendarDayText,
                        active && styles.calendarDayTextActive,
                      ]}
                    >
                      {day}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Pressable
              style={styles.selectDateButton}
              onPress={() => {
                setSelectedDate(isoDate(new Date()));
                setMonthCursor(
                  new Date(new Date().getFullYear(), new Date().getMonth(), 1),
                );
                setBulkStatus(null);
                setCalendarVisible(false);
              }}
            >
              <Text style={styles.selectDateText}>Today</Text>
            </Pressable>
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
    paddingHorizontal: 20,
    paddingBottom: 20,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
  },
  topHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 20,
    gap: 12,
  },
  eyebrow: {
    color: "#E9DFFF",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.5,
    marginBottom: 5,
  },
  heading: {
    color: WHITE,
    fontSize: 27,
    fontWeight: "900",
    letterSpacing: -0.6,
  },
  headerSubtitle: { color: "#E5D9FF", fontSize: 12, marginTop: 4 },
  topActions: { flexDirection: "row", gap: 9 },
  roundAction: {
    width: 44,
    height: 44,
    borderRadius: 15,
    backgroundColor: "rgba(255,255,255,0.17)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  weekStrip: { flexDirection: "row", justifyContent: "space-between", gap: 2 },
  dayCell: {
    flex: 1,
    minWidth: 0,
    height: 68,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  dayCellActive: { backgroundColor: WHITE },
  dayShort: { color: "#E5D9FF", fontSize: 11, fontWeight: "700" },
  dayShortActive: { color: PURPLE_DARK },
  dayNumber: { color: WHITE, fontSize: 19, fontWeight: "900" },
  dayNumberActive: { color: PURPLE },
  futureDate: { color: "#D8C8FF" },
  content: {
    paddingHorizontal: 15,
    paddingTop: 16,
    paddingBottom: 125,
    gap: 12,
  },
  filterSection: {
    backgroundColor: WHITE,
    borderRadius: 19,
    padding: 13,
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
  filterCount: { color: MUTED, fontSize: 11, fontWeight: "700" },
  classFilterGrid: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  classFilterItem: {
    width: "18.5%",
    minHeight: 37,
    paddingHorizontal: 4,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: BORDER,
    backgroundColor: "#FAF9FF",
    alignItems: "center",
    justifyContent: "center",
  },
  classFilterActive: { backgroundColor: PURPLE, borderColor: PURPLE },
  classFilterText: {
    color: "#5B556B",
    fontSize: 11,
    fontWeight: "800",
    textAlign: "center",
  },
  classFilterTextActive: { color: WHITE },
  bulkCard: {
    backgroundColor: WHITE,
    borderRadius: 21,
    padding: 14,
    borderWidth: 1,
    borderColor: "#DED4F4",
    gap: 12,
    shadowColor: PURPLE_DARK,
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 1,
  },
  bulkHeadingRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  bulkIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    backgroundColor: "#EEE7FF",
    alignItems: "center",
    justifyContent: "center",
  },
  bulkTitle: { color: NAVY, fontSize: 15, fontWeight: "900" },
  bulkSubtitle: { color: MUTED, fontSize: 11, marginTop: 3 },
  bulkAllTag: {
    backgroundColor: "#F1ECFF",
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 5,
  },
  bulkAllTagText: {
    color: PURPLE_DARK,
    fontSize: 8,
    fontWeight: "900",
    letterSpacing: 0.5,
  },
  bulkOptions: { flexDirection: "row", gap: 7 },
  bulkOption: {
    flex: 1,
    minHeight: 43,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BORDER,
    backgroundColor: "#FAF9FF",
    paddingHorizontal: 6,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  bulkOptionDisabled: { opacity: 0.45 },
  bulkOptionText: { color: NAVY, fontSize: 10, fontWeight: "800" },
  bulkFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  bulkHint: { flex: 1, color: MUTED, fontSize: 10, lineHeight: 15 },
  bulkApplyButton: {
    backgroundColor: PURPLE,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  bulkApplyDisabled: { opacity: 0.4 },
  bulkApplyText: { color: WHITE, fontSize: 11, fontWeight: "900" },
  bulkFootnote: { color: "#8A829A", fontSize: 9, lineHeight: 13 },
  summaryCard: {
    backgroundColor: WHITE,
    borderRadius: 21,
    padding: 17,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: 94,
    borderWidth: 1,
    borderColor: BORDER,
  },
  summaryDate: { color: MUTED, fontSize: 13, fontWeight: "700" },
  summaryCount: { color: NAVY, fontSize: 20, fontWeight: "900", marginTop: 6 },
  summaryRight: { alignItems: "flex-end" },
  summaryPercent: { color: PURPLE, fontSize: 27, fontWeight: "900" },
  summaryPresent: { color: MUTED, fontSize: 10, fontWeight: "700" },
  sectionTitle: { color: NAVY, fontSize: 17, fontWeight: "900", marginTop: 5 },
  sectionSubtitle: {
    color: MUTED,
    fontSize: 12,
    marginTop: -7,
    marginBottom: 1,
  },
  classCard: {
    backgroundColor: WHITE,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  subjectBadge: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: "#EEE8FF",
    alignItems: "center",
    justifyContent: "center",
  },
  subjectInitial: { color: PURPLE_DARK, fontSize: 21, fontWeight: "900" },
  classInfo: { flex: 1, minWidth: 0 },
  classTitle: { color: NAVY, fontSize: 16, fontWeight: "900" },
  classMeta: { color: "#4B5563", fontSize: 12, marginTop: 3 },
  classTime: { color: MUTED, fontSize: 11, marginTop: 3 },
  teacherName: { color: MUTED, fontSize: 11, marginTop: 3 },
  markButton: {
    backgroundColor: PURPLE,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  markButtonText: { color: WHITE, fontSize: 11, fontWeight: "900" },
  savedAttendance: {
    minWidth: 62,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 7,
    paddingVertical: 7,
    borderRadius: 12,
    backgroundColor: "#E5F4E5",
  },
  savedAttendanceCount: { color: GREEN, fontSize: 15, fontWeight: "900" },
  savedAttendanceLabel: {
    color: GREEN,
    fontSize: 10,
    fontWeight: "800",
    marginTop: 1,
  },
  emptyCard: {
    backgroundColor: WHITE,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 25,
    alignItems: "center",
    gap: 8,
  },
  emptyTitle: { color: NAVY, fontSize: 17, fontWeight: "900" },
  emptyText: {
    color: MUTED,
    fontSize: 13,
    textAlign: "center",
    lineHeight: 20,
  },
  note: {
    color: MUTED,
    fontSize: 11,
    lineHeight: 17,
    textAlign: "center",
    marginTop: 5,
  },
  skeletonList: { gap: 10 },
  skeletonBadge: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: "#EEE8FF",
  },
  skeletonInfo: { flex: 1, gap: 8 },
  skeletonTitle: {
    width: "68%",
    height: 14,
    borderRadius: 7,
    backgroundColor: "#E5DDF8",
  },
  skeletonLine: {
    width: "90%",
    height: 9,
    borderRadius: 6,
    backgroundColor: "#EEEAF7",
  },
  skeletonLineShort: {
    width: "58%",
    height: 9,
    borderRadius: 6,
    backgroundColor: "#EEEAF7",
  },
  skeletonLineTiny: {
    width: "38%",
    height: 8,
    borderRadius: 6,
    backgroundColor: "#F1EDF9",
  },
  confirmBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15,10,30,0.48)",
    alignItems: "center",
    justifyContent: "center",
    padding: 22,
  },
  confirmCard: {
    width: "100%",
    maxWidth: 420,
    backgroundColor: WHITE,
    borderRadius: 25,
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
    borderRadius: 13,
    backgroundColor: "#F1EFF6",
    alignItems: "center",
    justifyContent: "center",
  },
  cancelText: { color: NAVY, fontSize: 13, fontWeight: "800" },
  confirmButton: {
    flex: 1.4,
    minHeight: 48,
    borderRadius: 13,
    backgroundColor: PURPLE,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmButtonText: { color: WHITE, fontSize: 13, fontWeight: "900" },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(10,20,35,0.42)",
    justifyContent: "flex-end",
  },
  calendarSheet: {
    backgroundColor: WHITE,
    borderTopLeftRadius: 30,
    borderTopRightRadius: 30,
    paddingHorizontal: 20,
    paddingTop: 22,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sheetTitle: { color: NAVY, fontSize: 22, fontWeight: "900" },
  closeButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: BG,
    alignItems: "center",
    justifyContent: "center",
  },
  monthNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 18,
    marginBottom: 14,
  },
  monthButton: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: BG,
    alignItems: "center",
    justifyContent: "center",
  },
  monthTitle: { color: NAVY, fontSize: 17, fontWeight: "900" },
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
  calendarDayBlank: { width: "14.285%", height: 46 },
  calendarDay: {
    width: "14.285%",
    height: 46,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
  },
  calendarDayActive: { backgroundColor: PURPLE },
  calendarDayText: { color: NAVY, fontSize: 15, fontWeight: "800" },
  calendarDayTextActive: { color: WHITE },
  selectDateButton: {
    marginTop: 17,
    height: 52,
    borderRadius: 15,
    backgroundColor: PURPLE,
    alignItems: "center",
    justifyContent: "center",
  },
  selectDateText: { color: WHITE, fontSize: 15, fontWeight: "900" },
});
