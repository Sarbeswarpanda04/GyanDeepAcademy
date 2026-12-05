import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Alert,
  Animated,
  Easing,
  Image,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { Feather, Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { supabase } from "../lib/supabase";
import InstituteHeader from "../components/InstituteHeader";
import FloatingTabBar from "../components/FloatingTabBar";
import AppAlert, { type AppAlertType } from "../components/AppAlert";

const C = {
  purple: "#611CD0",
  purpleDark: "#44109D",
  purpleBright: "#4C02F7",
  purpleLight: "#EDE7FF",
  purplePale: "#F7F3FF",
  blue: "#0284C7",
  blueLight: "#E0F2FE",
  background: "#F4F3FF",
  white: "#FFFFFF",
  text: "#241344",
  muted: "#6B7280",
  border: "#E8E3F5",
  green: "#16845D",
  greenLight: "#E7F8F0",
  gold: "#B7791F",
  goldLight: "#FFF5DA",
  red: "#D94356",
  redLight: "#FFF0F2",
};

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

type Action = {
  title: string;
  icon: IoniconName;
  route?: string;
  color: string;
  iconColor: string;
};

type Metrics = {
  todayCollection: number;
  present: number;
  attendanceTotal: number;
  pendingFees: number;
  students: number;
  batches: number;
  monthCollection: number;
};

type Frequency =
  | "monthly"
  | "quarterly"
  | "half_yearly"
  | "yearly"
  | "one_time";

type StudentFee = {
  id: string;
  student_id: string;
  fee_frequency: Frequency;
  fee_amount: number | string | null;
  billing_day: number | null;
};

type FeePayment = {
  student_fee_id: string;
  billing_period_start: string;
  billing_period_end: string;
  amount_due: number | string | null;
  amount_paid: number | string | null;
  payment_date: string | null;
};

type FeeStudent = {
  id: string;
  admission_date: string;
  status: string;
};

type BillingPeriod = {
  start: string;
  end: string;
  dueDate: string;
};

const EMPTY_METRICS: Metrics = {
  todayCollection: 0,
  present: 0,
  attendanceTotal: 0,
  pendingFees: 0,
  students: 0,
  batches: 0,
  monthCollection: 0,
};

const QUICK_ACTIONS: Action[] = [
  {
    title: "Add Student",
    icon: "person-add",
    route: "/students",
    color: C.purpleLight,
    iconColor: C.purple,
  },
  {
    title: "Collect Fees",
    icon: "cash",
    route: "/fees",
    color: C.greenLight,
    iconColor: C.green,
  },
  {
    title: "Attendance",
    icon: "checkmark-done-circle",
    route: "/attendance",
    color: "#E0F2FE",
    iconColor: "#0284C7",
  },
  {
    title: "Create Batch",
    icon: "layers",
    route: "/batches",
    color: "#F3E8FF",
    iconColor: "#7E22CE",
  },
  {
    title: "Create Class",
    icon: "school",
    route: "/classes",
    color: "#E0E7FF",
    iconColor: "#4338CA",
  },
  {
    title: "Exam / Test",
    icon: "document-text",
    route: "/exams",
    color: "#FFE4E6",
    iconColor: "#E11D48",
  },
  {
    title: "Timetable",
    icon: "time",
    route: "/timetable-management",
    color: C.purpleLight,
    iconColor: C.purple,
  },
  {
    title: "Print Schedule",
    icon: "print",
    route: "/timetable-view",
    color: C.goldLight,
    iconColor: C.gold,
  },
];

const INSTITUTE_ACTIONS: Action[] = [
  {
    title: "Teacher / Staff",
    icon: "people",
    route: "/teacher",
    color: "#E0F2FE",
    iconColor: "#0284C7",
  },
  {
    title: "Subjects",
    icon: "bookmarks",
    route: "/subjects",
    color: "#E0E7FF",
    iconColor: "#4338CA",
  },
  {
    title: "Assign Subject",
    icon: "git-branch",
    route: "/assign-subject",
    color: C.greenLight,
    iconColor: C.green,
  },
  {
    title: "Books Library",
    icon: "library",
    route: "/books",
    color: "#EEF2FF",
    iconColor: "#4F46E5",
  },
  {
    title: "Notices",
    icon: "megaphone",
    route: "/notices",
    color: C.purpleLight,
    iconColor: C.purple,
  },
  {
    title: "Push Settings",
    icon: "notifications",
    route: "/notification-settings",
    color: "#F3E8FF",
    iconColor: "#7E22CE",
  },
  {
    title: "WhatsApp Groups",
    icon: "logo-whatsapp",
    route: "/whatsapp-groups",
    color: "#E7F8ED",
    iconColor: "#16A34A",
  },
  {
    title: "Birthdays",
    icon: "gift",
    route: "/birthdays",
    color: "#FCE7F3",
    iconColor: "#DB2777",
  },
  {
    title: "Expenses",
    icon: "receipt",
    route: "/expenses",
    color: "#FEF3C7",
    iconColor: "#D97706",
  },
  {
    title: "Staff Salary",
    icon: "card",
    route: "/staff-salary",
    color: "#CCFBF1",
    iconColor: "#0D9488",
  },
  {
    title: "Wallet",
    icon: "wallet",
    route: "/wallet",
    color: C.purpleLight,
    iconColor: C.purple,
  },
  {
    title: "Reports",
    icon: "bar-chart",
    color: C.goldLight,
    iconColor: C.gold,
  },
  {
    title: "Team Access",
    icon: "shield-checkmark",
    route: "/team",
    color: "#E0F2FE",
    iconColor: "#0369A1",
  },
  {
    title: "Repair Teacher",
    icon: "construct",
    route: "/repair-teacher",
    color: "#F1F5F9",
    iconColor: "#475569",
  },
];

function formatRupees(value: number) {
  return `₹${Math.round(value).toLocaleString("en-IN")}`;
}

function dateString(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function safeAmount(value: number | string | null | undefined): number {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? Math.max(0, amount) : 0;
}

function sumPayments(rows: FeePayment[]) {
  return rows.reduce((sum, row) => sum + safeAmount(row.amount_paid), 0);
}

function parseDate(value: string): Date {
  const [year, month, day] = value.slice(0, 10).split("-").map(Number);
  return new Date(year, month - 1, day);
}

function dueDateForMonth(year: number, month: number, day: number): Date {
  const lastDay = new Date(year, month + 1, 0).getDate();
  return new Date(year, month, Math.min(Math.max(day, 1), lastDay));
}

function addBillingMonths(date: Date, months: number): Date {
  const target = new Date(date.getFullYear(), date.getMonth() + months, 1);
  return dueDateForMonth(
    target.getFullYear(),
    target.getMonth(),
    date.getDate(),
  );
}

function getBillingPeriods(
  fee: StudentFee,
  student: FeeStudent,
  now: Date,
): BillingPeriod[] {
  if (!student.admission_date) {
    return [];
  }

  const admission = parseDate(student.admission_date);
  const today = parseDate(dateString(now));

  if (Number.isNaN(admission.getTime())) {
    return [];
  }

  if (fee.fee_frequency === "one_time") {
    const admissionDate = dateString(admission);
    return [
      {
        start: admissionDate,
        end: admissionDate,
        dueDate: admissionDate,
      },
    ];
  }

  const interval =
    fee.fee_frequency === "monthly"
      ? 1
      : fee.fee_frequency === "quarterly"
        ? 3
        : fee.fee_frequency === "half_yearly"
          ? 6
          : 12;

  const billingDay = Math.min(
    31,
    Math.max(1, fee.billing_day ?? admission.getDate()),
  );

  let due = dueDateForMonth(
    admission.getFullYear(),
    admission.getMonth(),
    billingDay,
  );

  if (due < admission) {
    due = addBillingMonths(due, interval);
  }

  let periodStart = admission;
  const periods: BillingPeriod[] = [];
  let guard = 0;

  while (due <= today && guard < 240) {
    periods.push({
      start: dateString(periodStart),
      end: dateString(due),
      dueDate: dateString(due),
    });

    periodStart = due;
    due = addBillingMonths(due, interval);
    guard++;
  }

  if (guard < 240) {
    periods.push({
      start: dateString(periodStart),
      end: dateString(due),
      dueDate: dateString(due),
    });
  }

  return periods;
}

function calculatePendingFees(
  fees: StudentFee[],
  students: FeeStudent[],
  payments: FeePayment[],
  now: Date,
): number {
  const studentsById = new Map<string, FeeStudent>(
    students.map((student) => [student.id, student]),
  );

  const paymentsByPeriod = new Map<string, FeePayment[]>();

  for (const payment of payments) {
    const key = [
      payment.student_fee_id,
      payment.billing_period_start,
      payment.billing_period_end,
    ].join("|");

    const existing = paymentsByPeriod.get(key) ?? [];
    existing.push(payment);
    paymentsByPeriod.set(key, existing);
  }

  let totalPending = 0;

  for (const fee of fees) {
    const student = studentsById.get(fee.student_id);

    if (!student || !student.admission_date || student.status !== "active") {
      continue;
    }

    const periods = getBillingPeriods(fee, student, now);
    const amountDue = safeAmount(fee.fee_amount);

    for (const period of periods) {
      const key = [fee.id, period.start, period.end].join("|");
      const periodPayments = paymentsByPeriod.get(key) ?? [];
      const paid = periodPayments.reduce(
        (sum, payment) => sum + safeAmount(payment.amount_paid),
        0,
      );

      totalPending += Math.max(0, amountDue - paid);
    }
  }

  return Math.max(0, totalPending);
}

function openSection(title: string, route?: string) {
  if (route) {
    router.navigate(route as never);
  } else {
    Alert.alert(title, `${title} is not connected to a screen yet.`);
  }
}

function SkeletonBlock({
  width = "100%",
  height = 18,
}: {
  width?: number | `${number}%`;
  height?: number;
}) {
  const opacity = useRef(new Animated.Value(0.45)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.95,
          duration: 800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0.45,
          duration: 800,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );

    animation.start();
    return () => animation.stop();
  }, [opacity]);

  return (
    <Animated.View style={[styles.skeletonBlock, { width, height, opacity }]} />
  );
}

