import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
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
import { useFocusEffect, router } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../lib/supabase";
import AppAlert, { type AppAlertType } from "../components/AppAlert";

const NAVY = "#241344";
const PURPLE = "#611CD0";
const PURPLE_DARK = "#44109D";
const PURPLE_BRIGHT = "#4C02F7";
const LAVENDER = "#EDE7FF";
const BG = "#F3F3FF";
const MUTED = "#6B7280";
const BORDER = "#E8E3F5";
const WHITE = "#FFFFFF";
const GREEN = "#16845D";
const GREEN_SOFT = "#E7F8F0";
const RED = "#D94356";
const RED_SOFT = "#FFF0F2";
const AMBER = "#B7791F";
const AMBER_SOFT = "#FFF5DA";
const BLUE = "#0284C7";
const BLUE_SOFT = "#E0F2FE";

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

type Session = "morning" | "evening" | "batch";
type ExclusiveChoice = "absent" | "holiday";
type Choice = ExclusiveChoice | Session;
type Selection = ExclusiveChoice | Session[] | null;

type Staff = {
  id: string;
  institute_id: string;
  full_name: string;
  photo_path: string | null;
  salary_type: string;
  salary_amount: number;
  weekly_holidays: string[] | null;
  photo_url: string | null;
};

const iso = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const parseDate = (value: string): Date => {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day, 12);
};

const prettyDate = (value: string): string =>
  parseDate(value).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "T";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

const choices: {
  key: Choice;
  label: string;
  icon: IoniconName;
  color: string;
  bg: string;
}[] = [
  {
    key: "morning",
    label: "Morning",
    icon: "sunny",
    color: BLUE,
    bg: BLUE_SOFT,
  },
  {
    key: "evening",
    label: "Evening",
    icon: "moon",
    color: PURPLE,
    bg: LAVENDER,
  },
  {
    key: "batch",
    label: "Batch",
    icon: "layers",
    color: GREEN,
    bg: GREEN_SOFT,
  },
  {
    key: "absent",
    label: "Absent",
    icon: "close-circle",
    color: RED,
    bg: RED_SOFT,
  },
  {
    key: "holiday",
    label: "Holiday",
    icon: "calendar",
    color: AMBER,
    bg: AMBER_SOFT,
  },
];

