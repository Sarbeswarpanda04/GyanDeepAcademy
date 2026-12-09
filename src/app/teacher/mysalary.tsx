import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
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
const LAVENDER = "#EDE7FF";
const BG = "#F6F3FF";
const WHITE = "#FFFFFF";
const MUTED = "#6B7280";
const GREEN = "#15966A";
const GREEN_SOFT = "#E2F8EE";
const RED = "#D9535D";
const BORDER = "#E8E0F7";
const HEADER_GRADIENT = ["#D93877", "#8B1EC4", PURPLE_DARK] as const;

type StaffPayout = {
  id: string;
  institute_id?: string;
  staff_id?: string;
  amount: number | string | null;
  paid_date: string;
  period_start: string | null;
  period_end: string | null;
  note?: string | null;
  payment_method?: string | null;
  proof_image_path?: string | null;
};

type StaffProfile = {
  id: string;
  institute_id: string;
  full_name: string;
  salary_type?: string | null;
  salary_amount?: number | string | null;
  weekly_holidays?: string[] | null;
};

type StaffAttendance = {
  id: string;
  staff_id: string;
  institute_id: string;
  attendance_date: string;
  status: string;
  sessions: string[] | null;
  wage_amount?: number | string | null;
};

const numeric = (value: unknown) => {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? amount : 0;
};

const money = (value: number) =>
  `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

const dateOnly = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const monthKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

const monthLabel = (date: Date) =>
  date.toLocaleDateString("en-IN", { month: "long", year: "numeric" });

const prettyDate = (value: string) => {
  if (!value) return "—";
  const date = new Date(`${value.slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
};

async function resolveProofUrl(proofPath: string): Promise<string | null> {
  const raw = proofPath.trim();
  if (!raw) return null;

  if (/^https?:\/\//i.test(raw)) {
    const signMatch = raw.match(
      /\/storage\/v1\/object\/sign\/([^/]+)\/(.+?)(?:\?|$)/,
    );
    if (!signMatch) return raw;
    const [, bucket, encodedPath] = signMatch;
    const objectPath = decodeURIComponent(encodedPath);
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrl(objectPath, 3600);
    return !error && data?.signedUrl ? data.signedUrl : raw;
  }

  const buckets = ["salary-proofs", "payout-proofs", "staff-proofs", "receipts"];
  for (const bucket of buckets) {
    const clean = raw
      .replace(/^\/+/, "")
      .replace(new RegExp(`^${bucket}/`), "");
    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUrl(clean, 3600);
    if (!error && data?.signedUrl) {
      return data.signedUrl;
    }
  }

  return supabase.storage.from("salary-proofs").getPublicUrl(raw).data
    .publicUrl;
}

function Metric({
  label,
  value,
  icon,
  color,
  tint,
  formattedValue,
}: {
  label: string;
  value: number;
  formattedValue?: string;
  icon: keyof typeof Feather.glyphMap;
  color: string;
  tint: string;
}) {
  return (
    <View style={styles.metric}>
      <View style={[styles.metricIcon, { backgroundColor: tint }]}>
        <Feather name={icon} size={16} color={color} />
      </View>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue} numberOfLines={1} adjustsFontSizeToFit>
        {formattedValue ?? money(value)}
      </Text>
    </View>
  );
}

