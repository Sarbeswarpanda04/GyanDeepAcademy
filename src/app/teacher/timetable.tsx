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
import { Feather, Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../../lib/supabase";

const NAVY = "#241344";
const PURPLE = "#611CD0";
const PURPLE_DARK = "#44109D";
const PINK = "#E94D88";
const PINK_DARK = "#C82D69";
const PINK_SOFT = "#FCE8F1";
const HEADER_GRADIENT = ["#D93877", "#8B1EC4", PURPLE_DARK] as const;
const BG = "#F4F2FF";
const WHITE = "#FFFFFF";
const MUTED = "#6B7280";
const BORDER = "#E8E0F7";
const GREEN = "#15966A";
const GREEN_SOFT = "#E4F7EF";
const LAVENDER = "#EDE7FF";
const AMBER = "#B45309";
const AMBER_SOFT = "#FEF3C7";

const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

type DayName = (typeof DAYS)[number];

type ClassRow = { id: string; name: string };
type Batch = { id: string; name: string; is_active: boolean };
type Period = {
  id: string;
  period_number: number;
  start_time: string;
  end_time: string;
  batch_id?: string | null;
};
type Subject = { id: string; name: string };
type TimetableEntry = {
  id: string;
  institute_id: string;
  class_id: string;
  day_of_week: DayName;
  batch_id: string;
  period_id: string;
  subject_id: string;
  teacher_id: string;
};

const getToday = (): DayName => {
  const day = new Date().getDay();
  return DAYS[(day + 6) % 7];
};

const timeLabel = (value?: string | null) => {
  if (!value) return "Time not set";
  const [hh = "0", mm = "00"] = value.slice(0, 5).split(":");
  const h = Number(hh);
  return `${h % 12 || 12}:${mm} ${h >= 12 ? "PM" : "AM"}`;
};

const minutesOf = (value?: string | null) => {
  if (!value) return 0;
  const [h, m] = value.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};

const durationLabel = (start?: string | null, end?: string | null) => {
  if (!start || !end) return null;
  const diff = minutesOf(end) - minutesOf(start);
  if (diff <= 0) return null;
  if (diff < 60) return `${diff}m`;
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
};

export default function TeacherTimetableScreen() {
  const insets = useSafeAreaInsets();
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [periods, setPeriods] = useState<Period[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [entries, setEntries] = useState<TimetableEntry[]>([]);
  const [selectedDay, setSelectedDay] = useState<DayName>(getToday());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const { data: authData, error: authError } =
        await supabase.auth.getUser();
      if (authError) throw authError;
      const user = authData.user;
      if (!user) {
        router.replace("/teacher/teacher-login" as never);
        return;
      }

      const { data: member, error: memberError } = await supabase
        .from("institute_team_members")
        .select("id,institute_id,staff_id,full_name,role,is_active")
        .eq("user_id", user.id)
        .eq("role", "teacher")
        .eq("is_active", true)
        .maybeSingle();
      if (memberError) throw memberError;
      if (!member) {
        throw new Error(
          "Your active teacher profile could not be found. Please contact your institute owner.",
        );
      }
      if (!member.staff_id) {
        throw new Error(
          "Your teacher profile is not linked to a staff record yet.",
        );
      }

      const [classRes, batchRes, periodRes, subjectRes, entryRes] =
        await Promise.all([
          supabase
            .from("institute_classes")
            .select("id,name")
            .eq("institute_id", member.institute_id)
            .order("name"),
          supabase
            .from("institute_batches")
            .select("id,name,is_active")
            .eq("institute_id", member.institute_id),
          supabase
            .from("institute_batch_periods")
            .select("id,batch_id,period_number,start_time,end_time")
            .eq("institute_id", member.institute_id)
            .order("period_number"),
          supabase
            .from("institute_subjects")
            .select("id,name")
            .eq("institute_id", member.institute_id)
            .order("name"),
          supabase
            .from("institute_timetable_entries")
            .select(
              "id,institute_id,class_id,day_of_week,batch_id,period_id,subject_id,teacher_id",
            )
            .eq("institute_id", member.institute_id),
        ]);

      for (const result of [
        classRes,
        batchRes,
        periodRes,
        subjectRes,
        entryRes,
      ]) {
        if (result.error) throw result.error;
      }

      setClasses((classRes.data ?? []) as ClassRow[]);
      setBatches((batchRes.data ?? []) as Batch[]);
      setPeriods((periodRes.data ?? []) as Period[]);
      setSubjects((subjectRes.data ?? []) as Subject[]);

      const teacherIds = new Set(
        [member.staff_id, member.id].filter(
          (id): id is string => typeof id === "string" && id.length > 0,
        ),
      );
      const teacherEntries = ((entryRes.data ?? []) as TimetableEntry[]).filter(
        (entry) => teacherIds.has(entry.teacher_id),
      );
      setEntries(teacherEntries);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to load your timetable.";
      console.error("[teacher-timetable] Load failed:", error);
      setLoadError(message);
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

  const today = getToday();
  const isTodaySelected = selectedDay === today;

  const schedule = useMemo(() => {
    const classMap = new Map(classes.map((item) => [item.id, item.name]));
    const batchMap = new Map(batches.map((item) => [item.id, item.name]));
    const periodMap = new Map(periods.map((item) => [item.id, item]));
    const subjectMap = new Map(subjects.map((item) => [item.id, item.name]));

    const now = new Date();
    const nowMins = now.getHours() * 60 + now.getMinutes();

    return entries
      .filter((entry) => entry.day_of_week === selectedDay)
      .map((entry) => {
        const period = periodMap.get(entry.period_id);
        const startM = minutesOf(period?.start_time);
        const endM = minutesOf(period?.end_time);
        const isLive =
          isTodaySelected &&
          Boolean(period?.start_time) &&
          Boolean(period?.end_time) &&
          nowMins >= startM &&
          nowMins < endM;

        return {
          ...entry,
          className: classMap.get(entry.class_id) ?? "Class",
          batchName: batchMap.get(entry.batch_id) ?? "Batch",
          period,
          subjectName: subjectMap.get(entry.subject_id) ?? "Subject",
          duration: durationLabel(period?.start_time, period?.end_time),
          isLive,
        };
      })
      .sort(
        (a, b) =>
          minutesOf(a.period?.start_time) - minutesOf(b.period?.start_time) ||
          (a.period?.period_number ?? 0) - (b.period?.period_number ?? 0),
      );
  }, [
    entries,
    classes,
    batches,
    periods,
    subjects,
    selectedDay,
    isTodaySelected,
  ]);

  const weeklyCount = entries.length;
  const activeDaysCount = useMemo(
    () => new Set(entries.map((entry) => entry.day_of_week)).size,
    [entries],
  );
  const livePeriod = useMemo(
    () => schedule.find((item) => item.isLive) ?? null,
    [schedule],
  );

  return (
    <View style={[styles.screen, { paddingTop: Math.max(insets.top, 8) }]}>
      <StatusBar barStyle="dark-content" backgroundColor={BG} />

      <View style={styles.header}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={styles.iconButton}
          onPress={() => router.back()}
          activeOpacity={0.75}
        >
          <Feather name="arrow-left" size={20} color={NAVY} />
        </TouchableOpacity>

        <View style={styles.headerText}>
          <Text style={styles.eyebrow}>TEACHER PORTAL</Text>
          <Text style={styles.title}>My Timetable</Text>
        </View>

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Refresh timetable"
          style={styles.refreshButton}
          onPress={() => {
            setRefreshing(true);
            void load();
          }}
          activeOpacity={0.75}
        >
          <Ionicons name="refresh" size={19} color={PINK_DARK} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 18) + 24 },
        ]}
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
        showsVerticalScrollIndicator={false}
      >
        <LinearGradient
          colors={HEADER_GRADIENT}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.welcomeCard}
        >
          <View style={styles.welcomeTop}>
            <View style={styles.welcomeIcon}>
              <Ionicons name="calendar" size={22} color={WHITE} />
            </View>
            <View style={styles.welcomeCopy}>
              <Text style={styles.welcomeLabel}>WEEKLY SCHEDULE</Text>
              <Text style={styles.welcomeTitle}>Class & Period Planner</Text>
              <Text style={styles.welcomeSub}>
                Scheduled across {activeDaysCount}{" "}
                {activeDaysCount === 1 ? "day" : "days"} this week
              </Text>
            </View>
          </View>

          {livePeriod ? (
            <View style={styles.liveBanner}>
              <View style={styles.liveDot} />
              <Text style={styles.liveBannerText} numberOfLines={1}>
                Ongoing: {livePeriod.subjectName} · {livePeriod.className}
              </Text>
            </View>
          ) : null}
        </LinearGradient>

        <View style={styles.statsRow}>
          <View style={styles.statCard}>
            <View style={styles.statHeader}>
              <View style={[styles.statIcon, { backgroundColor: PINK_SOFT }]}>
                <Ionicons name="time" size={17} color={PINK_DARK} />
              </View>
              <Text style={styles.statBadge}>{selectedDay.slice(0, 3)}</Text>
            </View>
            <Text style={styles.statValue}>{schedule.length}</Text>
            <Text style={styles.statLabel}>Periods on {selectedDay}</Text>
          </View>

          <View style={styles.statCard}>
            <View style={styles.statHeader}>
              <View style={[styles.statIcon, { backgroundColor: LAVENDER }]}>
                <Ionicons name="book" size={17} color={PURPLE} />
              </View>
              <Text style={[styles.statBadge, styles.statBadgePurple]}>
                WEEK
              </Text>
            </View>
            <Text style={styles.statValue}>{weeklyCount}</Text>
            <Text style={styles.statLabel}>Total weekly periods</Text>
          </View>
        </View>

        <View style={styles.daySection}>
          <View style={styles.sectionHeading}>
            <View>
              <Text style={styles.sectionTitle}>Daily Schedule</Text>
              <Text style={styles.sectionSub}>
                {isTodaySelected
                  ? `Showing today (${selectedDay})`
                  : `Showing ${selectedDay}`}
              </Text>
            </View>

            {!isTodaySelected ? (
              <TouchableOpacity
                accessibilityRole="button"
                style={styles.todayChip}
                onPress={() => setSelectedDay(today)}
                activeOpacity={0.8}
              >
                <Ionicons name="return-up-back" size={13} color={PINK_DARK} />
                <Text style={styles.todayChipText}>Today</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          <View style={styles.dayRow}>
            {DAYS.map((day) => {
              const active = selectedDay === day;
              const isCurrentDay = day === today;
              const count = entries.filter(
                (entry) => entry.day_of_week === day,
              ).length;

              return (
                <TouchableOpacity
                  key={day}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setSelectedDay(day)}
                  activeOpacity={0.82}
                  style={[styles.dayCell, active && styles.dayCellActive]}
                >
                  <View style={styles.dayTopRow}>
                    <Text
                      style={[
                        styles.dayCellText,
                        active && styles.dayCellTextActive,
                      ]}
                      numberOfLines={1}
                    >
                      {day.slice(0, 3)}
                    </Text>
                    {isCurrentDay ? (
                      <View
                        style={[
                          styles.todayDot,
                          active && styles.todayDotActive,
                        ]}
                      />
                    ) : null}
                  </View>

                  <View
                    style={[
                      styles.dayCountPill,
                      active && styles.dayCountPillActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.dayCountText,
                        active && styles.dayCountTextActive,
                      ]}
                    >
                      {count}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {loading ? (
          <View style={styles.stateCard}>
            <ActivityIndicator size="large" color={PINK_DARK} />
            <Text style={styles.stateTitle}>Loading timetable</Text>
            <Text style={styles.stateText}>
              Fetching your assigned periods…
            </Text>
          </View>
        ) : loadError ? (
          <View style={styles.errorCard}>
            <View style={[styles.emptyIcon, styles.errorIconBg]}>
              <Ionicons name="alert-circle" size={26} color="#C2413B" />
            </View>
            <Text style={styles.stateTitle}>Could not load timetable</Text>
            <Text style={styles.stateText}>{loadError}</Text>
            <TouchableOpacity
              style={styles.retryButton}
              onPress={() => void load()}
              activeOpacity={0.85}
            >
              <Ionicons name="refresh" size={14} color={WHITE} />
              <Text style={styles.retryText}>Try again</Text>
            </TouchableOpacity>
          </View>
        ) : schedule.length === 0 ? (
          <View style={styles.stateCard}>
            <View style={styles.emptyIcon}>
              <Ionicons name="calendar-outline" size={26} color={PINK_DARK} />
            </View>
            <Text style={styles.stateTitle}>No periods assigned</Text>
            <Text style={styles.stateText}>
              No timetable entries are assigned to you on {selectedDay}. Pick
              another day above or contact your institute.
            </Text>
          </View>
        ) : (
          <View style={styles.scheduleList}>
            {schedule.map((item, index) => (
              <View key={item.id} style={styles.periodCard}>
                <View style={styles.timeline}>
                  <View
                    style={[
                      styles.timelineDot,
                      item.isLive && styles.timelineDotLive,
                    ]}
                  />
                  {index < schedule.length - 1 ? (
                    <View
                      style={[
                        styles.timelineLine,
                        item.isLive && styles.timelineLineLive,
                      ]}
                    />
                  ) : null}
                </View>

                <View
                  style={[
                    styles.periodBody,
                    item.isLive && styles.periodBodyLive,
                  ]}
                >
                  <View style={styles.periodTop}>
                    <View style={styles.periodTagRow}>
                      <View
                        style={[
                          styles.periodTag,
                          item.isLive && styles.periodTagLive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.periodNumber,
                            item.isLive && styles.periodNumberLive,
                          ]}
                        >
                          PERIOD {item.period?.period_number ?? index + 1}
                        </Text>
                      </View>
                      {item.isLive ? (
                        <View style={styles.liveBadge}>
                          <Text style={styles.liveBadgeText}>NOW</Text>
                        </View>
                      ) : null}
                    </View>

                    <View style={styles.timeGroup}>
                      <View style={styles.timePill}>
                        <Ionicons name="time-outline" size={13} color={PURPLE} />
                        <Text style={styles.timeText}>
                          {timeLabel(item.period?.start_time)} –{" "}
                          {timeLabel(item.period?.end_time)}
                        </Text>
                      </View>
                      {item.duration ? (
                        <View style={styles.durationPill}>
                          <Text style={styles.durationText}>
                            {item.duration}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </View>

                  <Text style={styles.subjectName}>{item.subjectName}</Text>

                  <View style={styles.detailRow}>
                    <View style={styles.metaChip}>
                      <Ionicons name="people-outline" size={14} color={PINK_DARK} />
                      <Text style={styles.metaChipText}>{item.className}</Text>
                    </View>
                    <View style={styles.metaChip}>
                      <Ionicons name="layers-outline" size={14} color={PURPLE} />
                      <Text style={styles.metaChipTextMuted}>
                        {item.batchName}
                      </Text>
                    </View>
                  </View>
                </View>
              </View>
            ))}
          </View>
        )}

        {!loading && !loadError && entries.length > 0 ? (
          <View style={styles.footerBox}>
            <Ionicons name="information-circle-outline" size={15} color={MUTED} />
            <Text style={styles.footerNote}>
              Timetable is managed by your institute. Contact your owner or
              manager for changes.
            </Text>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 14,
    gap: 12,
  },
  iconButton: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: BORDER,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#321064",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 1,
  },
  headerText: { flex: 1 },
  eyebrow: {
    color: PINK_DARK,
    fontSize: 10,
    letterSpacing: 1.4,
    fontWeight: "800",
  },
  title: { color: NAVY, fontSize: 24, fontWeight: "900", marginTop: 1 },
  refreshButton: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: PINK_SOFT,
    borderWidth: 1,
    borderColor: "#F6C8DC",
    alignItems: "center",
    justifyContent: "center",
  },
  content: { paddingHorizontal: 16, paddingTop: 2, gap: 16 },
  welcomeCard: {
    borderRadius: 24,
    padding: 18,
    shadowColor: PURPLE_DARK,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 4,
  },
  welcomeTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
  },
  welcomeIcon: {
    width: 50,
    height: 50,
    borderRadius: 17,
    backgroundColor: "#FFFFFF24",
    borderWidth: 1,
    borderColor: "#FFFFFF38",
    alignItems: "center",
    justifyContent: "center",
  },
  welcomeCopy: { flex: 1, minWidth: 0 },
  welcomeLabel: {
    color: "#FFE0EC",
    fontSize: 9.5,
    fontWeight: "800",
    letterSpacing: 1.3,
  },
  welcomeTitle: {
    color: WHITE,
    fontSize: 19,
    fontWeight: "900",
    marginTop: 3,
  },
  welcomeSub: {
    color: "#F8E8FF",
    fontSize: 12,
    marginTop: 3,
  },
  liveBanner: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#FFFFFF1F",
    borderWidth: 1,
    borderColor: "#FFFFFF33",
    borderRadius: 13,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: "#34D399",
  },
  liveBannerText: {
    flex: 1,
    color: WHITE,
    fontSize: 11.5,
    fontWeight: "700",
  },
  statsRow: { flexDirection: "row", gap: 12 },
  statCard: {
    flex: 1,
    backgroundColor: WHITE,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 15,
    shadowColor: "#321064",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  statHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  statIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  statBadge: {
    fontSize: 10,
    fontWeight: "800",
    color: PINK_DARK,
    backgroundColor: PINK_SOFT,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: "hidden",
  },
  statBadgePurple: {
    color: PURPLE,
    backgroundColor: LAVENDER,
  },
  statValue: { color: NAVY, fontSize: 27, fontWeight: "900" },
  statLabel: { color: MUTED, fontSize: 11.5, fontWeight: "600", marginTop: 2 },
  daySection: { gap: 10 },
  sectionHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  sectionTitle: { color: NAVY, fontSize: 17, fontWeight: "900" },
  sectionSub: { color: MUTED, fontSize: 11.5, marginTop: 2 },
  todayChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: PINK_SOFT,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
  },
  todayChipText: {
    color: PINK_DARK,
    fontSize: 11.5,
    fontWeight: "800",
  },
  dayRow: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 5,
    width: "100%",
  },
  dayCell: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 2,
    paddingVertical: 9,
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  dayCellActive: {
    backgroundColor: PURPLE,
    borderColor: PINK,
    shadowColor: PURPLE_DARK,
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.22,
    shadowRadius: 8,
    elevation: 3,
  },
  dayTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  dayCellText: {
    color: NAVY,
    fontSize: 10.5,
    fontWeight: "800",
  },
  dayCellTextActive: { color: WHITE },
  todayDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: PINK,
  },
  todayDotActive: {
    backgroundColor: "#FFD1E6",
  },
  dayCountPill: {
    minWidth: 20,
    height: 19,
    paddingHorizontal: 4,
    borderRadius: 7,
    backgroundColor: "#F5F2FF",
    alignItems: "center",
    justifyContent: "center",
  },
  dayCountPillActive: {
    backgroundColor: "#FFFFFF29",
  },
  dayCountText: { color: MUTED, fontSize: 10, fontWeight: "800" },
  dayCountTextActive: { color: WHITE },
  scheduleList: { gap: 0 },
  periodCard: { flexDirection: "row", gap: 12, minHeight: 116 },
  timeline: { width: 18, alignItems: "center" },
  timelineDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: PINK_DARK,
    borderWidth: 3,
    borderColor: PINK_SOFT,
    marginTop: 20,
    zIndex: 1,
  },
  timelineDotLive: {
    backgroundColor: GREEN,
    borderColor: GREEN_SOFT,
  },
  timelineLine: {
    position: "absolute",
    top: 32,
    bottom: -2,
    width: 2,
    backgroundColor: "#E2D8F5",
  },
  timelineLineLive: {
    backgroundColor: "#A7F3D0",
  },
  periodBody: {
    flex: 1,
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 20,
    padding: 15,
    marginBottom: 12,
    shadowColor: "#321064",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  periodBodyLive: {
    borderColor: "#86EFAC",
    backgroundColor: "#FCFFFD",
  },
  periodTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    flexWrap: "wrap",
  },
  periodTagRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  periodTag: {
    backgroundColor: PINK_SOFT,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  periodTagLive: {
    backgroundColor: GREEN_SOFT,
  },
  periodNumber: {
    color: PINK_DARK,
    fontSize: 9.5,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  periodNumberLive: {
    color: GREEN,
  },
  liveBadge: {
    backgroundColor: AMBER_SOFT,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  liveBadgeText: {
    color: AMBER,
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  timeGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  timePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: LAVENDER,
    borderRadius: 9,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  timeText: { color: PURPLE, fontSize: 10.5, fontWeight: "700" },
  durationPill: {
    backgroundColor: "#F4F2FF",
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 5,
  },
  durationText: {
    color: MUTED,
    fontSize: 10,
    fontWeight: "800",
  },
  subjectName: {
    color: NAVY,
    fontSize: 17.5,
    fontWeight: "900",
    marginTop: 10,
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 12,
  },
  metaChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#F7F5FF",
    borderWidth: 1,
    borderColor: BORDER,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  metaChipText: { color: NAVY, fontSize: 11.5, fontWeight: "700" },
  metaChipTextMuted: { color: MUTED, fontSize: 11.5, fontWeight: "600" },
  stateCard: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 22,
    padding: 28,
    minHeight: 205,
  },
  errorCard: {
    alignItems: "center",
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: "#F4D7D5",
    borderRadius: 22,
    padding: 24,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  errorIconBg: {
    backgroundColor: "#FDECEC",
  },
  stateTitle: {
    color: NAVY,
    fontSize: 16,
    fontWeight: "800",
    textAlign: "center",
    marginTop: 8,
  },
  stateText: {
    color: MUTED,
    fontSize: 12.5,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 6,
  },
  retryButton: {
    marginTop: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: PINK_DARK,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 12,
  },
  retryText: { color: WHITE, fontWeight: "800", fontSize: 12.5 },
  footerBox: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingBottom: 6,
  },
  footerNote: {
    color: MUTED,
    fontSize: 11,
    lineHeight: 16,
    textAlign: "center",
  },
});