export default function StaffAttendanceScreen() {
  const insets = useSafeAreaInsets();

  const [date, setDate] = useState(iso(new Date()));
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [calendarMonth, setCalendarMonth] = useState(new Date());
  const [showYearPicker, setShowYearPicker] = useState(false);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [selections, setSelections] = useState<Record<string, Selection>>({});
  const [saved, setSaved] = useState<Record<string, Selection>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [instituteId, setInstituteId] = useState("");

  const currentYear = new Date().getFullYear();

  const yearOptions = Array.from(
    { length: currentYear + 11 - 1900 },
    (_, index) => currentYear + 10 - index,
  );

  const daysInMonth = new Date(
    calendarMonth.getFullYear(),
    calendarMonth.getMonth() + 1,
    0,
  ).getDate();

  const firstWeekday = new Date(
    calendarMonth.getFullYear(),
    calendarMonth.getMonth(),
    1,
  ).getDay();

  const calendarCells = [
    ...Array(firstWeekday).fill(0),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];

  const openAttendanceCalendar = () => {
    setCalendarMonth(parseDate(date));
    setShowYearPicker(false);
    setShowDatePicker(true);
  };

  const selectAttendanceDate = (value: string) => {
    if (value > iso(new Date())) return;

    setShowDatePicker(false);
    setShowYearPicker(false);

    if (value !== date) {
      setLoading(true);
      setSelections({});
      setSaved({});
      setDate(value);
    }
  };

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

  const showAlert = (
    title: string,
    message: string,
    type: AppAlertType = "info",
  ) => {
    setAlert({ visible: true, title, message, type });
  };

  const load = useCallback(
    async (showLoader = true) => {
      if (showLoader) setLoading(true);

      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError) throw authError;
        if (!user) throw new Error("Please sign in again.");

        const { data: members, error: memberError } = await supabase
          .from("institute_members")
          .select("institute_id,role")
          .eq("user_id", user.id);

        if (memberError) throw memberError;

        if (!members?.length) {
          throw new Error("Your account is not linked to an institute.");
        }

        if (members.length !== 1) {
          throw new Error(
            "This account has multiple institute memberships. Select an institute first.",
          );
        }

        const iid = members[0].institute_id as string;
        setInstituteId(iid);

        const { data: people, error: staffError } = await supabase
          .from("institute_staff")
          .select(
            "id,institute_id,full_name,photo_path,salary_type,salary_amount,weekly_holidays",
          )
          .eq("institute_id", iid)
          .eq("status", "active")
          .order("full_name");

        if (staffError) throw staffError;

        const withPhotos: Staff[] = await Promise.all(
          (people ?? []).map(async (person: any) => {
            let photo_url: string | null = null;

            if (person.photo_path) {
              const { data } = await supabase.storage
                .from("staff-photos")
                .createSignedUrl(person.photo_path, 3600);

              photo_url = data?.signedUrl ?? null;
            }

            return { ...person, photo_url } as Staff;
          }),
        );

        setStaff(withPhotos);

        const { data: records, error: attendanceError } = await supabase
          .from("staff_attendance")
          .select(
            "id,staff_id,institute_id,attendance_date,status,sessions,wage_amount,note",
          )
          .eq("institute_id", iid)
          .eq("attendance_date", date);

        if (attendanceError) throw attendanceError;

        const mapped: Record<string, Selection> = {};

        (records ?? []).forEach((record: any) => {
          if (record.status === "absent" || record.status === "holiday") {
            mapped[record.staff_id] = record.status;
          } else {
            const valid = (record.sessions ?? []).filter(
              (value: unknown): value is Session =>
                value === "morning" || value === "evening" || value === "batch",
            );

            mapped[record.staff_id] = valid.length ? valid : null;
          }
        });

        setSaved(mapped);
        setSelections(mapped);
      } catch (error: any) {
        showAlert(
          "Unable to load attendance",
          error?.message ?? "Please try again.",
          "error",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [date],
  );

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const counts = useMemo(() => {
    const values = staff.map((person) => selections[person.id] ?? null);

    const marked = values.filter(
      (value) =>
        value === "absent" ||
        value === "holiday" ||
        (Array.isArray(value) && value.length > 0),
    ).length;

    const present = values.filter(
      (value) => Array.isArray(value) && value.length > 0,
    ).length;

    return {
      marked,
      present,
      unmarked: values.length - marked,
    };
  }, [staff, selections]);

  const changeDate = (offset: number) => {
    const nextDate = parseDate(date);
    nextDate.setDate(nextDate.getDate() + offset);

    const next = iso(nextDate);

    if (next > iso(new Date())) return;

    setShowDatePicker(false);
    setLoading(true);
    setSelections({});
    setSaved({});
    setDate(next);
  };

  const selectChoice = (id: string, choice: Choice): void => {
    setSelections((previous) => {
      const current: Selection = previous[id] ?? null;

      if (choice === "absent" || choice === "holiday") {
        return {
          ...previous,
          [id]: current === choice ? null : choice,
        };
      }

      const currentSessions: Session[] = Array.isArray(current) ? current : [];

      const nextSessions: Session[] = currentSessions.includes(choice)
        ? currentSessions.filter((session) => session !== choice)
        : [...currentSessions, choice];

      return {
        ...previous,
        [id]: nextSessions.length > 0 ? nextSessions : null,
      };
    });
  };

  const applyBulkChoice = (preset: "morning" | "evening" | "holiday" | "clear") => {
    if (!staff.length) return;
    const next: Record<string, Selection> = {};
    for (const person of staff) {
      if (preset === "clear") {
        next[person.id] = null;
      } else if (preset === "holiday") {
        next[person.id] = "holiday";
      } else {
        next[person.id] = [preset];
      }
    }
    setSelections(next);
  };

  const save = async () => {
    if (!instituteId) {
      showAlert(
        "Institute not found",
        "Please reload this screen and try again.",
        "error",
      );
      return;
    }

    if (!staff.length) {
      showAlert(
        "No teachers",
        "There are no active teachers to mark.",
        "warning",
      );
      return;
    }

    const unmarked = staff.filter((person) => {
      const value = selections[person.id];

      return !(
        value === "absent" ||
        value === "holiday" ||
        (Array.isArray(value) && value.length > 0)
      );
    });

    if (unmarked.length) {
      showAlert(
        "Attendance incomplete",
        `Please mark attendance for ${unmarked.length} teacher(s) before saving.`,
        "warning",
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
      if (!user) throw new Error("Please sign in again.");

      const payload = staff.map((person) => {
        const choice = selections[person.id];

        if (!choice) {
          throw new Error(`Please mark attendance for ${person.full_name}.`);
        }

        const status =
          choice === "absent"
            ? "absent"
            : choice === "holiday"
              ? "holiday"
              : "present";

        const sessions: Session[] =
          status === "present" && Array.isArray(choice) ? choice : [];

        let wage = 0;

        if (status === "present" && sessions.length > 0) {
          const salary = Number(person.salary_amount) || 0;

          if (person.salary_type === "batch") {
            wage = sessions.length * salary;
          } else if (person.salary_type === "daily") {
            wage = salary;
          } else {
            const selectedDate = parseDate(date);

            const daysInMonth = new Date(
              selectedDate.getFullYear(),
              selectedDate.getMonth() + 1,
              0,
            ).getDate();

            wage = salary / daysInMonth;
          }
        }

        return {
          staff_id: person.id,
          institute_id: instituteId,
          attendance_date: date,
          status,
          sessions,
          wage_amount: wage,
          updated_by: user.id,
        };
      });

      const { error } = await supabase
        .from("staff_attendance")
        .upsert(payload, {
          onConflict: "staff_id,attendance_date",
        });

      if (error) throw error;

      setSaved({ ...selections });

      showAlert(
        "Attendance saved",
        `Attendance for ${prettyDate(date)} has been saved for all ${staff.length} teachers.`,
        "success",
      );
    } catch (error: any) {
      showAlert(
        "Could not save attendance",
        error?.message ?? "Please check your permissions and try again.",
        "error",
      );
    } finally {
      setSaving(false);
    }
  };

  const todayIso = iso(new Date());
  const isTodaySelected = date === todayIso;

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor={PURPLE_DARK} />

      <LinearGradient
        colors={[PURPLE, PURPLE_DARK, PURPLE_BRIGHT]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.top, { paddingTop: Math.max(insets.top, 12) + 10 }]}
      >
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => router.back()}
            style={styles.back}
            activeOpacity={0.8}
            accessibilityLabel="Go back"
          >
            <Feather name="arrow-left" size={20} color={WHITE} />
          </TouchableOpacity>

          <View style={{ flex: 1 }}>
            <Text style={styles.eyebrow}>STAFF REGISTER</Text>
            <Text style={styles.title}>Mark Attendance</Text>
            <Text style={styles.subtitle}>
              Daily session & leave log for teachers
            </Text>
          </View>

          {!isTodaySelected ? (
            <TouchableOpacity
              onPress={() => selectAttendanceDate(todayIso)}
              style={styles.todayChipBtn}
              activeOpacity={0.8}
            >
              <Ionicons name="today-outline" size={14} color={WHITE} />
              <Text style={styles.todayChipText}>Today</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.headerBadgeIcon}>
              <Ionicons name="checkmark-done-circle" size={23} color={WHITE} />
            </View>
          )}
        </View>

        {/* Date Selector Card */}
        <View style={styles.dateCard}>
          <TouchableOpacity
            style={styles.dateArrow}
            onPress={() => changeDate(-1)}
            activeOpacity={0.75}
            accessibilityLabel="Previous day"
          >
            <Ionicons name="chevron-back" size={20} color={NAVY} />
          </TouchableOpacity>

          <Pressable style={styles.dateMiddle} onPress={openAttendanceCalendar}>
            <View style={styles.dateMainRow}>
              <Ionicons name="calendar" size={16} color={PURPLE} />
              <Text style={styles.dateText}>{prettyDate(date)}</Text>
            </View>

            <View style={styles.todayRow}>
              <Text style={styles.todayText}>
                {isTodaySelected ? "Today · Tap to change" : "Tap to pick date"}
              </Text>
              <Feather name="chevron-down" size={14} color={PURPLE} />
            </View>
          </Pressable>

          <TouchableOpacity
            disabled={date >= todayIso}
            activeOpacity={0.75}
            style={[
              styles.dateArrow,
              date >= todayIso && styles.disabledDateArrow,
            ]}
            onPress={() => changeDate(1)}
            accessibilityLabel="Next day"
          >
            <Ionicons name="chevron-forward" size={20} color={NAVY} />
          </TouchableOpacity>
        </View>

        {/* Progress Card */}
        <View style={styles.progressCard}>
          <View style={styles.progressTopRow}>
            <View>
              <Text style={styles.progressLabel}>Register completion</Text>
              <Text style={styles.progressValue}>
                {counts.marked}{" "}
                <Text style={styles.progressOf}>/ {staff.length} marked</Text>
              </Text>
            </View>
            <View style={styles.progressPercentBadge}>
              <Text style={styles.progressPercent}>
                {staff.length
                  ? Math.round((counts.marked / staff.length) * 100)
                  : 0}
                %
              </Text>
            </View>
          </View>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${staff.length ? (counts.marked / staff.length) * 100 : 0}%`,
                },
              ]}
            />
          </View>
          <View style={styles.progressLegend}>
            <View style={styles.legendItem}>
              <View style={styles.legendDotPresent} />
              <Text style={styles.legendText}>{counts.present} present</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={styles.legendDotDone} />
              <Text style={styles.legendText}>{counts.marked} marked</Text>
            </View>
            <View style={styles.legendItem}>
              <View style={styles.legendDotPending} />
              <Text style={styles.legendText}>{counts.unmarked} pending</Text>
            </View>
          </View>
        </View>
      </LinearGradient>

      {/* Calendar Modal */}
      <Modal
        visible={showDatePicker}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setShowDatePicker(false);
          setShowYearPicker(false);
        }}
      >
        <View style={styles.calendarModalRoot}>
          <Pressable
            style={styles.calendarShade}
            onPress={() => {
              setShowDatePicker(false);
              setShowYearPicker(false);
            }}
          />
          <View style={styles.calendarSheet}>
            <View style={styles.calendarHandle} />
            <Text style={styles.calendarSheetTitle}>
              Select attendance date
            </Text>

            <View style={styles.datePicker}>
              <View style={styles.calendarTop}>
                <View>
                  <Text style={styles.calendarEyebrow}>ATTENDANCE DATE</Text>
                  <Text style={styles.calendarHint}>Choose a date</Text>
                </View>
                <Pressable
                  style={styles.todayButton}
                  onPress={() => {
                    setCalendarMonth(new Date());
                    setShowYearPicker(false);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Go to current month"
                >
                  <Ionicons name="calendar-outline" size={14} color={PURPLE} />
                  <Text style={styles.todayButtonText}>Today</Text>
                </Pressable>
              </View>

              <View style={styles.monthRow}>
                <Pressable
                  style={styles.monthArrow}
                  onPress={() => {
                    setShowYearPicker(false);
                    setCalendarMonth(
                      new Date(
                        calendarMonth.getFullYear(),
                        calendarMonth.getMonth() - 1,
                        1,
                      ),
                    );
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Previous month"
                >
                  <Ionicons name="chevron-back" size={20} color={PURPLE} />
                </Pressable>

                <Pressable
                  style={styles.monthTitleButton}
                  onPress={() => setShowYearPicker((visible) => !visible)}
                  accessibilityRole="button"
                  accessibilityLabel="Choose year"
                  accessibilityState={{ expanded: showYearPicker }}
                >
                  <Text style={styles.monthTitle}>
                    {calendarMonth.toLocaleDateString("en-US", {
                      month: "long",
                      year: "numeric",
                    })}
                  </Text>
                  <Feather
                    name={showYearPicker ? "chevron-up" : "chevron-down"}
                    size={16}
                    color={PURPLE}
                  />
                </Pressable>

                <Pressable
                  style={styles.monthArrow}
                  onPress={() => {
                    setShowYearPicker(false);
                    setCalendarMonth(
                      new Date(
                        calendarMonth.getFullYear(),
                        calendarMonth.getMonth() + 1,
                        1,
                      ),
                    );
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Next month"
                >
                  <Ionicons name="chevron-forward" size={20} color={PURPLE} />
                </Pressable>
              </View>

              {showYearPicker ? (
                <View style={styles.yearPickerPanel}>
                  <Text style={styles.yearPickerTitle}>Select year</Text>
                  <ScrollView
                    style={styles.yearList}
                    contentContainerStyle={styles.yearListContent}
                    showsVerticalScrollIndicator
                    nestedScrollEnabled
                  >
                    {yearOptions.map((year) => {
                      const selectedYear = calendarMonth.getFullYear() === year;
                      return (
                        <Pressable
                          key={year}
                          style={[
                            styles.yearOption,
                            selectedYear && styles.yearOptionActive,
                          ]}
                          onPress={() => {
                            setCalendarMonth(
                              new Date(year, calendarMonth.getMonth(), 1),
                            );
                            setShowYearPicker(false);
                          }}
                          accessibilityRole="button"
                          accessibilityState={{ selected: selectedYear }}
                        >
                          <Text
                            style={[
                              styles.yearOptionText,
                              selectedYear && styles.yearOptionTextActive,
                            ]}
                          >
                            {year}
                          </Text>
                          {selectedYear && (
                            <Ionicons
                              name="checkmark-circle"
                              size={19}
                              color={PURPLE}
                            />
                          )}
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : (
                <>
                  <View style={styles.calendarGrid}>
                    {["S", "M", "T", "W", "T", "F", "S"].map((day, index) => (
                      <Text
                        key={`${day}${index}`}
                        style={styles.calendarWeekday}
                      >
                        {day}
                      </Text>
                    ))}

                    {calendarCells.map((day, index) => {
                      if (day === 0) {
                        return (
                          <View
                            key={`blank${index}`}
                            style={styles.calendarDayCell}
                          />
                        );
                      }

                      const value = [
                        calendarMonth.getFullYear(),
                        String(calendarMonth.getMonth() + 1).padStart(2, "0"),
                        String(day).padStart(2, "0"),
                      ].join("-");
                      const isSelected = value === date;
                      const isToday = value === todayIso;
                      const isFuture = value > todayIso;

                      return (
                        <Pressable
                          key={day}
                          disabled={isFuture}
                          style={[
                            styles.calendarDayCell,
                            isSelected && styles.calendarDayCellSelected,
                            !isSelected &&
                              isToday &&
                              styles.calendarDayCellToday,
                            isFuture && styles.calendarDayCellDisabled,
                          ]}
                          onPress={() => selectAttendanceDate(value)}
                          accessibilityRole="button"
                          accessibilityLabel={`${day} ${calendarMonth.toLocaleDateString("en-US", { month: "long" })} ${calendarMonth.getFullYear()}`}
                          accessibilityState={{
                            selected: isSelected,
                            disabled: isFuture,
                          }}
                        >
                          <Text
                            style={[
                              styles.calendarDayText,
                              isSelected && styles.calendarDayTextSelected,
                              !isSelected &&
                                isToday &&
                                styles.calendarDayTextToday,
                              isFuture && styles.calendarDayTextDisabled,
                            ]}
                          >
                            {day}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <View style={styles.calendarFooter}>
                    <View style={styles.calendarLegendDot} />
                    <Text style={styles.calendarFooterText}>Today</Text>
                    <View
                      style={[
                        styles.calendarLegendDot,
                        styles.calendarLegendDotSelected,
                      ]}
                    />
                    <Text style={styles.calendarFooterText}>Selected date</Text>
                  </View>
                </>
              )}
            </View>
          </View>
        </View>
      </Modal>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={PURPLE} />
          <Text style={styles.muted}>Loading teachers…</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={[
            styles.list,
            { paddingBottom: Math.max(insets.bottom, 16) + 125 },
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
          {staff.length > 0 && (
            <>
              <View style={styles.listHeading}>
                <View>
                  <Text style={styles.listTitle}>Teacher register</Text>
                  <Text style={styles.listSubtitle}>
                    Tap sessions or status for each teacher
                  </Text>
                </View>
                <View style={styles.staffCountBadge}>
                  <Ionicons name="people" size={14} color={PURPLE} />
                  <Text style={styles.staffCountText}>
                    {staff.length} Staff
                  </Text>
                </View>
              </View>

              {/* Quick Bulk Fill Strip */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.bulkStrip}
              >
                <TouchableOpacity
                  onPress={() => applyBulkChoice("morning")}
                  style={[styles.bulkPill, { backgroundColor: BLUE_SOFT }]}
                  activeOpacity={0.8}
                >
                  <Ionicons name="sunny" size={13} color={BLUE} />
                  <Text style={[styles.bulkPillText, { color: BLUE }]}>
                    All Morning
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => applyBulkChoice("evening")}
                  style={[styles.bulkPill, { backgroundColor: LAVENDER }]}
                  activeOpacity={0.8}
                >
                  <Ionicons name="moon" size={13} color={PURPLE} />
                  <Text style={[styles.bulkPillText, { color: PURPLE }]}>
                    All Evening
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => applyBulkChoice("holiday")}
                  style={[styles.bulkPill, { backgroundColor: AMBER_SOFT }]}
                  activeOpacity={0.8}
                >
                  <Ionicons name="calendar" size={13} color={AMBER} />
                  <Text style={[styles.bulkPillText, { color: AMBER }]}>
                    All Holiday
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => applyBulkChoice("clear")}
                  style={[styles.bulkPill, styles.bulkClearPill]}
                  activeOpacity={0.8}
                >
                  <Ionicons name="refresh-outline" size={13} color={MUTED} />
                  <Text style={[styles.bulkPillText, { color: MUTED }]}>
                    Clear All
                  </Text>
                </TouchableOpacity>
              </ScrollView>
            </>
          )}

          {staff.length === 0 ? (
            <View style={styles.empty}>
              <View style={styles.emptyIconCircle}>
                <Ionicons name="people" size={30} color={PURPLE} />
              </View>
              <Text style={styles.emptyTitle}>No active teachers</Text>
              <Text style={styles.emptyText}>
                Add active teachers to your institute to mark daily attendance.
              </Text>
            </View>
          ) : (
            staff.map((person) => {
              const selected = selections[person.id] ?? null;
              const savedValue = saved[person.id] ?? null;

              const isSaved =
                JSON.stringify(savedValue) === JSON.stringify(selected) &&
                selected !== null &&
                (!Array.isArray(selected) || selected.length > 0);

              const hasSelection =
                selected === "absent" ||
                selected === "holiday" ||
                (Array.isArray(selected) && selected.length > 0);

              return (
                <View
                  key={person.id}
                  style={[
                    styles.teacherCard,
                    isSaved && styles.teacherCardSaved,
                    !isSaved && hasSelection && styles.teacherCardDraft,
                  ]}
                >
                  <View style={styles.teacherHeader}>
                    {person.photo_url ? (
                      <Image
                        source={{ uri: person.photo_url }}
                        style={styles.avatar}
                      />
                    ) : (
                      <LinearGradient
                        colors={["#F2ECFF", "#DFD3FF"]}
                        style={styles.avatarFallback}
                      >
                        <Text style={styles.avatarInitials}>
                          {getInitials(person.full_name)}
                        </Text>
                      </LinearGradient>
                    )}

                    <View style={styles.teacherInfo}>
                      <Text style={styles.teacherName} numberOfLines={1}>
                        {person.full_name}
                      </Text>

                      <View style={styles.teacherMetaRow}>
                        <View
                          style={[
                            styles.statusPill,
                            isSaved
                              ? { backgroundColor: GREEN_SOFT }
                              : hasSelection
                                ? { backgroundColor: AMBER_SOFT }
                                : { backgroundColor: "#F3F4F6" },
                          ]}
                        >
                          <Ionicons
                            name={
                              isSaved
                                ? "checkmark-circle"
                                : hasSelection
                                  ? "time"
                                  : "ellipse-outline"
                            }
                            size={12}
                            color={
                              isSaved
                                ? GREEN
                                : hasSelection
                                  ? AMBER
                                  : MUTED
                            }
                          />
                          <Text
                            style={[
                              styles.statusPillText,
                              {
                                color: isSaved
                                  ? GREEN
                                  : hasSelection
                                    ? AMBER
                                    : MUTED,
                              },
                            ]}
                          >
                            {isSaved
                              ? "Saved"
                              : hasSelection
                                ? "Unsaved"
                                : "Pending"}
                          </Text>
                        </View>

                        {Array.isArray(selected) && selected.length > 0 ? (
                          <View style={styles.sessionCountPill}>
                            <Text style={styles.sessionCountText}>
                              {selected.length}{" "}
                              {selected.length === 1 ? "session" : "sessions"}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                  </View>

                  <View style={styles.optionHeadingRow}>
                    <Text style={styles.optionHeading}>Attendance status</Text>
                    <Text style={styles.optionHint}>
                      Multi-session allowed
                    </Text>
                  </View>

                  <View style={styles.options}>
                    {choices.map((choice) => {
                      const active =
                        choice.key === "absent" || choice.key === "holiday"
                          ? selected === choice.key
                          : Array.isArray(selected) &&
                            selected.includes(choice.key as Session);

                      return (
                        <Pressable
                          key={choice.key}
                          onPress={() => selectChoice(person.id, choice.key)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          style={[
                            styles.option,
                            active && {
                              backgroundColor: choice.bg,
                              borderColor: choice.color,
                              borderWidth: 1.5,
                            },
                          ]}
                        >
                          <Ionicons
                            name={choice.icon}
                            size={17}
                            color={active ? choice.color : MUTED}
                          />

                          <Text
                            style={[
                              styles.optionText,
                              active && { color: choice.color },
                            ]}
                          >
                            {choice.label}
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
      )}

      {/* Sticky Save Footer */}
      <View
        style={[
          styles.bottom,
          { paddingBottom: Math.max(insets.bottom, 14) + 8 },
        ]}
      >
        <TouchableOpacity
          disabled={saving || loading || staff.length === 0}
          activeOpacity={0.85}
          style={[
            styles.saveButton,
            (saving || loading || !staff.length) && styles.saveButtonDisabled,
          ]}
          onPress={() => void save()}
          accessibilityRole="button"
        >
          <LinearGradient
            colors={[PURPLE, PURPLE_DARK, PURPLE_BRIGHT]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.saveButtonGradient}
          >
            {saving ? (
              <ActivityIndicator color={WHITE} />
            ) : (
              <>
                <Ionicons name="checkmark-circle" size={20} color={WHITE} />
                <Text style={styles.saveText}>Save Attendance</Text>
                <Feather name="arrow-right" size={18} color={WHITE} />
              </>
            )}
          </LinearGradient>
        </TouchableOpacity>
        <Text style={styles.bottomHint}>
          {counts.unmarked === 0 && staff.length > 0
            ? "All teachers are marked and ready to save"
            : `${counts.unmarked} teacher${counts.unmarked === 1 ? "" : "s"} still need attendance`}
        </Text>
      </View>

      <AppAlert
        {...alert}
        onCancel={() =>
          setAlert((current) => ({
            ...current,
            visible: false,
          }))
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: BG,
  },
  top: {
    paddingBottom: 20,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    overflow: "hidden",
  },
  header: {
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  back: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.24)",
    alignItems: "center",
    justifyContent: "center",
  },
  eyebrow: {
    color: "#E2D5FF",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.4,
  },
  title: {
    fontSize: 23,
    fontWeight: "900",
    color: WHITE,
    letterSpacing: -0.4,
    marginTop: 2,
  },
  subtitle: {
    fontSize: 11.5,
    color: "#ECE4FF",
    marginTop: 2,
  },
  todayChipBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(255,255,255,0.2)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 12,
  },
  todayChipText: {
    color: WHITE,
    fontSize: 11.5,
    fontWeight: "800",
  },
  headerBadgeIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },

  // Calendar Modal
  calendarModalRoot: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(24, 12, 48, 0.55)",
  },
  calendarShade: { ...StyleSheet.absoluteFill },
  calendarSheet: {
    maxHeight: "88%",
    backgroundColor: WHITE,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 24,
  },
  calendarHandle: {
    width: 42,
    height: 5,
    borderRadius: 3,
    backgroundColor: "#DDD6F3",
    alignSelf: "center",
    marginBottom: 15,
  },
  calendarSheetTitle: {
    color: NAVY,
    fontSize: 20,
    fontWeight: "900",
    marginBottom: 14,
  },
  datePicker: {
    backgroundColor: WHITE,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 14,
    marginBottom: 4,
  },
  calendarTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  calendarEyebrow: {
    color: PURPLE,
    fontSize: 10,
    letterSpacing: 1.1,
    fontWeight: "900",
    marginBottom: 3,
  },
  calendarHint: { color: MUTED, fontSize: 12.5, fontWeight: "600" },
  todayButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: LAVENDER,
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  todayButtonText: { color: PURPLE, fontSize: 12, fontWeight: "800" },
  monthRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  monthTitle: { color: NAVY, fontSize: 16, fontWeight: "900" },
  monthArrow: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "#F6F2FF",
    alignItems: "center",
    justifyContent: "center",
  },
  monthTitleButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: LAVENDER,
  },
  yearPickerPanel: {
    borderWidth: 1,
    borderColor: "#E9E0FF",
    borderRadius: 15,
    backgroundColor: "#FCFBFF",
    padding: 10,
  },
  yearPickerTitle: {
    color: NAVY,
    fontSize: 13,
    fontWeight: "800",
    marginBottom: 6,
    paddingHorizontal: 6,
  },
  yearList: { maxHeight: 300 },
  yearListContent: { paddingBottom: 4 },
  yearOption: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#F0ECF8",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 10,
  },
  yearOptionActive: { backgroundColor: LAVENDER },
  yearOptionText: { color: "#1F2937", fontSize: 14, fontWeight: "600" },
  yearOptionTextActive: { color: PURPLE, fontWeight: "900" },
  calendarGrid: { flexDirection: "row", flexWrap: "wrap" },
  calendarWeekday: {
    width: "14.285%",
    textAlign: "center",
    color: MUTED,
    fontWeight: "800",
    paddingVertical: 10,
  },
  calendarDayCell: {
    width: "14.285%",
    aspectRatio: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 13,
    marginVertical: 1,
  },
  calendarDayCellSelected: { backgroundColor: PURPLE },
  calendarDayCellToday: {
    borderWidth: 1.5,
    borderColor: PURPLE,
  },
  calendarDayCellDisabled: { opacity: 0.3 },
  calendarDayText: { color: NAVY, fontSize: 14, fontWeight: "700" },
  calendarDayTextSelected: { color: WHITE, fontWeight: "900" },
  calendarDayTextToday: { color: PURPLE, fontWeight: "900" },
  calendarDayTextDisabled: { color: "#9AA5AF" },
  calendarFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderTopWidth: 1,
    borderTopColor: BORDER,
    marginTop: 10,
    paddingTop: 12,
  },
  calendarLegendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: LAVENDER,
  },
  calendarLegendDotSelected: { backgroundColor: PURPLE, marginLeft: 10 },
  calendarFooterText: { color: MUTED, fontSize: 11, fontWeight: "600" },

  // Date Card
  dateCard: {
    marginHorizontal: 18,
    marginTop: 18,
    backgroundColor: WHITE,
    borderRadius: 19,
    padding: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    shadowColor: "#24104F",
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.14,
    shadowRadius: 12,
    elevation: 4,
  },
  dateArrow: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: "#F4F0FF",
    alignItems: "center",
    justifyContent: "center",
  },
  disabledDateArrow: {
    opacity: 0.35,
  },
  dateMiddle: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 4,
  },
  dateMainRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  dateText: {
    fontSize: 15.5,
    fontWeight: "900",
    color: NAVY,
    textAlign: "center",
  },
  todayRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 3,
  },
  todayText: {
    fontSize: 11.5,
    color: PURPLE,
    fontWeight: "700",
  },

  // Progress Card
  progressCard: {
    marginHorizontal: 18,
    marginTop: 13,
    padding: 15,
    borderRadius: 19,
    backgroundColor: "rgba(255,255,255,0.14)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
  },
  progressTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  progressLabel: {
    color: "#E7DEFF",
    fontSize: 11.5,
    fontWeight: "700",
  },
  progressValue: {
    color: WHITE,
    fontSize: 24,
    fontWeight: "900",
    marginTop: 2,
  },
  progressOf: {
    color: "#D5C7FF",
    fontSize: 14,
    fontWeight: "700",
  },
  progressPercentBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.18)",
  },
  progressPercent: {
    color: WHITE,
    fontSize: 14,
    fontWeight: "900",
  },
  progressTrack: {
    height: 7,
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.22)",
    overflow: "hidden",
    marginTop: 11,
  },
  progressFill: {
    height: "100%",
    borderRadius: 10,
    backgroundColor: WHITE,
  },
  progressLegend: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    marginTop: 10,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  legendDotPresent: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: "#6EE7B7",
  },
  legendDotDone: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: WHITE,
  },
  legendDotPending: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: "#FDE68A",
  },
  legendText: {
    color: "#F0EAFE",
    fontSize: 11,
    fontWeight: "700",
  },

  // List & Bulk Bar
  list: {
    paddingHorizontal: 16,
    paddingTop: 18,
  },
  listHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
    paddingHorizontal: 2,
  },
  listTitle: {
    color: NAVY,
    fontSize: 18,
    fontWeight: "900",
    letterSpacing: -0.3,
  },
  listSubtitle: {
    color: MUTED,
    fontSize: 11.5,
    marginTop: 2,
  },
  staffCountBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: LAVENDER,
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  staffCountText: {
    color: PURPLE,
    fontSize: 12,
    fontWeight: "900",
  },
  bulkStrip: {
    gap: 8,
    paddingBottom: 14,
  },
  bulkPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  bulkClearPill: {
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: BORDER,
  },
  bulkPillText: {
    fontSize: 11.5,
    fontWeight: "800",
  },

  // Teacher Card
  teacherCard: {
    backgroundColor: WHITE,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 14,
    marginBottom: 12,
    shadowColor: PURPLE_DARK,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.045,
    shadowRadius: 9,
    elevation: 2,
  },
  teacherCardSaved: {
    borderColor: "#B7E4CE",
  },
  teacherCardDraft: {
    borderColor: "#D8CCFF",
  },
  teacherHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: BG,
    borderWidth: 1.5,
    borderColor: "#E4DCFC",
  },
  avatarFallback: {
    width: 56,
    height: 56,
    borderRadius: 18,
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
  teacherInfo: {
    flex: 1,
    minWidth: 0,
  },
  teacherName: {
    fontSize: 16,
    fontWeight: "900",
    color: NAVY,
  },
  teacherMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginTop: 6,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 8,
  },
  statusPillText: {
    fontSize: 10.5,
    fontWeight: "800",
  },
  sessionCountPill: {
    backgroundColor: LAVENDER,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 8,
  },
  sessionCountText: {
    color: PURPLE,
    fontSize: 10.5,
    fontWeight: "800",
  },

  optionHeadingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 15,
    marginBottom: 9,
  },
  optionHeading: {
    color: NAVY,
    fontSize: 12,
    fontWeight: "800",
  },
  optionHint: {
    color: MUTED,
    fontSize: 10.5,
    fontWeight: "600",
  },
  options: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  option: {
    flexGrow: 1,
    flexBasis: "29%",
    minHeight: 48,
    paddingVertical: 8,
    paddingHorizontal: 7,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: BORDER,
    backgroundColor: "#FCFBFF",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  optionText: {
    fontSize: 11,
    fontWeight: "800",
    color: MUTED,
  },

  // Bottom Sticky Footer
  bottom: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: WHITE,
    borderTopWidth: 1,
    borderTopColor: BORDER,
    shadowColor: PURPLE_DARK,
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
    elevation: 12,
  },
  saveButton: {
    borderRadius: 16,
    overflow: "hidden",
  },
  saveButtonGradient: {
    minHeight: 52,
    paddingHorizontal: 18,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 10,
  },
  saveButtonDisabled: {
    opacity: 0.55,
  },
  saveText: {
    color: WHITE,
    fontSize: 15.5,
    fontWeight: "900",
    flex: 1,
    textAlign: "center",
  },
  bottomHint: {
    color: MUTED,
    fontSize: 11,
    fontWeight: "600",
    textAlign: "center",
    marginTop: 7,
  },

  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  muted: {
    color: MUTED,
    fontSize: 13.5,
    fontWeight: "600",
  },
  empty: {
    backgroundColor: WHITE,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: BORDER,
    paddingVertical: 36,
    paddingHorizontal: 22,
    alignItems: "center",
  },
  emptyIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 20,
    backgroundColor: LAVENDER,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 16,
    color: NAVY,
    fontWeight: "900",
  },
  emptyText: {
    fontSize: 12.5,
    color: MUTED,
    textAlign: "center",
    marginTop: 6,
    lineHeight: 18,
  },
});