export default function MySalaryScreen() {
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [teacherName, setTeacherName] = useState("My Salary");
  const [staff, setStaff] = useState<StaffProfile | null>(null);
  const [payouts, setPayouts] = useState<StaffPayout[]>([]);
  const [attendance, setAttendance] = useState<StaffAttendance[]>([]);
  const [selectedMonth, setSelectedMonth] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const [proofModal, setProofModal] = useState<{
    payout: StaffPayout;
    url: string;
  } | null>(null);
  const [loadingProofId, setLoadingProofId] = useState<string | null>(null);

  const loadSalary = useCallback(async () => {
    setErrorMessage("");

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) throw authError;

      if (!user) {
        setStaff(null);
        setPayouts([]);
        setAttendance([]);
        setTeacherName("My Salary");
        setErrorMessage("Session expired. Sign in again.");
        router.replace("/teacher/teacher-login" as never);
        return;
      }

      const { data: memberships, error: membershipError } = await supabase
        .from("institute_team_members")
        .select("*")
        .eq("user_id", user.id)
        .eq("is_active", true);

      if (membershipError) throw membershipError;

      const membership = (memberships ?? []).find(
        (item) => String(item.role ?? "").trim().toLowerCase() === "teacher",
      );

      if (!membership?.institute_id) {
        throw new Error("No active teacher profile found.");
      }

      const member = membership as Record<string, unknown>;
      const instituteId = String(membership.institute_id);

      const { data: staffRows, error: staffRowsError } = await supabase
        .from("institute_staff")
        .select(
          "id,institute_id,full_name,phone,salary_type,salary_amount,weekly_holidays",
        )
        .eq("institute_id", instituteId);

      if (staffRowsError) throw staffRowsError;

      const staffList = staffRows ?? [];

      const linkedStaffId = String(
        member.staff_id ??
          member.institute_staff_id ??
          member.teacher_id ??
          "",
      ).trim();

      let staffProfile = linkedStaffId
        ? staffList.find((item) => String(item.id) === linkedStaffId)
        : undefined;

      if (!staffProfile) {
        const normalizePhone = (value: unknown) =>
          String(value ?? "")
            .replace(/\D/g, "")
            .slice(-10);

        const memberPhone = normalizePhone(member.phone || user.phone);

        if (memberPhone) {
          staffProfile = staffList.find(
            (item) => normalizePhone(item.phone) === memberPhone,
          );
        }
      }

      if (!staffProfile) {
        throw new Error("Login not linked to a staff profile.");
      }

      setStaff(staffProfile as StaffProfile);
      setTeacherName(String(staffProfile.full_name || "My Salary"));

      const staffId = String(staffProfile.id);

      const { data: payoutRows, error: payoutError } = await supabase
        .from("staff_payouts")
        .select(
          "id,institute_id,staff_id,amount,paid_date,period_start,period_end,proof_image_path,payment_method,note",
        )
        .eq("institute_id", instituteId)
        .eq("staff_id", staffId)
        .order("paid_date", { ascending: false });

      if (payoutError) throw payoutError;

      setPayouts((payoutRows ?? []) as StaffPayout[]);

      const now = new Date();
      const start = dateOnly(new Date(now.getFullYear(), now.getMonth(), 1));
      const end = dateOnly(new Date(now.getFullYear(), now.getMonth() + 1, 0));

      const { data: attendanceRows, error: attendanceError } = await supabase
        .from("staff_attendance")
        .select(
          "id,staff_id,institute_id,attendance_date,status,sessions,wage_amount",
        )
        .eq("institute_id", instituteId)
        .eq("staff_id", staffId)
        .gte("attendance_date", start)
        .lte("attendance_date", end);

      if (attendanceError) {
        setAttendance([]);
        setErrorMessage(attendanceError.message);
      } else {
        setAttendance((attendanceRows ?? []) as StaffAttendance[]);
      }
    } catch (error: unknown) {
      setPayouts([]);
      setAttendance([]);
      setErrorMessage(
        error instanceof Error ? error.message : "Failed to load salary.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void loadSalary();
    }, [loadSalary]),
  );

  const changeMonth = (offset: number) => {
    setSelectedMonth((current) => {
      const next = new Date(
        current.getFullYear(),
        current.getMonth() + offset,
        1,
      );
      const thisMonth = new Date(
        new Date().getFullYear(),
        new Date().getMonth(),
        1,
      );
      return next > thisMonth ? thisMonth : next;
    });
  };

  const handleOpenReceipt = async (payout: StaffPayout) => {
    const rawPath = payout.proof_image_path?.trim();
    if (!rawPath) return;

    setLoadingProofId(payout.id);
    try {
      const resolved = await resolveProofUrl(rawPath);
      if (!resolved) {
        Alert.alert("Receipt unavailable", "Could not open receipt proof.");
        return;
      }
      setProofModal({ payout, url: resolved });
    } catch {
      Alert.alert("Receipt unavailable", "Could not open receipt proof.");
    } finally {
      setLoadingProofId(null);
    }
  };

  const currentMonthKey = monthKey(selectedMonth);
  const monthPayouts = useMemo(
    () =>
      payouts.filter((row) => {
        const period = row.period_start?.slice(0, 7);
        return period
          ? period === currentMonthKey
          : row.paid_date?.slice(0, 7) === currentMonthKey;
      }),
    [payouts, currentMonthKey],
  );

  const monthPaid = monthPayouts.reduce(
    (sum, row) => sum + numeric(row.amount),
    0,
  );
  const allPaid = payouts.reduce((sum, row) => sum + numeric(row.amount), 0);
  const currentMonth = monthKey(new Date());

  const thisMonthAttendance = useMemo(() => {
    const unique = new Map<string, StaffAttendance>();
    attendance
      .filter((row) => row.attendance_date?.slice(0, 7) === currentMonth)
      .forEach((row) => unique.set(row.attendance_date, row));
    return [...unique.values()];
  }, [attendance, currentMonth]);

  const salaryEstimate = useMemo(() => {
    if (!staff) {
      return { amount: 0, paidDays: 0, absentDays: 0, sessions: 0 };
    }

    const rows = thisMonthAttendance;
    const salaryType = String(staff.salary_type ?? "")
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_");
    const salaryAmount = Math.max(0, numeric(staff.salary_amount));
    const daysInMonth = new Date(
      new Date().getFullYear(),
      new Date().getMonth() + 1,
      0,
    ).getDate();

    let paidDays = 0;
    let absentDays = 0;
    let sessions = 0;
    let earnedAmount = 0;

    for (const row of rows) {
      const status = String(row.status ?? "").trim().toLowerCase();
      const selectedSessions = Array.isArray(row.sessions) ? row.sessions : [];

      if (status === "absent") {
        absentDays += 1;
      }

      if (status !== "present" || selectedSessions.length === 0) {
        continue;
      }

      paidDays += 1;
      sessions += selectedSessions.length;

      if (
        [
          "batch",
          "per_batch",
          "per_session",
          "session",
          "per_class",
          "class",
        ].includes(salaryType)
      ) {
        earnedAmount += selectedSessions.length * salaryAmount;
      } else if (["daily", "per_day", "daily_salary"].includes(salaryType)) {
        earnedAmount += salaryAmount;
      } else {
        earnedAmount += salaryAmount / Math.max(1, daysInMonth);
      }
    }

    return {
      amount: Math.round(earnedAmount * 100) / 100,
      paidDays,
      absentDays,
      sessions,
    };
  }, [staff, thisMonthAttendance]);

  const paidThisMonth = payouts
    .filter(
      (row) =>
        (row.period_start?.slice(0, 7) || row.paid_date?.slice(0, 7)) ===
        currentMonth,
    )
    .reduce((sum, row) => sum + numeric(row.amount), 0);

  const remainingEstimate = Math.max(0, salaryEstimate.amount - paidThisMonth);
  const futureMonth =
    selectedMonth.getTime() >
    new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();

  const renderPayoutRow = (row: StaffPayout, index: number, total: number) => {
    const hasProof = Boolean(row.proof_image_path?.trim());
    const isOpeningProof = loadingProofId === row.id;

    return (
      <View key={row.id}>
        <View style={styles.payoutRow}>
          <View style={styles.payoutIcon}>
            <Feather name="credit-card" size={16} color={GREEN} />
          </View>

          <View style={styles.payoutCopy}>
            <Text style={styles.payoutTitle} numberOfLines={1}>
              {row.note?.trim() || "Salary payout"}
            </Text>
            <View style={styles.metaRow}>
              <Feather name="calendar" size={11} color={MUTED} />
              <Text style={styles.payoutDate}>{prettyDate(row.paid_date)}</Text>
              {row.payment_method ? (
                <>
                  <Text style={styles.dotSep}>·</Text>
                  <Feather name="hash" size={11} color={PURPLE} />
                  <Text style={styles.methodText}>
                    {row.payment_method.replaceAll("_", " ").toUpperCase()}
                  </Text>
                </>
              ) : null}
            </View>
          </View>

          <View style={styles.rightCol}>
            <View style={styles.payoutAmountPill}>
              <Text style={styles.payoutAmount}>
                {money(numeric(row.amount))}
              </Text>
            </View>

            {hasProof ? (
              <Pressable
                style={styles.receiptButton}
                onPress={() => void handleOpenReceipt(row)}
                disabled={isOpeningProof}
                accessibilityRole="button"
                accessibilityLabel="View payment receipt"
              >
                {isOpeningProof ? (
                  <ActivityIndicator size="small" color={PINK_DARK} />
                ) : (
                  <Feather name="file-text" size={12} color={PINK_DARK} />
                )}
                <Text style={styles.receiptButtonText}>Receipt</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
        {index < total - 1 && <View style={styles.divider} />}
      </View>
    );
  };

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor={PINK_DARK} />

      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingBottom: Math.max(insets.bottom, 16) + 28 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadSalary();
            }}
            tintColor={PINK}
          />
        }
      >
        <LinearGradient
          colors={HEADER_GRADIENT}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[
            styles.hero,
            { paddingTop: Math.max(insets.top, 12) + 10 },
          ]}
        >
          <View style={styles.headerRow}>
            <Pressable
              onPress={() => router.back()}
              style={styles.backButton}
              accessibilityRole="button"
              accessibilityLabel="Go back"
            >
              <Feather name="arrow-left" size={20} color={WHITE} />
            </Pressable>

            <View style={styles.headerCopy}>
              <Text style={styles.eyebrow}>TEACHER PORTAL</Text>
              <Text style={styles.title}>My Salary</Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {teacherName}
              </Text>
            </View>

            <View style={styles.headerIcon}>
              <Feather name="dollar-sign" size={20} color={WHITE} />
            </View>
          </View>

          <View style={styles.totalCard}>
            <View style={styles.totalTopRow}>
              <Text style={styles.totalLabel}>ALL TIME PAID</Text>
              <View style={styles.verifiedBadge}>
                <Feather name="check-circle" size={11} color={PINK_DARK} />
                <Text style={styles.verifiedBadgeText}>{payouts.length}</Text>
              </View>
            </View>

            {loading ? (
              <ActivityIndicator
                color={WHITE}
                style={{ marginTop: 12, alignSelf: "flex-start" }}
              />
            ) : (
              <Text
                style={styles.totalAmount}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {money(allPaid)}
              </Text>
            )}
          </View>
        </LinearGradient>

        <View style={styles.body}>
          {/* Monthly Estimate Card */}
          <View style={styles.estimateCard}>
            <View style={styles.estimateTopRow}>
              <View style={styles.estimateIcon}>
                <Feather name="trending-up" size={18} color={PINK_DARK} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.estimateTitle}>Monthly Estimate</Text>
                <Text style={styles.estimateSubtitle}>
                  {monthLabel(
                    new Date(new Date().getFullYear(), new Date().getMonth(), 1),
                  )}
                </Text>
              </View>
              <View style={styles.estimatePill}>
                <Feather name="clock" size={11} color={PURPLE} />
                <Text style={styles.estimatePillText}>EST.</Text>
              </View>
            </View>

            {loading ? (
              <ActivityIndicator
                color={PINK}
                style={{ marginTop: 12, alignSelf: "flex-start" }}
              />
            ) : (
              <>
                <Text
                  style={styles.estimateAmount}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {money(remainingEstimate)}
                </Text>

                <View style={styles.estimateStats}>
                  <View style={styles.estimateStat}>
                    <Feather name="check" size={12} color={GREEN} />
                    <Text style={styles.estimateStatLabel}>Present</Text>
                    <Text style={styles.estimateStatValue}>
                      {salaryEstimate.paidDays}
                    </Text>
                  </View>

                  <View style={styles.estimateStat}>
                    <Feather name="x" size={12} color={RED} />
                    <Text style={styles.estimateStatLabel}>Absent</Text>
                    <Text style={styles.estimateStatValue}>
                      {salaryEstimate.absentDays}
                    </Text>
                  </View>

                  <View style={styles.estimateStat}>
                    <Feather name="check-circle" size={12} color={PURPLE} />
                    <Text style={styles.estimateStatLabel}>Paid</Text>
                    <Text
                      style={styles.estimateStatValue}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                    >
                      {money(paidThisMonth)}
                    </Text>
                  </View>
                </View>
              </>
            )}
          </View>

          {!!errorMessage && (
            <View style={styles.errorCard}>
              <Feather name="alert-circle" size={18} color={RED} />
              <Text style={styles.errorText}>{errorMessage}</Text>
              <Pressable
                onPress={() => {
                  setLoading(true);
                  void loadSalary();
                }}
                style={styles.retryButton}
              >
                <Feather name="refresh-cw" size={12} color={WHITE} />
                <Text style={styles.retryText}>Retry</Text>
              </Pressable>
            </View>
          )}

          {/* Month Selector & Metrics */}
          <View style={styles.monthCard}>
            <View style={styles.monthNav}>
              <Pressable
                onPress={() => changeMonth(-1)}
                style={styles.monthArrow}
                accessibilityRole="button"
                accessibilityLabel="Previous month"
              >
                <Feather name="chevron-left" size={20} color={NAVY} />
              </Pressable>

              <View style={styles.monthNameWrap}>
                <Feather name="calendar" size={13} color={PINK_DARK} />
                <Text style={styles.monthName}>{monthLabel(selectedMonth)}</Text>
              </View>

              <Pressable
                onPress={() => changeMonth(1)}
                disabled={futureMonth}
                style={[styles.monthArrow, futureMonth && styles.disabledArrow]}
                accessibilityRole="button"
                accessibilityLabel="Next month"
              >
                <Feather
                  name="chevron-right"
                  size={20}
                  color={futureMonth ? "#C4B5FD" : NAVY}
                />
              </Pressable>
            </View>

            <View style={styles.metrics}>
              <Metric
                label="Month Paid"
                value={monthPaid}
                icon="check-circle"
                color={GREEN}
                tint={GREEN_SOFT}
              />
              <Metric
                label="Payouts"
                value={monthPayouts.length}
                formattedValue={String(monthPayouts.length)}
                icon="layers"
                color={PURPLE}
                tint={LAVENDER}
              />
            </View>

            <View style={styles.listCard}>
              {loading ? (
                <View style={styles.emptyState}>
                  <ActivityIndicator color={PINK} />
                </View>
              ) : monthPayouts.length === 0 ? (
                <View style={styles.emptyState}>
                  <Feather name="inbox" size={22} color={PINK_DARK} />
                  <Text style={styles.emptyText}>No payouts</Text>
                </View>
              ) : (
                monthPayouts.map((row, idx) =>
                  renderPayoutRow(row, idx, monthPayouts.length),
                )
              )}
            </View>
          </View>

          {/* All Time Payouts at Bottom */}
          <View style={styles.allTimeHeading}>
            <View style={styles.allTimeTitleRow}>
              <Feather name="clock" size={16} color={PINK_DARK} />
              <Text style={styles.sectionTitle}>All Time</Text>
            </View>
            <View style={styles.countPill}>
              <Text style={styles.countText}>{payouts.length}</Text>
            </View>
          </View>

          <View style={styles.listCard}>
            {loading ? (
              <View style={styles.emptyState}>
                <ActivityIndicator color={PINK} />
              </View>
            ) : payouts.length === 0 ? (
              <View style={styles.emptyState}>
                <Feather name="inbox" size={22} color={PINK_DARK} />
                <Text style={styles.emptyText}>No payouts</Text>
              </View>
            ) : (
              payouts.map((row, idx) =>
                renderPayoutRow(row, idx, payouts.length),
              )
            )}
          </View>
        </View>
      </ScrollView>

      {/* Receipt Proof Modal */}
      <Modal
        visible={Boolean(proofModal)}
        transparent
        animationType="fade"
        onRequestClose={() => setProofModal(null)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setProofModal(null)}
        >
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <View style={styles.modalHeader}>
              <View style={styles.modalTitleRow}>
                <Feather name="file-text" size={18} color={PINK_DARK} />
                <Text style={styles.modalTitle}>Receipt</Text>
              </View>
              <Pressable
                onPress={() => setProofModal(null)}
                style={styles.modalClose}
                accessibilityLabel="Close receipt"
              >
                <Feather name="x" size={18} color={NAVY} />
              </Pressable>
            </View>

            {proofModal ? (
              <>
                <View style={styles.proofMetaBar}>
                  <Text style={styles.proofAmount}>
                    {money(numeric(proofModal.payout.amount))}
                  </Text>
                  <Text style={styles.proofDate}>
                    {prettyDate(proofModal.payout.paid_date)}
                  </Text>
                </View>

                <View style={styles.proofImageBox}>
                  <Image
                    source={{ uri: proofModal.url }}
                    style={styles.proofImage}
                    resizeMode="contain"
                  />
                </View>
              </>
            ) : null}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },
  content: {},
  hero: {
    paddingHorizontal: 18,
    paddingBottom: 22,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
  },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 10 },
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
  headerCopy: { flex: 1 },
  eyebrow: {
    color: "#FFE0EC",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.5,
  },
  title: { color: WHITE, fontSize: 24, fontWeight: "900", marginTop: 1 },
  subtitle: { color: "#F7E6FF", fontSize: 12, fontWeight: "600", marginTop: 1 },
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
  totalCard: {
    marginTop: 16,
    padding: 16,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.15)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.26)",
  },
  totalTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  totalLabel: {
    color: "#F7E6FF",
    fontSize: 9.5,
    fontWeight: "800",
    letterSpacing: 1.1,
  },
  verifiedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: PINK_SOFT,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  verifiedBadgeText: {
    color: PINK_DARK,
    fontSize: 10,
    fontWeight: "900",
  },
  totalAmount: {
    color: WHITE,
    fontSize: 32,
    fontWeight: "900",
    marginTop: 8,
  },

  body: { paddingHorizontal: 16, paddingTop: 16 },

  estimateCard: {
    backgroundColor: WHITE,
    borderRadius: 22,
    padding: 16,
    borderWidth: 1,
    borderColor: BORDER,
    marginBottom: 14,
  },
  estimateTopRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  estimateIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: PINK_SOFT,
  },
  estimateTitle: { color: NAVY, fontSize: 15, fontWeight: "900" },
  estimateSubtitle: { color: MUTED, fontSize: 11, fontWeight: "600", marginTop: 1 },
  estimatePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: LAVENDER,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  estimatePillText: {
    color: PURPLE,
    fontSize: 9.5,
    fontWeight: "900",
  },
  estimateAmount: {
    color: PINK_DARK,
    fontSize: 28,
    fontWeight: "900",
    marginTop: 12,
  },
  estimateStats: { flexDirection: "row", gap: 8, marginTop: 12 },
  estimateStat: {
    flex: 1,
    minWidth: 0,
    padding: 10,
    borderRadius: 13,
    backgroundColor: BG,
    borderWidth: 1,
    borderColor: BORDER,
    gap: 3,
  },
  estimateStatLabel: { color: MUTED, fontSize: 10, fontWeight: "700" },
  estimateStatValue: {
    color: NAVY,
    fontSize: 13.5,
    fontWeight: "900",
  },

  errorCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    padding: 12,
    borderRadius: 16,
    backgroundColor: "#FFF0EF",
    borderWidth: 1,
    borderColor: "#FFD6D2",
    marginBottom: 14,
  },
  errorText: { color: RED, fontSize: 12, fontWeight: "700", flex: 1 },
  retryButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: PINK,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 9,
  },
  retryText: { color: WHITE, fontWeight: "800", fontSize: 11.5 },

  monthCard: {
    backgroundColor: WHITE,
    borderRadius: 22,
    padding: 14,
    borderWidth: 1,
    borderColor: BORDER,
  },
  sectionTitle: { color: NAVY, fontSize: 16, fontWeight: "900" },
  monthNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    padding: 8,
    borderRadius: 15,
    backgroundColor: BG,
    borderWidth: 1,
    borderColor: BORDER,
  },
  monthArrow: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: BORDER,
    alignItems: "center",
    justifyContent: "center",
  },
  disabledArrow: { opacity: 0.4 },
  monthNameWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  monthName: {
    color: NAVY,
    fontSize: 14.5,
    fontWeight: "900",
  },
  metrics: { flexDirection: "row", gap: 10, marginTop: 12, marginBottom: 12 },
  metric: {
    flex: 1,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 15,
    padding: 11,
    backgroundColor: "#FCFAFF",
    minWidth: 0,
  },
  metricIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 7,
  },
  metricLabel: { color: MUTED, fontSize: 10.5, fontWeight: "700" },
  metricValue: { color: NAVY, fontSize: 18, fontWeight: "900", marginTop: 2 },

  allTimeHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 18,
    marginBottom: 10,
    paddingHorizontal: 2,
  },
  allTimeTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  countPill: {
    minWidth: 30,
    height: 28,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: PINK_SOFT,
    paddingHorizontal: 9,
  },
  countText: { color: PINK_DARK, fontWeight: "900", fontSize: 12 },

  listCard: {
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 18,
    paddingHorizontal: 12,
  },
  payoutRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
  },
  payoutIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: GREEN_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },
  payoutCopy: { flex: 1, minWidth: 0 },
  payoutTitle: { color: NAVY, fontSize: 13.5, fontWeight: "900" },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 4,
    flexWrap: "wrap",
  },
  payoutDate: { color: MUTED, fontSize: 11, fontWeight: "600" },
  dotSep: { color: MUTED, fontSize: 11 },
  methodText: {
    color: PURPLE,
    fontSize: 10,
    fontWeight: "800",
  },
  rightCol: {
    alignItems: "flex-end",
    gap: 6,
  },
  payoutAmountPill: {
    backgroundColor: GREEN_SOFT,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 9,
  },
  payoutAmount: { color: GREEN, fontSize: 12.5, fontWeight: "900" },
  receiptButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: PINK_SOFT,
    borderWidth: 1,
    borderColor: "#F7C8DC",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  receiptButtonText: {
    color: PINK_DARK,
    fontSize: 10.5,
    fontWeight: "900",
  },
  divider: { height: 1, backgroundColor: BORDER, marginLeft: 46 },

  emptyState: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 20,
    gap: 6,
  },
  emptyText: {
    color: MUTED,
    fontSize: 12,
    fontWeight: "700",
  },

  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(24, 12, 48, 0.7)",
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  modalCard: {
    width: "100%",
    maxWidth: 380,
    borderRadius: 24,
    backgroundColor: WHITE,
    padding: 16,
    borderWidth: 1,
    borderColor: BORDER,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  modalTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  modalTitle: {
    color: NAVY,
    fontSize: 17,
    fontWeight: "900",
  },
  modalClose: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: BG,
    alignItems: "center",
    justifyContent: "center",
  },
  proofMetaBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: BG,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginTop: 12,
    borderWidth: 1,
    borderColor: BORDER,
  },
  proofAmount: {
    color: GREEN,
    fontSize: 15,
    fontWeight: "900",
  },
  proofDate: {
    color: MUTED,
    fontSize: 12,
    fontWeight: "700",
  },
  proofImageBox: {
    marginTop: 12,
    height: 320,
    borderRadius: 16,
    backgroundColor: BG,
    borderWidth: 1,
    borderColor: BORDER,
    overflow: "hidden",
  },
  proofImage: {
    width: "100%",
    height: "100%",
  },
});