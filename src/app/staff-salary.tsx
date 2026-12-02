import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import * as ImagePicker from "expo-image-picker";
import * as Sharing from "expo-sharing";
import { captureRef } from "react-native-view-shot";
import { decode } from "base64-arraybuffer";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useFocusEffect } from "expo-router";
import { supabase } from "../lib/supabase";
import AppAlert, { type AppAlertType } from "../components/AppAlert";

const HEADER_GRADIENT = ["#611CD0", "#44109D", "#4C02F7"] as const;
const NAVY = "#351078";
const BG = "#F5F2FF";
const MUTED = "#82779A";
const BORDER = "#E9E2F7";
const WHITE = "#FFFFFF";
const TEXT_DARK = "#1F2937";
const LAVENDER = "#C4B5FD";
const LAVENDER_SOFT = "#EDE9FE";
const GREEN = "#16845D";
const GREEN_BG = "#DCFCE7";
const RED = "#D34B63";
const RED_BG = "#FEE2E2";
const AMBER = "#A66A13";
const PURPLE = "#611CD0";
const PURPLE_DARK = "#44109D";

type PaymentMethod = "cash" | "upi" | "bank";
type AdjustmentType = "addition" | "deduction";

type Staff = {
  id: string;
  institute_id: string;
  full_name: string;
  staff_type: string;
  salary_type: "monthly" | "daily" | "batch" | string;
  salary_amount: number;
  weekly_holidays: string[] | null;
  status: string;
};

type Attendance = {
  id: string;
  staff_id: string;
  institute_id: string;
  attendance_date: string;
  status: string;
  sessions: string[] | null;
  wage_amount?: number | null;
};

type SalaryAdjustment = {
  id: string;
  institute_id: string;
  staff_id: string;
  period_start: string;
  period_end: string;
  adjustment_type: AdjustmentType;
  amount: number;
  note: string | null;
  created_at?: string;
};

type SalaryPayment = {
  id: string;
  institute_id: string;
  staff_id: string;
  period_start: string;
  period_end: string;
  amount: number;
  paid_date: string;
  payment_method: string | null;
  note: string | null;
  proof_image_path?: string | null;
  proof_image_url?: string | null;
  created_at?: string;
};

type AttendanceCounts = {
  present: number;
  absent: number;
  holiday: number;
};

type SalaryRow = {
  staff: Staff;
  paidDays: number;
  absentDays: number;
  holidayDays: number;
  sessions: number;
  workingDays: number;
  baseCalculated: number;
  additions: number;
  deductions: number;
  calculated: number;
  alreadyPaid: number;
  balance: number;
  adjustments: SalaryAdjustment[];
  payments: SalaryPayment[];
};

type GeneratedReceipt = {
  receiptNo: string;
  instituteName: string;
  instituteSubtitle: string;
  instituteLogoUrl: string | null;
  instituteStampUrl: string | null;
  staffName: string;
  monthTitle: string;
  paidDateLabel: string;
  paymentMethod: string;
  amount: number;
  baseAmount: number;
  additions: number;
  deductions: number;
  attendance: AttendanceCounts;
  note: string | null;
};

const money = (value: number) =>
  `₹${Number(value || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  })}`;

const monthKey = (year: number, monthIndex: number) =>
  `${year}-${String(monthIndex + 1).padStart(2, "0")}`;

const dateOnly = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;

const titleCase = (s: string) =>
  s ? s.charAt(0).toUpperCase() + s.slice(1) : "";

const monthLabel = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });
};

const daysInMonth = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m, 0).getDate();
};

const formatReceiptNumber = (seq: number) =>
  `GDA-${String(Math.max(1, seq)).padStart(4, "0")}`;

const PAYMENT_METHODS: {
  key: PaymentMethod;
  label: string;
  icon: keyof typeof Feather.glyphMap;
}[] = [
  { key: "cash", label: "Cash", icon: "dollar-sign" },
  { key: "upi", label: "UPI", icon: "smartphone" },
  { key: "bank", label: "Bank", icon: "credit-card" },
];

function getMonthRange(month: string) {
  const [year, mon] = month.split("-").map(Number);
  return { start: `${month}-01`, end: dateOnly(new Date(year, mon, 0)) };
}

function calculateSalary(
  staff: Staff,
  attendance: Attendance[],
  month: string,
) {
  const monthAttendance = attendance.filter(
    (row) => row.attendance_date?.slice(0, 7) === month,
  );
  const unique = new Map<string, Attendance>();
  monthAttendance.forEach((row) => unique.set(row.attendance_date, row));

  let paidDays = 0;
  let absentDays = 0;
  let holidayDays = 0;
  let sessions = 0;
  let amount = 0;
  const salaryRate = Number(staff.salary_amount) || 0;
  const calendarDays = daysInMonth(month);

  for (const row of unique.values()) {
    const status = String(row.status || "").toLowerCase();
    const selectedSessions = Array.isArray(row.sessions) ? row.sessions : [];

    if (status === "absent") {
      absentDays += 1;
      continue;
    }
    if (status === "holiday") {
      holidayDays += 1;
      continue;
    }
    if (status !== "present" || selectedSessions.length === 0) {
      continue;
    }

    paidDays += 1;
    sessions += selectedSessions.length;

    if (staff.salary_type === "batch") {
      amount += selectedSessions.length * salaryRate;
    } else if (staff.salary_type === "daily") {
      amount += salaryRate;
    } else if (staff.salary_type === "monthly") {
      amount += calendarDays > 0 ? salaryRate / calendarDays : 0;
    }
  }

  return {
    paidDays,
    absentDays,
    holidayDays,
    sessions,
    workingDays: calendarDays,
    calculated: Math.round((amount + Number.EPSILON) * 100) / 100,
  };
}

