import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../../lib/supabase";

const PURPLE = "#611CD0";
const PURPLE_DARK = "#44109D";
const PINK = "#E94D88";
const PINK_DARK = "#C82D69";
const PINK_SOFT = "#FCE8F1";
const NAVY = "#241344";
const BG = "#F6F3FF";
const WHITE = "#FFFFFF";
const MUTED = "#6B7280";
const BORDER = "#E8E0F7";
const GREEN = "#15966A";
const GREEN_SOFT = "#E2F8EE";
const RED = "#D9535D";
const RED_SOFT = "#FFF0EF";
const AMBER = "#B7791F";
const AMBER_SOFT = "#FFF4D8";
const LAVENDER = "#EDE7FF";
const HEADER_GRADIENT = ["#D93877", "#8B1EC4", PURPLE_DARK] as const;

type AttendanceRow = {
  id: string;
  staff_id: string;
  institute_id: string;
  attendance_date: string;
  status: string;
  sessions: string[] | null;
  wage_amount?: number | string | null;
  note?: string | null;
};

type TeacherInfo = {
  full_name: string;
  institute_id: string;
  staff_id: string;
};

const iso = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const monthLabel = (date: Date) =>
  date.toLocaleDateString("en-IN", { month: "long", year: "numeric" });

const prettyDate = (value: string) =>
  new Date(`${value}T12:00:00`).toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

const money = (value: unknown) => {
  const amount = Number(value ?? 0);
  return `₹${(Number.isFinite(amount) ? amount : 0).toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  })}`;
};

const statusMeta = (status?: string) => {
  switch (String(status ?? "").toLowerCase()) {
    case "present":
      return { label: "Present", color: GREEN, background: GREEN_SOFT };
    case "absent":
      return { label: "Absent", color: RED, background: RED_SOFT };
    case "holiday":
      return { label: "Holiday", color: AMBER, background: AMBER_SOFT };
    default:
      return { label: "Not marked", color: MUTED, background: "#F3F0FA" };
  }
};

