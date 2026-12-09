import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { Feather, Ionicons } from "@expo/vector-icons";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import * as Sharing from "expo-sharing";
import { captureRef } from "react-native-view-shot";
import { supabase } from "../../lib/supabase";
import AppAlert, { AppAlertType } from "../../components/AppAlert";

// GyanDeep Academy Design Tokens
const HEADER_GRADIENT = ["#611CD0", "#44109D", "#4C02F7"] as const;
const INACTIVE_GRADIENT = ["#3F3A52", "#2D283E", "#4A4166"] as const;
const NAVY = "#351078";
const GOLD = "#E9D8FF";
const PURPLE = "#611CD0";
const PURPLE_DARK = "#44109D";
const PURPLE_BRIGHT = "#4C02F7";
const LAVENDER = "#C4B5FD";
const LAVENDER_SOFT = "#EDE9FE";
const BG = "#F5F2FF";
const RECEIPT_BG = "#F3F3FF";
const WHITE = "#FFFFFF";
const TEXT_DARK = "#1F2937";
const TEXT_MUTED = "#718096";
const MUTED = "#7C899D";
const BORDER = "#E8E3F5";
const CARD_BORDER = "#E9E2F7";
const GREEN = "#16A34A";
const GREEN_UI = "#188653";
const GREEN_BG = "#DCFCE7";
const RED = "#DC2626";
const RED_UI = "#D54848";
const RED_BG = "#FEE2E2";
const AMBER = "#D97706";
const AMBER_UI = "#B7791F";
const AMBER_BG = "#FEF3C7";

type SalaryType = "monthly" | "daily" | "batch";
type StaffStatus = "active" | "inactive";
type AttendanceStatus = "absent" | "holiday" | "present";
type Session = "morning" | "evening" | "batch";
type AdjustmentType = "addition" | "deduction";

type AssignedClass = { id: string; name: string };
type AssignedSubject = { id: string; name: string; class_id: string };
type SubjectAssignment = {
  id: string;
  class_id: string;
  subject_id: string;
  teacher_id: string;
};

type Staff = {
  id: string;
  institute_id: string;
  full_name: string;
  phone: string | null;
  photo_path: string | null;
  staff_type: string;
  salary_type: SalaryType;
  salary_amount: number;
  date_of_birth: string | null;
  weekly_holidays: string[] | null;
  status: string;
};

type AttendanceRow = {
  id?: string;
  staff_id: string;
  institute_id: string;
  attendance_date: string;
  status: AttendanceStatus;
  sessions: Session[] | null;
  wage_amount: number;
  note?: string | null;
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

type Payout = {
  id: string;
  amount: number;
  paid_date: string;
  period_start: string;
  period_end: string;
  note: string | null;
  payment_method?: "cash" | "upi" | "bank" | null;
  proof_image_path?: string | null;
  created_at?: string;
};

type AttendanceCounts = {
  present: number;
  absent: number;
  holiday: number;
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
  baseAmount?: number;
  additions: number;
  deductions: number;
  attendance: AttendanceCounts;
  note: string | null;
};

const money = (amount: number) =>
  `₹${Number(amount || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  })}`;

const iso = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;

const monthLabel = (date: Date) =>
  date.toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });

