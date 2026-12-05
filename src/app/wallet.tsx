import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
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
import { LinearGradient } from "expo-linear-gradient";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../lib/supabase";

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
const BLUE = "#0284C7";
const BLUE_SOFT = "#E0F2FE";
const GRADIENT = [PURPLE, PURPLE_DARK, PURPLE_BRIGHT] as const;

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

type FeePayment = {
  id: string;
  amount_paid: number | string | null;
  payment_date: string;
};
type SalaryPayout = {
  id: string;
  amount: number | string | null;
  paid_date: string;
};
type Expense = {
  id: string;
  name: string;
  total_amount: number | string | null;
  purchase_date: string;
  payment_mode?: string | null;
};

type ActivityFilter = "all" | "fee" | "salary" | "expense";

const numeric = (value: unknown) => {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
};

async function fetchAllRows<T>(
  makeQuery: (from: number, to: number) => any,
): Promise<T[]> {
  const pageSize = 1000;
  const rows: T[] = [];

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await makeQuery(from, from + pageSize - 1);
    if (error) throw error;

    const page = (data ?? []) as T[];
    rows.push(...page);
    if (page.length < pageSize) break;
  }

  return rows;
}

const money = (value: number) => {
  const sign = value < 0 ? "−" : "";
  const abs = Math.round((Math.abs(value) + Number.EPSILON) * 100) / 100;
  return `${sign}₹${abs}`.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
};