export default function MyAttendanceScreen() {
  const insets = useSafeAreaInsets();
  const [teacher, setTeacher] = useState<TeacherInfo | null>(null);
  const [attendance, setAttendance] = useState<Record<string, AttendanceRow>>(
    {},
  );
  const [month, setMonth] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const [selectedDate, setSelectedDate] = useState(() => iso(new Date()));
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  const loadAttendance = useCallback(async () => {
    setErrorMessage("");
    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!user) {
        router.replace("/teacher/teacher-login" as never);
        return;
      }

      const { data: members, error: memberError } = await supabase
        .from("institute_team_members")
        .select(
          "id,user_id,institute_id,full_name,phone,role,is_active,staff_id",
        )
        .eq("user_id", user.id)
        .eq("is_active", true);
      if (memberError) throw memberError;

      const member = (members ?? []).find(
        (row: any) => String(row.role ?? "").trim().toLowerCase() === "teacher",
      );
      if (!member?.institute_id) {
        throw new Error(
          "No active teacher membership was found for this account.",
        );
      }

      const { data: staffRows, error: staffError } = await supabase
        .from("institute_staff")
        .select("id,institute_id,full_name,phone")
        .eq("institute_id", member.institute_id);
      if (staffError) throw staffError;

      const linkedId = String(member.staff_id ?? "").trim();

      let staff = (staffRows ?? []).find(
        (row: any) => String(row.id) === linkedId,
      );
      if (!staff) {
        const normalizePhone = (value: unknown) =>
          String(value ?? "")
            .replace(/\D/g, "")
            .slice(-10);
        const memberPhone = normalizePhone(member.phone || user.phone);
        if (memberPhone) {
          staff = (staffRows ?? []).find(
            (row: any) => normalizePhone(row.phone) === memberPhone,
          );
        }
      }
      if (!staff?.id) {
        throw new Error(
          "Your login is not linked to a staff profile. Ask the institute owner to check your teacher account.",
        );
      }

      const teacherInfo: TeacherInfo = {
        full_name: String(staff.full_name || member.full_name || "Teacher"),
        institute_id: String(member.institute_id),
        staff_id: String(staff.id),
      };
      setTeacher(teacherInfo);

      const start = iso(new Date(month.getFullYear(), month.getMonth(), 1));
      const end = iso(new Date(month.getFullYear(), month.getMonth() + 1, 0));

      const { data: rows, error: attendanceError } = await supabase
        .from("staff_attendance")
        .select(
          "id,staff_id,institute_id,attendance_date,status,sessions,wage_amount,note",
        )
        .eq("institute_id", teacherInfo.institute_id)
        .eq("staff_id", teacherInfo.staff_id)
        .gte("attendance_date", start)
        .lte("attendance_date", end)
        .order("attendance_date", { ascending: true });

      if (attendanceError) throw attendanceError;

      const mapped: Record<string, AttendanceRow> = {};
      (rows ?? []).forEach((row: AttendanceRow) => {
        mapped[row.attendance_date] = { ...row, sessions: row.sessions ?? [] };
      });
      setAttendance(mapped);
    } catch (error: unknown) {
      console.error("[MyAttendance] load failed:", error);
      setAttendance({});
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to load your attendance.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [month]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void loadAttendance();
    }, [loadAttendance]),
  );

  const daysInMonth = new Date(
    month.getFullYear(),
    month.getMonth() + 1,
    0,
  ).getDate();
  const leadingBlanks = new Date(
    month.getFullYear(),
    month.getMonth(),
    1,
  ).getDay();
  const calendarCells = useMemo(
    () =>
      Array.from({ length: leadingBlanks + daysInMonth }, (_, index) =>
        index < leadingBlanks ? null : index - leadingBlanks + 1,
      ),
    [leadingBlanks, daysInMonth],
  );

  const monthRows = Object.values(attendance);
  const presentCount = monthRows.filter(
    (row) =>
      row.status?.toLowerCase() === "present" &&
      (row.sessions ?? []).length > 0,
  ).length;
  const absentCount = monthRows.filter(
    (row) => row.status?.toLowerCase() === "absent",
  ).length;
  const holidayCount = monthRows.filter(
    (row) => row.status?.toLowerCase() === "holiday",
  ).length;

  const selectedRecord = attendance[selectedDate];
  const selectedStatus = statusMeta(selectedRecord?.status);
  const todayKey = iso(new Date());
  const isCurrentMonth =
    month.getFullYear() === new Date().getFullYear() &&
    month.getMonth() === new Date().getMonth();
  const isFutureMonth =
    month.getTime() >
    new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();

  const changeMonth = (offset: number) => {
    const next = new Date(month.getFullYear(), month.getMonth() + offset, 1);
    const current = new Date(
      new Date().getFullYear(),
      new Date().getMonth(),
      1,
    );
    if (next > current) return;
    setMonth(next);
    const nextIso = iso(new Date(next.getFullYear(), next.getMonth(), 1));
    setSelectedDate(
      next.getFullYear() === new Date().getFullYear() &&
        next.getMonth() === new Date().getMonth()
        ? todayKey
        : nextIso,
    );
  };

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor={PINK_DARK} />

      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadAttendance();
            }}
            tintColor={PINK}
          />
        }
        contentContainerStyle={{
          paddingBottom: Math.max(insets.bottom, 20) + 24,
        }}
      >
        <LinearGradient
          colors={HEADER_GRADIENT}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 10 }]}
        >
          <View style={styles.headerRow}>
            <TouchableOpacity
              onPress={() => router.back()}
              style={styles.backButton}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Feather name="arrow-left" size={20} color={WHITE} />
            </TouchableOpacity>

            <View style={{ flex: 1 }}>
              <Text style={styles.eyebrow}>TEACHER PORTAL</Text>
              <Text style={styles.title}>My Attendance</Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {teacher?.full_name ?? "Your attendance record"}
              </Text>
            </View>

            <View style={styles.headerIcon}>
              <Feather name="calendar" size={20} color={WHITE} />
            </View>
          </View>

          <View style={styles.summaryCard}>
            <View style={styles.summaryItem}>
              <View style={styles.summaryBadgeGreen}>
                <Text style={styles.summaryValueGreen}>{presentCount}</Text>
              </View>
              <Text style={styles.summaryLabel}>Present</Text>
            </View>

            <View style={styles.summaryDivider} />

            <View style={styles.summaryItem}>
              <View style={styles.summaryBadgeRed}>
                <Text style={styles.summaryValueRed}>{absentCount}</Text>
              </View>
              <Text style={styles.summaryLabel}>Absent</Text>
            </View>

            <View style={styles.summaryDivider} />

            <View style={styles.summaryItem}>
              <View style={styles.summaryBadgeAmber}>
                <Text style={styles.summaryValueAmber}>{holidayCount}</Text>
              </View>
              <Text style={styles.summaryLabel}>Holidays</Text>
            </View>
          </View>
        </LinearGradient>

        <View style={styles.content}>
          {errorMessage ? (
            <View style={styles.errorCard}>
              <Feather name="alert-circle" size={19} color={RED} />
              <View style={{ flex: 1 }}>
                <Text style={styles.errorTitle}>Unable to load attendance</Text>
                <Text style={styles.errorText}>{errorMessage}</Text>
                <TouchableOpacity
                  onPress={() => {
                    setLoading(true);
                    void loadAttendance();
                  }}
                  style={styles.retryButton}
                >
                  <Text style={styles.retryText}>Try again</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          {/* Calendar Card */}
          <View style={styles.calendarCard}>
            <View style={styles.monthHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionTitle}>Attendance calendar</Text>
                <Text style={styles.sectionCaption}>
                  Tap any date to view its record
                </Text>
              </View>

              <View style={styles.monthControls}>
                {!isCurrentMonth && (
                  <TouchableOpacity
                    style={styles.todayBtn}
                    onPress={() => {
                      setMonth(
                        new Date(
                          new Date().getFullYear(),
                          new Date().getMonth(),
                          1,
                        ),
                      );
                      setSelectedDate(todayKey);
                    }}
                  >
                    <Text style={styles.todayBtnText}>Today</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  style={styles.monthArrow}
                  onPress={() => changeMonth(-1)}
                  accessibilityLabel="Previous month"
                >
                  <Feather name="chevron-left" size={20} color={NAVY} />
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.monthArrow,
                    isFutureMonth && { opacity: 0.35 },
                  ]}
                  disabled={isFutureMonth}
                  onPress={() => changeMonth(1)}
                  accessibilityLabel="Next month"
                >
                  <Feather name="chevron-right" size={20} color={NAVY} />
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.monthBanner}>
              <Text style={styles.monthLabel}>{monthLabel(month)}</Text>
            </View>

            <View style={styles.weekRow}>
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
                <Text key={day} style={styles.weekDay}>
                  {day}
                </Text>
              ))}
            </View>

            <View style={styles.calendarGrid}>
              {calendarCells.map((day, index) => {
                if (day === null) {
                  return <View key={`blank-${index}`} style={styles.dayCell} />;
                }

                const dateKey = iso(
                  new Date(month.getFullYear(), month.getMonth(), day),
                );
                const record = attendance[dateKey];
                const meta = statusMeta(record?.status);
                const selected = dateKey === selectedDate;
                const isToday = dateKey === todayKey;
                const hasEligiblePresent =
                  record?.status?.toLowerCase() === "present" &&
                  (record.sessions ?? []).length > 0;

                return (
                  <TouchableOpacity
                    key={dateKey}
                    style={[
                      styles.dayCell,
                      styles.dayButton,
                      record && { backgroundColor: meta.background },
                      isToday && !selected && styles.todayCellBorder,
                      selected && styles.selectedDay,
                    ]}
                    onPress={() => setSelectedDate(dateKey)}
                    activeOpacity={0.75}
                    accessibilityRole="button"
                    accessibilityLabel={`${prettyDate(dateKey)}${record ? `, ${meta.label}` : ", not marked"}`}
                    accessibilityState={{ selected }}
                  >
                    <Text
                      style={[
                        styles.dayNumber,
                        record && { color: meta.color },
                        isToday && !selected && styles.todayText,
                        selected && styles.selectedDayText,
                      ]}
                    >
                      {day}
                    </Text>

                    {record ? (
                      <View
                        style={[
                          styles.dayDot,
                          {
                            backgroundColor: selected
                              ? WHITE
                              : hasEligiblePresent
                                ? GREEN
                                : meta.color,
                          },
                        ]}
                      />
                    ) : (
                      <View style={styles.dayDotPlaceholder} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.legend}>
              <LegendDot color={GREEN} label="Present" />
              <LegendDot color={RED} label="Absent" />
              <LegendDot color={AMBER} label="Holiday" />
              <LegendDot color="#D4CCE6" label="Not marked" />
            </View>
          </View>

          {/* Selected Date Detail Card */}
          <View style={styles.detailCard}>
            <View style={styles.detailHeader}>
              <View style={styles.detailIcon}>
                <Feather name="clipboard" size={18} color={PINK_DARK} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.detailTitle}>Selected date</Text>
                <Text style={styles.detailDate}>{prettyDate(selectedDate)}</Text>
              </View>
              <View
                style={[
                  styles.statusPill,
                  { backgroundColor: selectedStatus.background },
                ]}
              >
                <Text
                  style={[
                    styles.statusPillText,
                    { color: selectedStatus.color },
                  ]}
                >
                  {selectedStatus.label}
                </Text>
              </View>
            </View>

            {loading ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator color={PINK} />
                <Text style={styles.loadingText}>Loading attendance…</Text>
              </View>
            ) : selectedRecord ? (
              <>
                <View style={styles.detailLine}>
                  <Text style={styles.detailLabel}>Sessions</Text>
                  <Text style={styles.detailValue}>
                    {(selectedRecord.sessions ?? []).length
                      ? (selectedRecord.sessions ?? [])
                          .map(
                            (item) =>
                              item.charAt(0).toUpperCase() + item.slice(1),
                          )
                          .join(", ")
                      : "—"}
                  </Text>
                </View>

                <View style={styles.detailLine}>
                  <Text style={styles.detailLabel}>Recorded wage</Text>
                  <Text style={styles.detailWageValue}>
                    {money(selectedRecord.wage_amount)}
                  </Text>
                </View>

                {selectedRecord.note?.trim() ? (
                  <View style={styles.noteBox}>
                    <Text style={styles.detailLabel}>Note</Text>
                    <Text style={styles.noteText}>{selectedRecord.note}</Text>
                  </View>
                ) : null}
              </>
            ) : (
              <View style={styles.emptyState}>
                <View style={styles.emptyIcon}>
                  <Feather name="calendar" size={22} color={PINK_DARK} />
                </View>
                <Text style={styles.emptyTitle}>No attendance recorded</Text>
                <Text style={styles.emptyText}>
                  There is no saved teacher attendance for this date.
                </Text>
              </View>
            )}
          </View>

          <Text style={styles.footerNote}>
            This calendar shows your saved attendance records. It is view-only;
            attendance changes are managed by the institute.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendText}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },

  header: {
    paddingHorizontal: 18,
    paddingBottom: 20,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },

  headerRow: { flexDirection: "row", alignItems: "center", gap: 11 },

  backButton: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.26)",
  },

  eyebrow: {
    color: "#FFE0EC",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.5,
  },

  title: { color: WHITE, fontSize: 25, fontWeight: "900", marginTop: 1 },

  subtitle: { color: "#F7E6FF", fontSize: 12, fontWeight: "600", marginTop: 2 },

  headerIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.26)",
  },

  summaryCard: {
    marginTop: 18,
    borderRadius: 20,
    paddingVertical: 14,
    paddingHorizontal: 10,
    backgroundColor: "rgba(255,255,255,0.15)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.26)",
    flexDirection: "row",
    alignItems: "center",
  },

  summaryItem: { flex: 1, alignItems: "center", gap: 5 },

  summaryBadgeGreen: {
    minWidth: 42,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: GREEN_SOFT,
    alignItems: "center",
  },

  summaryValueGreen: { color: GREEN, fontSize: 18, fontWeight: "900" },

  summaryBadgeRed: {
    minWidth: 42,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: RED_SOFT,
    alignItems: "center",
  },

  summaryValueRed: { color: RED, fontSize: 18, fontWeight: "900" },

  summaryBadgeAmber: {
    minWidth: 42,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: AMBER_SOFT,
    alignItems: "center",
  },

  summaryValueAmber: { color: AMBER, fontSize: 18, fontWeight: "900" },

  summaryLabel: {
    color: "#FFE0EC",
    fontSize: 10.5,
    fontWeight: "700",
  },

  summaryDivider: {
    width: 1,
    height: 36,
    backgroundColor: "rgba(255,255,255,0.24)",
  },

  content: { paddingHorizontal: 16, paddingTop: 18 },

  calendarCard: {
    backgroundColor: WHITE,
    borderRadius: 22,
    padding: 15,
    borderWidth: 1,
    borderColor: BORDER,
    marginBottom: 15,
    shadowColor: PURPLE_DARK,
    shadowOpacity: 0.05,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },

  monthHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },

  sectionTitle: { color: NAVY, fontSize: 16, fontWeight: "900" },

  sectionCaption: {
    color: MUTED,
    fontSize: 10.5,
    fontWeight: "600",
    marginTop: 2,
  },

  monthControls: { flexDirection: "row", alignItems: "center", gap: 6 },

  todayBtn: {
    backgroundColor: PINK_SOFT,
    paddingHorizontal: 10,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },

  todayBtnText: { color: PINK_DARK, fontSize: 11, fontWeight: "900" },

  monthArrow: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: BG,
    borderWidth: 1,
    borderColor: BORDER,
    alignItems: "center",
    justifyContent: "center",
  },

  monthBanner: {
    marginTop: 14,
    marginBottom: 12,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: BG,
    borderWidth: 1,
    borderColor: BORDER,
    alignItems: "center",
  },

  monthLabel: { color: NAVY, fontSize: 16, fontWeight: "900" },

  weekRow: { flexDirection: "row", marginBottom: 6 },

  weekDay: {
    flex: 1,
    textAlign: "center",
    color: PURPLE,
    fontSize: 10.5,
    fontWeight: "800",
  },

  calendarGrid: { flexDirection: "row", flexWrap: "wrap" },

  dayCell: { width: "14.28%", aspectRatio: 0.92, flexGrow: 0, flexShrink: 0 },

  dayButton: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "transparent",
    marginBottom: 3,
  },

  todayCellBorder: {
    borderColor: PINK,
  },

  selectedDay: {
    backgroundColor: PINK,
    borderColor: PINK_DARK,
  },

  dayNumber: { color: NAVY, fontSize: 13, fontWeight: "700" },

  todayText: { color: PINK_DARK, fontWeight: "900" },

  selectedDayText: { color: WHITE, fontWeight: "900" },

  dayDot: { width: 5, height: 5, borderRadius: 3, marginTop: 3 },

  dayDotPlaceholder: { width: 5, height: 5, marginTop: 3 },

  legend: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 14,
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: BORDER,
  },

  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },

  legendDot: { width: 7, height: 7, borderRadius: 4 },

  legendText: { color: MUTED, fontSize: 10.5, fontWeight: "700" },

  detailCard: {
    backgroundColor: WHITE,
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    borderColor: BORDER,
  },

  detailHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 12,
  },

  detailIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },

  detailTitle: { color: NAVY, fontSize: 14.5, fontWeight: "900" },

  detailDate: {
    color: MUTED,
    fontSize: 10.5,
    fontWeight: "600",
    marginTop: 2,
  },

  statusPill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 9 },

  statusPillText: { fontSize: 10.5, fontWeight: "900" },

  detailLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 11,
    borderTopWidth: 1,
    borderTopColor: BORDER,
  },

  detailLabel: { color: MUTED, fontSize: 12, fontWeight: "700" },

  detailValue: {
    color: NAVY,
    fontSize: 12.5,
    fontWeight: "800",
    maxWidth: "62%",
    textAlign: "right",
  },

  detailWageValue: {
    color: GREEN,
    fontSize: 13.5,
    fontWeight: "900",
  },

  noteBox: {
    padding: 11,
    borderRadius: 13,
    backgroundColor: BG,
    borderWidth: 1,
    borderColor: BORDER,
    marginTop: 8,
    gap: 4,
  },

  noteText: { color: NAVY, fontSize: 12, fontWeight: "600", lineHeight: 18 },

  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 18,
  },

  loadingText: { color: MUTED, fontSize: 12, fontWeight: "600" },

  emptyState: {
    alignItems: "center",
    paddingVertical: 20,
    paddingHorizontal: 10,
  },

  emptyIcon: {
    width: 46,
    height: 46,
    borderRadius: 15,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 9,
  },

  emptyTitle: { color: NAVY, fontSize: 13.5, fontWeight: "900" },

  emptyText: {
    color: MUTED,
    fontSize: 11,
    textAlign: "center",
    lineHeight: 17,
    marginTop: 4,
  },

  errorCard: {
    flexDirection: "row",
    gap: 10,
    padding: 14,
    borderRadius: 16,
    backgroundColor: RED_SOFT,
    borderWidth: 1,
    borderColor: "#FFD6D2",
    marginBottom: 14,
  },

  errorTitle: { color: NAVY, fontSize: 13.5, fontWeight: "900" },

  errorText: { color: "#8D4141", fontSize: 11.5, lineHeight: 17, marginTop: 4 },

  retryButton: {
    alignSelf: "flex-start",
    marginTop: 9,
    backgroundColor: PINK,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
  },

  retryText: { color: WHITE, fontSize: 11.5, fontWeight: "800" },

  footerNote: {
    color: MUTED,
    fontSize: 10.5,
    lineHeight: 16,
    marginTop: 13,
    marginHorizontal: 2,
  },
});