const prettyDate = (value: string) =>
  new Date(`${value}T12:00:00`).toLocaleDateString("en-IN", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

const titleCase = (value: string) =>
  value ? value.charAt(0).toUpperCase() + value.slice(1) : "";

const formatReceiptNumber = (seq: number) =>
  `GDA-${String(Math.max(1, seq)).padStart(4, "0")}`;

const STATUS: Record<
  "absent" | "holiday",
  { label: string; color: string; bg: string; border: string }
> = {
  absent: {
    label: "Absent",
    color: RED_UI,
    bg: "#FDE9E9",
    border: "#D92D2D",
  },
  holiday: {
    label: "Holiday",
    color: AMBER_UI,
    bg: "#FFF3D9",
    border: "#D6A62C",
  },
};

const SESSION_THEME: Record<
  Session,
  { label: string; color: string; bg: string; border: string }
> = {
  morning: {
    label: "Morning",
    color: GREEN_UI,
    bg: "#E5F6E9",
    border: "#43A35B",
  },
  evening: {
    label: "Evening",
    color: "#2456A6",
    bg: "#E6EEFF",
    border: "#4778D0",
  },
  batch: {
    label: "Batch",
    color: PURPLE,
    bg: "#F0E8FF",
    border: "#8B65C7",
  },
};

export default function TeacherDetailsScreen() {
  const params = useLocalSearchParams<{ id: string | string[] }>();
  const staffId = Array.isArray(params.id) ? params.id[0] : params.id;

  const [staff, setStaff] = useState<Staff | null>(null);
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

  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [deletingTeacher, setDeletingTeacher] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [statusSheet, setStatusSheet] = useState(false);

  const [attendance, setAttendance] = useState<Record<string, AttendanceRow>>(
    {},
  );
  const [payouts, setPayouts] = useState<Payout[]>([]);
  const [adjustments, setAdjustments] = useState<SalaryAdjustment[]>([]);
  const [adjustmentsTableSupported, setAdjustmentsTableSupported] =
    useState(true);
  const [proofUrls, setProofUrls] = useState<Record<string, string>>({});
  const [proofPreviewUrl, setProofPreviewUrl] = useState<string | null>(null);
  const [assignedClasses, setAssignedClasses] = useState<AssignedClass[]>([]);
  const [assignedSubjects, setAssignedSubjects] = useState<AssignedSubject[]>(
    [],
  );
  const [subjectAssignments, setSubjectAssignments] = useState<
    SubjectAssignment[]
  >([]);
  const [month, setMonth] = useState(
    () => new Date(new Date().getFullYear(), new Date().getMonth(), 1),
  );
  const [yearPicker, setYearPicker] = useState(false);
  const [loading, setLoading] = useState(true);
  const [autoCalculate, setAutoCalculate] = useState(true);
  const [manualAmount, setManualAmount] = useState("");
  const [selectedDate, setSelectedDate] = useState("");
  const [statusChoice, setStatusChoice] = useState<"absent" | "holiday" | null>(
    null,
  );
  const [sessionChoices, setSessionChoices] = useState<Session[]>([]);
  const [attendanceSheet, setAttendanceSheet] = useState(false);
  const [deleteSheet, setDeleteSheet] = useState(false);
  const [savingAttendance, setSavingAttendance] = useState(false);

  // Receipt modal state
  const receiptViewRef = useRef<View>(null);
  const [receiptData, setReceiptData] = useState<GeneratedReceipt | null>(null);
  const [loadingReceiptId, setLoadingReceiptId] = useState<string | null>(null);
  const [sharingReceipt, setSharingReceipt] = useState(false);

  const [alert, setAlert] = useState<{
    visible: boolean;
    title: string;
    message: string;
    type: AppAlertType;
    confirmLabel?: string;
    cancelLabel?: string;
    onConfirm?: () => void;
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
    onConfirm?: () => void,
  ) => {
    setAlert({
      visible: true,
      title,
      message,
      type,
      onConfirm,
    });
  };

  const closeAlert = () => {
    setAlert((current) => ({
      ...current,
      visible: false,
      onConfirm: undefined,
    }));
  };

  const isActive = (staff?.status ?? "active").toLowerCase() === "active";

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

      if (signed?.signedUrl) {
        return signed.signedUrl;
      }

      const { data: pub } = supabase.storage
        .from(bucket)
        .getPublicUrl(cleanPath);

      if (pub?.publicUrl) {
        return pub.publicUrl;
      }
    }

    return null;
  };

  const resolveInstituteLogo = async (inst: Record<string, any>) => {
    const rawLogo =
      inst.logo_path || inst.logo_url || inst.logo || inst.avatar_url;
    const candidateBuckets = [
      inst.logo_bucket,
      "institute-assets",
      "institute-logos",
      "logos",
      "staff-photos",
    ].filter(Boolean) as string[];

    return resolveStorageAssetUrl(rawLogo, candidateBuckets);
  };

  const resolveInstituteStamp = async (inst: Record<string, any>) => {
    const rawStamp =
      inst.stamp_url ||
      inst.stamp_path ||
      inst.institute_stamp_url ||
      inst.signature_url ||
      inst.signature_path ||
      inst.signature;

    const candidateBuckets = [
      inst.stamp_bucket,
      inst.signature_bucket,
      "institute-assets",
      "institute-stamps",
      "institute-signatures",
      "signatures",
      "institute-logos",
    ].filter(Boolean) as string[];

    return resolveStorageAssetUrl(rawStamp, candidateBuckets);
  };

  const loadInstituteBranding = useCallback(
    async (instId: string) => {
      const { data: instData } = await supabase
        .from("institutes")
        .select("*")
        .eq("id", instId)
        .maybeSingle();

      const inst = instData as Record<string, any> | null;
      if (!inst) {
        return {
          name: instituteName,
          subtitle: instituteSubtitle,
          logoUrl: instituteLogoUrl,
          stampUrl: instituteStampUrl,
        };
      }

      const name = inst.name ? String(inst.name) : "GyanDeep Academy";
      const sub = inst.address || inst.city || inst.tagline;
      const subtitle = sub ? String(sub) : "Excellence in Education";

      const [resolvedLogo, resolvedStamp] = await Promise.all([
        resolveInstituteLogo(inst),
        resolveInstituteStamp(inst),
      ]);

      setInstituteName(name);
      setInstituteSubtitle(subtitle);

      if (resolvedLogo) {
        setLogoLoadFailed(false);
        setInstituteLogoUrl(resolvedLogo);
      }

      if (resolvedStamp) {
        setStampLoadFailed(false);
        setInstituteStampUrl(resolvedStamp);
      }

      return {
        name,
        subtitle,
        logoUrl: resolvedLogo ?? instituteLogoUrl,
        stampUrl: resolvedStamp ?? instituteStampUrl,
      };
    },
    [instituteLogoUrl, instituteName, instituteStampUrl, instituteSubtitle],
  );

  const load = useCallback(async () => {
    if (!staffId) {
      setLoading(false);
      return;
    }

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) throw authError;
      if (!user) throw new Error("Please sign in again.");

      const { data: memberships, error: membershipError } = await supabase
        .from("institute_members")
        .select("institute_id,role")
        .eq("user_id", user.id);

      if (membershipError) throw membershipError;
      if (!memberships?.length) {
        throw new Error("Your account is not linked to an institute.");
      }

      const membership = memberships[0];

      const [, staffResult] = await Promise.all([
        loadInstituteBranding(membership.institute_id),
        supabase
          .from("institute_staff")
          .select(
            "id,institute_id,full_name,phone,photo_path,staff_type,salary_type,salary_amount,date_of_birth,weekly_holidays,status",
          )
          .eq("id", staffId)
          .eq("institute_id", membership.institute_id)
          .single(),
      ]);

      if (staffResult.error) throw staffResult.error;
      const person = staffResult.data;
      setStaff(person as Staff);

      const [classesResult, subjectsResult, assignmentsResult] =
        await Promise.all([
          supabase
            .from("institute_classes")
            .select("id,name")
            .eq("institute_id", membership.institute_id)
            .order("name"),
          supabase
            .from("institute_subjects")
            .select("id,name,class_id")
            .eq("institute_id", membership.institute_id)
            .order("name"),
          supabase
            .from("institute_subject_teachers")
            .select("id,class_id,subject_id,teacher_id")
            .eq("institute_id", membership.institute_id)
            .eq("teacher_id", staffId),
        ]);

      if (classesResult.error) throw classesResult.error;
      if (subjectsResult.error) throw subjectsResult.error;
      if (assignmentsResult.error) throw assignmentsResult.error;

      setAssignedClasses((classesResult.data ?? []) as AssignedClass[]);
      setAssignedSubjects((subjectsResult.data ?? []) as AssignedSubject[]);
      setSubjectAssignments(
        (assignmentsResult.data ?? []) as SubjectAssignment[],
      );

      setPhotoFailed(false);
      if (person.photo_path) {
        const storedPhoto = String(person.photo_path).trim();
        if (/^https?:\/\//i.test(storedPhoto)) {
          setPhotoUrl(storedPhoto);
        } else {
          const objectPath = storedPhoto
            .replace(/^staff-photos\//, "")
            .replace(/^\/+/, "");
          const { data: signed, error: photoError } = await supabase.storage
            .from("staff-photos")
            .createSignedUrl(objectPath, 3600);
          if (photoError) {
            setPhotoUrl(null);
          } else {
            setPhotoUrl(signed?.signedUrl ?? null);
          }
        }
      } else {
        setPhotoUrl(null);
      }

      const start = iso(new Date(month.getFullYear(), month.getMonth(), 1));
      const end = iso(new Date(month.getFullYear(), month.getMonth() + 1, 0));

      const { data: attendanceRows, error: attendanceError } = await supabase
        .from("staff_attendance")
        .select(
          "id,staff_id,institute_id,attendance_date,status,sessions,wage_amount,note",
        )
        .eq("staff_id", staffId)
        .eq("institute_id", membership.institute_id)
        .gte("attendance_date", start)
        .lte("attendance_date", end);

      if (attendanceError) throw attendanceError;

      const mapped: Record<string, AttendanceRow> = {};

      (attendanceRows ?? []).forEach((row: AttendanceRow) => {
        mapped[row.attendance_date] = {
          ...row,
          sessions: row.sessions ?? [],
        };
      });

      setAttendance(mapped);

      const { data: adjustmentRows, error: adjustmentError } = await supabase
        .from("staff_salary_adjustments")
        .select(
          "id,institute_id,staff_id,period_start,period_end,adjustment_type,amount,note,created_at",
        )
        .eq("staff_id", staffId)
        .eq("institute_id", membership.institute_id)
        .eq("period_start", start)
        .order("created_at", { ascending: true });

      if (adjustmentError) {
        setAdjustmentsTableSupported(false);
        setAdjustments([]);
      } else {
        setAdjustmentsTableSupported(true);
        setAdjustments((adjustmentRows ?? []) as SalaryAdjustment[]);
      }

      const { data: payoutRows, error: payoutError } = await supabase
        .from("staff_payouts")
        .select(
          "id,amount,paid_date,period_start,period_end,note,payment_method,proof_image_path,created_at",
        )
        .eq("staff_id", staffId)
        .eq("institute_id", membership.institute_id)
        .order("paid_date", { ascending: false })
        .limit(20);

      if (payoutError) throw payoutError;

      const loadedPayouts = (payoutRows ?? []) as Payout[];
      setPayouts(loadedPayouts);

      const proofEntries = await Promise.all(
        loadedPayouts
          .filter((payout) => payout.proof_image_path)
          .map(async (payout) => {
            const { data: signed, error: signedError } = await supabase.storage
              .from("staff-salary-proofs")
              .createSignedUrl(payout.proof_image_path!, 3600);

            if (signedError) {
              return [payout.id, ""] as const;
            }

            return [payout.id, signed?.signedUrl ?? ""] as const;
          }),
      );

      setProofUrls(
        Object.fromEntries(proofEntries.filter((entry) => Boolean(entry[1]))),
      );
    } catch (error: any) {
      showAlert(
        "Unable to load teacher",
        error?.message ?? "Please try again.",
        "error",
      );
    } finally {
      setLoading(false);
    }
  }, [staffId, month, loadInstituteBranding]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // Update teacher active/inactive status in Supabase
  const updateTeacherStatus = async (nextStatus: StaffStatus) => {
    if (!staff || updatingStatus) return;
    setUpdatingStatus(true);

    try {
      const { data, error } = await supabase
        .from("institute_staff")
        .update({ status: nextStatus })
        .eq("id", staff.id)
        .eq("institute_id", staff.institute_id)
        .select("id,status")
        .single();

      if (error) throw error;

      setStaff((current) =>
        current ? { ...current, status: data?.status ?? nextStatus } : current,
      );
      setStatusSheet(false);

      showAlert(
        nextStatus === "active" ? "Teacher Activated" : "Teacher Deactivated",
        nextStatus === "active"
          ? `${staff.full_name} is now active and visible in daily attendance and active faculty lists.`
          : `${staff.full_name} has been marked inactive. Historical records and payouts remain preserved.`,
        "success",
      );
    } catch (error: any) {
      setStatusSheet(false);
      showAlert(
        "Could not update status",
        error?.message ?? "Please check your permissions and try again.",
        "error",
      );
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleStatusSwitchPress = (value: boolean) => {
    const targetStatus: StaffStatus = value ? "active" : "inactive";
    if (targetStatus === "inactive") {
      setStatusSheet(true);
    } else {
      void updateTeacherStatus("active");
    }
  };

  const daysInMonth = new Date(
    month.getFullYear(),
    month.getMonth() + 1,
    0,
  ).getDate();

  const offset =
    (new Date(month.getFullYear(), month.getMonth(), 1).getDay() + 6) % 7;

  const dates = useMemo(
    () =>
      Array.from({ length: offset + daysInMonth }, (_, index) =>
        index < offset ? null : index - offset + 1,
      ),
    [offset, daysInMonth],
  );

  const isWeeklyHoliday = (date: Date) =>
    (staff?.weekly_holidays ?? []).some(
      (day) =>
        day.toLowerCase() ===
        ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][date.getDay()],
    );

  const monthRows = Object.values(attendance);

  const presentCount = monthRows.filter(
    (row) => row.status === "present" && (row.sessions ?? []).length > 0,
  ).length;

  const absentCount = monthRows.filter((row) => row.status === "absent").length;

  const holidayCount = monthRows.filter(
    (row) => row.status === "holiday",
  ).length;

  const paidDays = monthRows.filter(
    (row) => row.status === "present" && (row.sessions ?? []).length > 0,
  ).length;

  const baseEarnedAmount = useMemo(() => {
    if (!staff) return 0;

    return monthRows.reduce((total, row) => {
      const sessions = row.sessions ?? [];

      if (row.status !== "present" || sessions.length === 0) {
        return total;
      }

      if (staff.salary_type === "batch") {
        return total + sessions.length * Number(staff.salary_amount);
      }

      if (staff.salary_type === "daily") {
        return total + Number(staff.salary_amount);
      }

      return (
        total + (daysInMonth ? Number(staff.salary_amount) / daysInMonth : 0)
      );
    }, 0);
  }, [staff, monthRows, daysInMonth]);

  const totalAdditions = useMemo(
    () =>
      adjustments
        .filter((item) => item.adjustment_type === "addition")
        .reduce((sum, item) => sum + Number(item.amount || 0), 0),
    [adjustments],
  );

  const totalDeductions = useMemo(
    () =>
      adjustments
        .filter((item) => item.adjustment_type === "deduction")
        .reduce((sum, item) => sum + Number(item.amount || 0), 0),
    [adjustments],
  );

  const netAdjustments = totalAdditions - totalDeductions;

  const openAttendance = (date: string) => {
    const row = attendance[date];

    setSelectedDate(date);

    if (row?.status === "absent" || row?.status === "holiday") {
      setStatusChoice(row.status);
      setSessionChoices([]);
    } else {
      setStatusChoice(null);
      setSessionChoices(row?.sessions ?? []);
    }

    setAttendanceSheet(true);
  };

  const toggleSession = (session: Session) => {
    setStatusChoice(null);

    setSessionChoices((current) =>
      current.includes(session)
        ? current.filter((item) => item !== session)
        : [...current, session],
    );
  };

  const chooseExclusiveStatus = (status: "absent" | "holiday") => {
    setStatusChoice((current) => (current === status ? null : status));
    setSessionChoices([]);
  };

  const saveAttendance = async () => {
    if (!staff || !selectedDate) return;

    if (!statusChoice && sessionChoices.length === 0) {
      showAlert(
        "Select attendance",
        "Choose Absent, Holiday, or at least one session.",
        "warning",
      );
      return;
    }

    setSavingAttendance(true);

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) throw authError;

      const status: AttendanceStatus =
        statusChoice === "absent" || statusChoice === "holiday"
          ? statusChoice
          : "present";

      const sessions: Session[] = status === "present" ? sessionChoices : [];

      let wage = 0;

      if (status === "present" && sessions.length > 0) {
        if (staff.salary_type === "batch") {
          wage = sessions.length * Number(staff.salary_amount);
        } else if (staff.salary_type === "daily") {
          wage = Number(staff.salary_amount);
        } else {
          wage = Number(staff.salary_amount) / daysInMonth;
        }
      }

      const payload = {
        staff_id: staff.id,
        institute_id: staff.institute_id,
        attendance_date: selectedDate,
        status,
        sessions,
        wage_amount: wage,
        updated_by: user?.id ?? null,
      };

      const { data, error } = await supabase
        .from("staff_attendance")
        .upsert(payload, {
          onConflict: "staff_id,attendance_date",
        })
        .select(
          "id,staff_id,institute_id,attendance_date,status,sessions,wage_amount,note",
        )
        .single();

      if (error) throw error;

      setAttendance((current) => ({
        ...current,
        [selectedDate]: {
          ...(data as AttendanceRow),
          sessions: (data as AttendanceRow).sessions ?? [],
        },
      }));

      setAttendanceSheet(false);

      const description =
        status === "absent" || status === "holiday"
          ? status === "absent"
            ? "Absent"
            : "Holiday"
          : sessions.map((session) => SESSION_THEME[session].label).join(" + ");

      showAlert(
        "Attendance saved",
        `${prettyDate(selectedDate)} marked ${description}. ${
          wage > 0
            ? `${money(wage)} wage recorded.`
            : "No wages will be counted for this status."
        }`,
        "success",
      );
    } catch (error: any) {
      showAlert(
        "Could not save attendance",
        error?.message ?? "Please try again.",
        "error",
      );
    } finally {
      setSavingAttendance(false);
    }
  };

  const monthPayouts = payouts.filter(
    (payout) =>
      payout.period_start ===
      iso(new Date(month.getFullYear(), month.getMonth(), 1)),
  );

  const totalPaid = monthPayouts.reduce(
    (total, payout) => total + Number(payout.amount),
    0,
  );

  const activeBaseAmount = autoCalculate
    ? baseEarnedAmount
    : Number(manualAmount || 0);

  const netPayableAmount = Math.max(
    0,
    activeBaseAmount + netAdjustments - totalPaid,
  );

  const recordPayout = () => {
    if (!staff) return;

    router.push({
      pathname: "/record-payout/[id]",
      params: {
        id: staff.id,
        instituteId: staff.institute_id,
        instituteLogoUrl: instituteLogoUrl ?? undefined,
        instituteStampUrl: instituteStampUrl ?? undefined,
        staffName: staff.full_name,
        staffRole: `${titleCase(staff.staff_type)} · Coaching Staff`,
        month: String(month.getMonth() + 1),
        year: String(month.getFullYear()),
        baseSalaryAmount: String(Math.round(activeBaseAmount * 100) / 100),
        alreadyPaid: String(Math.round(totalPaid * 100) / 100),
        salaryAmount: String(Math.round(netPayableAmount * 100) / 100),
        presentDays: String(presentCount),
        absentDays: String(absentCount),
        holidayDays: String(holidayCount),
      },
    } as never);
  };

  const editPayout = (payout: Payout) => {
    if (!staff) return;
    router.push({
      pathname: "/record-payout/[id]",
      params: {
        id: staff.id,
        instituteId: staff.institute_id,
        instituteLogoUrl: instituteLogoUrl ?? undefined,
        instituteStampUrl: instituteStampUrl ?? undefined,
        staffName: staff.full_name,
        staffRole: `${titleCase(staff.staff_type)} · Coaching Staff`,
        month: String(month.getMonth() + 1),
        year: String(month.getFullYear()),
        baseSalaryAmount: String(Math.round(activeBaseAmount * 100) / 100),
        alreadyPaid: String(Math.round(totalPaid * 100) / 100),
        payoutId: payout.id,
        amount: String(payout.amount),
        description: payout.note ?? "",
        paymentMethod: payout.payment_method ?? "cash",
        paidDate: payout.paid_date,
      },
    } as never);
  };

  const openPayoutReceipt = async (payout: Payout) => {
    if (!staff || loadingReceiptId) return;
    setLoadingReceiptId(payout.id);

    try {
      const pStart = payout.period_start;
      const pEnd = payout.period_end;
      const periodDate = new Date(`${pStart}T12:00:00`);
      const receiptMonthTitle = Number.isNaN(periodDate.getTime())
        ? pStart
        : periodDate.toLocaleDateString("en-IN", {
            month: "long",
            year: "numeric",
          });
      const daysInPeriod = Number.isNaN(periodDate.getTime())
        ? 30
        : new Date(
            periodDate.getFullYear(),
            periodDate.getMonth() + 1,
            0,
          ).getDate();

      const [branding, seqResult, attResult, adjResult] = await Promise.all([
        loadInstituteBranding(staff.institute_id),
        supabase
          .from("staff_payouts")
          .select("id")
          .eq("institute_id", staff.institute_id)
          .order("created_at", { ascending: true })
          .order("id", { ascending: true }),
        supabase
          .from("staff_attendance")
          .select("status,sessions")
          .eq("staff_id", staff.id)
          .eq("institute_id", staff.institute_id)
          .gte("attendance_date", pStart)
          .lte("attendance_date", pEnd),
        supabase
          .from("staff_salary_adjustments")
          .select("adjustment_type,amount")
          .eq("staff_id", staff.id)
          .eq("institute_id", staff.institute_id)
          .eq("period_start", pStart),
      ]);

      let receiptNo = formatReceiptNumber(1);
      if (!seqResult.error && Array.isArray(seqResult.data)) {
        const idx = seqResult.data.findIndex(
          (row) => String(row.id) === String(payout.id),
        );
        receiptNo = formatReceiptNumber(idx >= 0 ? idx + 1 : 1);
      }

      let present = 0;
      let absent = 0;
      let holiday = 0;
      let periodEarnedBase = 0;

      if (!attResult.error && Array.isArray(attResult.data)) {
        for (const row of attResult.data as {
          status?: string;
          sessions?: Session[] | null;
        }[]) {
          const sessions = row.sessions ?? [];
          if (row.status === "present" && sessions.length > 0) {
            present += 1;
            if (staff.salary_type === "batch") {
              periodEarnedBase += sessions.length * Number(staff.salary_amount);
            } else if (staff.salary_type === "daily") {
              periodEarnedBase += Number(staff.salary_amount);
            } else {
              periodEarnedBase +=
                daysInPeriod > 0
                  ? Number(staff.salary_amount) / daysInPeriod
                  : 0;
            }
          } else if (row.status === "absent") {
            absent += 1;
          } else if (row.status === "holiday") {
            holiday += 1;
          }
        }
      }

      let periodAdditions = 0;
      let periodDeductions = 0;
      if (!adjResult.error && Array.isArray(adjResult.data)) {
        for (const item of adjResult.data as {
          adjustment_type?: AdjustmentType;
          amount?: number;
        }[]) {
          if (item.adjustment_type === "addition") {
            periodAdditions += Number(item.amount || 0);
          } else if (item.adjustment_type === "deduction") {
            periodDeductions += Number(item.amount || 0);
          }
        }
      }

      const paidDateObj = new Date(`${payout.paid_date}T12:00:00`);
      const paidDateLabel = Number.isNaN(paidDateObj.getTime())
        ? payout.paid_date
        : paidDateObj.toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
          });

      setLogoLoadFailed(false);
      setStampLoadFailed(false);
      setReceiptData({
        receiptNo,
        instituteName: branding.name,
        instituteSubtitle: branding.subtitle,
        instituteLogoUrl: branding.logoUrl,
        instituteStampUrl: branding.stampUrl,
        staffName: staff.full_name,
        monthTitle: receiptMonthTitle,
        paidDateLabel,
        paymentMethod: (payout.payment_method ?? "cash").toUpperCase(),
        amount: Number(payout.amount),
        baseAmount:
          periodEarnedBase > 0
            ? Math.round(periodEarnedBase * 100) / 100
            : undefined,
        additions: periodAdditions,
        deductions: periodDeductions,
        attendance: { present, absent, holiday },
        note: payout.note,
      });
    } catch (error: any) {
      showAlert(
        "Could not generate receipt",
        error?.message ?? "Please try again.",
        "error",
      );
    } finally {
      setLoadingReceiptId(null);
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
        showAlert(
          "Sharing unavailable",
          "Receipt image was generated, but sharing is not supported on this device.",
          "info",
        );
        return;
      }

      await Sharing.shareAsync(uri, {
        mimeType: "image/png",
        dialogTitle: `Salary Receipt ${receiptData?.receiptNo ?? ""} - ${
          receiptData?.staffName ?? ""
        }`,
        UTI: "public.png",
      });
    } catch (error: any) {
      showAlert(
        "Could not share receipt",
        error?.message ?? "Please try again.",
        "error",
      );
    } finally {
      setSharingReceipt(false);
    }
  };

  const deletePayout = (payout: Payout) => {
    showAlert(
      "Delete payout?",
      `Delete ${money(Number(payout.amount))} paid on ${prettyDate(payout.paid_date)}?`,
      "warning",
      async () => {
        try {
          const { error } = await supabase
            .from("staff_payouts")
            .delete()
            .eq("id", payout.id)
            .eq("staff_id", staffId);
          if (error) throw error;
          setPayouts((current) =>
            current.filter((item) => item.id !== payout.id),
          );
          showAlert(
            "Payout deleted",
            "The payout record was deleted.",
            "success",
          );
        } catch (error: any) {
          showAlert(
            "Could not delete payout",
            error?.message ?? "Please check your permissions and try again.",
            "error",
          );
        }
      },
    );
  };

  const deleteTeacher = async () => {
    if (!staff || deletingTeacher) return;
    setDeletingTeacher(true);
    try {
      const { error: assignmentsError } = await supabase
        .from("institute_subject_teachers")
        .delete()
        .eq("teacher_id", staff.id)
        .eq("institute_id", staff.institute_id);
      if (assignmentsError) throw assignmentsError;

      const tables = adjustmentsTableSupported
        ? ([
            "staff_attendance",
            "staff_salary_adjustments",
            "staff_payouts",
          ] as const)
        : (["staff_attendance", "staff_payouts"] as const);

      for (const table of tables) {
        const { error } = await supabase
          .from(table)
          .delete()
          .eq("staff_id", staff.id)
          .eq("institute_id", staff.institute_id);
        if (error) throw error;
      }

      const { data, error } = await supabase
        .from("institute_staff")
        .delete()
        .eq("id", staff.id)
        .eq("institute_id", staff.institute_id)
        .select("id");
      if (error) throw error;
      if (!data || data.length === 0) {
        throw new Error("Teacher was not deleted. Check your permissions.");
      }
      setDeleteSheet(false);
      showAlert(
        "Teacher deleted",
        "The teacher and their subject assignments have been removed.",
        "success",
        () => router.replace("/teacher" as never),
      );
    } catch (error: any) {
      setDeleteSheet(false);
      showAlert(
        "Could not delete teacher",
        error?.message ?? "Please try again.",
        "error",
      );
    } finally {
      setDeletingTeacher(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.screen}>
        <StatusBar barStyle="light-content" backgroundColor={PURPLE_DARK} />
        <ScrollView
          contentContainerStyle={styles.page}
          showsVerticalScrollIndicator={false}
        >
          <LinearGradient
            colors={HEADER_GRADIENT}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.hero}
          >
            <View style={styles.toolbar}>
              <View style={[styles.skeleton, styles.skeletonIcon]} />
              <View style={styles.toolbarRight}>
                <View style={[styles.skeleton, styles.skeletonIcon]} />
                <View style={[styles.skeleton, styles.skeletonIcon]} />
                <View style={[styles.skeleton, styles.skeletonIcon]} />
              </View>
            </View>
            <View style={styles.personRow}>
              <View style={[styles.skeleton, styles.skeletonAvatar]} />
              <View style={{ flex: 1, gap: 10 }}>
                <View style={[styles.skeleton, styles.skeletonName]} />
                <View style={[styles.skeleton, styles.skeletonLine]} />
                <View style={[styles.skeleton, styles.skeletonLineShort]} />
              </View>
            </View>
            <View style={styles.contactRow}>
              <View style={[styles.skeleton, styles.skeletonButton]} />
              <View style={[styles.skeleton, styles.skeletonButton]} />
            </View>
          </LinearGradient>
          {[0, 1, 2, 3].map((item) => (
            <View key={item} style={styles.card}>
              <View style={[styles.skeleton, styles.skeletonSection]} />
              <View style={[styles.skeleton, styles.skeletonWideLine]} />
              <View style={[styles.skeleton, styles.skeletonWideLine]} />
              <View style={[styles.skeleton, styles.skeletonMediumLine]} />
            </View>
          ))}
        </ScrollView>
        <AppAlert {...alert} onCancel={closeAlert} />
      </View>
    );
  }

  if (!staff) {
    return (
      <View style={[styles.screen, styles.loading]}>
        <StatusBar barStyle="light-content" backgroundColor={PURPLE_DARK} />
        <Ionicons name="alert-circle-outline" size={44} color={PURPLE} />
        <Text style={styles.emptyTitle}>Teacher details unavailable</Text>
        <Text style={styles.muted}>
          Go back and try opening this teacher again.
        </Text>
        <Pressable style={styles.primaryButton} onPress={() => router.back()}>
          <Text style={styles.primaryButtonText}>Go back</Text>
        </Pressable>
        <AppAlert {...alert} onCancel={closeAlert} />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <StatusBar
        barStyle="light-content"
        backgroundColor={isActive ? PURPLE_DARK : "#2D283E"}
      />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.page}
      >
        <LinearGradient
          colors={isActive ? HEADER_GRADIENT : INACTIVE_GRADIENT}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <View style={styles.toolbar}>
            <Pressable
              style={styles.iconButton}
              onPress={() => router.back()}
              accessibilityLabel="Go back"
            >
              <Ionicons name="arrow-back" size={20} color={WHITE} />
            </Pressable>

            <View style={styles.toolbarRight}>
              <Pressable
                style={[
                  styles.heroStatusButton,
                  isActive
                    ? styles.heroStatusButtonActive
                    : styles.heroStatusButtonInactive,
                ]}
                onPress={() =>
                  isActive
                    ? setStatusSheet(true)
                    : void updateTeacherStatus("active")
                }
                disabled={updatingStatus}
                accessibilityLabel={
                  isActive ? "Deactivate teacher" : "Activate teacher"
                }
              >
                {updatingStatus ? (
                  <ActivityIndicator size="small" color={WHITE} />
                ) : (
                  <>
                    <Ionicons
                      name={isActive ? "checkmark-circle" : "pause-circle"}
                      size={15}
                      color={isActive ? "#6EE7B7" : "#FCD34D"}
                    />
                    <Text style={styles.heroStatusText}>
                      {isActive ? "Active" : "Inactive"}
                    </Text>
                  </>
                )}
              </Pressable>

              <Pressable
                style={styles.iconButton}
                onPress={() =>
                  router.push({
                    pathname: "/add-teacher",
                    params: { id: staff.id },
                  })
                }
                accessibilityLabel="Edit teacher"
              >
                <Feather name="edit-2" size={18} color={WHITE} />
              </Pressable>

              <Pressable
                style={styles.iconButton}
                onPress={() => setDeleteSheet(true)}
                accessibilityLabel="Delete teacher"
              >
                <Feather name="trash-2" size={18} color={WHITE} />
              </Pressable>
            </View>
          </View>

          <View style={styles.personRow}>
            <View style={styles.avatarWrap}>
              {photoUrl && !photoFailed ? (
                <Image
                  source={{ uri: photoUrl }}
                  style={[styles.avatar, !isActive && styles.avatarInactive]}
                  onError={() => setPhotoFailed(true)}
                />
              ) : (
                <View style={[styles.avatar, styles.avatarFallback]}>
                  <Text style={styles.avatarInitial}>
                    {staff.full_name.trim().charAt(0).toUpperCase() || "T"}
                  </Text>
                </View>
              )}
              <View
                style={[
                  styles.statusIndicatorDot,
                  { backgroundColor: isActive ? "#10B981" : "#F59E0B" },
                ]}
              />
            </View>

            <View style={{ flex: 1 }}>
              <View style={styles.pillsRow}>
                <View style={styles.rolePill}>
                  <Ionicons name="school-outline" size={11} color={GOLD} />
                  <Text style={styles.rolePillText}>
                    {titleCase(staff.staff_type)} · Coaching Staff
                  </Text>
                </View>
              </View>
              <Text style={styles.personName} numberOfLines={2}>
                {staff.full_name}
              </Text>
              <View style={styles.phoneBadge}>
                <Ionicons name="call-outline" size={13} color={GOLD} />
                <Text style={styles.personMeta}>
                  {staff.phone ? `+91 ${staff.phone}` : "No phone number"}
                </Text>
              </View>
            </View>
          </View>

          <View style={styles.contactRow}>
            <Pressable
              style={styles.whatsapp}
              onPress={() => {
                if (!staff.phone) {
                  showAlert(
                    "No phone number",
                    "Add a phone number first.",
                    "warning",
                  );
                  return;
                }
                void Linking.openURL(
                  `https://wa.me/91${staff.phone.replace(/\D/g, "")}`,
                );
              }}
            >
              <Ionicons name="logo-whatsapp" size={18} color={GREEN_UI} />
              <Text style={styles.whatsappText}>WhatsApp</Text>
            </Pressable>

            <Pressable
              style={styles.callButton}
              onPress={() => {
                if (staff.phone) {
                  void Linking.openURL(`tel:${staff.phone}`);
                } else {
                  showAlert(
                    "No phone number",
                    "Add a phone number first.",
                    "warning",
                  );
                }
              }}
            >
              <Ionicons name="call" size={17} color={WHITE} />
              <Text style={styles.callText}>Call Now</Text>
            </Pressable>
          </View>
        </LinearGradient>

        {/* Inactive Notice Banner */}
        {!isActive && (
          <View style={styles.inactiveBanner}>
            <View style={styles.inactiveBannerIcon}>
              <Ionicons name="pause-circle" size={20} color={AMBER_UI} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.inactiveBannerTitle}>
                Teacher Account is Inactive
              </Text>
              <Text style={styles.inactiveBannerSub}>
                Excluded from active daily rosters. Past attendance & payouts
                are retained.
              </Text>
            </View>
            <Pressable
              style={styles.reactivatePill}
              onPress={() => void updateTeacherStatus("active")}
              disabled={updatingStatus}
            >
              <Text style={styles.reactivatePillText}>Activate</Text>
            </Pressable>
          </View>
        )}

        {/* Admin Account Status Control Card */}
        <View style={styles.card}>
          <View style={styles.statusControlRow}>
            <View
              style={[
                styles.statusCardIcon,
                { backgroundColor: isActive ? "#E6F8EE" : "#FEF3C7" },
              ]}
            >
              <Ionicons
                name={isActive ? "shield-checkmark" : "person-remove-outline"}
                size={20}
                color={isActive ? GREEN_UI : AMBER_UI}
              />
            </View>

            <View style={{ flex: 1 }}>
              <View style={styles.statusTitleRow}>
                <Text style={styles.autoTitleNoMargin}>Employment Status</Text>
                <View
                  style={[
                    styles.statusTag,
                    {
                      backgroundColor: isActive ? GREEN_BG : AMBER_BG,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.statusTagDot,
                      { backgroundColor: isActive ? GREEN : AMBER },
                    ]}
                  />
                  <Text
                    style={[
                      styles.statusTagText,
                      { color: isActive ? GREEN_UI : AMBER_UI },
                    ]}
                  >
                    {isActive ? "ACTIVE" : "INACTIVE"}
                  </Text>
                </View>
              </View>
              <Text style={styles.muted}>
                {isActive
                  ? "Active in daily attendance & faculty roster"
                  : "Paused from active roster without deleting data"}
              </Text>
            </View>

            <Switch
              value={isActive}
              disabled={updatingStatus}
              onValueChange={handleStatusSwitchPress}
              trackColor={{ false: "#D1D5DB", true: GREEN_UI }}
              thumbColor={WHITE}
            />
          </View>
        </View>

        {/* Assigned Subjects Card */}
        <View style={styles.card}>
          <View style={styles.assignedHeader}>
            <View style={styles.assignedHeaderIcon}>
              <Ionicons name="book-outline" size={19} color={PURPLE} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.assignedHeading}>Assigned Subjects</Text>
              <Text style={styles.assignedSubheading}>
                Class-wise teaching assignments
              </Text>
            </View>
            <View style={styles.assignmentCount}>
              <Text style={styles.assignmentCountText}>
                {subjectAssignments.length}
              </Text>
            </View>
          </View>

          {subjectAssignments.length === 0 ? (
            <View style={styles.noAssignedSubjects}>
              <Ionicons name="library-outline" size={18} color={MUTED} />
              <Text style={styles.noAssignedSubjectsText}>
                No subjects assigned to this teacher yet.
              </Text>
            </View>
          ) : (
            assignedClasses
              .filter((classItem) =>
                subjectAssignments.some(
                  (assignment) => assignment.class_id === classItem.id,
                ),
              )
              .map((classItem) => {
                const classSubjects = assignedSubjects.filter(
                  (subject) =>
                    subject.class_id === classItem.id &&
                    subjectAssignments.some(
                      (assignment) =>
                        assignment.class_id === classItem.id &&
                        assignment.subject_id === subject.id,
                    ),
                );

                if (classSubjects.length === 0) return null;

                return (
                  <View key={classItem.id} style={styles.assignedClassCard}>
                    <View style={styles.assignedClassHeader}>
                      <View style={styles.assignedClassIcon}>
                        <Ionicons name="layers-outline" size={16} color={WHITE} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.assignedClassName}>
                          {classItem.name}
                        </Text>
                        <Text style={styles.assignedClassMeta}>
                          {classSubjects.length}{" "}
                          {classSubjects.length === 1 ? "subject" : "subjects"}{" "}
                          assigned
                        </Text>
                      </View>
                    </View>

                    <View style={styles.assignedSubjectList}>
                      {classSubjects.map((subject) => (
                        <View
                          key={subject.id}
                          style={styles.assignedSubjectCard}
                        >
                          <Ionicons
                            name="bookmark-outline"
                            size={11}
                            color={PURPLE}
                          />
                          <Text style={styles.assignedSubjectName}>
                            {subject.name}
                          </Text>
                        </View>
                      ))}
                    </View>
                  </View>
                );
              })
          )}
        </View>

        {/* Salary Rate & Calculation Mode */}
        <View style={styles.card}>
          <View style={styles.salaryTop}>
            <View>
              <Text style={styles.cardLabel}>SALARY STRUCTURE</Text>
              <Text style={styles.salaryAmount}>
                {money(Number(staff.salary_amount))}
                <Text style={styles.salaryUnit}>
                  {" "}
                  /{" "}
                  {staff.salary_type === "monthly"
                    ? "month"
                    : staff.salary_type === "daily"
                      ? "day"
                      : "batch"}
                </Text>
              </Text>
            </View>
            <View style={styles.salaryTypeBadge}>
              <Ionicons name="cash-outline" size={13} color={PURPLE} />
              <Text style={styles.salaryTypeBadgeText}>
                {staff.salary_type.toUpperCase()}
              </Text>
            </View>
          </View>

          <View style={styles.separator} />

          <View style={styles.autoRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.autoTitle}>Calculate automatically</Text>
              <Text style={styles.muted}>
                {staff.salary_type === "batch"
                  ? "Batch rate × selected sessions"
                  : staff.salary_type === "daily"
                    ? "Daily wage × paid days"
                    : "Monthly salary prorated by calendar days"}
              </Text>
            </View>
            <Switch
              value={autoCalculate}
              onValueChange={setAutoCalculate}
              trackColor={{ false: "#D6DFE7", true: PURPLE }}
              thumbColor={WHITE}
            />
          </View>
        </View>

        {/* Attendance Calendar Card */}
        <View style={styles.card}>
          <View style={styles.monthHeader}>
            <Pressable
              style={styles.monthArrow}
              onPress={() =>
                setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))
              }
            >
              <Ionicons name="chevron-back" size={19} color={NAVY} />
            </Pressable>

            <View style={styles.monthTitleWrap}>
              <Pressable
                onPress={() => setYearPicker(true)}
                style={styles.yearTitleButton}
              >
                <Ionicons name="calendar-outline" size={15} color={PURPLE} />
                <Text style={styles.monthTitle}>{monthLabel(month)}</Text>
                <Ionicons name="chevron-down" size={15} color={PURPLE} />
              </Pressable>
              <Text style={styles.monthSub}>
                {presentCount} present · {absentCount} absent · {holidayCount}{" "}
                holiday
              </Text>
            </View>

            <Pressable
              style={styles.monthArrow}
              onPress={() =>
                setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))
              }
            >
              <Ionicons name="chevron-forward" size={19} color={NAVY} />
            </Pressable>
          </View>

          <View style={styles.calendarGrid}>
            {["M", "T", "W", "T", "F", "S", "S"].map((day, index) => (
              <Text key={`${day}-${index}`} style={styles.weekday}>
                {day}
              </Text>
            ))}

            {dates.map((day, index) => {
              if (!day) {
                return <View key={`blank-${index}`} style={styles.blankDay} />;
              }

              const date = iso(
                new Date(month.getFullYear(), month.getMonth(), day),
              );

              const row = attendance[date];
              const sessions = row?.sessions ?? [];
              const future = date > iso(new Date());
              const weeklyOff = isWeeklyHoliday(new Date(`${date}T12:00:00`));

              const absent = row?.status === "absent";
              const holiday = row?.status === "holiday";
              const bothSessions =
                row?.status === "present" &&
                sessions.includes("morning") &&
                sessions.includes("evening");

              let theme:
                | { bg: string; border: string; color: string }
                | undefined;

              if (absent) {
                theme = STATUS.absent;
              } else if (holiday) {
                theme = STATUS.holiday;
              } else if (row?.status === "present" && sessions.length === 1) {
                theme = SESSION_THEME[sessions[0]];
              }

              return (
                <Pressable
                  key={date}
                  disabled={future}
                  onPress={() => openAttendance(date)}
                  style={[
                    styles.calendarDay,
                    theme
                      ? {
                          backgroundColor: theme.bg,
                          borderColor: theme.border,
                        }
                      : bothSessions
                        ? styles.bothSessionsDay
                        : weeklyOff
                          ? styles.offDay
                          : null,
                    date === iso(new Date()) && styles.today,
                    future && styles.futureDay,
                  ]}
                >
                  {bothSessions ? (
                    <LinearGradient
                      colors={["#43A35B", "#4778D0"]}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 1 }}
                      style={styles.dayGradient}
                    >
                      <Text style={[styles.calendarDayText, { color: WHITE }]}>
                        {day}
                      </Text>
                      <View
                        style={[styles.statusDot, { backgroundColor: WHITE }]}
                      />
                    </LinearGradient>
                  ) : (
                    <>
                      <Text
                        style={[
                          styles.calendarDayText,
                          theme ? { color: theme.color } : null,
                          !theme && weeklyOff ? styles.offText : null,
                        ]}
                      >
                        {day}
                      </Text>
                      {row?.status === "present" && sessions.length > 0 && (
                        <View
                          style={[
                            styles.statusDot,
                            {
                              backgroundColor:
                                theme?.border ?? SESSION_THEME.batch.border,
                            },
                          ]}
                        />
                      )}
                    </>
                  )}
                </Pressable>
              );
            })}
          </View>

          <View style={styles.legend}>
            {(["absent", "holiday"] as const).map((key) => (
              <View key={key} style={styles.legendItem}>
                <View
                  style={[
                    styles.legendSwatch,
                    {
                      backgroundColor: STATUS[key].bg,
                      borderColor: STATUS[key].border,
                    },
                  ]}
                />
                <Text style={styles.legendText}>{STATUS[key].label}</Text>
              </View>
            ))}

            {(["morning", "evening", "batch"] as Session[]).map((key) => (
              <View key={key} style={styles.legendItem}>
                <View
                  style={[
                    styles.legendSwatch,
                    {
                      backgroundColor: SESSION_THEME[key].bg,
                      borderColor: SESSION_THEME[key].border,
                    },
                  ]}
                />
                <Text style={styles.legendText}>
                  {SESSION_THEME[key].label}
                </Text>
              </View>
            ))}

            <View style={styles.legendItem}>
              <LinearGradient
                colors={["#43A35B", "#4778D0"]}
                style={styles.legendSwatch}
              />
              <Text style={styles.legendText}>Morning + Evening</Text>
            </View>
          </View>

          <Text style={styles.calendarHint}>
            Tap a date to mark attendance. Future dates cannot be marked.
          </Text>
        </View>

        {/* Monthly Salary & Payout Card */}
        <View style={styles.card}>
          <View style={styles.salaryCardHeader}>
            <View style={styles.salaryHeaderLeft}>
              <View style={styles.salaryHeaderIcon}>
                <Ionicons name="wallet-outline" size={18} color={PURPLE} />
              </View>
              <View>
                <Text style={styles.sectionTitleNoMargin}>
                  {monthLabel(month)} Salary
                </Text>
                <Text style={styles.assignedSubheading}>
                  Attendance earnings & payout summary
                </Text>
              </View>
            </View>
            <View style={styles.daysChip}>
              <Text style={styles.daysChipText}>{paidDays} days</Text>
            </View>
          </View>

          <View style={styles.breakdownBox}>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Present days</Text>
              <Text style={styles.summaryValue}>{paidDays} days</Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Absent / Holiday</Text>
              <Text style={styles.summaryValue}>
                {absentCount} absent · {holidayCount} holiday
              </Text>
            </View>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Base earned salary</Text>
              <Text style={styles.summaryValue}>{money(activeBaseAmount)}</Text>
            </View>
            {totalAdditions > 0 && (
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: GREEN_UI }]}>
                  Additions / Bonus
                </Text>
                <Text style={[styles.summaryValue, { color: GREEN_UI }]}>
                  +{money(totalAdditions)}
                </Text>
              </View>
            )}
            {totalDeductions > 0 && (
              <View style={styles.summaryRow}>
                <Text style={[styles.summaryLabel, { color: RED_UI }]}>
                  Deductions
                </Text>
                <Text style={[styles.summaryValue, { color: RED_UI }]}>
                  -{money(totalDeductions)}
                </Text>
              </View>
            )}
            {totalPaid > 0 && (
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Already paid this month</Text>
                <Text style={[styles.summaryValue, { color: GREEN_UI }]}>
                  -{money(totalPaid)}
                </Text>
              </View>
            )}
          </View>

          {!autoCalculate && (
            <View style={styles.manualAmountWrap}>
              <Text style={styles.manualAmountLabel}>
                Manual base salary amount (₹)
              </Text>
              <TextInput
                value={manualAmount}
                onChangeText={setManualAmount}
                keyboardType="decimal-pad"
                placeholder="Enter base amount"
                placeholderTextColor={MUTED}
                style={styles.manualAmountInput}
              />
            </View>
          )}

          <View style={styles.payableBanner}>
            <View>
              <Text style={styles.payableLabel}>NET PAYABLE</Text>
              <Text style={styles.payableSub}>
                {paidDays} days
                {adjustments.length > 0
                  ? ` · ${adjustments.length} adjustment${
                      adjustments.length > 1 ? "s" : ""
                    }`
                  : ""}
              </Text>
            </View>
            <Text style={styles.payableAmount}>{money(netPayableAmount)}</Text>
          </View>

          <Pressable style={styles.primaryButton} onPress={recordPayout}>
            <View style={styles.primaryButtonInner}>
              <Ionicons name="checkmark-circle" size={19} color={GOLD} />
              <Text style={styles.primaryButtonText}>Record Payout</Text>
            </View>
          </Pressable>
        </View>

        {/* Payment History Card */}
        <View style={styles.card}>
          <View style={styles.historyCardHeader}>
            <View style={styles.salaryHeaderLeft}>
              <View style={styles.salaryHeaderIcon}>
                <Ionicons name="receipt-outline" size={18} color={PURPLE} />
              </View>
              <Text style={styles.sectionTitleNoMargin}>Payment History</Text>
            </View>
            <View style={styles.assignmentCount}>
              <Text style={styles.assignmentCountText}>{payouts.length}</Text>
            </View>
          </View>

          {payouts.length === 0 ? (
            <View style={styles.emptyHistoryBox}>
              <Ionicons name="time-outline" size={26} color={MUTED} />
              <Text style={styles.muted}>No payouts recorded yet.</Text>
            </View>
          ) : (
            payouts.map((payout) => (
              <View key={payout.id} style={styles.payoutRow}>
                <View style={styles.payoutTopRow}>
                  <View style={styles.payoutCheckIcon}>
                    <Ionicons
                      name="checkmark-circle"
                      size={18}
                      color={GREEN_UI}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.payoutDate}>
                      {prettyDate(payout.paid_date)}
                    </Text>
                    <Text style={styles.payoutPeriodText}>
                      Period: {payout.period_start} – {payout.period_end}
                    </Text>
                  </View>
                  <View style={styles.payoutAmountWrap}>
                    <Text style={styles.payoutAmount}>
                      {money(Number(payout.amount))}
                    </Text>
                    <View style={styles.methodPill}>
                      <Text style={styles.payoutMethod}>
                        {(payout.payment_method ?? "cash").toUpperCase()}
                      </Text>
                    </View>
                  </View>
                </View>

                {!!payout.note && (
                  <View style={styles.payoutNoteBox}>
                    <Ionicons
                      name="document-text-outline"
                      size={13}
                      color={PURPLE}
                    />
                    <Text style={styles.payoutNoteText}>{payout.note}</Text>
                  </View>
                )}

                <View style={styles.payoutFooterRow}>
                  <View style={styles.payoutProofSlot}>
                    {payout.proof_image_path ? (
                      proofUrls[payout.id] ? (
                        <Pressable
                          style={styles.proofHistoryButton}
                          onPress={() =>
                            setProofPreviewUrl(proofUrls[payout.id])
                          }
                          accessibilityLabel="View payment proof"
                        >
                          <Image
                            source={{ uri: proofUrls[payout.id] }}
                            style={styles.proofHistoryThumbnail}
                            resizeMode="cover"
                          />
                          <Text style={styles.proofHistoryText}>Proof</Text>
                        </Pressable>
                      ) : (
                        <Text style={styles.proofHistoryUnavailable}>
                          Proof attached
                        </Text>
                      )
                    ) : null}
                  </View>

                  <View style={styles.payoutActions}>
                    <Pressable
                      accessibilityLabel="View payment receipt"
                      onPress={() => void openPayoutReceipt(payout)}
                      disabled={loadingReceiptId === payout.id}
                      style={styles.payoutReceiptBtn}
                    >
                      {loadingReceiptId === payout.id ? (
                        <ActivityIndicator size="small" color={PURPLE} />
                      ) : (
                        <>
                          <Ionicons
                            name="receipt-outline"
                            size={13}
                            color={PURPLE}
                          />
                          <Text style={styles.payoutReceiptText}>Receipt</Text>
                        </>
                      )}
                    </Pressable>

                    <Pressable
                      accessibilityLabel="Edit payout"
                      onPress={() => editPayout(payout)}
                      style={styles.payoutEditBtn}
                    >
                      <Feather name="edit-2" size={12} color={NAVY} />
                      <Text style={styles.payoutEditText}>Edit</Text>
                    </Pressable>

                    <Pressable
                      accessibilityLabel="Delete payout"
                      onPress={() => deletePayout(payout)}
                      style={styles.payoutDeleteBtn}
                    >
                      <Feather name="trash-2" size={12} color={RED_UI} />
                      <Text style={styles.payoutDeleteText}>Delete</Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>

      {/* Official Professional Paid Salary Receipt Image Modal */}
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
                        <Ionicons
                          name="checkmark-circle"
                          size={14}
                          color={GREEN}
                        />
                        <Text style={styles.paidStampText}>PAID</Text>
                      </View>
                      <View style={styles.receiptPeriodChip}>
                        <Ionicons name="calendar" size={12} color={PURPLE} />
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
                          {receiptData.paymentMethod}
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
                      {receiptData.baseAmount !== undefined && (
                        <View style={styles.receiptDetailRow}>
                          <Text style={styles.receiptDetailLabel}>
                            Base Salary
                          </Text>
                          <Text style={styles.receiptDetailValue}>
                            {money(receiptData.baseAmount)}
                          </Text>
                        </View>
                      )}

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
                            style={[
                              styles.receiptDetailLabel,
                              { color: RED },
                            ]}
                          >
                            Deductions / Penalty
                          </Text>
                          <Text
                            style={[
                              styles.receiptDetailValue,
                              { color: RED },
                            ]}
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

                    <View style={styles.receiptSignRow}>
                      <View style={styles.verifiedBadge}>
                        <Ionicons
                          name="shield-checkmark"
                          size={13}
                          color={PURPLE}
                        />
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
                        <Ionicons
                          name="share-social-outline"
                          size={18}
                          color={WHITE}
                        />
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
                    <Ionicons name="checkmark" size={18} color={PURPLE} />
                    <Text style={styles.receiptDoneText}>Done</Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </ScrollView>
        </View>
      </Modal>

      {/* Full-size payment proof preview */}
      <Modal
        visible={Boolean(proofPreviewUrl)}
        transparent
        animationType="fade"
        onRequestClose={() => setProofPreviewUrl(null)}
      >
        <View style={styles.proofPreviewOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setProofPreviewUrl(null)}
          />
          <View style={styles.proofPreviewModal}>
            <Pressable
              style={styles.proofPreviewClose}
              onPress={() => setProofPreviewUrl(null)}
              accessibilityLabel="Close payment proof"
            >
              <Ionicons name="close" size={22} color={WHITE} />
            </Pressable>
            {proofPreviewUrl ? (
              <Image
                source={{ uri: proofPreviewUrl }}
                style={styles.proofPreviewFullImage}
                resizeMode="contain"
              />
            ) : null}
            <Text style={styles.proofPreviewCaption}>Payment proof</Text>
          </View>
        </View>
      </Modal>

      {/* Year picker bottom sheet */}
      <Modal
        visible={yearPicker}
        transparent
        animationType="slide"
        onRequestClose={() => setYearPicker(false)}
      >
        <View style={styles.sheetOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setYearPicker(false)}
          />
          <View style={styles.yearSheet}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Choose year</Text>
            <Text style={styles.sheetSubtitle}>
              Select a year for the attendance calendar.
            </Text>
            <ScrollView
              style={{ maxHeight: 330 }}
              showsVerticalScrollIndicator={false}
            >
              {Array.from(
                { length: 21 },
                (_, index) => new Date().getFullYear() - 10 + index,
              ).map((year) => (
                <Pressable
                  key={year}
                  onPress={() => {
                    setMonth(new Date(year, month.getMonth(), 1));
                    setYearPicker(false);
                  }}
                  style={[
                    styles.yearOption,
                    month.getFullYear() === year && styles.yearOptionActive,
                  ]}
                >
                  <Text
                    style={[
                      styles.yearOptionText,
                      month.getFullYear() === year && { color: WHITE },
                    ]}
                  >
                    {year}
                  </Text>
                  {month.getFullYear() === year && (
                    <Ionicons name="checkmark" size={18} color={WHITE} />
                  )}
                </Pressable>
              ))}
            </ScrollView>
            <Pressable
              style={styles.cancelButton}
              onPress={() => setYearPicker(false)}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Attendance bottom sheet */}
      <Modal
        visible={attendanceSheet}
        transparent
        animationType="slide"
        onRequestClose={() => setAttendanceSheet(false)}
      >
        <View style={styles.sheetOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setAttendanceSheet(false)}
          />

          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />

            <Pressable
              style={styles.sheetClose}
              onPress={() => setAttendanceSheet(false)}
            >
              <Ionicons name="close" size={21} color={WHITE} />
            </Pressable>

            <Text style={styles.sheetTitle}>
              {selectedDate ? prettyDate(selectedDate) : "Attendance"}
            </Text>

            <Text style={styles.sheetSubtitle}>
              {staff.full_name} ·{" "}
              {statusChoice
                ? titleCase(statusChoice)
                : sessionChoices.length
                  ? sessionChoices
                      .map((session) => SESSION_THEME[session].label)
                      .join(" + ")
                  : "Not marked"}
            </Text>

            <Text style={styles.sectionTitle}>Attendance status</Text>

            <View style={styles.choiceRow}>
              {(["absent", "holiday"] as const).map((status) => (
                <Pressable
                  key={status}
                  onPress={() => chooseExclusiveStatus(status)}
                  style={[
                    styles.choice,
                    statusChoice === status && {
                      backgroundColor: STATUS[status].bg,
                      borderColor: STATUS[status].border,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.choiceDot,
                      { backgroundColor: STATUS[status].border },
                    ]}
                  />
                  <Text
                    style={[
                      styles.choiceText,
                      statusChoice === status && {
                        color: STATUS[status].color,
                      },
                    ]}
                  >
                    {STATUS[status].label}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={[styles.sectionTitle, { marginTop: 18 }]}>
              Sessions · select multiple
            </Text>

            <View style={styles.choiceRow}>
              {(["morning", "evening", "batch"] as Session[]).map((session) => {
                const selected = sessionChoices.includes(session);
                const theme = SESSION_THEME[session];

                return (
                  <Pressable
                    key={session}
                    onPress={() => toggleSession(session)}
                    style={[
                      styles.choice,
                      selected && {
                        backgroundColor: theme.bg,
                        borderColor: theme.border,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.choiceDot,
                        { backgroundColor: theme.border },
                      ]}
                    />
                    <Text
                      style={[
                        styles.choiceText,
                        selected && { color: theme.color },
                      ]}
                    >
                      {theme.label}
                      {selected ? " ✓" : ""}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.sheetNote}>
              {statusChoice === "absent" || statusChoice === "holiday"
                ? "Wage for this date: ₹0"
                : staff.salary_type === "batch"
                  ? `Estimated wage: ${money(
                      sessionChoices.length * Number(staff.salary_amount),
                    )} (${sessionChoices.length} selected session(s) × batch rate)`
                  : staff.salary_type === "daily"
                    ? `Estimated daily wage: ${money(
                        sessionChoices.length ? Number(staff.salary_amount) : 0,
                      )}`
                    : `Estimated wage: ${money(
                        sessionChoices.length
                          ? Number(staff.salary_amount) / daysInMonth
                          : 0,
                      )} (monthly salary prorated per calendar day)`}
            </Text>

            <Pressable
              disabled={savingAttendance}
              style={[
                styles.primaryButton,
                savingAttendance && { opacity: 0.65 },
              ]}
              onPress={() => void saveAttendance()}
            >
              {savingAttendance ? (
                <ActivityIndicator color={WHITE} />
              ) : (
                <Text style={styles.primaryButtonText}>Save Attendance</Text>
              )}
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Mark Inactive Confirmation Bottom Sheet */}
      <Modal
        visible={statusSheet}
        transparent
        animationType="slide"
        onRequestClose={() => setStatusSheet(false)}
      >
        <View style={styles.sheetOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setStatusSheet(false)}
          />

          <View style={styles.deleteSheet}>
            <View style={styles.sheetHandle} />

            <View
              style={[styles.deleteIcon, { backgroundColor: AMBER_BG }]}
            >
              <Ionicons name="pause-circle" size={28} color={AMBER_UI} />
            </View>

            <Text style={styles.deleteTitle}>
              Mark {staff.full_name} inactive?
            </Text>

            <Text style={styles.deleteMessage}>
              {staff.full_name} will be paused from active faculty lists and
              daily attendance rosters. All attendance logs, subject history,
              and salary payouts remain safely stored and you can reactivate
              anytime.
            </Text>

            <Pressable
              disabled={updatingStatus}
              style={[
                styles.deleteButton,
                { backgroundColor: AMBER_UI },
                updatingStatus && { opacity: 0.65 },
              ]}
              onPress={() => void updateTeacherStatus("inactive")}
            >
              {updatingStatus ? (
                <View style={styles.deleteButtonInner}>
                  <ActivityIndicator color={WHITE} />
                  <Text style={styles.deleteButtonText}>Updating…</Text>
                </View>
              ) : (
                <Text style={styles.deleteButtonText}>Mark as Inactive</Text>
              )}
            </Pressable>

            <Pressable
              style={styles.cancelButton}
              onPress={() => setStatusSheet(false)}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Delete confirmation bottom sheet */}
      <Modal
        visible={deleteSheet}
        transparent
        animationType="slide"
        onRequestClose={() => setDeleteSheet(false)}
      >
        <View style={styles.sheetOverlay}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setDeleteSheet(false)}
          />

          <View style={styles.deleteSheet}>
            <View style={styles.sheetHandle} />

            <View style={styles.deleteIcon}>
              <Feather name="trash-2" size={24} color={RED_UI} />
            </View>

            <Text style={styles.deleteTitle}>Delete {staff.full_name}?</Text>

            <Text style={styles.deleteMessage}>
              This removes the staff record along with attendance, salary
              adjustments, and payout records. Consider marking inactive
              instead if you want to keep history.
            </Text>

            <Pressable
              disabled={deletingTeacher}
              style={[
                styles.deleteButton,
                deletingTeacher && { opacity: 0.65 },
              ]}
              onPress={() => void deleteTeacher()}
            >
              {deletingTeacher ? (
                <View style={styles.deleteButtonInner}>
                  <ActivityIndicator color={WHITE} />
                  <Text style={styles.deleteButtonText}>Deleting…</Text>
                </View>
              ) : (
                <Text style={styles.deleteButtonText}>Delete Teacher</Text>
              )}
            </Pressable>

            <Pressable
              style={styles.cancelButton}
              onPress={() => setDeleteSheet(false)}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <AppAlert {...alert} onCancel={closeAlert} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },
  page: { paddingBottom: 28 },
  loading: {
    flex: 1,
    backgroundColor: BG,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  emptyTitle: { fontSize: 18, fontWeight: "800", color: NAVY, marginTop: 10 },
  skeleton: { backgroundColor: "rgba(255,255,255,0.24)", overflow: "hidden" },
  skeletonIcon: { width: 38, height: 38, borderRadius: 12 },
  skeletonAvatar: {
    width: 86,
    height: 86,
    borderRadius: 24,
    backgroundColor: "rgba(255,255,255,0.22)",
  },
  skeletonName: { width: "85%", height: 22, borderRadius: 8 },
  skeletonLine: { width: "70%", height: 13, borderRadius: 6 },
  skeletonLineShort: { width: "50%", height: 13, borderRadius: 6 },
  skeletonButton: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.22)",
  },
  skeletonSection: {
    width: "55%",
    height: 18,
    borderRadius: 7,
    marginBottom: 16,
    backgroundColor: "#E7E1F7",
  },
  skeletonWideLine: {
    width: "100%",
    height: 13,
    borderRadius: 7,
    marginBottom: 12,
    backgroundColor: "#F0ECFA",
  },
  skeletonMediumLine: {
    width: "64%",
    height: 13,
    borderRadius: 7,
    backgroundColor: "#F0ECFA",
  },
  deleteButtonInner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  hero: {
    paddingHorizontal: 20,
    paddingTop: Platform.OS === "android" ? 32 : 16,
    paddingBottom: 22,
    borderBottomRightRadius: 27,
    borderBottomLeftRadius: 27,
  },
  toolbar: {
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  toolbarRight: { flexDirection: "row", alignItems: "center", gap: 8 },
  iconButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
    alignItems: "center",
    justifyContent: "center",
  },
  heroStatusButton: {
    height: 38,
    paddingHorizontal: 11,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
  },
  heroStatusButtonActive: {
    backgroundColor: "rgba(16, 185, 129, 0.22)",
    borderColor: "rgba(110, 231, 183, 0.45)",
  },
  heroStatusButtonInactive: {
    backgroundColor: "rgba(245, 158, 11, 0.24)",
    borderColor: "rgba(252, 211, 77, 0.45)",
  },
  heroStatusText: {
    color: WHITE,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 0.2,
  },
  personRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 15,
    marginTop: 16,
  },
  avatarWrap: {
    position: "relative",
    width: 86,
    height: 86,
  },
  avatar: {
    width: 86,
    height: 86,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.3)",
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  avatarInactive: {
    opacity: 0.78,
  },
  statusIndicatorDot: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2.5,
    borderColor: WHITE,
  },
  avatarFallback: { alignItems: "center", justifyContent: "center" },
  avatarInitial: {
    fontSize: 34,
    fontWeight: "900",
    color: WHITE,
  },
  pillsRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 5,
  },
  rolePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(255,255,255,0.16)",
    paddingHorizontal: 9,
    paddingVertical: 3.5,
    borderRadius: 8,
  },
  rolePillText: {
    color: GOLD,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.4,
  },
  personName: { fontSize: 21, fontWeight: "900", color: WHITE },
  phoneBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 5,
  },
  personMeta: { fontSize: 13, color: "#E8DFFF", fontWeight: "600" },
  contactRow: { flexDirection: "row", gap: 10, marginTop: 18 },
  whatsapp: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    backgroundColor: "#EBF9F1",
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  whatsappText: { fontSize: 14, fontWeight: "800", color: GREEN_UI },
  callButton: {
    flex: 1,
    height: 46,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.18)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  callText: { fontSize: 14, fontWeight: "800", color: WHITE },

  inactiveBanner: {
    marginHorizontal: 16,
    marginTop: 15,
    padding: 13,
    borderRadius: 18,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  inactiveBannerIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: AMBER_BG,
    alignItems: "center",
    justifyContent: "center",
  },
  inactiveBannerTitle: {
    fontSize: 13,
    fontWeight: "800",
    color: "#92400E",
  },
  inactiveBannerSub: {
    fontSize: 11,
    color: "#B45309",
    marginTop: 2,
    lineHeight: 15,
  },
  reactivatePill: {
    backgroundColor: AMBER_UI,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 10,
  },
  reactivatePillText: {
    color: WHITE,
    fontSize: 11.5,
    fontWeight: "800",
  },

  card: {
    marginHorizontal: 16,
    marginTop: 15,
    padding: 17,
    borderRadius: 20,
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    elevation: 2,
    shadowColor: NAVY,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
  },
  statusControlRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  statusCardIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  statusTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 3,
  },
  autoTitleNoMargin: {
    fontSize: 14,
    fontWeight: "800",
    color: NAVY,
  },
  statusTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    borderRadius: 7,
  },
  statusTagDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  statusTagText: {
    fontSize: 9.5,
    fontWeight: "900",
    letterSpacing: 0.5,
  },

  assignedHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 14,
  },
  assignedHeaderIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "#F0E9FF",
    alignItems: "center",
    justifyContent: "center",
  },
  assignedHeading: { fontSize: 16, fontWeight: "800", color: NAVY },
  assignedSubheading: { fontSize: 11, color: MUTED, marginTop: 2 },
  assignmentCount: {
    minWidth: 28,
    height: 28,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: "#F3EDFF",
    alignItems: "center",
    justifyContent: "center",
  },
  assignmentCountText: { fontSize: 12, fontWeight: "800", color: PURPLE },
  noAssignedSubjects: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 13,
    borderRadius: 13,
    backgroundColor: "#FAF8FF",
    borderWidth: 1,
    borderColor: "#EFEAF9",
  },
  noAssignedSubjectsText: {
    flex: 1,
    fontSize: 12,
    color: MUTED,
    lineHeight: 18,
  },
  assignedClassCard: {
    borderRadius: 15,
    borderWidth: 1,
    borderColor: "#EFEAF9",
    backgroundColor: "#FAF8FF",
    padding: 12,
    marginBottom: 10,
  },
  assignedClassHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#EAE3F8",
  },
  assignedClassIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: PURPLE,
    alignItems: "center",
    justifyContent: "center",
  },
  assignedClassName: { fontSize: 14, fontWeight: "800", color: NAVY },
  assignedClassMeta: { fontSize: 11, color: MUTED, marginTop: 2 },
  assignedSubjectList: {
    paddingTop: 10,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 7,
  },
  assignedSubjectCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#E2D7FA",
    backgroundColor: WHITE,
  },
  assignedSubjectName: {
    fontSize: 11,
    fontWeight: "700",
    color: NAVY,
  },

  salaryTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  cardLabel: {
    fontSize: 10,
    color: MUTED,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  salaryAmount: {
    fontSize: 21,
    fontWeight: "900",
    color: NAVY,
    marginTop: 4,
  },
  salaryUnit: {
    fontSize: 13,
    fontWeight: "600",
    color: MUTED,
  },
  salaryTypeBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#F3EDFF",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  salaryTypeBadgeText: {
    color: PURPLE,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
  separator: { height: 1, backgroundColor: "#F0EBFA", marginVertical: 15 },
  autoRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  autoTitle: {
    fontSize: 14,
    fontWeight: "800",
    color: NAVY,
    marginBottom: 4,
  },
  muted: { fontSize: 12, color: MUTED, lineHeight: 18 },

  monthHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  monthArrow: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "#F4F0FD",
    alignItems: "center",
    justifyContent: "center",
  },
  monthTitleWrap: { alignItems: "center", flex: 1 },
  yearTitleButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  monthTitle: { fontSize: 16, fontWeight: "800", color: NAVY },
  monthSub: { fontSize: 11, color: MUTED, marginTop: 2, fontWeight: "600" },
  calendarGrid: { flexDirection: "row", flexWrap: "wrap" },
  weekday: {
    width: "14.2857%",
    textAlign: "center",
    paddingVertical: 7,
    color: MUTED,
    fontWeight: "800",
    fontSize: 12,
  },
  blankDay: { width: "14.2857%", height: 50 },
  calendarDay: {
    width: "13.1%",
    height: 44,
    marginHorizontal: "0.59%",
    marginVertical: 3,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: "#EAE4F7",
    backgroundColor: "#FAF8FF",
    alignItems: "center",
    justifyContent: "center",
  },
  calendarDayText: { fontSize: 14, fontWeight: "800", color: NAVY },
  bothSessionsDay: {
    backgroundColor: "transparent",
    borderColor: "#47976B",
    overflow: "hidden",
    padding: 0,
  },
  dayGradient: {
    width: "100%",
    height: "100%",
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  offDay: { backgroundColor: "#F1EEF8", borderColor: "#D5CCE8" },
  offText: { color: "#A298B8" },
  today: { borderColor: PURPLE, borderWidth: 2 },
  futureDay: { opacity: 0.45 },
  statusDot: { width: 5, height: 5, borderRadius: 3, marginTop: 2 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 14 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  legendSwatch: {
    width: 12,
    height: 12,
    borderRadius: 4,
    borderWidth: 1.5,
  },
  legendText: { fontSize: 11, color: MUTED, fontWeight: "600" },
  calendarHint: {
    fontSize: 11,
    color: MUTED,
    marginTop: 10,
    lineHeight: 16,
  },

  sectionTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: NAVY,
    marginBottom: 14,
  },
  sectionTitleNoMargin: {
    fontSize: 16,
    fontWeight: "800",
    color: NAVY,
  },
  salaryCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  salaryHeaderLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  salaryHeaderIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: "#F0E9FF",
    alignItems: "center",
    justifyContent: "center",
  },
  daysChip: {
    backgroundColor: "#F3EDFF",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9,
  },
  daysChipText: {
    color: PURPLE,
    fontSize: 11,
    fontWeight: "800",
  },
  breakdownBox: {
    backgroundColor: "#FAF8FF",
    borderWidth: 1,
    borderColor: "#EFEAF9",
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 6,
    gap: 10,
  },
  summaryLabel: { fontSize: 12, color: MUTED, fontWeight: "600", flex: 1 },
  summaryValue: { fontSize: 12, fontWeight: "800", color: NAVY },

  manualAmountWrap: { marginTop: 14 },
  manualAmountLabel: {
    fontSize: 12,
    fontWeight: "800",
    color: NAVY,
    marginBottom: 7,
  },
  manualAmountInput: {
    height: 46,
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: CARD_BORDER,
    borderRadius: 12,
    paddingHorizontal: 13,
    fontSize: 14,
    color: NAVY,
  },

  payableBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#F6F2FF",
    borderWidth: 1,
    borderColor: "#E2D7FA",
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 15,
  },
  payableLabel: {
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 0.7,
    color: PURPLE_DARK,
  },
  payableSub: {
    fontSize: 11,
    color: MUTED,
    fontWeight: "600",
    marginTop: 2,
  },
  payableAmount: { fontSize: 22, fontWeight: "900", color: NAVY },

  primaryButton: {
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: PURPLE,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 14,
  },
  primaryButtonInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  primaryButtonText: { fontSize: 14, fontWeight: "800", color: WHITE },

  historyCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  emptyHistoryBox: {
    alignItems: "center",
    gap: 8,
    paddingVertical: 18,
    backgroundColor: "#FAF8FF",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#EFEAF9",
  },
  payoutRow: {
    padding: 13,
    borderRadius: 15,
    backgroundColor: "#FAF8FF",
    borderWidth: 1,
    borderColor: "#EFEAF9",
    borderLeftWidth: 4,
    borderLeftColor: GREEN_UI,
    marginBottom: 10,
  },
  payoutTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  payoutCheckIcon: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: "#E8F7EE",
    alignItems: "center",
    justifyContent: "center",
  },
  payoutDate: { fontSize: 13, fontWeight: "800", color: NAVY },
  payoutPeriodText: { fontSize: 11, color: MUTED, marginTop: 2 },
  payoutAmountWrap: { alignItems: "flex-end", gap: 4 },
  payoutAmount: { fontSize: 15, fontWeight: "900", color: GREEN_UI },
  methodPill: {
    backgroundColor: "#EDE8F8",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  payoutMethod: {
    fontSize: 9,
    fontWeight: "800",
    color: PURPLE_DARK,
    letterSpacing: 0.4,
  },
  payoutNoteBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 6,
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: "#EFEAF9",
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginTop: 10,
  },
  payoutNoteText: {
    flex: 1,
    fontSize: 11,
    color: NAVY,
    lineHeight: 16,
  },
  payoutFooterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    marginTop: 10,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: "#EFEAF9",
  },
  payoutProofSlot: {
    flexShrink: 1,
    minWidth: 0,
  },
  payoutActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexShrink: 0,
  },
  payoutReceiptBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 9,
    backgroundColor: "#F3EDFF",
    borderWidth: 1,
    borderColor: "#E2D7FA",
  },
  payoutReceiptText: { fontSize: 11, fontWeight: "800", color: PURPLE },
  payoutEditBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 9,
    backgroundColor: "#EDE8F8",
  },
  payoutEditText: { fontSize: 11, fontWeight: "800", color: NAVY },
  payoutDeleteBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 9,
    backgroundColor: "#FFF0F0",
  },
  payoutDeleteText: { fontSize: 11, fontWeight: "800", color: RED_UI },

  proofHistoryButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#E2D7FA",
    backgroundColor: WHITE,
    alignSelf: "flex-start",
  },
  proofHistoryThumbnail: {
    width: 24,
    height: 24,
    borderRadius: 5,
    backgroundColor: "#EDE8F8",
  },
  proofHistoryText: { fontSize: 11, fontWeight: "800", color: PURPLE },
  proofHistoryUnavailable: { fontSize: 11, color: MUTED },
  proofPreviewOverlay: {
    flex: 1,
    backgroundColor: "rgba(10,20,32,0.82)",
    justifyContent: "center",
    alignItems: "center",
    padding: 18,
  },
  proofPreviewModal: {
    width: "100%",
    height: "78%",
    backgroundColor: "#152335",
    borderRadius: 18,
    padding: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  proofPreviewClose: {
    alignSelf: "flex-end",
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#31475C",
    marginBottom: 8,
  },
  proofPreviewFullImage: { width: "100%", flex: 1 },
  proofPreviewCaption: {
    color: WHITE,
    fontSize: 14,
    fontWeight: "700",
    paddingTop: 10,
  },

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
  receiptModalWrapper: {
    gap: 14,
  },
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
  receiptLogoImage: {
    width: 42,
    height: 42,
    borderRadius: 10,
  },
  receiptLogoInitial: {
    fontSize: 22,
    fontWeight: "900",
    color: PURPLE,
  },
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
  receiptMetaItem: {
    gap: 2,
  },
  receiptMetaLabel: {
    color: LAVENDER,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  receiptMetaValue: {
    color: WHITE,
    fontSize: 13,
    fontWeight: "900",
  },
  receiptBody: {
    padding: 16,
  },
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
  receiptPeriodTag: {
    fontSize: 12,
    fontWeight: "800",
    color: PURPLE,
  },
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
    color: TEXT_MUTED,
    letterSpacing: 0.7,
    marginBottom: 7,
  },
  attendanceGrid: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 14,
  },
  attendanceBox: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 9,
    paddingHorizontal: 6,
    alignItems: "center",
  },
  attendanceCount: {
    fontSize: 18,
    fontWeight: "900",
  },
  attendanceLabel: {
    fontSize: 11,
    fontWeight: "800",
    marginTop: 2,
  },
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
  receiptDetailLabel: {
    fontSize: 12,
    color: TEXT_MUTED,
    fontWeight: "600",
  },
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
  netPaidValue: {
    fontSize: 20,
    fontWeight: "900",
    color: PURPLE,
  },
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
    color: TEXT_MUTED,
    marginBottom: 2,
  },
  receiptNoteText: {
    fontSize: 11,
    color: TEXT_DARK,
    lineHeight: 16,
  },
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
  verifiedText: {
    fontSize: 10,
    fontWeight: "800",
    color: PURPLE,
  },
  stampBlock: {
    alignItems: "center",
    minWidth: 104,
  },
  stampBox: {
    width: 84,
    height: 84,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 5,
    overflow: "hidden",
  },
  stampImage: {
    width: 78,
    height: 78,
  },
  stampLine: {
    width: 104,
    height: 1,
    backgroundColor: TEXT_MUTED,
    marginBottom: 4,
  },
  stampLabel: {
    fontSize: 10,
    fontWeight: "800",
    color: TEXT_DARK,
    letterSpacing: 0.3,
  },
  receiptActionsRow: {
    gap: 10,
  },
  receiptShareBtn: {
    height: 52,
    borderRadius: 15,
    backgroundColor: PURPLE,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
  },
  receiptShareText: {
    color: WHITE,
    fontSize: 15,
    fontWeight: "800",
  },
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
  receiptDoneText: {
    color: PURPLE,
    fontSize: 15,
    fontWeight: "800",
  },

  yearSheet: {
    backgroundColor: RECEIPT_BG,
    borderTopLeftRadius: 27,
    borderTopRightRadius: 27,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 24,
  },
  yearOption: {
    minHeight: 46,
    borderRadius: 12,
    marginTop: 7,
    paddingHorizontal: 15,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: CARD_BORDER,
  },
  yearOptionActive: { backgroundColor: PURPLE, borderColor: PURPLE },
  yearOptionText: { fontSize: 15, fontWeight: "700", color: NAVY },

  sheetOverlay: {
    flex: 1,
    backgroundColor: "rgba(17,29,44,0.45)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: BG,
    borderTopLeftRadius: 27,
    borderTopRightRadius: 27,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: Platform.OS === "ios" ? 32 : 24,
  },
  sheetHandle: {
    width: 42,
    height: 5,
    borderRadius: 5,
    backgroundColor: "#CBD3E0",
    alignSelf: "center",
    marginBottom: 16,
  },
  sheetClose: {
    position: "absolute",
    top: -48,
    alignSelf: "center",
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#748091",
    alignItems: "center",
    justifyContent: "center",
  },
  sheetTitle: { fontSize: 19, fontWeight: "900", color: NAVY },
  sheetSubtitle: {
    fontSize: 13,
    color: MUTED,
    marginTop: 6,
    marginBottom: 18,
  },
  choiceRow: { flexDirection: "row", flexWrap: "wrap", gap: 9 },
  choice: {
    flexGrow: 1,
    minWidth: "44%",
    minHeight: 50,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: CARD_BORDER,
    backgroundColor: WHITE,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  choiceDot: { width: 9, height: 9, borderRadius: 5 },
  choiceText: { fontSize: 13, fontWeight: "800", color: MUTED },
  sheetNote: { fontSize: 12, color: MUTED, marginTop: 15, lineHeight: 19 },

  deleteSheet: {
    backgroundColor: BG,
    borderTopLeftRadius: 27,
    borderTopRightRadius: 27,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 26,
    alignItems: "center",
  },
  deleteIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: "#FDE9E9",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  deleteTitle: { fontSize: 19, fontWeight: "900", color: NAVY },
  deleteMessage: {
    fontSize: 13,
    color: MUTED,
    textAlign: "center",
    lineHeight: 20,
    marginTop: 8,
  },
  deleteButton: {
    width: "100%",
    height: 50,
    borderRadius: 14,
    backgroundColor: RED_UI,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 20,
  },
  deleteButtonText: { fontSize: 14, fontWeight: "800", color: WHITE },
  cancelButton: {
    width: "100%",
    height: 46,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 6,
  },
  cancelButtonText: { fontSize: 14, fontWeight: "700", color: MUTED },
});