const monthStart = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-01`;

const prettyMonth = (date: Date) =>
  date.toLocaleDateString("en-IN", { month: "long", year: "numeric" });

const prettyDay = (iso: string) => {
  const clean = String(iso ?? "").slice(0, 10);
  if (!clean) return "";
  const [y, m, d] = clean.split("-").map(Number);
  if (!y || !m || !d) return clean;
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const isInMonth = (value: string, month: Date) => {
  const date = String(value ?? "").slice(0, 10);
  const start = monthStart(month);
  const nextMonthStart = monthStart(
    new Date(month.getFullYear(), month.getMonth() + 1, 1),
  );
  return date >= start && date < nextMonthStart;
};

function MetricCard({
  icon,
  label,
  amount,
  tint,
  iconColor,
  caption,
  amountColor,
}: {
  icon: IoniconName;
  label: string;
  amount: number;
  tint: string;
  iconColor: string;
  caption?: string;
  amountColor?: string;
}) {
  return (
    <View style={styles.metricCard}>
      <View style={styles.metricTopRow}>
        <View style={[styles.metricIcon, { backgroundColor: tint }]}>
          <Ionicons name={icon} size={19} color={iconColor} />
        </View>
      </View>
      <Text style={styles.metricLabel} numberOfLines={2}>
        {label}
      </Text>
      <Text
        style={[styles.metricAmount, amountColor ? { color: amountColor } : null]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {money(amount)}
      </Text>
      {!!caption && (
        <Text style={styles.metricCaption} numberOfLines={1}>
          {caption}
        </Text>
      )}
    </View>
  );
}

export default function WalletScreen() {
  const insets = useSafeAreaInsets();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [instituteName, setInstituteName] = useState("Institute Wallet");
  const [collections, setCollections] = useState<FeePayment[]>([]);
  const [payouts, setPayouts] = useState<SalaryPayout[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });

  const loadWallet = useCallback(async (showLoader = true) => {
    if (showLoader) setLoading(true);
    setErrorMessage("");

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!user) {
        throw new Error("Please sign in again to view the institute wallet.");
      }

      const { data: membership, error: membershipError } = await supabase
        .from("institute_members")
        .select("institute_id, role")
        .eq("user_id", user.id)
        .limit(1)
        .maybeSingle();

      if (membershipError) throw membershipError;
      if (!membership?.institute_id) {
        throw new Error("No institute is linked to this account.");
      }

      const instituteId = String(membership.institute_id);
      const [instituteResult, feeRows, payoutRows, expenseRows] =
        await Promise.all([
          supabase
            .from("institutes")
            .select("name")
            .eq("id", instituteId)
            .maybeSingle(),
          fetchAllRows<FeePayment>((from, to) =>
            supabase
              .from("institute_fee_payments")
              .select("id, amount_paid, payment_date")
              .eq("institute_id", instituteId)
              .order("payment_date", { ascending: false })
              .range(from, to),
          ),
          fetchAllRows<SalaryPayout>((from, to) =>
            supabase
              .from("staff_payouts")
              .select("id, amount, paid_date")
              .eq("institute_id", instituteId)
              .order("paid_date", { ascending: false })
              .range(from, to),
          ),
          fetchAllRows<Expense>((from, to) =>
            supabase
              .from("institute_expenses")
              .select("id, name, total_amount, purchase_date, payment_mode")
              .eq("institute_id", instituteId)
              .order("purchase_date", { ascending: false })
              .range(from, to),
          ),
        ]);

      if (instituteResult.data?.name) {
        setInstituteName(instituteResult.data.name);
      }
      setCollections(feeRows);
      setPayouts(payoutRows);
      setExpenses(expenseRows);
    } catch (error: unknown) {
      const details = error as {
        message?: string;
        details?: string;
        hint?: string;
        code?: string;
      } | null;
      const message =
        error instanceof Error
          ? error.message
          : [details?.message, details?.details, details?.hint, details?.code]
              .filter(Boolean)
              .join("\n") || "Could not load wallet data.";
      console.error("Wallet load failed:", error);
      setErrorMessage(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadWallet(true);
    }, [loadWallet]),
  );

  const today = new Date();
  const currentMonthDate = new Date(today.getFullYear(), today.getMonth(), 1);
  const selectedMonthLabel = prettyMonth(selectedMonth);
  const isCurrentMonth =
    selectedMonth.getFullYear() === currentMonthDate.getFullYear() &&
    selectedMonth.getMonth() === currentMonthDate.getMonth();

  const changeMonth = (offset: number) => {
    setSelectedMonth(
      (previous) =>
        new Date(previous.getFullYear(), previous.getMonth() + offset, 1),
    );
  };

  const summary = useMemo(() => {
    const allCollected = collections.reduce(
      (sum, row) => sum + numeric(row.amount_paid),
      0,
    );
    const allSalaryPaid = payouts.reduce(
      (sum, row) => sum + numeric(row.amount),
      0,
    );
    const allExpenses = expenses.reduce(
      (sum, row) => sum + numeric(row.total_amount),
      0,
    );

    const thisMonthCollections = collections
      .filter((row) => isInMonth(row.payment_date, selectedMonth))
      .reduce((sum, row) => sum + numeric(row.amount_paid), 0);
    const thisMonthSalary = payouts
      .filter((row) => isInMonth(row.paid_date, selectedMonth))
      .reduce((sum, row) => sum + numeric(row.amount), 0);
    const thisMonthExpenses = expenses
      .filter((row) => isInMonth(row.purchase_date, selectedMonth))
      .reduce((sum, row) => sum + numeric(row.total_amount), 0);

    return {
      allCollected,
      allSalaryPaid,
      allExpenses,
      totalBalance: allCollected - allSalaryPaid - allExpenses,
      thisMonthCollections,
      thisMonthSalary,
      thisMonthExpenses,
      monthBalance: thisMonthCollections - thisMonthSalary - thisMonthExpenses,
    };
  }, [collections, payouts, expenses, selectedMonth]);

  const recentActivity = useMemo(() => {
    const rows = [
      ...collections.map((row) => ({
        id: `fee-${row.id}`,
        category: "fee" as const,
        title: "Student fee collected",
        subtitle: "Fee receipt",
        date: row.payment_date,
        amount: numeric(row.amount_paid),
        kind: "income" as const,
        icon: "cash-outline" as IoniconName,
      })),
      ...payouts.map((row) => ({
        id: `salary-${row.id}`,
        category: "salary" as const,
        title: "Staff salary paid",
        subtitle: "Payroll disbursement",
        date: row.paid_date,
        amount: numeric(row.amount),
        kind: "expense" as const,
        icon: "people-outline" as IoniconName,
      })),
      ...expenses.map((row) => ({
        id: `expense-${row.id}`,
        category: "expense" as const,
        title: row.name || "Institute expense",
        subtitle: row.payment_mode
          ? `Expense · ${row.payment_mode}`
          : "Operating expense",
        date: row.purchase_date,
        amount: numeric(row.total_amount),
        kind: "expense" as const,
        icon: "receipt-outline" as IoniconName,
      })),
    ];

    return rows
      .filter((row) => isInMonth(row.date, selectedMonth))
      .filter((row) =>
        activityFilter === "all" ? true : row.category === activityFilter,
      )
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [collections, payouts, expenses, selectedMonth, activityFilter]);

  // Ratio bar widths for monthly cash flow
  const totalFlowVolume =
    summary.thisMonthCollections +
    summary.thisMonthSalary +
    summary.thisMonthExpenses;
  const incomeShare =
    totalFlowVolume > 0
      ? Math.round((summary.thisMonthCollections / totalFlowVolume) * 100)
      : 0;
  const salaryShare =
    totalFlowVolume > 0
      ? Math.round((summary.thisMonthSalary / totalFlowVolume) * 100)
      : 0;
  const expenseShare =
    totalFlowVolume > 0
      ? Math.max(0, 100 - incomeShare - salaryShare)
      : 0;

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor={PURPLE_DARK} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 20) + 24 },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadWallet(false);
            }}
            tintColor={PURPLE}
          />
        }
      >
        <LinearGradient
          colors={GRADIENT}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 12 }]}
        >
          <View style={styles.headerTop}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Go back"
              style={styles.backButton}
              activeOpacity={0.8}
              onPress={() => router.back()}
            >
              <Feather name="arrow-left" size={20} color={WHITE} />
            </TouchableOpacity>

            <View style={styles.headerCopy}>
              <Text style={styles.eyebrow}>FINANCE & LEDGER</Text>
              <Text style={styles.headerTitle}>Wallet</Text>
              <Text style={styles.headerSubtitle} numberOfLines={1}>
                {instituteName} · All-time & monthly cash flow
              </Text>
            </View>

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Refresh wallet"
              style={styles.refreshButton}
              activeOpacity={0.8}
              onPress={() => {
                setRefreshing(true);
                void loadWallet(false);
              }}
            >
              <Ionicons name="refresh" size={19} color={WHITE} />
            </TouchableOpacity>
          </View>

          {/* Hero Balance Card */}
          <LinearGradient
            colors={["rgba(255,255,255,0.20)", "rgba(255,255,255,0.08)"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.balanceCard}
          >
            <View style={styles.balanceTopRow}>
              <View>
                <Text style={styles.balanceLabel}>NET WALLET BALANCE</Text>
                <Text style={styles.balanceHint}>
                  Collected − staff salary − expenses
                </Text>
              </View>
              <View style={styles.walletBadge}>
                <Ionicons
                  name={
                    summary.totalBalance >= 0
                      ? "shield-checkmark"
                      : "alert-circle"
                  }
                  size={14}
                  color={summary.totalBalance >= 0 ? "#A7F3D0" : "#FECACA"}
                />
                <Text style={styles.walletBadgeText}>
                  {summary.totalBalance >= 0 ? "All-Time Net" : "Deficit"}
                </Text>
              </View>
            </View>

            {loading ? (
              <ActivityIndicator color={WHITE} style={styles.balanceLoader} />
            ) : (
              <Text
                style={styles.balanceAmount}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {money(summary.totalBalance)}
              </Text>
            )}

            <View style={styles.balanceDivider} />

            <View style={styles.balanceFooter}>
              <View style={styles.balanceStatRow}>
                <View style={styles.balanceStatIcon}>
                  <Ionicons
                    name="arrow-down-circle"
                    size={18}
                    color="#6EE7B7"
                  />
                </View>
                <View>
                  <Text style={styles.balanceFooterLabel}>Total collected</Text>
                  <Text style={styles.balanceFooterValue}>
                    {money(summary.allCollected)}
                  </Text>
                </View>
              </View>

              <View style={styles.balanceStatRow}>
                <View style={styles.balanceStatIcon}>
                  <Ionicons name="arrow-up-circle" size={18} color="#FCA5A5" />
                </View>
                <View>
                  <Text style={styles.balanceFooterLabel}>Total outflow</Text>
                  <Text style={styles.balanceFooterValue}>
                    {money(summary.allSalaryPaid + summary.allExpenses)}
                  </Text>
                </View>
              </View>
            </View>
          </LinearGradient>
        </LinearGradient>

        <View style={styles.body}>
          {errorMessage ? (
            <View style={styles.errorCard}>
              <Ionicons name="alert-circle" size={22} color={RED} />
              <View style={styles.errorCopy}>
                <Text style={styles.errorTitle}>Unable to load wallet</Text>
                <Text style={styles.errorText}>{errorMessage}</Text>
                <Pressable
                  style={styles.retryButton}
                  onPress={() => void loadWallet(true)}
                >
                  <Text style={styles.retryText}>Try again</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {/* Month Selector Header */}
          <View style={styles.sectionHeading}>
            <View style={styles.monthHeadingCopy}>
              <Text style={styles.sectionTitle}>Monthly summary</Text>
              <View style={styles.monthBadgeRow}>
                <Ionicons name="calendar-outline" size={13} color={PURPLE} />
                <Text style={styles.sectionSubtitle}>{selectedMonthLabel}</Text>
              </View>
            </View>

            <View style={styles.monthControls}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="View previous month"
                style={styles.monthArrow}
                activeOpacity={0.8}
                onPress={() => changeMonth(-1)}
              >
                <Ionicons name="chevron-back" size={19} color={NAVY} />
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="View next month"
                disabled={isCurrentMonth}
                activeOpacity={0.8}
                style={[
                  styles.monthArrow,
                  isCurrentMonth && styles.monthArrowDisabled,
                ]}
                onPress={() => changeMonth(1)}
              >
                <Ionicons
                  name="chevron-forward"
                  size={19}
                  color={isCurrentMonth ? "#B8C1CC" : NAVY}
                />
              </TouchableOpacity>
            </View>
          </View>

          {/* 2x2 Metric Grid */}
          <View style={styles.metricsGrid}>
            <MetricCard
              icon="wallet"
              label="Monthly net balance"
              amount={summary.monthBalance}
              tint={summary.monthBalance >= 0 ? GREEN_SOFT : RED_SOFT}
              iconColor={summary.monthBalance >= 0 ? GREEN : RED}
              amountColor={summary.monthBalance >= 0 ? GREEN : RED}
              caption="Net monthly cash flow"
            />
            <MetricCard
              icon="cash"
              label="Fee collection"
              amount={summary.thisMonthCollections}
              tint={BLUE_SOFT}
              iconColor={BLUE}
              caption="Student receipts"
            />
            <MetricCard
              icon="people"
              label="Staff salary paid"
              amount={summary.thisMonthSalary}
              tint={LAVENDER}
              iconColor={PURPLE}
              caption="Payroll payouts"
            />
            <MetricCard
              icon="receipt"
              label="Other expenses"
              amount={summary.thisMonthExpenses}
              tint={RED_SOFT}
              iconColor={RED}
              caption="Operating bills"
            />
          </View>

          {/* Cash Flow Breakdown Card */}
          <View style={styles.breakdownCard}>
            <View style={styles.breakdownTitleRow}>
              <View style={styles.breakdownIcon}>
                <Ionicons name="pie-chart" size={19} color={PURPLE} />
              </View>
              <View style={styles.breakdownTitleCopy}>
                <Text style={styles.breakdownTitle}>Monthly cash flow</Text>
                <Text style={styles.breakdownSubtitle}>
                  Breakdown for {selectedMonthLabel}
                </Text>
              </View>
            </View>

            {/* Visual Distribution Bar */}
            {totalFlowVolume > 0 ? (
              <View style={styles.ratioSection}>
                <View style={styles.ratioTrack}>
                  {incomeShare > 0 && (
                    <View
                      style={[
                        styles.ratioSegment,
                        { flex: incomeShare, backgroundColor: GREEN },
                      ]}
                    />
                  )}
                  {salaryShare > 0 && (
                    <View
                      style={[
                        styles.ratioSegment,
                        { flex: salaryShare, backgroundColor: PURPLE },
                      ]}
                    />
                  )}
                  {expenseShare > 0 && (
                    <View
                      style={[
                        styles.ratioSegment,
                        { flex: expenseShare, backgroundColor: RED },
                      ]}
                    />
                  )}
                </View>
                <View style={styles.legendRow}>
                  <View style={styles.legendItem}>
                    <View
                      style={[styles.legendDot, { backgroundColor: GREEN }]}
                    />
                    <Text style={styles.legendText}>
                      Income {incomeShare}%
                    </Text>
                  </View>
                  <View style={styles.legendItem}>
                    <View
                      style={[styles.legendDot, { backgroundColor: PURPLE }]}
                    />
                    <Text style={styles.legendText}>
                      Salary {salaryShare}%
                    </Text>
                  </View>
                  <View style={styles.legendItem}>
                    <View
                      style={[styles.legendDot, { backgroundColor: RED }]}
                    />
                    <Text style={styles.legendText}>
                      Expenses {expenseShare}%
                    </Text>
                  </View>
                </View>
              </View>
            ) : null}

            <View style={styles.flowRow}>
              <View
                style={[styles.flowSymbol, { backgroundColor: GREEN_SOFT }]}
              >
                <Ionicons name="arrow-down" size={17} color={GREEN} />
              </View>
              <View style={styles.flowCopy}>
                <Text style={styles.flowTitle}>Student fee collection</Text>
                <Text style={styles.flowSubtitle}>Total income received</Text>
              </View>
              <Text style={[styles.flowAmount, { color: GREEN }]}>
                +{money(summary.thisMonthCollections)}
              </Text>
            </View>

            <View style={styles.flowLine} />

            <View style={styles.flowRow}>
              <View style={[styles.flowSymbol, { backgroundColor: LAVENDER }]}>
                <Ionicons name="people" size={17} color={PURPLE} />
              </View>
              <View style={styles.flowCopy}>
                <Text style={styles.flowTitle}>Staff salary</Text>
                <Text style={styles.flowSubtitle}>Paid to teaching & staff</Text>
              </View>
              <Text style={[styles.flowAmount, { color: RED }]}>
                −{money(summary.thisMonthSalary)}
              </Text>
            </View>

            <View style={styles.flowLine} />

            <View style={styles.flowRow}>
              <View style={[styles.flowSymbol, { backgroundColor: RED_SOFT }]}>
                <Ionicons name="receipt" size={17} color={RED} />
              </View>
              <View style={styles.flowCopy}>
                <Text style={styles.flowTitle}>Other expenses</Text>
                <Text style={styles.flowSubtitle}>
                  Purchases and operating costs
                </Text>
              </View>
              <Text style={[styles.flowAmount, { color: RED }]}>
                −{money(summary.thisMonthExpenses)}
              </Text>
            </View>

            <View style={styles.netRow}>
              <View>
                <Text style={styles.netLabel}>
                  Net for {selectedMonthLabel}
                </Text>
                <Text style={styles.netHint}>
                  Monthly collections less outflow
                </Text>
              </View>
              <Text
                style={[
                  styles.netAmount,
                  { color: summary.monthBalance < 0 ? RED : GREEN },
                ]}
              >
                {money(summary.monthBalance)}
              </Text>
            </View>
          </View>

          {/* Recent Activity Header & Filter Chips */}
          <View style={styles.activityHeader}>
            <View>
              <Text style={styles.sectionTitle}>Recent activity</Text>
              <Text style={styles.sectionSubtitle}>
                {recentActivity.length} transaction
                {recentActivity.length === 1 ? "" : "s"} in {selectedMonthLabel}
              </Text>
            </View>
            <View style={styles.activityIcon}>
              <Ionicons name="time" size={18} color={PURPLE} />
            </View>
          </View>

          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterPillsRow}
          >
            {(
              [
                { key: "all", label: "All", icon: "list" },
                { key: "fee", label: "Fees", icon: "cash-outline" },
                { key: "salary", label: "Salaries", icon: "people-outline" },
                {
                  key: "expense",
                  label: "Expenses",
                  icon: "receipt-outline",
                },
              ] as const
            ).map((tab) => {
              const active = activityFilter === tab.key;
              return (
                <TouchableOpacity
                  key={tab.key}
                  onPress={() => setActivityFilter(tab.key)}
                  activeOpacity={0.8}
                  style={[
                    styles.filterPill,
                    active && styles.filterPillActive,
                  ]}
                >
                  <Ionicons
                    name={tab.icon}
                    size={14}
                    color={active ? WHITE : MUTED}
                  />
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

          <View style={styles.activityCard}>
            {loading ? (
              <View style={styles.emptyState}>
                <ActivityIndicator color={PURPLE} />
                <Text style={styles.emptyText}>Loading wallet activity…</Text>
              </View>
            ) : recentActivity.length === 0 ? (
              <View style={styles.emptyState}>
                <View style={styles.emptyIcon}>
                  <Ionicons name="file-tray-outline" size={26} color={PURPLE} />
                </View>
                <Text style={styles.emptyTitle}>
                  No transactions for this filter
                </Text>
                <Text style={styles.emptyText}>
                  Student fee payments, staff payouts, and expenses recorded in{" "}
                  {selectedMonthLabel} will appear here.
                </Text>
              </View>
            ) : (
              recentActivity.map((item, index) => (
                <View key={item.id}>
                  <View style={styles.activityRow}>
                    <View
                      style={[
                        styles.activityItemIcon,
                        {
                          backgroundColor:
                            item.kind === "income" ? GREEN_SOFT : RED_SOFT,
                        },
                      ]}
                    >
                      <Ionicons
                        name={item.icon}
                        size={18}
                        color={item.kind === "income" ? GREEN : RED}
                      />
                    </View>
                    <View style={styles.activityCopy}>
                      <Text style={styles.activityTitle} numberOfLines={1}>
                        {item.title}
                      </Text>
                      <Text style={styles.activityDate} numberOfLines={1}>
                        {prettyDay(item.date)} · {item.subtitle}
                      </Text>
                    </View>
                    <Text
                      style={[
                        styles.activityAmount,
                        { color: item.kind === "income" ? GREEN : RED },
                      ]}
                    >
                      {item.kind === "income" ? "+" : "−"}
                      {money(item.amount)}
                    </Text>
                  </View>
                  {index < recentActivity.length - 1 && (
                    <View style={styles.activityDivider} />
                  )}
                </View>
              ))
            )}
          </View>

          <Text style={styles.disclaimer}>
            Monthly net is calculated as collections minus salaries and expenses
            recorded in the selected calendar month. All-time balance reflects
            complete institute ledger records.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },
  scrollContent: { paddingBottom: 38 },

  header: {
    paddingHorizontal: 18,
    paddingBottom: 26,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    overflow: "hidden",
  },
  headerTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.15)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.25)",
  },
  headerCopy: { flex: 1, minWidth: 0 },
  eyebrow: {
    color: "#E2D5FF",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.5,
  },
  headerTitle: { color: WHITE, fontSize: 25, fontWeight: "900", marginTop: 2 },
  headerSubtitle: { color: "#ECE4FF", fontSize: 11.5, marginTop: 2 },
  refreshButton: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.15)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.25)",
  },

  balanceCard: {
    marginTop: 20,
    padding: 19,
    borderRadius: 24,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.24)",
  },
  balanceTopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  balanceLabel: {
    color: "#EDE5FF",
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.1,
  },
  balanceHint: { color: "#D5C6FF", fontSize: 11, marginTop: 4 },
  walletBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  walletBadgeText: { color: WHITE, fontSize: 10.5, fontWeight: "800" },
  balanceAmount: {
    color: WHITE,
    fontSize: 33,
    fontWeight: "900",
    letterSpacing: -0.8,
    marginTop: 14,
  },
  balanceLoader: { alignSelf: "flex-start", marginTop: 18, marginBottom: 5 },
  balanceDivider: {
    height: 1,
    backgroundColor: "rgba(255,255,255,0.16)",
    marginVertical: 15,
  },
  balanceFooter: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
  },
  balanceStatRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  balanceStatIcon: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: "rgba(255,255,255,0.13)",
    alignItems: "center",
    justifyContent: "center",
  },
  balanceFooterLabel: { color: "#D5C6FF", fontSize: 10.5, fontWeight: "600" },
  balanceFooterValue: {
    color: WHITE,
    fontSize: 14.5,
    fontWeight: "900",
    marginTop: 2,
  },

  body: { paddingHorizontal: 16, paddingTop: 20 },

  errorCard: {
    flexDirection: "row",
    gap: 11,
    padding: 14,
    borderRadius: 18,
    backgroundColor: RED_SOFT,
    borderWidth: 1,
    borderColor: "#FAD2D7",
    marginBottom: 18,
  },
  errorCopy: { flex: 1 },
  errorTitle: { color: NAVY, fontSize: 14, fontWeight: "900" },
  errorText: { color: RED, fontSize: 12, lineHeight: 18, marginTop: 4 },
  retryButton: {
    alignSelf: "flex-start",
    marginTop: 9,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: WHITE,
  },
  retryText: { color: NAVY, fontSize: 12, fontWeight: "800" },

  sectionHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
    gap: 8,
  },
  sectionTitle: { color: NAVY, fontSize: 18, fontWeight: "900" },
  monthBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 4,
  },
  sectionSubtitle: { color: PURPLE, fontSize: 12, fontWeight: "700" },
  monthHeadingCopy: { flex: 1 },
  monthControls: { flexDirection: "row", alignItems: "center", gap: 8 },
  monthArrow: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: BORDER,
    alignItems: "center",
    justifyContent: "center",
  },
  monthArrowDisabled: { backgroundColor: "#F3F4F6", opacity: 0.6 },

  metricsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 11 },
  metricCard: {
    width: "48%",
    flexGrow: 1,
    minWidth: "46%",
    backgroundColor: WHITE,
    borderRadius: 21,
    padding: 15,
    borderWidth: 1,
    borderColor: BORDER,
    shadowColor: PURPLE_DARK,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.045,
    shadowRadius: 10,
    elevation: 2,
  },
  metricTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 11,
  },
  metricIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  metricLabel: { color: MUTED, fontSize: 11.5, fontWeight: "700" },
  metricAmount: {
    color: NAVY,
    fontSize: 20,
    fontWeight: "900",
    marginTop: 5,
    letterSpacing: -0.4,
  },
  metricCaption: { color: "#9CA3AF", fontSize: 10, marginTop: 4 },

  breakdownCard: {
    backgroundColor: WHITE,
    borderRadius: 23,
    padding: 17,
    marginTop: 20,
    borderWidth: 1,
    borderColor: BORDER,
    shadowColor: PURPLE_DARK,
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.04,
    shadowRadius: 12,
    elevation: 2,
  },
  breakdownTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    marginBottom: 14,
  },
  breakdownIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: LAVENDER,
    alignItems: "center",
    justifyContent: "center",
  },
  breakdownTitleCopy: { flex: 1 },
  breakdownTitle: { color: NAVY, fontSize: 16, fontWeight: "900" },
  breakdownSubtitle: { color: MUTED, fontSize: 11.5, marginTop: 2 },

  ratioSection: {
    backgroundColor: BG,
    borderRadius: 14,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: BORDER,
  },
  ratioTrack: {
    height: 9,
    borderRadius: 6,
    backgroundColor: "#E5E7EB",
    flexDirection: "row",
    overflow: "hidden",
    gap: 2,
  },
  ratioSegment: {
    height: "100%",
  },
  legendRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 9,
    gap: 6,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  legendDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  legendText: {
    color: NAVY,
    fontSize: 10.5,
    fontWeight: "700",
  },

  flowRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingVertical: 12,
  },
  flowSymbol: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  flowCopy: { flex: 1 },
  flowTitle: { color: NAVY, fontSize: 13, fontWeight: "800" },
  flowSubtitle: { color: MUTED, fontSize: 11, marginTop: 2 },
  flowAmount: { fontSize: 13.5, fontWeight: "900" },
  flowLine: { height: 1, backgroundColor: BORDER, marginLeft: 49 },

  netRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginTop: 10,
    padding: 14,
    borderRadius: 15,
    backgroundColor: "#F6F2FF",
    borderWidth: 1,
    borderColor: "#E5DAFF",
  },
  netLabel: { color: NAVY, fontSize: 13.5, fontWeight: "900" },
  netHint: { color: MUTED, fontSize: 10.5, marginTop: 3 },
  netAmount: { fontSize: 18, fontWeight: "900" },

  activityHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 22,
    marginBottom: 12,
  },
  activityIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: LAVENDER,
    alignItems: "center",
    justifyContent: "center",
  },
  filterPillsRow: {
    gap: 8,
    paddingBottom: 12,
  },
  filterPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 13,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  filterPillActive: {
    backgroundColor: PURPLE,
    borderColor: PURPLE,
  },
  filterPillText: {
    color: MUTED,
    fontSize: 12,
    fontWeight: "800",
  },
  filterPillTextActive: {
    color: WHITE,
  },

  activityCard: {
    backgroundColor: WHITE,
    borderRadius: 21,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: BORDER,
    shadowColor: PURPLE_DARK,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.035,
    shadowRadius: 10,
    elevation: 1,
  },
  activityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingVertical: 14,
  },
  activityItemIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  activityCopy: { flex: 1, minWidth: 0 },
  activityTitle: { color: NAVY, fontSize: 13, fontWeight: "800" },
  activityDate: { color: MUTED, fontSize: 11, marginTop: 3 },
  activityAmount: { fontSize: 13.5, fontWeight: "900" },
  activityDivider: { height: 1, backgroundColor: BORDER, marginLeft: 51 },

  emptyState: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 30,
    paddingHorizontal: 16,
  },
  emptyIcon: {
    width: 54,
    height: 54,
    borderRadius: 18,
    backgroundColor: LAVENDER,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  emptyTitle: { color: NAVY, fontSize: 15, fontWeight: "900" },
  emptyText: {
    color: MUTED,
    fontSize: 12,
    textAlign: "center",
    lineHeight: 18,
    marginTop: 6,
  },

  disclaimer: {
    color: MUTED,
    fontSize: 10.5,
    lineHeight: 16,
    marginTop: 16,
    marginBottom: 5,
  },
});