function StaffSalaryScreen() {
  const now = new Date();
  const [salaryMonth, setSalaryMonth] = useState(
    monthKey(now.getFullYear(), now.getMonth()),
  );
  const [staff, setStaff] = useState<Staff[]>([]);
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [payments, setPayments] = useState<SalaryPayment[]>([]);
  const [adjustments, setAdjustments] = useState<SalaryAdjustment[]>([]);
  const [adjustmentsTableSupported, setAdjustmentsTableSupported] =
    useState(true);

  const [instituteId, setInstituteId] = useState("");
  const [instituteName, setInstituteName] = useState("GyanDeep Academy");
  const [instituteSubtitle, setInstituteSubtitle] = useState(
    "Excellence in Education",
  );
  const [instituteLogoUrl, setInstituteLogoUrl] = useState<string | null>(null);
  const [logoLoadFailed, setLogoLoadFailed] = useState(false);
  const [instituteStampUrl, setInstituteStampUrl] = useState<string | null>(
    null,
  );
  const [stampLoadFailed, setStampLoadFailed] = useState(false);

  const [role, setRole] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");

  // Payment Bottom Sheet State
  const [selectedStaff, setSelectedStaff] = useState<Staff | null>(null);
  const [amountText, setAmountText] = useState("");
  const [paidDate, setPaidDate] = useState(() => new Date());
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [notes, setNotes] = useState("");
  const [proofImage, setProofImage] =
    useState<ImagePicker.ImagePickerAsset | null>(null);
  const [showPaymentForm, setShowPaymentForm] = useState(false);

  // Add / Deduct Adjustment Modal State
  const [adjustmentSheet, setAdjustmentSheet] = useState(false);
  const [adjustmentStaff, setAdjustmentStaff] = useState<Staff | null>(null);
  const [adjustmentType, setAdjustmentType] =
    useState<AdjustmentType>("addition");
  const [adjustmentAmount, setAdjustmentAmount] = useState("");
  const [adjustmentNote, setAdjustmentNote] = useState("");
  const [savingAdjustment, setSavingAdjustment] = useState(false);

  // Receipt Image Modal State
  const receiptViewRef = useRef<View>(null);
  const [receiptData, setReceiptData] = useState<GeneratedReceipt | null>(null);
  const [sharingReceipt, setSharingReceipt] = useState(false);

  const [appAlert, setAppAlert] = useState<{
    visible: boolean;
    title: string;
    message: string;
    type: AppAlertType;
    confirmLabel?: string;
    cancelLabel?: string;
    onConfirm?: () => void;
  }>({ visible: false, title: "", message: "", type: "info" });

  const alert = (
    title: string,
    message: string,
    type: AppAlertType = "info",
    options?: {
      confirmLabel?: string;
      cancelLabel?: string;
      onConfirm?: () => void;
    },
  ) => setAppAlert({ visible: true, title, message, type, ...options });

  const closeAlert = () =>
    setAppAlert((p) => ({ ...p, visible: false, onConfirm: undefined }));

  const resolveStorageAssetUrl = async (
    rawValue: unknown,
    buckets: string[],
  ): Promise<string | null> => {
    if (typeof rawValue !== "string" || !rawValue.trim()) return null;

    const trimmed = rawValue.trim();
    if (trimmed.startsWith("data:")) return trimmed;

    if (/^https?:\/\//i.test(trimmed)) {
      const storageMatch = trimmed.match(
        /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+?)(?:\?|$)/,
      );
      if (storageMatch) {
        const [, urlBucket, encodedPath] = storageMatch;
        const decodedPath = encodedPath
          .split("/")
          .map((part) => decodeURIComponent(part))
          .join("/");

        const { data: bucketMeta } =
          await supabase.storage.getBucket(urlBucket);

        if (bucketMeta && !bucketMeta.public) {
          const { data: signed } = await supabase.storage
            .from(urlBucket)
            .createSignedUrl(decodedPath, 3600);
          if (signed?.signedUrl) return signed.signedUrl;
        }
      }
      return trimmed;
    }

    for (const bucket of buckets) {
      const cleanPath = trimmed
        .replace(new RegExp(`^${bucket}/`), "")
        .replace(/^\/+/, "");

      const { data: bucketMeta } = await supabase.storage.getBucket(bucket);

      if (bucketMeta?.public) {
        const { data: pub } = supabase.storage
          .from(bucket)
          .getPublicUrl(cleanPath);
        if (pub?.publicUrl) return pub.publicUrl;
      }

      const { data: signed } = await supabase.storage
        .from(bucket)
        .createSignedUrl(cleanPath, 3600);

      if (signed?.signedUrl) return signed.signedUrl;

      const { data: pub } = supabase.storage
        .from(bucket)
        .getPublicUrl(cleanPath);

      if (pub?.publicUrl) return pub.publicUrl;
    }

    return null;
  };

  const load = useCallback(async () => {
    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!user) throw new Error("Please sign in again.");

      const { data: members, error: memberError } = await supabase
        .from("institute_members")
        .select("institute_id, role")
        .eq("user_id", user.id);
      if (memberError) throw memberError;
      if (!members?.length)
        throw new Error("Your account is not linked to an institute.");
      if (members.length !== 1)
        throw new Error("Select one active institute first.");

      const activeInstituteId = members[0].institute_id as string;
      setInstituteId(activeInstituteId);
      setRole(String(members[0].role || "").toLowerCase());

      const { start, end } = getMonthRange(salaryMonth);

      const [
        instResult,
        staffResult,
        attendanceResult,
        paymentResult,
        adjResult,
      ] = await Promise.all([
        supabase
          .from("institutes")
          .select("*")
          .eq("id", activeInstituteId)
          .maybeSingle(),
        supabase
          .from("institute_staff")
          .select(
            "id,institute_id,full_name,staff_type,salary_type,salary_amount,weekly_holidays,status",
          )
          .eq("institute_id", activeInstituteId)
          .eq("status", "active")
          .order("full_name"),
        supabase
          .from("staff_attendance")
          .select(
            "id,staff_id,institute_id,attendance_date,status,sessions,wage_amount",
          )
          .eq("institute_id", activeInstituteId)
          .gte("attendance_date", start)
          .lte("attendance_date", end),
        supabase
          .from("staff_payouts")
          .select(
            "id,institute_id,staff_id,period_start,period_end,amount,paid_date,payment_method,note,proof_image_path,created_at",
          )
          .eq("institute_id", activeInstituteId)
          .eq("period_start", start),
        supabase
          .from("staff_salary_adjustments")
          .select(
            "id,institute_id,staff_id,period_start,period_end,adjustment_type,amount,note,created_at",
          )
          .eq("institute_id", activeInstituteId)
          .eq("period_start", start)
          .order("created_at", { ascending: true }),
      ]);

      if (staffResult.error) throw staffResult.error;
      if (attendanceResult.error) throw attendanceResult.error;
      if (paymentResult.error) throw paymentResult.error;

      // Institute branding (Name, Subtitle, Logo, Square Stamp)
      const inst = instResult.data as Record<string, any> | null;
      if (inst) {
        if (inst.name) setInstituteName(String(inst.name));
        const sub = inst.address || inst.city || inst.slogan || inst.tagline;
        if (sub) setInstituteSubtitle(String(sub));

        const rawLogo =
          inst.logo_path || inst.logo_url || inst.logo || inst.avatar_url;
        const rawStamp =
          inst.stamp_url ||
          inst.stamp_path ||
          inst.institute_stamp_url ||
          inst.signature_url ||
          inst.signature_path ||
          inst.signature;

        const [resolvedLogo, resolvedStamp] = await Promise.all([
          resolveStorageAssetUrl(rawLogo, [
            "institute-assets",
            "institute-logos",
            "logos",
          ]),
          resolveStorageAssetUrl(rawStamp, [
            "institute-assets",
            "institute-stamps",
            "institute-signatures",
            "signatures",
          ]),
        ]);

        if (resolvedLogo) {
          setLogoLoadFailed(false);
          setInstituteLogoUrl(resolvedLogo);
        }
        if (resolvedStamp) {
          setStampLoadFailed(false);
          setInstituteStampUrl(resolvedStamp);
        }
      }

      if (adjResult.error) {
        setAdjustmentsTableSupported(false);
        setAdjustments([]);
      } else {
        setAdjustmentsTableSupported(true);
        setAdjustments((adjResult.data ?? []) as SalaryAdjustment[]);
      }

      const paymentRows = (paymentResult.data ?? []) as SalaryPayment[];
      const paymentsWithProof = await Promise.all(
        paymentRows.map(async (payment) => {
          if (!payment.proof_image_path)
            return { ...payment, proof_image_url: null };
          const { data: signed, error: signedError } = await supabase.storage
            .from("staff-salary-proofs")
            .createSignedUrl(payment.proof_image_path, 3600);
          return {
            ...payment,
            proof_image_url: signedError ? null : (signed?.signedUrl ?? null),
          };
        }),
      );

      setStaff((staffResult.data ?? []) as Staff[]);
      setAttendance((attendanceResult.data ?? []) as Attendance[]);
      setPayments(paymentsWithProof);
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
          : [
              details?.message,
              details?.details,
              details?.hint,
              details?.code ? `Code: ${details.code}` : "",
            ]
              .filter(Boolean)
              .join("\n") ||
            "Unknown error. Check the Supabase table names, columns, and RLS policies.";
      console.error("Staff salary load failed:", error);
      alert("Unable to load salary records", message, "error");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [salaryMonth]);

  useFocusEffect(
    useCallback(() => {
      setLoading(true);
      void load();
    }, [load]),
  );

  const rows = useMemo<SalaryRow[]>(
    () =>
      staff.map((person) => {
        const calculation = calculateSalary(
          person,
          attendance.filter((a) => a.staff_id === person.id),
          salaryMonth,
        );
        const staffAdjustments = adjustments.filter(
          (adj) => adj.staff_id === person.id,
        );
        const additions = staffAdjustments
          .filter((a) => a.adjustment_type === "addition")
          .reduce((s, a) => s + Number(a.amount || 0), 0);
        const deductions = staffAdjustments
          .filter((a) => a.adjustment_type === "deduction")
          .reduce((s, a) => s + Number(a.amount || 0), 0);

        const netCalculated = Math.max(
          0,
          Math.round(
            (calculation.calculated + additions - deductions + Number.EPSILON) *
              100,
          ) / 100,
        );

        const staffPayments = payments.filter((p) => p.staff_id === person.id);
        const alreadyPaid = staffPayments.reduce(
          (sum, p) => sum + Number(p.amount || 0),
          0,
        );

        return {
          staff: person,
          paidDays: calculation.paidDays,
          absentDays: calculation.absentDays,
          holidayDays: calculation.holidayDays,
          sessions: calculation.sessions,
          workingDays: calculation.workingDays,
          baseCalculated: calculation.calculated,
          additions,
          deductions,
          calculated: netCalculated,
          alreadyPaid,
          balance: Math.max(
            0,
            Math.round((netCalculated - alreadyPaid + Number.EPSILON) * 100) /
              100,
          ),
          adjustments: staffAdjustments,
          payments: staffPayments,
        };
      }),
    [staff, attendance, payments, adjustments, salaryMonth],
  );

  const selectedRow = useMemo(
    () =>
      selectedStaff
        ? (rows.find((r) => r.staff.id === selectedStaff.id) ?? null)
        : null,
    [rows, selectedStaff],
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        !q ||
        r.staff.full_name.toLowerCase().includes(q) ||
        r.staff.staff_type.toLowerCase().includes(q),
    );
  }, [rows, search]);

  const totals = useMemo(
    () =>
      rows.reduce(
        (acc, r) => ({
          calculated: acc.calculated + r.calculated,
          paid: acc.paid + r.alreadyPaid,
          balance: acc.balance + r.balance,
        }),
        { calculated: 0, paid: 0, balance: 0 },
      ),
    [rows],
  );

  const canManage = ["owner", "manager"].includes(role);

  const openPay = (row: SalaryRow) => {
    if (!canManage) {
      alert(
        "View only",
        "Only institute owners and managers can record salary payments.",
        "warning",
      );
      return;
    }
    setSelectedStaff(row.staff);
    setAmountText(String(row.balance));
    setPaidDate(new Date());
    setPaymentMethod("cash");
    setNotes("");
    setProofImage(null);
    setShowPaymentForm(true);
  };

  const openAdjustmentSheet = (person: Staff, type: AdjustmentType) => {
    setAdjustmentStaff(person);
    setAdjustmentType(type);
    setAdjustmentAmount("");
    setAdjustmentNote("");
    setAdjustmentSheet(true);
  };

  const saveAdjustment = async () => {
    if (!adjustmentStaff || !instituteId) return;

    const parsed = Number(adjustmentAmount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      alert("Invalid amount", "Enter a valid amount greater than ₹0.", "warning");
      return;
    }

    const note = adjustmentNote.trim();
    if (!note) {
      alert(
        "Note required",
        `Add a brief reason for this ${
          adjustmentType === "addition" ? "bonus / addition" : "deduction"
        }.`,
        "warning",
      );
      return;
    }

    const roundedAmount = Math.round(parsed * 100) / 100;
    const { start, end } = getMonthRange(salaryMonth);
    setSavingAdjustment(true);

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      let nextList: SalaryAdjustment[];

      if (adjustmentsTableSupported) {
        const { data, error } = await supabase
          .from("staff_salary_adjustments")
          .insert({
            institute_id: instituteId,
            staff_id: adjustmentStaff.id,
            period_start: start,
            period_end: end,
            adjustment_type: adjustmentType,
            amount: roundedAmount,
            note,
            created_by: user?.id ?? null,
          })
          .select(
            "id,institute_id,staff_id,period_start,period_end,adjustment_type,amount,note,created_at",
          )
          .single();

        if (error) throw error;
        nextList = [...adjustments, data as SalaryAdjustment];
      } else {
        const localItem: SalaryAdjustment = {
          id: `local-${Date.now()}`,
          institute_id: instituteId,
          staff_id: adjustmentStaff.id,
          period_start: start,
          period_end: end,
          adjustment_type: adjustmentType,
          amount: roundedAmount,
          note,
        };
        nextList = [...adjustments, localItem];
      }

      setAdjustments(nextList);

      // Update payable amount if payment sheet is currently open for this staff
      if (selectedStaff && selectedStaff.id === adjustmentStaff.id) {
        const currentVal = Number(amountText || 0);
        const delta =
          adjustmentType === "addition" ? roundedAmount : -roundedAmount;
        setAmountText(
          String(Math.max(0, Math.round((currentVal + delta) * 100) / 100)),
        );
      }

      setAdjustmentSheet(false);
    } catch (error: any) {
      alert(
        "Could not save adjustment",
        error?.message ?? "Please try again.",
        "error",
      );
    } finally {
      setSavingAdjustment(false);
    }
  };

  const deleteAdjustment = (item: SalaryAdjustment) => {
    alert(
      "Remove adjustment?",
      `Remove ${
        item.adjustment_type === "addition" ? "+" : "-"
      }${money(Number(item.amount))}${item.note ? ` (${item.note})` : ""}?`,
      "warning",
      {
        confirmLabel: "Remove",
        onConfirm: async () => {
          try {
            if (
              adjustmentsTableSupported &&
              !String(item.id).startsWith("local-")
            ) {
              const { error } = await supabase
                .from("staff_salary_adjustments")
                .delete()
                .eq("id", item.id)
                .eq("staff_id", item.staff_id);
              if (error) throw error;
            }

            setAdjustments((prev) => prev.filter((e) => e.id !== item.id));

            if (selectedStaff && selectedStaff.id === item.staff_id) {
              const currentVal = Number(amountText || 0);
              const revertDelta =
                item.adjustment_type === "addition"
                  ? -Number(item.amount)
                  : Number(item.amount);
              setAmountText(
                String(
                  Math.max(
                    0,
                    Math.round((currentVal + revertDelta) * 100) / 100,
                  ),
                ),
              );
            }
          } catch (error: any) {
            alert(
              "Could not remove adjustment",
              error?.message ?? "Please try again.",
              "error",
            );
          }
        },
      },
    );
  };

  const chooseProofImage = async () => {
    try {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        alert(
          "Photo permission needed",
          "Allow photo-library access to attach a payment screenshot.",
          "warning",
        );
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        quality: 0.8,
        base64: true,
      });
      if (!result.canceled && result.assets?.[0]) {
        setProofImage(result.assets[0]);
      }
    } catch (error) {
      console.error("Payment proof image picker failed:", error);
      alert(
        "Unable to select image",
        "Please try selecting the screenshot again.",
        "error",
      );
    }
  };

  const resolveSequentialReceiptNumber = async (savedPayoutId: string) => {
    try {
      const { data, error } = await supabase
        .from("staff_payouts")
        .select("id")
        .eq("institute_id", instituteId)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true });

      if (!error && Array.isArray(data) && data.length > 0) {
        const index = data.findIndex(
          (row) => String(row.id) === String(savedPayoutId),
        );
        if (index !== -1) {
          return formatReceiptNumber(index + 1);
        }
        return formatReceiptNumber(data.length);
      }
    } catch {
      // Fallback
    }
    return formatReceiptNumber(1);
  };

  const openReceiptForExistingPayment = async (
    row: SalaryRow,
    payment: SalaryPayment,
  ) => {
    const seqNo = await resolveSequentialReceiptNumber(payment.id);
    const parsedPaid = new Date(`${payment.paid_date}T12:00:00`);
    setReceiptData({
      receiptNo: seqNo,
      instituteName,
      instituteSubtitle,
      instituteLogoUrl,
      instituteStampUrl,
      staffName: row.staff.full_name,
      monthTitle: monthLabel(salaryMonth),
      paidDateLabel: Number.isNaN(parsedPaid.getTime())
        ? payment.paid_date
        : parsedPaid.toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          }),
      paymentMethod: payment.payment_method || "cash",
      amount: Number(payment.amount),
      baseAmount: row.baseCalculated,
      additions: row.additions,
      deductions: row.deductions,
      attendance: {
        present: row.paidDays,
        absent: row.absentDays,
        holiday: row.holidayDays,
      },
      note: payment.note,
    });
  };

  const savePayment = async () => {
    if (!selectedStaff || !instituteId || !canManage) return;
    const amount = Number(amountText);
    if (!Number.isFinite(amount) || amount <= 0) {
      alert(
        "Invalid amount",
        "Enter a payment amount greater than zero.",
        "error",
      );
      return;
    }

    const row = rows.find((r) => r.staff.id === selectedStaff.id);
    if (!row) return;
    if (amount > row.balance + 0.009) {
      alert(
        "Amount exceeds salary balance",
        `Remaining salary is ${money(row.balance)}.`,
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
      if (!user) throw new Error("Your session has expired. Please sign in again.");

      let proofPath: string | null = null;
      if (proofImage && paymentMethod !== "cash") {
        const extensionFromName = proofImage.fileName
          ?.split(".")
          .pop()
          ?.toLowerCase();
        const extensionFromMime = proofImage.mimeType
          ?.split("/")
          .pop()
          ?.toLowerCase();
        const extension = (
          extensionFromName && /^[a-z0-9]+$/.test(extensionFromName)
            ? extensionFromName
            : extensionFromMime && /^[a-z0-9]+$/.test(extensionFromMime)
              ? extensionFromMime
              : "jpg"
        ).replace("jpeg", "jpg");
        const contentType =
          proofImage.mimeType ||
          (extension === "png" ? "image/png" : "image/jpeg");

        if (!proofImage.base64) {
          throw new Error(
            "The selected image could not be read. Please choose the image again.",
          );
        }

        const imageBuffer = decode(proofImage.base64);
        proofPath = `${instituteId}/${selectedStaff.id}/${salaryMonth}/${Date.now()}.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from("staff-salary-proofs")
          .upload(proofPath, imageBuffer, { contentType, upsert: false });
        if (uploadError) throw uploadError;
      }

      const trimmedNote = notes.trim();
      const adjustmentNote =
        row.adjustments.length > 0
          ? `Adjustments: ${row.adjustments
              .map(
                (item) =>
                  `${item.adjustment_type === "addition" ? "+" : "-"}${money(
                    Number(item.amount),
                  )}${item.note ? ` (${item.note})` : ""}`,
              )
              .join(", ")}`
          : "";

      const finalNote =
        trimmedNote && adjustmentNote && !trimmedNote.includes("Adjustments:")
          ? `${trimmedNote} · ${adjustmentNote}`
          : trimmedNote || adjustmentNote || null;

      const { start, end } = getMonthRange(salaryMonth);
      const roundedAmount = Math.round(amount * 100) / 100;

      const { data, error } = await supabase
        .from("staff_payouts")
        .insert({
          institute_id: instituteId,
          staff_id: selectedStaff.id,
          period_start: start,
          period_end: end,
          amount: roundedAmount,
          paid_date: dateOnly(paidDate),
          payment_method: paymentMethod,
          note: finalNote,
          created_by: user.id,
          ...(proofPath ? { proof_image_path: proofPath } : {}),
        })
        .select("id")
        .single();

      if (error) {
        if (proofPath) {
          await supabase.storage
            .from("staff-salary-proofs")
            .remove([proofPath]);
        }
        throw error;
      }
      if (!data) throw new Error("No salary payment was created.");

      const sequentialReceiptNo = await resolveSequentialReceiptNumber(
        String(data.id),
      );

      setShowPaymentForm(false);
      setSelectedStaff(null);
      await load();

      // Open the generated Official Salary Voucher receipt image modal
      setReceiptData({
        receiptNo: sequentialReceiptNo,
        instituteName,
        instituteSubtitle,
        instituteLogoUrl,
        instituteStampUrl,
        staffName: row.staff.full_name,
        monthTitle: monthLabel(salaryMonth),
        paidDateLabel: paidDate.toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        }),
        paymentMethod,
        amount: roundedAmount,
        baseAmount: row.baseCalculated,
        additions: row.additions,
        deductions: row.deductions,
        attendance: {
          present: row.paidDays,
          absent: row.absentDays,
          holiday: row.holidayDays,
        },
        note: finalNote,
      });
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
          : [
              details?.message,
              details?.details,
              details?.hint,
              details?.code ? `Code: ${details.code}` : "",
            ]
              .filter(Boolean)
              .join("\n") ||
            "Unknown error. Check the salary table and RLS policies.";
      console.error("Staff salary payment save failed:", error);
      alert("Unable to record salary", message, "error");
    } finally {
      setSaving(false);
    }
  };

  const shareReceiptImage = async () => {
    if (!receiptViewRef.current || sharingReceipt) return;
    setSharingReceipt(true);
    try {
      const uri = await captureRef(receiptViewRef, {
        format: "png",
        quality: 1,
        result: "tmpfile",
      });

      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) {
        alert(
          "Sharing unavailable",
          "Receipt image was generated, but sharing is not supported on this device.",
          "info",
        );
        return;
      }

      await Sharing.shareAsync(uri, {
        mimeType: "image/png",
        dialogTitle: `Salary Receipt ${receiptData?.receiptNo ?? ""} - ${receiptData?.staffName ?? ""}`,
        UTI: "public.png",
      });
    } catch (error: any) {
      alert(
        "Could not share receipt",
        error?.message ?? "Please try again.",
        "error",
      );
    } finally {
      setSharingReceipt(false);
    }
  };

  const changeMonth = (offset: number) => {
    const [y, m] = salaryMonth.split("-").map(Number);
    const d = new Date(y, m - 1 + offset, 1);
    setSalaryMonth(monthKey(d.getFullYear(), d.getMonth()));
  };

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor={NAVY} />
      <LinearGradient
        colors={HEADER_GRADIENT}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.top}
      >
        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Staff Salary</Text>
            <Text style={styles.subtitle}>
              Attendance-based monthly salary and payment records
            </Text>
          </View>
          <View style={styles.headerIcon}>
            <Feather name="dollar-sign" size={23} color={WHITE} />
          </View>
        </View>
        <View style={styles.monthSelector}>
          <Pressable style={styles.monthArrow} onPress={() => changeMonth(-1)}>
            <Feather name="chevron-left" size={22} color={WHITE} />
          </Pressable>
          <View style={{ flex: 1, alignItems: "center" }}>
            <Text style={styles.monthLabel}>{monthLabel(salaryMonth)}</Text>
            <Text style={styles.monthHint}>Salary period</Text>
          </View>
          <Pressable style={styles.monthArrow} onPress={() => changeMonth(1)}>
            <Feather name="chevron-right" size={22} color={WHITE} />
          </Pressable>
        </View>
      </LinearGradient>

      <View style={styles.body}>
        <View style={styles.summaryGrid}>
          <View style={styles.summaryCard}>
            <Text style={styles.summaryLabel}>Calculated</Text>
            <Text style={styles.summaryValue}>{money(totals.calculated)}</Text>
          </View>
          <View style={styles.summaryCard}>
            <Text style={styles.summaryLabel}>Paid</Text>
            <Text style={[styles.summaryValue, { color: GREEN }]}>
              {money(totals.paid)}
            </Text>
          </View>
          <View style={styles.summaryCard}>
            <Text style={styles.summaryLabel}>Remaining</Text>
            <Text style={[styles.summaryValue, { color: RED }]}>
              {money(totals.balance)}
            </Text>
          </View>
        </View>

        <View style={styles.searchBox}>
          <Feather name="search" size={17} color={MUTED} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search staff name or role"
            placeholderTextColor={MUTED}
            style={styles.searchInput}
          />
        </View>

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={PURPLE} />
            <Text style={styles.muted}>Loading salary records…</Text>
          </View>
        ) : filteredRows.length === 0 ? (
          <ScrollView
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  void load();
                }}
              />
            }
            contentContainerStyle={styles.empty}
          >
            <Feather name="users" size={35} color={MUTED} />
            <Text style={styles.emptyTitle}>No staff records found</Text>
            <Text style={styles.muted}>
              Add active staff members and record their attendance to calculate
              salary.
            </Text>
          </ScrollView>
        ) : (
          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 30 }}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  void load();
                }}
              />
            }
          >
            {filteredRows.map((row) => (
              <View key={row.staff.id} style={styles.staffCard}>
                <View style={styles.staffTop}>
                  <View style={styles.avatar}>
                    <Feather name="user" size={22} color={NAVY} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.staffName}>{row.staff.full_name}</Text>
                    <Text style={styles.staffMeta}>
                      {titleCase(row.staff.staff_type)} ·{" "}
                      {row.staff.salary_type} rate{" "}
                      {money(Number(row.staff.salary_amount))}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.statusBadge,
                      {
                        backgroundColor:
                          row.balance <= 0.009 ? "#E8F6EC" : "#FFF4DF",
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: row.balance <= 0.009 ? GREEN : AMBER,
                        fontSize: 10,
                        fontWeight: "800",
                      }}
                    >
                      {row.balance <= 0.009
                        ? "PAID"
                        : row.alreadyPaid > 0
                          ? "PART PAID"
                          : "PENDING"}
                    </Text>
                  </View>
                </View>

                <View style={styles.metrics}>
                  <View style={styles.metric}>
                    <Text style={styles.metricLabel}>Present</Text>
                    <Text style={[styles.metricValue, { color: GREEN }]}>
                      {row.paidDays}
                    </Text>
                  </View>
                  <View style={styles.metric}>
                    <Text style={styles.metricLabel}>Absent</Text>
                    <Text style={[styles.metricValue, { color: RED }]}>
                      {row.absentDays}
                    </Text>
                  </View>
                  <View style={styles.metric}>
                    <Text style={styles.metricLabel}>Holiday</Text>
                    <Text style={[styles.metricValue, { color: AMBER }]}>
                      {row.holidayDays}
                    </Text>
                  </View>
                  <View style={styles.metric}>
                    <Text style={styles.metricLabel}>Sessions</Text>
                    <Text style={styles.metricValue}>{row.sessions}</Text>
                  </View>
                </View>

                <View style={styles.salaryLine}>
                  <Text style={styles.lineLabel}>Base salary</Text>
                  <Text style={styles.lineValue}>
                    {money(row.baseCalculated)}
                  </Text>
                </View>

                {row.additions > 0 && (
                  <View style={styles.salaryLine}>
                    <Text style={[styles.lineLabel, { color: GREEN }]}>
                      Additions / Bonus
                    </Text>
                    <Text style={[styles.lineValue, { color: GREEN }]}>
                      +{money(row.additions)}
                    </Text>
                  </View>
                )}

                {row.deductions > 0 && (
                  <View style={styles.salaryLine}>
                    <Text style={[styles.lineLabel, { color: RED }]}>
                      Deductions / Penalty
                    </Text>
                    <Text style={[styles.lineValue, { color: RED }]}>
                      -{money(row.deductions)}
                    </Text>
                  </View>
                )}

                <View style={styles.salaryLine}>
                  <Text style={styles.lineLabel}>Net payable</Text>
                  <Text style={styles.lineValue}>{money(row.calculated)}</Text>
                </View>

                <View style={styles.salaryLine}>
                  <Text style={styles.lineLabel}>Already paid</Text>
                  <Text style={[styles.lineValue, { color: GREEN }]}>
                    {money(row.alreadyPaid)}
                  </Text>
                </View>

                <View style={[styles.salaryLine, styles.balanceLine]}>
                  <Text style={styles.balanceLabel}>Balance</Text>
                  <Text style={styles.balanceValue}>{money(row.balance)}</Text>
                </View>

                {row.payments.length > 0 ? (
                  <View style={styles.historyWrap}>
                    <Text style={styles.historyTitle}>
                      Payment history · {row.payments.length}
                    </Text>
                    {[...row.payments]
                      .sort(
                        (a, b) =>
                          b.paid_date.localeCompare(a.paid_date) ||
                          (b.created_at ?? "").localeCompare(
                            a.created_at ?? "",
                          ),
                      )
                      .map((payment) => (
                        <View key={payment.id} style={styles.historyItem}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.historyAmount}>
                              {money(Number(payment.amount))}
                            </Text>
                            <Text style={styles.historyMeta}>
                              {payment.paid_date} ·{" "}
                              {titleCase(
                                (payment.payment_method || "cash").replace(
                                  /_/g,
                                  " ",
                                ),
                              )}
                            </Text>
                            {payment.note ? (
                              <Text style={styles.historyNote}>
                                {payment.note}
                              </Text>
                            ) : null}
                          </View>

                          <View style={styles.historyActions}>
                            <Pressable
                              style={styles.receiptMiniBtn}
                              onPress={() =>
                                void openReceiptForExistingPayment(row, payment)
                              }
                            >
                              <Feather
                                name="file-text"
                                size={13}
                                color={PURPLE}
                              />
                              <Text style={styles.receiptMiniBtnText}>
                                Receipt
                              </Text>
                            </Pressable>

                            {payment.proof_image_url ? (
                              <Pressable
                                style={styles.proofButton}
                                onPress={() =>
                                  void Linking.openURL(payment.proof_image_url!)
                                }
                              >
                                <Feather name="image" size={13} color={NAVY} />
                                <Text style={styles.proofButtonText}>
                                  Proof
                                </Text>
                              </Pressable>
                            ) : null}
                          </View>
                        </View>
                      ))}
                  </View>
                ) : null}

                {canManage && row.balance > 0.009 && (
                  <Pressable
                    style={styles.payButton}
                    onPress={() => openPay(row)}
                  >
                    <Feather name="check-circle" size={17} color={WHITE} />
                    <Text style={styles.payButtonText}>
                      {row.alreadyPaid > 0
                        ? "Record Another Payment & Receipt"
                        : "Record Payout & Generate Receipt"}
                    </Text>
                  </Pressable>
                )}
              </View>
            ))}
          </ScrollView>
        )}
      </View>

      {/* Record Payout Modal Sheet */}
      <Modal
        visible={Boolean(showPaymentForm && selectedStaff)}
        transparent
        animationType="slide"
        onRequestClose={() => !saving && setShowPaymentForm(false)}
      >
        <KeyboardAvoidingView
          style={styles.formOverlay}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => !saving && setShowPaymentForm(false)}
          />
          {selectedStaff && selectedRow ? (
            <View style={styles.formCard}>
              <View style={styles.formHandle} />
              <View style={styles.formHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.formTitle}>Record Payout</Text>
                  <Text style={styles.formSubtitle}>
                    {selectedStaff.full_name} · {monthLabel(salaryMonth)}
                  </Text>
                </View>
                <Pressable
                  style={styles.modalCloseBtn}
                  onPress={() => !saving && setShowPaymentForm(false)}
                >
                  <Feather name="x" size={18} color={NAVY} />
                </Pressable>
              </View>

              <ScrollView
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                {/* Additions & Deductions Section */}
                <View style={styles.adjustSection}>
                  <Text style={styles.adjustSectionTitle}>
                    Additions & Deductions ({monthLabel(salaryMonth)})
                  </Text>

                  <View style={styles.adjustActionRow}>
                    <Pressable
                      style={styles.addAdjustBtn}
                      onPress={() =>
                        openAdjustmentSheet(selectedStaff, "addition")
                      }
                      disabled={saving}
                    >
                      <Feather name="plus-circle" size={15} color={GREEN} />
                      <Text style={styles.addAdjustBtnText}>Add Amount</Text>
                    </Pressable>

                    <Pressable
                      style={styles.deductAdjustBtn}
                      onPress={() =>
                        openAdjustmentSheet(selectedStaff, "deduction")
                      }
                      disabled={saving}
                    >
                      <Feather name="minus-circle" size={15} color={RED} />
                      <Text style={styles.deductAdjustBtnText}>
                        Deduct Amount
                      </Text>
                    </Pressable>
                  </View>

                  {selectedRow.adjustments.length > 0 ? (
                    <View style={styles.adjustList}>
                      {selectedRow.adjustments.map((item) => {
                        const isAdd = item.adjustment_type === "addition";
                        return (
                          <View
                            key={item.id}
                            style={[
                              styles.adjustItem,
                              {
                                backgroundColor: isAdd ? "#F2FBF6" : "#FFF5F5",
                                borderColor: isAdd ? "#BBF7D0" : "#FECACA",
                              },
                            ]}
                          >
                            <View style={{ flex: 1 }}>
                              <Text style={styles.adjustItemNote}>
                                {item.note ||
                                  (isAdd ? "Bonus / Addition" : "Deduction")}
                              </Text>
                            </View>
                            <Text
                              style={[
                                styles.adjustItemAmount,
                                { color: isAdd ? GREEN : RED },
                              ]}
                            >
                              {isAdd ? "+" : "-"}
                              {money(Number(item.amount))}
                            </Text>
                            <Pressable
                              onPress={() => deleteAdjustment(item)}
                              style={styles.adjustItemDelete}
                            >
                              <Feather name="trash-2" size={13} color={RED} />
                            </Pressable>
                          </View>
                        );
                      })}
                    </View>
                  ) : null}

                  <Text style={styles.adjustSummaryText}>
                    Base: {money(selectedRow.baseCalculated)}
                    {selectedRow.additions > 0
                      ? ` · +${money(selectedRow.additions)}`
                      : ""}
                    {selectedRow.deductions > 0
                      ? ` · -${money(selectedRow.deductions)}`
                      : ""}
                    {selectedRow.alreadyPaid > 0
                      ? ` · Paid: -${money(selectedRow.alreadyPaid)}`
                      : ""}
                  </Text>
                </View>

                <Text style={styles.inputLabel}>Payable Amount (₹)</Text>
                <View style={styles.amountBox}>
                  <Text style={styles.rupee}>₹</Text>
                  <TextInput
                    value={amountText}
                    onChangeText={setAmountText}
                    keyboardType="decimal-pad"
                    placeholder="0.00"
                    placeholderTextColor={MUTED}
                    style={styles.amountInput}
                    editable={!saving}
                  />
                </View>

                <Text style={styles.inputLabel}>Payment Date</Text>
                <Pressable
                  style={styles.dateButton}
                  onPress={() => setDatePickerOpen(true)}
                  disabled={saving}
                >
                  <Feather name="calendar" size={16} color={PURPLE} />
                  <Text style={styles.dateText}>
                    {paidDate.toLocaleDateString("en-IN", {
                      day: "2-digit",
                      month: "short",
                      year: "numeric",
                    })}
                  </Text>
                  <Feather name="chevron-down" size={18} color={MUTED} />
                </Pressable>

                {datePickerOpen && (
                  <DateTimePicker
                    value={paidDate}
                    mode="date"
                    maximumDate={new Date()}
                    display={Platform.OS === "ios" ? "spinner" : "default"}
                    onChange={(event, selectedDate) => {
                      if (Platform.OS !== "ios" || event.type === "dismissed") {
                        setDatePickerOpen(false);
                      }
                      if (selectedDate) setPaidDate(selectedDate);
                    }}
                  />
                )}

                <Text style={styles.inputLabel}>Payment Method</Text>
                <View style={styles.methodRow}>
                  {PAYMENT_METHODS.map((m) => {
                    const active = paymentMethod === m.key;
                    return (
                      <Pressable
                        key={m.key}
                        onPress={() => setPaymentMethod(m.key)}
                        style={[
                          styles.methodButton,
                          active && styles.methodActive,
                        ]}
                      >
                        <Feather
                          name={m.icon}
                          size={15}
                          color={active ? WHITE : PURPLE}
                        />
                        <Text
                          style={[
                            styles.methodText,
                            active && { color: WHITE },
                          ]}
                        >
                          {m.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                {paymentMethod !== "cash" ? (
                  <View style={styles.proofSection}>
                    <Text style={styles.inputLabel}>
                      Payment Screenshot / Bank Proof (optional)
                    </Text>
                    <Pressable
                      style={styles.uploadButton}
                      onPress={() => void chooseProofImage()}
                      disabled={saving}
                    >
                      <Feather name="upload-cloud" size={17} color={PURPLE} />
                      <Text style={styles.uploadButtonText}>
                        {proofImage
                          ? "Change selected image"
                          : "Upload screenshot or receipt"}
                      </Text>
                    </Pressable>
                    {proofImage ? (
                      <View style={styles.proofPreviewWrap}>
                        <Image
                          source={{ uri: proofImage.uri }}
                          style={styles.proofPreview}
                          resizeMode="cover"
                        />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.historyAmount} numberOfLines={2}>
                            {proofImage.fileName ||
                              "Payment proof image selected"}
                          </Text>
                          <Pressable
                            onPress={() => setProofImage(null)}
                            disabled={saving}
                          >
                            <Text style={styles.removeProofText}>
                              Remove image
                            </Text>
                          </Pressable>
                        </View>
                      </View>
                    ) : (
                      <Text style={styles.proofHint}>
                        Attach a UPI receipt, transaction screenshot, or bank
                        transfer slip.
                      </Text>
                    )}
                  </View>
                ) : null}

                <Text style={styles.inputLabel}>Note (optional)</Text>
                <TextInput
                  value={notes}
                  onChangeText={setNotes}
                  style={[
                    styles.input,
                    { minHeight: 68, textAlignVertical: "top" },
                  ]}
                  multiline
                  editable={!saving}
                  placeholder="Payment reference or remarks"
                  placeholderTextColor={MUTED}
                />

                <Pressable
                  style={[styles.payButton, saving && { opacity: 0.6 }]}
                  onPress={() => void savePayment()}
                  disabled={saving}
                >
                  {saving ? (
                    <ActivityIndicator color={WHITE} />
                  ) : (
                    <>
                      <Feather name="check-circle" size={18} color={LAVENDER} />
                      <Text style={styles.payButtonText}>
                        Save Payout & Generate Receipt
                      </Text>
                    </>
                  )}
                </Pressable>
              </ScrollView>
            </View>
          ) : null}
        </KeyboardAvoidingView>
      </Modal>

      {/* Add / Deduct Salary Adjustment Sheet */}
      <Modal
        visible={adjustmentSheet}
        transparent
        animationType="slide"
        onRequestClose={() => !savingAdjustment && setAdjustmentSheet(false)}
      >
        <KeyboardAvoidingView
          style={styles.formOverlay}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => !savingAdjustment && setAdjustmentSheet(false)}
          />
          <View style={styles.formCard}>
            <View style={styles.formHandle} />
            <View style={styles.formHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.formTitle}>
                  {adjustmentType === "addition"
                    ? "Add Salary Amount"
                    : "Deduct Salary Amount"}
                </Text>
                <Text style={styles.formSubtitle}>
                  {adjustmentStaff?.full_name ?? "Staff"} ·{" "}
                  {monthLabel(salaryMonth)}
                </Text>
              </View>
              <Pressable
                style={styles.modalCloseBtn}
                onPress={() => setAdjustmentSheet(false)}
                disabled={savingAdjustment}
              >
                <Feather name="x" size={18} color={NAVY} />
              </Pressable>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled">
              <View style={styles.adjustActionRow}>
                <Pressable
                  style={[
                    styles.typeOption,
                    adjustmentType === "addition" && styles.typeOptionAddActive,
                  ]}
                  onPress={() => setAdjustmentType("addition")}
                >
                  <Feather
                    name="plus-circle"
                    size={15}
                    color={adjustmentType === "addition" ? WHITE : GREEN}
                  />
                  <Text
                    style={[
                      styles.typeOptionText,
                      adjustmentType === "addition" && { color: WHITE },
                    ]}
                  >
                    Add (+ Bonus)
                  </Text>
                </Pressable>

                <Pressable
                  style={[
                    styles.typeOption,
                    adjustmentType === "deduction" &&
                      styles.typeOptionDeductActive,
                  ]}
                  onPress={() => setAdjustmentType("deduction")}
                >
                  <Feather
                    name="minus-circle"
                    size={15}
                    color={adjustmentType === "deduction" ? WHITE : RED}
                  />
                  <Text
                    style={[
                      styles.typeOptionText,
                      adjustmentType === "deduction" && { color: WHITE },
                    ]}
                  >
                    Deduct (- Penalty)
                  </Text>
                </Pressable>
              </View>

              <Text style={styles.inputLabel}>Amount (₹)</Text>
              <TextInput
                value={adjustmentAmount}
                onChangeText={setAdjustmentAmount}
                keyboardType="decimal-pad"
                placeholder="e.g. 500"
                placeholderTextColor={MUTED}
                style={styles.input}
                editable={!savingAdjustment}
                autoFocus
              />

              <Text style={styles.inputLabel}>Reason / Note</Text>
              <TextInput
                value={adjustmentNote}
                onChangeText={setAdjustmentNote}
                placeholder={
                  adjustmentType === "addition"
                    ? "e.g. Extra classes, exam duty bonus"
                    : "e.g. Late arrival deduction, advance recovery"
                }
                placeholderTextColor={MUTED}
                style={[styles.input, { minHeight: 72, textAlignVertical: "top" }]}
                multiline
                editable={!savingAdjustment}
              />

              <Pressable
                style={[styles.payButton, savingAdjustment && { opacity: 0.6 }]}
                onPress={() => void saveAdjustment()}
                disabled={savingAdjustment}
              >
                {savingAdjustment ? (
                  <ActivityIndicator color={WHITE} />
                ) : (
                  <>
                    <Feather name="check" size={17} color={WHITE} />
                    <Text style={styles.payButtonText}>
                      {adjustmentType === "addition"
                        ? "Confirm Addition"
                        : "Confirm Deduction"}
                    </Text>
                  </>
                )}
              </Pressable>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Official Paid Salary Receipt Image Modal with Institute Stamp */}
      <Modal
        visible={Boolean(receiptData)}
        transparent
        animationType="fade"
        onRequestClose={() => setReceiptData(null)}
      >
        <View style={styles.receiptOverlay}>
          <ScrollView
            contentContainerStyle={styles.receiptScrollContainer}
            showsVerticalScrollIndicator={false}
          >
            {receiptData ? (
              <View style={styles.receiptModalWrapper}>
                <View
                  ref={receiptViewRef}
                  collapsable={false}
                  style={styles.receiptCard}
                >
                  <LinearGradient
                    colors={HEADER_GRADIENT}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 1 }}
                    style={styles.receiptBanner}
                  >
                    <View style={styles.receiptBrandRow}>
                      <View style={styles.receiptLogoFrame}>
                        {receiptData.instituteLogoUrl && !logoLoadFailed ? (
                          <Image
                            source={{ uri: receiptData.instituteLogoUrl }}
                            style={styles.receiptLogoImage}
                            resizeMode="contain"
                            onError={() => setLogoLoadFailed(true)}
                          />
                        ) : (
                          <Text style={styles.receiptLogoInitial}>
                            {receiptData.instituteName
                              .trim()
                              .charAt(0)
                              .toUpperCase() || "G"}
                          </Text>
                        )}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text
                          style={styles.receiptInstituteName}
                          numberOfLines={1}
                        >
                          {receiptData.instituteName}
                        </Text>
                        <Text
                          style={styles.receiptInstituteSub}
                          numberOfLines={1}
                        >
                          {receiptData.instituteSubtitle}
                        </Text>
                        <View style={styles.receiptTitlePill}>
                          <Text style={styles.receiptDocTitle}>
                            OFFICIAL SALARY VOUCHER
                          </Text>
                        </View>
                      </View>
                    </View>

                    <View style={styles.receiptMetaStrip}>
                      <View style={styles.receiptMetaItem}>
                        <Text style={styles.receiptMetaLabel}>RECEIPT NO</Text>
                        <Text style={styles.receiptMetaValue}>
                          {receiptData.receiptNo}
                        </Text>
                      </View>
                      <View
                        style={[
                          styles.receiptMetaItem,
                          { alignItems: "flex-end" },
                        ]}
                      >
                        <Text style={styles.receiptMetaLabel}>DATE</Text>
                        <Text style={styles.receiptMetaValue}>
                          {receiptData.paidDateLabel}
                        </Text>
                      </View>
                    </View>
                  </LinearGradient>

                  <View style={styles.receiptBody}>
                    <View style={styles.paidStampRow}>
                      <View style={styles.paidStampBadge}>
                        <Feather
                          name="check-circle"
                          size={14}
                          color={GREEN}
                        />
                        <Text style={styles.paidStampText}>PAID</Text>
                      </View>
                      <View style={styles.receiptPeriodChip}>
                        <Feather name="calendar" size={12} color={PURPLE} />
                        <Text style={styles.receiptPeriodTag}>
                          {receiptData.monthTitle}
                        </Text>
                      </View>
                    </View>

                    <View style={styles.employeeInfoCard}>
                      <View style={styles.receiptDetailRow}>
                        <Text style={styles.receiptDetailLabel}>
                          Employee Name
                        </Text>
                        <Text style={styles.receiptDetailValue}>
                          {receiptData.staffName}
                        </Text>
                      </View>
                      <View style={styles.receiptDetailRow}>
                        <Text style={styles.receiptDetailLabel}>
                          Payment Mode
                        </Text>
                        <Text style={styles.receiptDetailValue}>
                          {receiptData.paymentMethod.toUpperCase()}
                        </Text>
                      </View>
                    </View>

                    <Text style={styles.receiptSectionHeading}>
                      ATTENDANCE SUMMARY ({receiptData.monthTitle.toUpperCase()})
                    </Text>
                    <View style={styles.attendanceGrid}>
                      <View
                        style={[
                          styles.attendanceBox,
                          {
                            backgroundColor: "#F0FDF4",
                            borderColor: "#BBF7D0",
                          },
                        ]}
                      >
                        <Text
                          style={[styles.attendanceCount, { color: GREEN }]}
                        >
                          {receiptData.attendance.present}
                        </Text>
                        <Text
                          style={[styles.attendanceLabel, { color: GREEN }]}
                        >
                          Present
                        </Text>
                      </View>

                      <View
                        style={[
                          styles.attendanceBox,
                          {
                            backgroundColor: "#FEF2F2",
                            borderColor: "#FECACA",
                          },
                        ]}
                      >
                        <Text style={[styles.attendanceCount, { color: RED }]}>
                          {receiptData.attendance.absent}
                        </Text>
                        <Text style={[styles.attendanceLabel, { color: RED }]}>
                          Absent
                        </Text>
                      </View>

                      <View
                        style={[
                          styles.attendanceBox,
                          {
                            backgroundColor: "#FFFBEB",
                            borderColor: "#FDE68A",
                          },
                        ]}
                      >
                        <Text
                          style={[styles.attendanceCount, { color: AMBER }]}
                        >
                          {receiptData.attendance.holiday}
                        </Text>
                        <Text
                          style={[styles.attendanceLabel, { color: AMBER }]}
                        >
                          Holiday
                        </Text>
                      </View>
                    </View>

                    <Text style={styles.receiptSectionHeading}>
                      EARNINGS & PAYOUT BREAKDOWN
                    </Text>
                    <View style={styles.breakdownCard}>
                      <View style={styles.receiptDetailRow}>
                        <Text style={styles.receiptDetailLabel}>
                          Base Salary
                        </Text>
                        <Text style={styles.receiptDetailValue}>
                          {money(receiptData.baseAmount)}
                        </Text>
                      </View>

                      {receiptData.additions > 0 && (
                        <View style={styles.receiptDetailRow}>
                          <Text
                            style={[
                              styles.receiptDetailLabel,
                              { color: GREEN },
                            ]}
                          >
                            Additions / Bonus
                          </Text>
                          <Text
                            style={[
                              styles.receiptDetailValue,
                              { color: GREEN },
                            ]}
                          >
                            +{money(receiptData.additions)}
                          </Text>
                        </View>
                      )}

                      {receiptData.deductions > 0 && (
                        <View style={styles.receiptDetailRow}>
                          <Text
                            style={[styles.receiptDetailLabel, { color: RED }]}
                          >
                            Deductions / Penalty
                          </Text>
                          <Text
                            style={[styles.receiptDetailValue, { color: RED }]}
                          >
                            -{money(receiptData.deductions)}
                          </Text>
                        </View>
                      )}

                      <View style={styles.netPaidRow}>
                        <Text style={styles.netPaidLabel}>NET SALARY PAID</Text>
                        <Text style={styles.netPaidValue}>
                          {money(receiptData.amount)}
                        </Text>
                      </View>
                    </View>

                    {!!receiptData.note && (
                      <View style={styles.receiptNoteBox}>
                        <Text style={styles.receiptNoteLabel}>Remarks:</Text>
                        <Text style={styles.receiptNoteText}>
                          {receiptData.note}
                        </Text>
                      </View>
                    )}

                    {/* Bottom Footer: Verification Badge & Square Institute Stamp */}
                    <View style={styles.receiptSignRow}>
                      <View style={styles.verifiedBadge}>
                        <Feather name="shield" size={13} color={PURPLE} />
                        <Text style={styles.verifiedText}>
                          Digitally Verified
                        </Text>
                      </View>

                      <View style={styles.stampBlock}>
                        <View style={styles.stampBox}>
                          {receiptData.instituteStampUrl && !stampLoadFailed ? (
                            <Image
                              source={{
                                uri: receiptData.instituteStampUrl,
                              }}
                              style={styles.stampImage}
                              resizeMode="contain"
                              onError={() => setStampLoadFailed(true)}
                            />
                          ) : null}
                        </View>
                        <View style={styles.stampLine} />
                        <Text style={styles.stampLabel}>Institute Stamp</Text>
                      </View>
                    </View>
                  </View>
                </View>

                <View style={styles.receiptActionsRow}>
                  <Pressable
                    style={styles.receiptShareBtn}
                    onPress={() => void shareReceiptImage()}
                    disabled={sharingReceipt}
                  >
                    {sharingReceipt ? (
                      <ActivityIndicator color={WHITE} size="small" />
                    ) : (
                      <>
                        <Feather name="share-2" size={17} color={WHITE} />
                        <Text style={styles.receiptShareText}>
                          Share / Save Receipt Image
                        </Text>
                      </>
                    )}
                  </Pressable>

                  <Pressable
                    style={styles.receiptDoneBtn}
                    onPress={() => setReceiptData(null)}
                  >
                    <Feather name="check" size={17} color={PURPLE} />
                    <Text style={styles.receiptDoneText}>Done</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </ScrollView>
        </View>
      </Modal>

      <AppAlert {...appAlert} onCancel={closeAlert} />
    </View>
  );
}

export default StaffSalaryScreen;

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },
  top: {
    paddingTop: 18,
    paddingHorizontal: 18,
    paddingBottom: 17,
    borderBottomLeftRadius: 25,
    borderBottomRightRadius: 25,
    overflow: "hidden",
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingTop: 7,
    paddingBottom: 16,
  },
  title: { color: WHITE, fontSize: 27, fontWeight: "900", letterSpacing: -0.6 },
  subtitle: { color: "#E8DDFF", fontSize: 12, marginTop: 5, lineHeight: 18 },
  headerIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  monthSelector: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(35,10,91,0.28)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.14)",
    borderRadius: 17,
    padding: 6,
    marginTop: 2,
  },
  monthArrow: {
    width: 42,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
  },
  monthLabel: { color: WHITE, fontSize: 16, fontWeight: "800" },
  monthHint: { color: "#A7BAC7", fontSize: 10, marginTop: 3 },
  body: { flex: 1, paddingHorizontal: 15, paddingTop: 14 },
  summaryGrid: { flexDirection: "row", gap: 8, marginBottom: 12 },
  summaryCard: {
    flex: 1,
    minWidth: 0,
    backgroundColor: WHITE,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: BORDER,
    shadowColor: "#351078",
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  summaryLabel: { color: MUTED, fontSize: 10, fontWeight: "700" },
  summaryValue: { color: NAVY, fontSize: 15, fontWeight: "900", marginTop: 6 },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: BORDER,
    backgroundColor: WHITE,
    paddingHorizontal: 13,
    marginBottom: 14,
    shadowColor: "#351078",
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  searchInput: { flex: 1, height: 44, color: NAVY, fontSize: 13 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10 },
  muted: {
    color: MUTED,
    fontSize: 12,
    textAlign: "center",
    lineHeight: 19,
    marginTop: 7,
  },
  empty: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  emptyTitle: { color: NAVY, fontSize: 17, fontWeight: "800", marginTop: 14 },
  staffCard: {
    backgroundColor: WHITE,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 15,
    marginBottom: 14,
    shadowColor: "#351078",
    shadowOpacity: 0.055,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 2,
  },
  staffTop: { flexDirection: "row", alignItems: "center", gap: 10 },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: "#F0E8FF",
    alignItems: "center",
    justifyContent: "center",
  },
  staffName: { color: NAVY, fontSize: 15, fontWeight: "800" },
  staffMeta: {
    color: MUTED,
    fontSize: 10,
    marginTop: 4,
    textTransform: "capitalize",
  },
  statusBadge: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 6 },
  metrics: { flexDirection: "row", gap: 6, marginTop: 14, marginBottom: 12 },
  metric: {
    flex: 1,
    backgroundColor: "#F8F5FF",
    borderRadius: 12,
    padding: 9,
    borderWidth: 1,
    borderColor: "#F0E9FC",
  },
  metricLabel: { color: MUTED, fontSize: 10 },
  metricValue: { color: NAVY, fontSize: 14, fontWeight: "800", marginTop: 4 },
  salaryLine: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 6,
  },
  lineLabel: { color: MUTED, fontSize: 12 },
  lineValue: { color: NAVY, fontSize: 13, fontWeight: "800" },
  balanceLine: {
    borderTopWidth: 1,
    borderTopColor: BORDER,
    marginTop: 3,
    paddingTop: 10,
  },
  balanceLabel: { color: NAVY, fontSize: 13, fontWeight: "800" },
  balanceValue: { color: RED, fontSize: 15, fontWeight: "900" },
  historyWrap: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: BORDER,
  },
  historyTitle: {
    color: NAVY,
    fontSize: 12,
    fontWeight: "900",
    marginBottom: 5,
  },
  historyItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: "#EDF1F4",
  },
  historyAmount: { color: NAVY, fontSize: 12, fontWeight: "800" },
  historyMeta: {
    color: MUTED,
    fontSize: 10,
    marginTop: 3,
    textTransform: "capitalize",
  },
  historyNote: { color: MUTED, fontSize: 10, marginTop: 3 },
  historyActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  receiptMiniBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: LAVENDER_SOFT,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  receiptMiniBtnText: { color: PURPLE, fontSize: 10, fontWeight: "800" },
  proofButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  proofButtonText: { color: NAVY, fontSize: 10, fontWeight: "800" },
  proofSection: {
    backgroundColor: "#F8F5FF",
    borderRadius: 13,
    borderWidth: 1,
    borderColor: "#F0E9FC",
    padding: 11,
    marginBottom: 10,
  },
  uploadButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: WHITE,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: LAVENDER,
    borderRadius: 11,
    paddingVertical: 12,
    paddingHorizontal: 10,
  },
  uploadButtonText: { color: PURPLE, fontSize: 12, fontWeight: "800" },
  proofHint: { color: MUTED, fontSize: 10, lineHeight: 15, marginTop: 8 },
  proofPreviewWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 10,
  },
  proofPreview: {
    width: 64,
    height: 64,
    borderRadius: 9,
    backgroundColor: WHITE,
  },
  removeProofText: {
    color: RED,
    fontSize: 11,
    fontWeight: "800",
    marginTop: 7,
  },
  payButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: PURPLE,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 12,
    marginTop: 10,
  },
  payButtonText: { color: WHITE, fontSize: 13, fontWeight: "800" },

  /* Bottom Sheet Form */
  formOverlay: {
    flex: 1,
    backgroundColor: "rgba(25,10,55,0.56)",
    justifyContent: "flex-end",
  },
  formCard: {
    backgroundColor: BG,
    borderTopLeftRadius: 27,
    borderTopRightRadius: 27,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: Platform.OS === "ios" ? 28 : 20,
    maxHeight: "90%",
  },
  formHandle: {
    alignSelf: "center",
    width: 42,
    height: 5,
    borderRadius: 5,
    backgroundColor: "#D8CBEF",
    marginBottom: 14,
  },
  formHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginBottom: 14,
  },
  formTitle: { color: NAVY, fontSize: 19, fontWeight: "900" },
  formSubtitle: { color: MUTED, fontSize: 12, marginTop: 2 },
  modalCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: BORDER,
    alignItems: "center",
    justifyContent: "center",
  },

  /* Adjustments UI */
  adjustSection: {
    backgroundColor: WHITE,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 12,
    marginBottom: 12,
  },
  adjustSectionTitle: {
    fontSize: 12,
    fontWeight: "800",
    color: NAVY,
    marginBottom: 9,
  },
  adjustActionRow: {
    flexDirection: "row",
    gap: 9,
    marginBottom: 8,
  },
  addAdjustBtn: {
    flex: 1,
    height: 40,
    borderRadius: 11,
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  addAdjustBtnText: { color: GREEN, fontSize: 12, fontWeight: "800" },
  deductAdjustBtn: {
    flex: 1,
    height: 40,
    borderRadius: 11,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  deductAdjustBtnText: { color: RED, fontSize: 12, fontWeight: "800" },
  adjustList: { gap: 6, marginBottom: 8 },
  adjustItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
  },
  adjustItemNote: { fontSize: 12, fontWeight: "700", color: TEXT_DARK },
  adjustItemAmount: { fontSize: 12, fontWeight: "800" },
  adjustItemDelete: { padding: 4 },
  adjustSummaryText: { fontSize: 11, fontWeight: "700", color: MUTED },
  typeOption: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: BORDER,
    backgroundColor: WHITE,
  },
  typeOptionAddActive: { backgroundColor: GREEN, borderColor: GREEN },
  typeOptionDeductActive: { backgroundColor: RED, borderColor: RED },
  typeOptionText: { fontSize: 12, fontWeight: "800", color: NAVY },

  inputLabel: {
    color: NAVY,
    fontSize: 12,
    fontWeight: "800",
    marginBottom: 6,
    marginTop: 6,
  },
  amountBox: {
    height: 52,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: LAVENDER,
    backgroundColor: WHITE,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  rupee: { fontSize: 18, fontWeight: "900", color: PURPLE, marginRight: 8 },
  amountInput: { flex: 1, fontSize: 19, fontWeight: "800", color: NAVY },
  dateButton: {
    height: 48,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: BORDER,
    backgroundColor: WHITE,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 13,
    gap: 10,
    marginBottom: 10,
  },
  dateText: { flex: 1, fontSize: 14, fontWeight: "700", color: NAVY },
  input: {
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 13,
    minHeight: 45,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: NAVY,
    fontSize: 13,
    marginBottom: 10,
  },
  methodRow: { flexDirection: "row", gap: 8, marginBottom: 10 },
  methodButton: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 12,
    paddingVertical: 12,
    backgroundColor: WHITE,
  },
  methodActive: { backgroundColor: PURPLE, borderColor: PURPLE },
  methodText: { color: NAVY, fontSize: 12, fontWeight: "800" },

  /* Official Paid Receipt Image Card */
  receiptOverlay: {
    flex: 1,
    backgroundColor: "rgba(31, 41, 55, 0.76)",
    justifyContent: "center",
  },
  receiptScrollContainer: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 18,
    paddingVertical: 24,
  },
  receiptModalWrapper: { gap: 14 },
  receiptCard: {
    backgroundColor: WHITE,
    borderRadius: 22,
    overflow: "hidden",
    borderWidth: 1.5,
    borderColor: LAVENDER,
  },
  receiptBanner: {
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 15,
  },
  receiptBrandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  receiptLogoFrame: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: WHITE,
    padding: 4,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: LAVENDER,
  },
  receiptLogoImage: { width: 42, height: 42, borderRadius: 10 },
  receiptLogoInitial: { fontSize: 22, fontWeight: "900", color: PURPLE },
  receiptInstituteName: {
    color: WHITE,
    fontSize: 18,
    fontWeight: "900",
    letterSpacing: 0.2,
  },
  receiptInstituteSub: {
    color: LAVENDER,
    fontSize: 11,
    fontWeight: "600",
    marginTop: 1,
  },
  receiptTitlePill: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(255,255,255,0.16)",
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginTop: 6,
  },
  receiptDocTitle: {
    color: WHITE,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1,
  },
  receiptMetaStrip: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.22)",
  },
  receiptMetaItem: { gap: 2 },
  receiptMetaLabel: {
    color: LAVENDER,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  receiptMetaValue: { color: WHITE, fontSize: 13, fontWeight: "900" },
  receiptBody: { padding: 16 },
  paidStampRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  paidStampBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: GREEN_BG,
    borderWidth: 1.5,
    borderColor: GREEN,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 8,
  },
  paidStampText: {
    color: GREEN,
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 1.1,
  },
  receiptPeriodChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: LAVENDER_SOFT,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  receiptPeriodTag: { fontSize: 12, fontWeight: "800", color: PURPLE },
  employeeInfoCard: {
    backgroundColor: "#FAF8FF",
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 13,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 14,
  },
  receiptSectionHeading: {
    fontSize: 10,
    fontWeight: "800",
    color: MUTED,
    letterSpacing: 0.7,
    marginBottom: 7,
  },
  attendanceGrid: { flexDirection: "row", gap: 8, marginBottom: 14 },
  attendanceBox: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 9,
    paddingHorizontal: 6,
    alignItems: "center",
  },
  attendanceCount: { fontSize: 18, fontWeight: "900" },
  attendanceLabel: { fontSize: 11, fontWeight: "800", marginTop: 2 },
  breakdownCard: {
    backgroundColor: "#FAF8FF",
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 13,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  receiptDetailRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 5,
    gap: 12,
  },
  receiptDetailLabel: { fontSize: 12, color: MUTED, fontWeight: "600" },
  receiptDetailValue: {
    fontSize: 13,
    color: TEXT_DARK,
    fontWeight: "800",
    textAlign: "right",
    flexShrink: 1,
  },
  netPaidRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 6,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: LAVENDER,
  },
  netPaidLabel: {
    fontSize: 12,
    fontWeight: "900",
    color: TEXT_DARK,
    letterSpacing: 0.4,
  },
  netPaidValue: { fontSize: 20, fontWeight: "900", color: PURPLE },
  receiptNoteBox: {
    marginTop: 10,
    backgroundColor: "#F8F7FF",
    borderRadius: 10,
    padding: 9,
    borderWidth: 1,
    borderColor: BORDER,
  },
  receiptNoteLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: MUTED,
    marginBottom: 2,
  },
  receiptNoteText: { fontSize: 11, color: TEXT_DARK, lineHeight: 16 },
  receiptSignRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: 12,
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: BORDER,
  },
  verifiedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: LAVENDER_SOFT,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  verifiedText: { fontSize: 10, fontWeight: "800", color: PURPLE },
  stampBlock: { alignItems: "center", minWidth: 104 },
  stampBox: {
    width: 84,
    height: 84,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 5,
  },
  stampImage: { width: "100%", height: "100%" },
  stampLine: {
    width: 104,
    height: 1,
    backgroundColor: MUTED,
    marginBottom: 4,
  },
  stampLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: TEXT_DARK,
    letterSpacing: 0.3,
  },
  receiptActionsRow: { gap: 10 },
  receiptShareBtn: {
    height: 52,
    borderRadius: 15,
    backgroundColor: PURPLE,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
  },
  receiptShareText: { color: WHITE, fontSize: 15, fontWeight: "800" },
  receiptDoneBtn: {
    height: 48,
    borderRadius: 14,
    backgroundColor: WHITE,
    borderWidth: 1.5,
    borderColor: LAVENDER,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  receiptDoneText: { color: PURPLE, fontSize: 15, fontWeight: "800" },
});