function MetricSkeleton() {
  return (
    <View style={styles.heroGrid}>
      {[0, 1].map((item) => (
        <View key={item} style={styles.heroCard}>
          <SkeletonBlock width="65%" height={14} />
          <View style={{ height: 14 }} />
          <SkeletonBlock width="80%" height={28} />
          <View style={{ height: 10 }} />
          <SkeletonBlock width="55%" height={11} />
        </View>
      ))}
    </View>
  );
}

function AnimatedCard({
  children,
  onPress,
  style,
  accessibilityLabel,
}: {
  children: React.ReactNode;
  onPress: () => void;
  style?: object;
  accessibilityLabel: string;
}) {
  const scale = useRef(new Animated.Value(1)).current;

  const animateTo = (toValue: number) => {
    Animated.spring(scale, {
      toValue,
      speed: 26,
      bounciness: 4,
      useNativeDriver: true,
    }).start();
  };

  return (
    <Animated.View style={[style, { transform: [{ scale }] }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        onPressIn={() => animateTo(0.96)}
        onPressOut={() => animateTo(1)}
        style={styles.pressableFill}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

export default function DashboardScreen() {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const [metrics, setMetrics] = useState<Metrics>(EMPTY_METRICS);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [alert, setAlert] = useState<{
    type: AppAlertType;
    message: string;
  } | null>(null);

  // Responsive grid calculations without space-between trailing row gaps
  const contentPadding = 16;
  const cardPadding = 14;
  const tileGap = 10;
  const tileAreaWidth = width - contentPadding * 2 - (cardPadding + 1) * 2;

  const manageColumns = width >= 680 ? 4 : 3;
  const manageTileWidth = Math.floor(
    (tileAreaWidth - tileGap * (manageColumns - 1)) / manageColumns,
  );

  const quickColumns = 4;
  const quickGap = 8;
  const quickTileWidth = Math.floor(
    (tileAreaWidth - quickGap * (quickColumns - 1)) / quickColumns,
  );

  const quickActions = useMemo(() => QUICK_ACTIONS, []);
  const instituteActions = useMemo(() => INSTITUTE_ACTIONS, []);

  const loadDashboard = useCallback(async (showLoader = true) => {
    if (showLoader) setLoading(true);
    setAlert(null);

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) throw authError;

      if (!user) {
        router.replace("/login" as never);
        return;
      }

      const { data: memberships, error: membershipError } = await supabase
        .from("institute_members")
        .select("institute_id")
        .eq("user_id", user.id)
        .limit(2);

      if (membershipError) throw membershipError;

      if (!memberships?.length) {
        setMetrics(EMPTY_METRICS);
        setAlert({
          type: "error",
          message:
            "No institute is linked to this account. Contact your institute administrator.",
        });
        return;
      }

      if (memberships.length > 1) {
        setMetrics(EMPTY_METRICS);
        setAlert({
          type: "error",
          message:
            "This account is linked to multiple institutes. An institute selection is required.",
        });
        return;
      }

      const instituteId = memberships[0].institute_id;
      const now = new Date();
      const today = dateString(now);

      const monthStart = dateString(
        new Date(now.getFullYear(), now.getMonth(), 1),
      );
      const nextMonthStart = dateString(
        new Date(now.getFullYear(), now.getMonth() + 1, 1),
      );

      const [
        studentsResult,
        batchesResult,
        attendanceResult,
        feesResult,
        feeStudentsResult,
      ] = await Promise.all([
        supabase
          .from("institute_students")
          .select("id", { count: "exact", head: true })
          .eq("institute_id", instituteId)
          .eq("status", "active"),

        supabase
          .from("institute_batches")
          .select("id", { count: "exact", head: true })
          .eq("institute_id", instituteId)
          .eq("is_active", true),

        supabase
          .from("institute_attendance_records")
          .select("id,status")
          .eq("institute_id", instituteId)
          .eq("attendance_date", today),

        supabase
          .from("institute_student_fees")
          .select("id,student_id,fee_frequency,fee_amount,billing_day")
          .eq("institute_id", instituteId),

        supabase
          .from("institute_students")
          .select("id,admission_date,status")
          .eq("institute_id", instituteId),
      ]);

      const queryError = [
        studentsResult.error,
        batchesResult.error,
        attendanceResult.error,
        feesResult.error,
        feeStudentsResult.error,
      ].find(Boolean);

      if (queryError) throw queryError;

      const fees: StudentFee[] = (feesResult.data ?? []) as StudentFee[];
      const feeStudents: FeeStudent[] = (feeStudentsResult.data ??
        []) as FeeStudent[];
      const feeIds = fees.map((fee) => fee.id);

      let paymentRows: FeePayment[] = [];

      if (feeIds.length > 0) {
        const { data, error } = await supabase
          .from("institute_fee_payments")
          .select(
            "student_fee_id,billing_period_start,billing_period_end,amount_due,amount_paid,payment_date",
          )
          .eq("institute_id", instituteId)
          .in("student_fee_id", feeIds);

        if (error) throw error;
        paymentRows = (data ?? []) as FeePayment[];
      }

      const todayAttendance = attendanceResult.data ?? [];
      const present = todayAttendance.filter(
        (row) => row.status === "present" || row.status === "late",
      ).length;

      const todaysPayments = paymentRows.filter(
        (row) => row.payment_date === today,
      );

      const monthlyPayments = paymentRows.filter(
        (row) =>
          row.payment_date !== null &&
          row.payment_date >= monthStart &&
          row.payment_date < nextMonthStart,
      );

      const todayCollection = sumPayments(todaysPayments);
      const monthCollection = sumPayments(monthlyPayments);
      const pendingFees = calculatePendingFees(
        fees,
        feeStudents,
        paymentRows,
        now,
      );

      setMetrics({
        todayCollection,
        present,
        attendanceTotal: todayAttendance.length,
        pendingFees,
        students: studentsResult.count ?? 0,
        batches: batchesResult.count ?? 0,
        monthCollection,
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to load dashboard data.";

      setAlert({ type: "error", message });
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadDashboard();
    }, [loadDashboard]),
  );

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void loadDashboard(false);
  }, [loadDashboard]);

  const attendancePercent =
    metrics.attendanceTotal > 0
      ? Math.round((metrics.present / metrics.attendanceTotal) * 100)
      : 0;

  return (
    <View style={styles.screen}>
      <StatusBar
        barStyle="light-content"
        backgroundColor={C.purpleDark}
        translucent={false}
      />

      <InstituteHeader subtitle="Coaching Owner" />

      {alert ? (
        <View style={styles.alertWrap}>
          <AppAlert
            visible={!!alert}
            title={
              alert.type === "error"
                ? "Error"
                : alert.type === "success"
                  ? "Success"
                  : "Notice"
            }
            type={alert.type}
            message={alert.message}
          />
        </View>
      ) : null}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 16) + 100 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={C.purple}
            colors={[C.purple]}
          />
        }
      >
        {/* Overview KPI Section */}
        {loading ? (
          <>
            <MetricSkeleton />
            <View style={styles.secondarySummaryCard}>
              {[0, 1, 2].map((item) => (
                <React.Fragment key={item}>
                  {item > 0 ? <View style={styles.secondaryDivider} /> : null}
                  <View style={styles.secondarySummaryItem}>
                    <SkeletonBlock width="75%" height={12} />
                    <View style={{ height: 10 }} />
                    <SkeletonBlock width="85%" height={22} />
                  </View>
                </React.Fragment>
              ))}
            </View>
          </>
        ) : (
          <>
            {/* Two Split Hero Cards */}
            <View style={styles.heroGrid}>
              <Pressable
                accessibilityRole="button"
                onPress={() => openSection("Today's collection", "/fees")}
                style={({ pressed }) => [
                  styles.heroCard,
                  pressed && { opacity: 0.92 },
                ]}
              >
                <View style={styles.heroTopRow}>
                  <View
                    style={[
                      styles.heroIconBadge,
                      { backgroundColor: C.greenLight },
                    ]}
                  >
                    <Ionicons name="cash" size={18} color={C.green} />
                  </View>
                  <View
                    style={[styles.heroPill, { backgroundColor: C.greenLight }]}
                  >
                    <Text style={[styles.heroPillText, { color: C.green }]}>
                      TODAY
                    </Text>
                  </View>
                </View>

                <Text
                  style={[styles.heroAmount, { color: C.green }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {formatRupees(metrics.todayCollection)}
                </Text>

                <Text style={styles.heroLabel}>Today's Collection</Text>
                <Text style={styles.heroSub}>Fee receipts logged</Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  openSection("Today's attendance", "/attendance")
                }
                style={({ pressed }) => [
                  styles.heroCard,
                  pressed && { opacity: 0.92 },
                ]}
              >
                <View style={styles.heroTopRow}>
                  <View
                    style={[
                      styles.heroIconBadge,
                      { backgroundColor: C.purpleLight },
                    ]}
                  >
                    <Ionicons
                      name="checkmark-done-circle"
                      size={19}
                      color={C.purple}
                    />
                  </View>
                  <View
                    style={[
                      styles.heroPill,
                      { backgroundColor: C.purpleLight },
                    ]}
                  >
                    <Text style={[styles.heroPillText, { color: C.purple }]}>
                      {attendancePercent}%
                    </Text>
                  </View>
                </View>

                <View style={styles.heroCountRow}>
                  <Text style={styles.heroCount}>{metrics.present}</Text>
                  <Text style={styles.heroDenominator}>
                    / {metrics.attendanceTotal}
                  </Text>
                </View>

                <Text style={styles.heroLabel}>Students Present</Text>
                <Text style={styles.heroSub}>Tap to mark attendance</Text>
              </Pressable>
            </View>

            {/* 3-Column Pulse Strip */}
            <View style={styles.secondarySummaryCard}>
              <Pressable
                style={styles.secondarySummaryItem}
                onPress={() => openSection("Pending fees", "/fees")}
                accessibilityRole="button"
              >
                <View style={styles.metricIconRow}>
                  <Ionicons name="hourglass" size={14} color={C.gold} />
                  <Text style={styles.summaryLabel} numberOfLines={1}>
                    Pending
                  </Text>
                </View>
                <Text
                  style={[styles.secondaryAmount, { color: C.gold }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {formatRupees(metrics.pendingFees)}
                </Text>
                <Text style={styles.pulseHint}>Due fees</Text>
              </Pressable>

              <View style={styles.secondaryDivider} />

              <Pressable
                style={styles.secondarySummaryItem}
                onPress={() => openSection("Students", "/students")}
                accessibilityRole="button"
              >
                <View style={styles.metricIconRow}>
                  <Ionicons name="people" size={14} color={C.purple} />
                  <Text style={styles.summaryLabel} numberOfLines={1}>
                    Students
                  </Text>
                </View>
                <Text style={styles.secondaryCount}>{metrics.students}</Text>
                <Text style={styles.pulseHint}>
                  {metrics.batches}{" "}
                  {metrics.batches === 1 ? "batch" : "batches"}
                </Text>
              </Pressable>

              <View style={styles.secondaryDivider} />

              <Pressable
                style={styles.secondarySummaryItem}
                onPress={() =>
                  openSection("This month's collection", "/fees")
                }
                accessibilityRole="button"
              >
                <View style={styles.metricIconRow}>
                  <Ionicons name="trending-up" size={14} color={C.green} />
                  <Text style={styles.summaryLabel} numberOfLines={1}>
                    This Month
                  </Text>
                </View>
                <Text
                  style={[styles.secondaryAmount, { color: C.green }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {formatRupees(metrics.monthCollection)}
                </Text>
                <Text style={styles.pulseHint}>Total revenue</Text>
              </Pressable>
            </View>
          </>
        )}

        {/* Quick Actions (4-Column Grid) */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeadingRow}>
            <View>
              <Text style={styles.sectionTitle}>Quick actions</Text>
              <Text style={styles.sectionSubtitle}>
                One-tap shortcuts for daily operations
              </Text>
            </View>
            <LinearGradient
              colors={[C.purple, C.purpleBright]}
              style={styles.sectionAccent}
            >
              <Ionicons name="flash" size={17} color={C.white} />
            </LinearGradient>
          </View>

          <View style={[styles.quickActionsRow, { gap: quickGap }]}>
            {quickActions.map((item) => (
              <AnimatedCard
                key={item.title}
                accessibilityLabel={item.title}
                onPress={() => openSection(item.title, item.route)}
                style={[
                  styles.tile,
                  styles.quickActionTile,
                  { width: quickTileWidth, backgroundColor: C.white },
                ]}
              >
                <View
                  style={[
                    styles.tileIcon,
                    styles.quickActionIcon,
                    { backgroundColor: item.color },
                  ]}
                >
                  <Ionicons name={item.icon} size={20} color={item.iconColor} />
                </View>
                <Text
                  style={[styles.tileTitle, styles.quickActionTitle]}
                  numberOfLines={2}
                >
                  {item.title}
                </Text>
              </AnimatedCard>
            ))}
          </View>
        </View>

        {/* Manage Institute (3-Column Grid) */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionHeadingRow}>
            <View>
              <Text style={styles.sectionTitle}>Manage institute</Text>
              <Text style={styles.sectionSubtitle}>
                Academics, staff, communication & finance
              </Text>
            </View>
            <View
              style={[styles.sectionAccent, { backgroundColor: C.blueLight }]}
            >
              <Ionicons name="grid" size={17} color={C.blue} />
            </View>
          </View>

          <View style={[styles.tilesGrid, { gap: tileGap }]}>
            {instituteActions.map((item) => (
              <AnimatedCard
                key={item.title}
                accessibilityLabel={item.title}
                onPress={() => openSection(item.title, item.route)}
                style={[
                  styles.tile,
                  styles.manageTile,
                  { width: manageTileWidth, backgroundColor: C.white },
                ]}
              >
                <View
                  style={[
                    styles.tileIcon,
                    {
                      backgroundColor: item.color,
                      borderColor: `${item.iconColor}22`,
                    },
                  ]}
                >
                  <Ionicons name={item.icon} size={24} color={item.iconColor} />
                </View>
                <Text style={styles.tileTitle} numberOfLines={2}>
                  {item.title}
                </Text>
              </AnimatedCard>
            ))}
          </View>
        </View>

        {/* Brand Footer */}
        <View style={styles.footerWrap}>
          <View style={styles.footerBrandRow}>
            <View style={styles.footerLogoContainer}>
              <Image
                source={require("../../assets/images/icon.png")}
                style={styles.footerLogoImage}
                resizeMode="contain"
                accessibilityLabel="GyanDeep Academy logo"
              />
            </View>
          </View>

          <Text style={styles.footerBrand}>GyanDeep Academy</Text>
          <Text style={styles.footerSubtitle}>Coaching Management System</Text>

          <View style={styles.footerDivider} />

          <Text style={styles.footer}>Learn Today, Lead Tomorrow</Text>
          <Text style={styles.footerCopyright}>
            © {new Date().getFullYear()} GyanDeep Academy
          </Text>
        </View>
      </ScrollView>

      <FloatingTabBar />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: C.background,
  },
  scroll: {
    flex: 1,
    backgroundColor: C.background,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 14,
    gap: 14,
  },
  alertWrap: {
    paddingHorizontal: 16,
    paddingTop: 8,
  },

  // Hero Split KPI Cards
  heroGrid: {
    flexDirection: "row",
    gap: 11,
  },
  heroCard: {
    flex: 1,
    backgroundColor: C.white,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: C.border,
    padding: 15,
    shadowColor: C.purpleDark,
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.055,
    shadowRadius: 12,
    elevation: 2,
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  heroIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  heroPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  heroPillText: {
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.4,
  },
  heroAmount: {
    fontSize: 23,
    fontWeight: "900",
    letterSpacing: -0.6,
  },
  heroCountRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 4,
  },
  heroCount: {
    color: C.text,
    fontSize: 25,
    fontWeight: "900",
    letterSpacing: -0.5,
  },
  heroDenominator: {
    color: C.muted,
    fontSize: 13,
    fontWeight: "700",
  },
  heroLabel: {
    color: C.text,
    fontSize: 12.5,
    fontWeight: "800",
    marginTop: 6,
  },
  heroSub: {
    color: C.muted,
    fontSize: 10.5,
    fontWeight: "500",
    marginTop: 2,
  },

  // 3-Column Pulse Card
  secondarySummaryCard: {
    backgroundColor: C.white,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: C.border,
    paddingVertical: 15,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "stretch",
    shadowColor: C.purpleDark,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 10,
    elevation: 1,
  },
  secondarySummaryItem: {
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
    paddingHorizontal: 5,
  },
  metricIconRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minWidth: 0,
  },
  summaryLabel: {
    flexShrink: 1,
    color: C.muted,
    fontSize: 11,
    fontWeight: "700",
  },
  secondaryDivider: {
    width: 1,
    backgroundColor: C.border,
    marginHorizontal: 3,
  },
  secondaryAmount: {
    fontSize: 16.5,
    fontWeight: "900",
    letterSpacing: -0.4,
    marginTop: 8,
  },
  secondaryCount: {
    color: C.text,
    fontSize: 21,
    fontWeight: "900",
    marginTop: 6,
  },
  pulseHint: {
    color: C.muted,
    fontSize: 10,
    fontWeight: "500",
    marginTop: 2,
  },

  // Action Sections
  sectionCard: {
    backgroundColor: C.white,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 14,
    paddingTop: 17,
    paddingBottom: 15,
    shadowColor: C.purpleDark,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.04,
    shadowRadius: 12,
    elevation: 1,
  },
  sectionHeadingRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  sectionTitle: {
    color: C.text,
    fontSize: 18,
    fontWeight: "900",
    letterSpacing: -0.35,
  },
  sectionSubtitle: {
    color: C.muted,
    fontSize: 11.5,
    fontWeight: "500",
    marginTop: 3,
  },
  sectionAccent: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.purpleLight,
  },

  quickActionsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  tilesGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  tile: {
    borderRadius: 19,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
    paddingVertical: 12,
    overflow: "hidden",
  },
  quickActionTile: {
    minHeight: 98,
    paddingHorizontal: 4,
    paddingVertical: 10,
    borderRadius: 17,
    backgroundColor: C.purplePale,
  },
  manageTile: {
    minHeight: 118,
    paddingVertical: 13,
  },
  pressableFill: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
  },
  tileIcon: {
    width: 50,
    height: 50,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 9,
  },
  quickActionIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    marginBottom: 7,
  },
  tileTitle: {
    color: C.text,
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "800",
    textAlign: "center",
  },
  quickActionTitle: {
    fontSize: 10,
    lineHeight: 13,
    paddingHorizontal: 1,
  },

  skeletonBlock: {
    backgroundColor: "#E7E3F4",
    borderRadius: 8,
  },

  // Footer
  footerWrap: {
    alignItems: "center",
    paddingTop: 12,
    paddingBottom: 18,
    marginTop: 2,
  },
  footerBrandRow: {
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  footerLogoContainer: {
    width: 84,
    height: 84,
    borderRadius: 22,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    shadowColor: C.purpleDark,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.07,
    shadowRadius: 8,
    elevation: 2,
  },
  footerLogoImage: {
    width: "100%",
    height: "100%",
  },
  footerBrand: {
    color: C.text,
    fontSize: 15,
    fontWeight: "900",
    letterSpacing: 0.2,
    textAlign: "center",
  },
  footerSubtitle: {
    color: C.muted,
    fontSize: 10.5,
    fontWeight: "600",
    marginTop: 3,
    textAlign: "center",
  },
  footerDivider: {
    width: 44,
    height: 3,
    borderRadius: 3,
    backgroundColor: C.purple,
    marginTop: 12,
    marginBottom: 10,
  },
  footer: {
    color: C.purple,
    textAlign: "center",
    fontSize: 11.5,
    fontWeight: "700",
  },
  footerCopyright: {
    color: C.muted,
    textAlign: "center",
    fontSize: 10,
    marginTop: 6,
  },
});