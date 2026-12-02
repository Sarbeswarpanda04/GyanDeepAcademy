import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as Sharing from "expo-sharing";
import { captureRef } from "react-native-view-shot";
import { decode } from "base64-arraybuffer";
import { Feather } from "@expo/vector-icons";
import DateTimePicker from "@react-native-community/datetimepicker";
import { LinearGradient } from "expo-linear-gradient";
import { router, useLocalSearchParams } from "expo-router";
import { supabase } from "../../lib/supabase";
import AppAlert, { AppAlertType } from "../../components/AppAlert";

// GyanDeep Academy Design Tokens
const HEADER_GRADIENT = ["#611CD0", "#44109D", "#4C02F7"] as const;
const PURPLE = "#611CD0";
const PURPLE_DARK = "#44109D";
const LAVENDER = "#C4B5FD";
const LAVENDER_SOFT = "#EDE9FE";
const BG = "#F3F3FF";
const WHITE = "#FFFFFF";
const TEXT_DARK = "#1F2937";
const TEXT_MUTED = "#718096";
const BORDER = "#E8E3F5";
const GREEN = "#16A34A";
const GREEN_BG = "#DCFCE7";
const RED = "#DC2626";
const RED_BG = "#FEE2E2";
const AMBER = "#D97706";

type PaymentMethod = "cash" | "upi" | "bank";
type AdjustmentType = "addition" | "deduction";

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
  paymentMethod: PaymentMethod;
  amount: number;
  baseAmount?: number;
  additions: number;
  deductions: number;
  attendance: AttendanceCounts;
  note: string | null;
  isEdit: boolean;
};

const getParam = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

const iso = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;

const money = (amount: number) =>
  `₹${Number(amount || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  })}`;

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

export default function RecordPayoutScreen() {
  const params = useLocalSearchParams<{
    id: string | string[];
    instituteId?: string | string[];
    instituteLogoUrl?: string | string[];
    instituteStampUrl?: string | string[];
    signatureUrl?: string | string[];
    staffName?: string | string[];
    month?: string | string[];
    year?: string | string[];
    baseSalaryAmount?: string | string[];
    alreadyPaid?: string | string[];
    salaryAmount?: string | string[];
    payoutId?: string | string[];
    amount?: string | string[];
    description?: string | string[];
    paymentMethod?: string | string[];
    paidDate?: string | string[];
    presentDays?: string | string[];
    absentDays?: string | string[];
    holidayDays?: string | string[];
  }>();

  const staffId = getParam(params.id) ?? "";
  const instituteId = getParam(params.instituteId) ?? "";
  const staffName = getParam(params.staffName) ?? "Teacher";
  const payoutId = getParam(params.payoutId);
  const month = Number(getParam(params.month) ?? new Date().getMonth() + 1);
  const year = Number(getParam(params.year) ?? new Date().getFullYear());
  const monthDate = new Date(year, month - 1, 1);
  const monthTitle = monthDate.toLocaleDateString("en-IN", {
    month: "long",
    year: "numeric",
  });

  const periodStart = iso(new Date(year, month - 1, 1));
  const periodEnd = iso(new Date(year, month, 0));

  const hasBaseBreakdown = getParam(params.baseSalaryAmount) !== undefined;
  const baseSalaryAmount = Number(getParam(params.baseSalaryAmount) ?? 0);
  const alreadyPaid = Number(getParam(params.alreadyPaid) ?? 0);

  // Institute branding, stamp & attendance state for receipt
  const [instituteName, setInstituteName] = useState("GyanDeep Academy");
  const [instituteSubtitle, setInstituteSubtitle] = useState(
    "Excellence in Education",
  );
  const [instituteLogoUrl, setInstituteLogoUrl] = useState<string | null>(
    getParam(params.instituteLogoUrl) ?? null,
  );
  const [logoLoadFailed, setLogoLoadFailed] = useState(false);

  const [instituteStampUrl, setInstituteStampUrl] = useState<string | null>(
    getParam(params.instituteStampUrl) ?? getParam(params.signatureUrl) ?? null,
  );
  const [stampLoadFailed, setStampLoadFailed] = useState(false);

  const [attendanceCounts, setAttendanceCounts] = useState<AttendanceCounts>({
    present: Number(getParam(params.presentDays) ?? 0),
    absent: Number(getParam(params.absentDays) ?? 0),
    holiday: Number(getParam(params.holidayDays) ?? 0),
  });

  const [amount, setAmount] = useState(
    getParam(params.amount) ?? getParam(params.salaryAmount) ?? "",
  );
  const [description, setDescription] = useState(
    getParam(params.description) ?? "",
  );
  const [method, setMethod] = useState<PaymentMethod>(
    (getParam(params.paymentMethod) as PaymentMethod) || "cash",
  );
  const [paidDate, setPaidDate] = useState(() => {
    const raw = getParam(params.paidDate);
    return raw ? new Date(`${raw}T12:00:00`) : new Date();
  });
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Proof image state
  const [proofImage, setProofImage] =
    useState<ImagePicker.ImagePickerAsset | null>(null);
  const [existingProofPath, setExistingProofPath] = useState<string | null>(
    null,
  );
  const [existingProofUri, setExistingProofUri] = useState<string | null>(null);
  const [loadingExistingProof, setLoadingExistingProof] = useState(false);

  // Salary adjustments state
  const [adjustments, setAdjustments] = useState<SalaryAdjustment[]>([]);
  const [adjustmentsTableSupported, setAdjustmentsTableSupported] =
    useState(true);
  const [loadingAdjustments, setLoadingAdjustments] = useState(true);
  const [adjustmentSheet, setAdjustmentSheet] = useState(false);
  const [adjustmentType, setAdjustmentType] =
    useState<AdjustmentType>("addition");
  const [adjustmentAmount, setAdjustmentAmount] = useState("");
  const [adjustmentNote, setAdjustmentNote] = useState("");
  const [savingAdjustment, setSavingAdjustment] = useState(false);

  // Receipt modal & view-shot ref
  const receiptViewRef = useRef<View>(null);
  const [receiptData, setReceiptData] = useState<GeneratedReceipt | null>(null);
  const [sharingReceipt, setSharingReceipt] = useState(false);

  const [alert, setAlert] = useState<{
    visible: boolean;
    title: string;
    message: string;
    type: AppAlertType;
    onConfirm?: () => void;
  }>({ visible: false, title: "", message: "", type: "info" });

  const showAlert = (
    title: string,
    message: string,
    type: AppAlertType = "info",
    onConfirm?: () => void,
  ) => setAlert({ visible: true, title, message, type, onConfirm });

  const closeAlert = () =>
    setAlert((current) => ({
      ...current,
      visible: false,
      onConfirm: undefined,
    }));

  // Resolve storage path or Supabase storage URL across candidate buckets
  const resolveStorageAssetUrl = async (
    rawValue: unknown,
    buckets: string[],
  ): Promise<string | null> => {
    if (typeof rawValue !== "string" || !rawValue.trim()) return null;

    const trimmed = rawValue.trim();
    if (trimmed.startsWith("data:")) return trimmed;

    // Extract bucket + object path if stored as a Supabase Storage URL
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

  // Resolve institute logo URL from database path or direct URL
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

  // Resolve institute stamp URL from database path or direct URL (stored in signature_url / stamp_url)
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

  // Load institute branding (logo + stamp + name), adjustments, and attendance counts
  useEffect(() => {
    let active = true;

    const loadInitialData = async () => {
      if (!staffId || !instituteId) {
        setLoadingAdjustments(false);
        return;
      }
      setLoadingAdjustments(true);
      try {
        const [instResult, adjResult, attResult] = await Promise.all([
          supabase
            .from("institutes")
            .select("*")
            .eq("id", instituteId)
            .maybeSingle(),
          supabase
            .from("staff_salary_adjustments")
            .select(
              "id,institute_id,staff_id,period_start,period_end,adjustment_type,amount,note,created_at",
            )
            .eq("staff_id", staffId)
            .eq("institute_id", instituteId)
            .eq("period_start", periodStart)
            .order("created_at", { ascending: true }),
          supabase
            .from("staff_attendance")
            .select("status,sessions,attendance_date")
            .eq("staff_id", staffId)
            .eq("institute_id", instituteId)
            .gte("attendance_date", periodStart)
            .lte("attendance_date", periodEnd),
        ]);

        if (!active) return;

        // 1. Institute Name, Address/Tagline, Logo & Square Stamp from database
        const inst = instResult.data as Record<string, any> | null;
        if (inst) {
          if (inst.name) setInstituteName(String(inst.name));
          const sub = inst.address || inst.city || inst.tagline;
          if (sub) setInstituteSubtitle(String(sub));

          const [resolvedLogo, resolvedStamp] = await Promise.all([
            resolveInstituteLogo(inst),
            resolveInstituteStamp(inst),
          ]);

          if (active && resolvedLogo) {
            setLogoLoadFailed(false);
            setInstituteLogoUrl(resolvedLogo);
          }

          if (active && resolvedStamp) {
            setStampLoadFailed(false);
            setInstituteStampUrl(resolvedStamp);
          }
        }

        // 2. Salary Adjustments
        if (adjResult.error) {
          setAdjustmentsTableSupported(false);
          setAdjustments([]);
        } else {
          setAdjustmentsTableSupported(true);
          setAdjustments((adjResult.data ?? []) as SalaryAdjustment[]);
        }

        // 3. Attendance Counts (Present, Absent, Holiday) using attendance_date & sessions
        if (!attResult.error && Array.isArray(attResult.data)) {
          let present = 0;
          let absent = 0;
          let holiday = 0;

          for (const row of attResult.data as {
            status?: string;
            sessions?: string[] | null;
          }[]) {
            const st = String(row.status ?? "").toLowerCase();
            const sessions = Array.isArray(row.sessions) ? row.sessions : [];

            if (st === "present" && sessions.length > 0) {
              present += 1;
            } else if (st === "absent") {
              absent += 1;
            } else if (st === "holiday") {
              holiday += 1;
            }
          }

          if (active) {
            setAttendanceCounts({ present, absent, holiday });
          }
        }
      } catch {
        if (active) setAdjustmentsTableSupported(false);
      } finally {
        if (active) setLoadingAdjustments(false);
      }
    };

    void loadInitialData();
    return () => {
      active = false;
    };
  }, [staffId, instituteId, periodStart, periodEnd]);

  // When editing a payout, load its saved proof path
  useEffect(() => {
    let active = true;

    const loadExistingProof = async () => {
      if (!payoutId || !staffId || !instituteId) return;
      setLoadingExistingProof(true);
      try {
        const { data, error } = await supabase
          .from("staff_payouts")
          .select("proof_image_path")
          .eq("id", payoutId)
          .eq("staff_id", staffId)
          .eq("institute_id", instituteId)
          .maybeSingle();

        if (error) throw error;
        const path = data?.proof_image_path;
        if (!path || !active) return;

        setExistingProofPath(path);
        const { data: signed, error: signedError } = await supabase.storage
          .from("staff-salary-proofs")
          .createSignedUrl(path, 60 * 60);

        if (signedError) throw signedError;
        if (active && signed?.signedUrl) setExistingProofUri(signed.signedUrl);
      } catch (error) {
        console.warn("Unable to load existing payout proof:", error);
      } finally {
        if (active) setLoadingExistingProof(false);
      }
    };

    void loadExistingProof();
    return () => {
      active = false;
    };
  }, [payoutId, staffId, instituteId]);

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

  const syncAmountWithAdjustments = (nextList: SalaryAdjustment[]) => {
    if (payoutId) return;
    const nextAdd = nextList
      .filter((i) => i.adjustment_type === "addition")
      .reduce((s, i) => s + Number(i.amount || 0), 0);
    const nextDed = nextList
      .filter((i) => i.adjustment_type === "deduction")
      .reduce((s, i) => s + Number(i.amount || 0), 0);

    if (hasBaseBreakdown) {
      const recalculated = Math.max(
        0,
        Math.round((baseSalaryAmount + nextAdd - nextDed - alreadyPaid) * 100) /
          100,
      );
      setAmount(String(recalculated));
    }
  };

  const openAdjustmentSheet = (type: AdjustmentType) => {
    setAdjustmentType(type);
    setAdjustmentAmount("");
    setAdjustmentNote("");
    setAdjustmentSheet(true);
  };

  const saveAdjustment = async () => {
    if (!staffId || !instituteId) {
      showAlert(
        "Missing details",
        "Open this page from the teacher details screen.",
        "error",
      );
      return;
    }

    const parsed = Number(adjustmentAmount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      showAlert(
        "Invalid amount",
        "Enter a valid amount greater than ₹0.",
        "warning",
      );
      return;
    }

    const note = adjustmentNote.trim();
    if (!note) {
      showAlert(
        "Note required",
        `Add a brief reason for this ${
          adjustmentType === "addition" ? "bonus / addition" : "deduction"
        }.`,
        "warning",
      );
      return;
    }

    const roundedAmount = Math.round(parsed * 100) / 100;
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
            staff_id: staffId,
            period_start: periodStart,
            period_end: periodEnd,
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
          staff_id: staffId,
          period_start: periodStart,
          period_end: periodEnd,
          adjustment_type: adjustmentType,
          amount: roundedAmount,
          note,
        };
        nextList = [...adjustments, localItem];
      }

      setAdjustments(nextList);

      if (hasBaseBreakdown) {
        syncAmountWithAdjustments(nextList);
      } else if (!payoutId) {
        const currentVal = Number(amount || 0);
        const delta =
          adjustmentType === "addition" ? roundedAmount : -roundedAmount;
        setAmount(
          String(Math.max(0, Math.round((currentVal + delta) * 100) / 100)),
        );
      }

      setAdjustmentSheet(false);
    } catch (error: any) {
      showAlert(
        "Could not save adjustment",
        error?.message ?? "Please try again.",
        "error",
      );
    } finally {
      setSavingAdjustment(false);
    }
  };

  const deleteAdjustment = (item: SalaryAdjustment) => {
    showAlert(
      "Remove adjustment?",
      `Remove ${
        item.adjustment_type === "addition" ? "+" : "-"
      }${money(Number(item.amount))}${item.note ? ` (${item.note})` : ""}?`,
      "warning",
      async () => {
        try {
          if (
            adjustmentsTableSupported &&
            !String(item.id).startsWith("local-")
          ) {
            const { error } = await supabase
              .from("staff_salary_adjustments")
              .delete()
              .eq("id", item.id)
              .eq("staff_id", staffId);
            if (error) throw error;
          }

          const nextList = adjustments.filter((entry) => entry.id !== item.id);
          setAdjustments(nextList);

          if (hasBaseBreakdown) {
            syncAmountWithAdjustments(nextList);
          } else if (!payoutId) {
            const currentVal = Number(amount || 0);
            const revertDelta =
              item.adjustment_type === "addition"
                ? -Number(item.amount)
                : Number(item.amount);
            setAmount(
              String(
                Math.max(0, Math.round((currentVal + revertDelta) * 100) / 100),
              ),
            );
          }
        } catch (error: any) {
          showAlert(
            "Could not remove adjustment",
            error?.message ?? "Please try again.",
            "error",
          );
        }
      },
    );
  };

  const chooseProofImage = async () => {
    try {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        showAlert(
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
    } catch (error: any) {
      showAlert(
        "Unable to select image",
        error?.message ?? "Please try again.",
        "error",
      );
    }
  };

  // Sequential receipt number starting from 0001 (GDA-0001, GDA-0002, ...)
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
      // Fallback to first receipt number if query fails
    }
    return formatReceiptNumber(1);
  };

  const savePayout = async () => {
    const parsedAmount = Number(amount);
    if (!staffId || !instituteId) {
      showAlert(
        "Missing details",
        "Open this page from the teacher details screen.",
        "error",
      );
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      showAlert(
        "Invalid amount",
        "Enter a payout amount greater than ₹0.",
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
      if (!user) {
        throw new Error("Your session has expired. Please sign in again.");
      }

      let proofPath: string | null = null;
      if (proofImage && method !== "cash") {
        const fileNameExt = proofImage.fileName
          ?.split(".")
          .pop()
          ?.toLowerCase();
        const mimeExt = proofImage.mimeType?.split("/").pop()?.toLowerCase();
        const extension = (
          fileNameExt && /^[a-z0-9]+$/.test(fileNameExt)
            ? fileNameExt
            : mimeExt && /^[a-z0-9]+$/.test(mimeExt)
              ? mimeExt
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
        proofPath = `${instituteId}/${staffId}/${periodStart}/${Date.now()}.${extension}`;
        const { error: uploadError } = await supabase.storage
          .from("staff-salary-proofs")
          .upload(proofPath, imageBuffer, {
            contentType,
            upsert: false,
          });
        if (uploadError) {
          throw new Error(
            `Payment proof upload failed: ${uploadError.message}`,
          );
        }
      }

      const trimmedNote = description.trim();
      const adjustmentNote =
        adjustments.length > 0
          ? `Adjustments: ${adjustments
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

      const payload = {
        staff_id: staffId,
        institute_id: instituteId,
        amount: parsedAmount,
        paid_date: iso(paidDate),
        period_start: periodStart,
        period_end: periodEnd,
        note: finalNote,
        payment_method: method,
        created_by: user.id,
        ...(proofPath ? { proof_image_path: proofPath } : {}),
      };

      const result = payoutId
        ? await supabase
            .from("staff_payouts")
            .update({
              amount: payload.amount,
              paid_date: payload.paid_date,
              period_start: payload.period_start,
              period_end: payload.period_end,
              note: payload.note,
              payment_method: payload.payment_method,
              ...(proofPath ? { proof_image_path: proofPath } : {}),
            })
            .eq("id", payoutId)
            .eq("staff_id", staffId)
            .eq("institute_id", instituteId)
            .select("id")
            .single()
        : await supabase
            .from("staff_payouts")
            .insert(payload)
            .select("id")
            .single();

      if (result.error) {
        if (proofPath) {
          await supabase.storage
            .from("staff-salary-proofs")
            .remove([proofPath]);
        }
        throw new Error(`Payout database save failed: ${result.error.message}`);
      }

      const savedId = String(result.data?.id ?? payoutId ?? "");
      const sequentialReceiptNo = await resolveSequentialReceiptNumber(savedId);

      // Open the generated Official Paid Receipt image preview
      setReceiptData({
        receiptNo: sequentialReceiptNo,
        instituteName,
        instituteSubtitle,
        instituteLogoUrl,
        instituteStampUrl,
        staffName,
        monthTitle,
        paidDateLabel: paidDate.toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
          year: "numeric",
        }),
        paymentMethod: method,
        amount: parsedAmount,
        baseAmount: hasBaseBreakdown ? baseSalaryAmount : undefined,
        additions: totalAdditions,
        deductions: totalDeductions,
        attendance: attendanceCounts,
        note: finalNote,
        isEdit: Boolean(payoutId),
      });
    } catch (error: any) {
      showAlert(
        "Could not save payout",
        error?.message ??
          "An unexpected error occurred. Please check your storage bucket and database permissions, then try again.",
        "error",
      );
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
        showAlert(
          "Sharing unavailable",
          "Receipt image was generated, but sharing is not supported on this device.",
          "info",
        );
        return;
      }

      await Sharing.shareAsync(uri, {
        mimeType: "image/png",
        dialogTitle: `Salary Receipt ${receiptData?.receiptNo ?? ""} - ${staffName}`,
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

  const handleCloseReceipt = () => {
    setReceiptData(null);
    router.back();
  };

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor={PURPLE_DARK} />

      {/* Official Purple Gradient Header */}
      <LinearGradient
        colors={HEADER_GRADIENT}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.headerGradient}
      >
        <View style={styles.headerTopRow}>
          <Pressable
            onPress={() => router.back()}
            style={styles.backButton}
            accessibilityLabel="Go back"
          >
            <Feather name="arrow-left" size={21} color={WHITE} />
          </Pressable>

          <View style={styles.headerTextWrap}>
            <Text style={styles.headerTitle}>
              {payoutId ? "Edit Payout" : "Record Payout"}
            </Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {staffName} · {monthTitle}
            </Text>
          </View>

          <View style={styles.periodPill}>
            <Feather name="calendar" size={12} color={LAVENDER} />
            <Text style={styles.periodPillText}>
              {monthDate.toLocaleDateString("en-IN", { month: "short" })}
            </Text>
          </View>
        </View>
      </LinearGradient>

      {/* Keyboard-Aware Form Container */}
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 12}
      >
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Additions & Deductions Card */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <View style={styles.cardIconBadge}>
                <Feather name="sliders" size={17} color={PURPLE} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>Additions & Deductions</Text>
                <Text style={styles.cardSubtitle}>
                  Bonus or penalty for {monthTitle}
                </Text>
              </View>
            </View>

            <View style={styles.adjustActionRow}>
              <Pressable
                style={({ pressed }) => [
                  styles.addAdjustBtn,
                  pressed && { opacity: 0.85 },
                ]}
                onPress={() => openAdjustmentSheet("addition")}
                disabled={saving}
              >
                <View style={styles.addBtnIconCircle}>
                  <Feather name="plus" size={14} color={WHITE} />
                </View>
                <Text style={styles.addAdjustBtnText}>Add Amount</Text>
              </Pressable>

              <Pressable
                style={({ pressed }) => [
                  styles.deductAdjustBtn,
                  pressed && { opacity: 0.85 },
                ]}
                onPress={() => openAdjustmentSheet("deduction")}
                disabled={saving}
              >
                <View style={styles.deductBtnIconCircle}>
                  <Feather name="minus" size={14} color={WHITE} />
                </View>
                <Text style={styles.deductAdjustBtnText}>Deduct Amount</Text>
              </Pressable>
            </View>

            {loadingAdjustments ? (
              <View style={styles.skeletonWrap}>
                <View style={styles.skeletonLine} />
                <View style={[styles.skeletonLine, { width: "68%" }]} />
              </View>
            ) : adjustments.length === 0 ? (
              <View style={styles.emptyAdjustBox}>
                <Feather name="info" size={15} color={PURPLE} />
                <Text style={styles.emptyAdjustText}>
                  No bonus or deduction added yet. Tap above to adjust salary.
                </Text>
              </View>
            ) : (
              <View style={styles.adjustList}>
                {adjustments.map((item) => {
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
                      <View
                        style={[
                          styles.adjustItemIcon,
                          { backgroundColor: isAdd ? GREEN_BG : RED_BG },
                        ]}
                      >
                        <Feather
                          name={isAdd ? "trending-up" : "trending-down"}
                          size={15}
                          color={isAdd ? GREEN : RED}
                        />
                      </View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.adjustItemNote} numberOfLines={2}>
                          {item.note ||
                            (isAdd ? "Salary addition" : "Salary deduction")}
                        </Text>
                        <Text style={styles.adjustItemSub}>
                          {isAdd ? "Bonus / Addition" : "Penalty / Deduction"}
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
                        accessibilityLabel="Remove adjustment"
                      >
                        <Feather name="trash-2" size={14} color={RED} />
                      </Pressable>
                    </View>
                  );
                })}

                {hasBaseBreakdown && (
                  <View style={styles.adjustSummaryBar}>
                    <Feather name="layers" size={13} color={PURPLE} />
                    <Text style={styles.adjustSummaryText}>
                      Base: {money(baseSalaryAmount)}
                      {totalAdditions > 0
                        ? ` · +${money(totalAdditions)}`
                        : ""}
                      {totalDeductions > 0
                        ? ` · -${money(totalDeductions)}`
                        : ""}
                      {alreadyPaid > 0
                        ? ` · Paid: -${money(alreadyPaid)}`
                        : ""}
                    </Text>
                  </View>
                )}
              </View>
            )}
          </View>

          {/* Payout Details Card */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <View style={styles.cardIconBadge}>
                <Feather name="credit-card" size={17} color={PURPLE} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>Payout Details</Text>
                <Text style={styles.cardSubtitle}>
                  Enter final amount and payment mode
                </Text>
              </View>
            </View>

            <Text style={styles.fieldLabel}>Payable Amount</Text>
            <View style={styles.amountBox}>
              <View style={styles.rupeeBadge}>
                <Text style={styles.rupee}>₹</Text>
              </View>
              <TextInput
                value={amount}
                onChangeText={setAmount}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor="#A0AEC0"
                style={styles.amountInput}
              />
            </View>

            <Text style={styles.fieldLabel}>Description / Note (optional)</Text>
            <View style={styles.inputWithIcon}>
              <Feather
                name="file-text"
                size={17}
                color={PURPLE}
                style={{ marginRight: 10 }}
              />
              <TextInput
                value={description}
                onChangeText={setDescription}
                placeholder="e.g. Monthly salary, Diwali bonus"
                placeholderTextColor="#A0AEC0"
                style={styles.flexInput}
                maxLength={250}
              />
            </View>

            <Text style={styles.fieldLabel}>Payment Method</Text>
            <View style={styles.methodsRow}>
              {PAYMENT_METHODS.map((item) => {
                const selected = method === item.key;
                return (
                  <Pressable
                    key={item.key}
                    onPress={() => setMethod(item.key)}
                    style={[
                      styles.methodButton,
                      selected && styles.methodButtonSelected,
                    ]}
                  >
                    <Feather
                      name={item.icon}
                      size={16}
                      color={selected ? WHITE : PURPLE}
                    />
                    <Text
                      style={[
                        styles.methodText,
                        selected && styles.methodTextSelected,
                      ]}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {method !== "cash" ? (
              <View style={styles.proofSection}>
                <View style={styles.proofHeaderRow}>
                  <Feather name="image" size={15} color={PURPLE} />
                  <Text style={styles.proofTitle}>
                    Payment Screenshot / Proof (optional)
                  </Text>
                </View>

                <Pressable
                  style={styles.uploadButton}
                  onPress={() => void chooseProofImage()}
                  disabled={saving}
                >
                  <Feather name="upload-cloud" size={18} color={PURPLE} />
                  <Text style={styles.uploadButtonText}>
                    {proofImage
                      ? "Change Screenshot"
                      : "Upload Screenshot or Receipt"}
                  </Text>
                </Pressable>

                {proofImage || existingProofUri ? (
                  <View style={styles.proofPreviewRow}>
                    <Image
                      source={{
                        uri: proofImage?.uri ?? existingProofUri ?? undefined,
                      }}
                      style={styles.proofPreview}
                      resizeMode="cover"
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.proofFileName} numberOfLines={2}>
                        {proofImage?.fileName ||
                          (existingProofPath
                            ? existingProofPath.split("/").pop()
                            : "Payment screenshot selected")}
                      </Text>
                      {proofImage ? (
                        <Pressable
                          onPress={() => setProofImage(null)}
                          disabled={saving}
                        >
                          <Text style={styles.removeProof}>
                            Remove selected image
                          </Text>
                        </Pressable>
                      ) : (
                        <Text style={styles.proofHint}>
                          Saved proof attached. Select above to replace.
                        </Text>
                      )}
                    </View>
                  </View>
                ) : (
                  <Text style={styles.proofHint}>
                    {loadingExistingProof
                      ? "Loading saved payment proof..."
                      : "Attach a UPI transaction screenshot or bank transfer slip."}
                  </Text>
                )}
              </View>
            ) : null}

            <Text style={styles.fieldLabel}>Payment Date</Text>
            <Pressable
              style={styles.dateButton}
              onPress={() => setDatePickerOpen(true)}
            >
              <View style={styles.dateIconBadge}>
                <Feather name="calendar" size={17} color={PURPLE} />
              </View>
              <Text style={styles.dateText}>
                {paidDate.toLocaleDateString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                })}
              </Text>
              <Feather name="chevron-down" size={20} color={TEXT_MUTED} />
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
          </View>
        </ScrollView>

        {/* Bottom Sticky Action Bar */}
        <View style={styles.bottomBar}>
          <Pressable
            disabled={saving}
            onPress={() => void savePayout()}
            style={({ pressed }) => [
              styles.saveButton,
              pressed && { opacity: 0.92 },
              saving && { opacity: 0.65 },
            ]}
          >
            {saving ? (
              <ActivityIndicator color={WHITE} />
            ) : (
              <View style={styles.saveButtonInner}>
                <Feather name="check-circle" size={19} color={LAVENDER} />
                <Text style={styles.saveButtonText}>
                  {payoutId
                    ? "Update Payout & Receipt"
                    : "Save Payout & Generate Receipt"}
                </Text>
              </View>
            )}
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      {/* Add / Deduct Salary Adjustment Bottom Sheet (Keyboard Safe) */}
      <Modal
        visible={adjustmentSheet}
        transparent
        animationType="slide"
        onRequestClose={() => !savingAdjustment && setAdjustmentSheet(false)}
      >
        <KeyboardAvoidingView
          style={styles.sheetOverlay}
          behavior={Platform.OS === "ios" ? "padding" : "height"}
        >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => !savingAdjustment && setAdjustmentSheet(false)}
          />
          <View style={styles.sheet}>
            <View style={styles.sheetHandle} />

            <View style={styles.modalHeader}>
              <View style={styles.modalHeaderIcon}>
                <Feather
                  name={
                    adjustmentType === "addition"
                      ? "plus-circle"
                      : "minus-circle"
                  }
                  size={20}
                  color={PURPLE}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>
                  {adjustmentType === "addition"
                    ? "Add Salary Amount"
                    : "Deduct Salary Amount"}
                </Text>
                <Text style={styles.modalSub}>
                  {staffName} · {monthTitle}
                </Text>
              </View>
              <Pressable
                style={styles.modalCloseBtn}
                onPress={() => setAdjustmentSheet(false)}
                disabled={savingAdjustment}
              >
                <Feather name="x" size={18} color={TEXT_DARK} />
              </Pressable>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.modalFieldLabel}>Adjustment Type</Text>
              <View style={styles.typeToggleRow}>
                <Pressable
                  style={[
                    styles.typeOption,
                    adjustmentType === "addition" && styles.typeOptionAddActive,
                  ]}
                  onPress={() => setAdjustmentType("addition")}
                  disabled={savingAdjustment}
                >
                  <Feather
                    name="plus-circle"
                    size={16}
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
                  disabled={savingAdjustment}
                >
                  <Feather
                    name="minus-circle"
                    size={16}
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

              <Text style={styles.modalFieldLabel}>Amount (₹)</Text>
              <View style={styles.modalInputRow}>
                <Text style={styles.modalRupee}>₹</Text>
                <TextInput
                  value={adjustmentAmount}
                  onChangeText={setAdjustmentAmount}
                  keyboardType="decimal-pad"
                  placeholder="Enter amount (e.g. 500)"
                  placeholderTextColor="#A0AEC0"
                  style={styles.modalFlexInput}
                  editable={!savingAdjustment}
                  autoFocus
                />
              </View>

              <Text style={styles.modalFieldLabel}>Reason / Note</Text>
              <TextInput
                value={adjustmentNote}
                onChangeText={setAdjustmentNote}
                placeholder={
                  adjustmentType === "addition"
                    ? "e.g., Extra classes, exam duty bonus, festival allowance"
                    : "e.g., Late arrival deduction, advance recovery"
                }
                placeholderTextColor="#A0AEC0"
                style={[styles.modalInput, styles.modalNotesInput]}
                multiline
                editable={!savingAdjustment}
              />

              <Pressable
                disabled={savingAdjustment}
                style={[
                  styles.modalConfirmBtn,
                  savingAdjustment && { opacity: 0.6 },
                ]}
                onPress={() => void saveAdjustment()}
              >
                {savingAdjustment ? (
                  <ActivityIndicator color={WHITE} />
                ) : (
                  <View style={styles.modalConfirmInner}>
                    <Feather name="check" size={18} color={WHITE} />
                    <Text style={styles.modalConfirmText}>
                      {adjustmentType === "addition"
                        ? "Confirm Addition"
                        : "Confirm Deduction"}
                    </Text>
                  </View>
                )}
              </Pressable>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Official Professional Paid Salary Receipt Image Modal */}
      <Modal
        visible={Boolean(receiptData)}
        transparent
        animationType="fade"
        onRequestClose={handleCloseReceipt}
      >
        <View style={styles.receiptOverlay}>
          <ScrollView
            contentContainerStyle={styles.receiptScrollContainer}
            showsVerticalScrollIndicator={false}
          >
            {receiptData ? (
              <View style={styles.receiptModalWrapper}>
                {/* Capturable Official Receipt Image Card */}
                <View
                  ref={receiptViewRef}
                  collapsable={false}
                  style={styles.receiptCard}
                >
                  {/* Official Gradient Header with Dynamic Institute Logo from Database */}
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
                    {/* Official PAID Seal + Salary Month */}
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

                    {/* Employee & Payment Info Box */}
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

                    {/* Attendance Summary Grid: Present, Absent, Holiday */}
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

                    {/* Earnings & Deductions Breakdown */}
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

                {/* Receipt Action Buttons */}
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
                    onPress={handleCloseReceipt}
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

      <AppAlert {...alert} onCancel={closeAlert} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },

  /* Header */
  headerGradient: {
    paddingTop: Platform.OS === "android" ? 36 : 52,
    paddingBottom: 20,
    paddingHorizontal: 18,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
  },
  headerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.24)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTextWrap: { flex: 1 },
  headerTitle: {
    fontSize: 20,
    fontWeight: "800",
    color: WHITE,
  },
  headerSubtitle: {
    fontSize: 12,
    fontWeight: "600",
    color: LAVENDER,
    marginTop: 2,
  },
  periodPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.24)",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 11,
  },
  periodPillText: {
    color: WHITE,
    fontSize: 12,
    fontWeight: "800",
  },

  content: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 32,
    gap: 14,
  },

  /* Cards */
  card: {
    backgroundColor: WHITE,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 16,
    shadowColor: PURPLE_DARK,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    marginBottom: 14,
  },
  cardIconBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: LAVENDER_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: "800",
    color: TEXT_DARK,
  },
  cardSubtitle: {
    fontSize: 12,
    color: TEXT_MUTED,
    marginTop: 1,
  },

  /* Add / Deduct Action Buttons */
  adjustActionRow: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 12,
  },
  addAdjustBtn: {
    flex: 1,
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#ECFDF5",
    borderWidth: 1.5,
    borderColor: "#A7F3D0",
    borderRadius: 14,
    paddingHorizontal: 12,
  },
  addBtnIconCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: GREEN,
    alignItems: "center",
    justifyContent: "center",
  },
  addAdjustBtnText: {
    color: GREEN,
    fontSize: 13,
    fontWeight: "800",
  },
  deductAdjustBtn: {
    flex: 1,
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#FEF2F2",
    borderWidth: 1.5,
    borderColor: "#FECACA",
    borderRadius: 14,
    paddingHorizontal: 12,
  },
  deductBtnIconCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: RED,
    alignItems: "center",
    justifyContent: "center",
  },
  deductAdjustBtnText: {
    color: RED,
    fontSize: 13,
    fontWeight: "800",
  },

  /* Skeleton Loader */
  skeletonWrap: { gap: 8, paddingVertical: 4 },
  skeletonLine: {
    height: 14,
    width: "92%",
    borderRadius: 7,
    backgroundColor: LAVENDER_SOFT,
  },

  emptyAdjustBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: "#F8F7FF",
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  emptyAdjustText: {
    flex: 1,
    fontSize: 12,
    color: TEXT_MUTED,
    lineHeight: 17,
  },
  adjustList: { gap: 8 },
  adjustItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 11,
    borderRadius: 13,
    borderWidth: 1,
  },
  adjustItemIcon: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  adjustItemNote: {
    fontSize: 13,
    fontWeight: "700",
    color: TEXT_DARK,
  },
  adjustItemSub: {
    fontSize: 11,
    color: TEXT_MUTED,
    marginTop: 1,
  },
  adjustItemAmount: {
    fontSize: 14,
    fontWeight: "800",
  },
  adjustItemDelete: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: "#F3E8E8",
    alignItems: "center",
    justifyContent: "center",
  },
  adjustSummaryBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 4,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: BORDER,
  },
  adjustSummaryText: {
    flex: 1,
    fontSize: 11,
    fontWeight: "700",
    color: TEXT_MUTED,
  },

  /* Form Fields */
  fieldLabel: {
    fontSize: 13,
    fontWeight: "700",
    color: TEXT_DARK,
    marginBottom: 8,
    marginTop: 14,
  },
  amountBox: {
    height: 58,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: LAVENDER,
    backgroundColor: "#FAF8FF",
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
  },
  rupeeBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: LAVENDER_SOFT,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  rupee: { fontSize: 18, fontWeight: "800", color: PURPLE },
  amountInput: {
    flex: 1,
    fontSize: 21,
    fontWeight: "800",
    color: TEXT_DARK,
  },
  inputWithIcon: {
    minHeight: 52,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: BORDER,
    backgroundColor: WHITE,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
  },
  flexInput: {
    flex: 1,
    fontSize: 15,
    color: TEXT_DARK,
    paddingVertical: 10,
  },
  methodsRow: { flexDirection: "row", gap: 10 },
  methodButton: {
    flex: 1,
    height: 50,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: BORDER,
    backgroundColor: WHITE,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  methodButtonSelected: {
    backgroundColor: PURPLE,
    borderColor: PURPLE,
  },
  methodText: { fontSize: 14, fontWeight: "700", color: TEXT_DARK },
  methodTextSelected: { color: WHITE },

  proofSection: {
    marginTop: 14,
    padding: 13,
    borderRadius: 15,
    backgroundColor: "#F8F6FF",
    borderWidth: 1,
    borderColor: BORDER,
  },
  proofHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    marginBottom: 10,
  },
  proofTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: TEXT_DARK,
  },
  uploadButton: {
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: LAVENDER,
    backgroundColor: WHITE,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 12,
  },
  uploadButtonText: { color: PURPLE, fontSize: 13, fontWeight: "800" },
  proofPreviewRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    marginTop: 12,
  },
  proofPreview: {
    width: 66,
    height: 66,
    borderRadius: 11,
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: BORDER,
  },
  proofFileName: { color: TEXT_DARK, fontSize: 13, fontWeight: "700" },
  removeProof: {
    color: RED,
    fontSize: 12,
    fontWeight: "800",
    marginTop: 6,
  },
  proofHint: {
    color: TEXT_MUTED,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 8,
  },

  dateButton: {
    height: 54,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: BORDER,
    backgroundColor: WHITE,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    gap: 11,
  },
  dateIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: LAVENDER_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },
  dateText: { flex: 1, fontSize: 15, fontWeight: "700", color: TEXT_DARK },

  /* Sticky Bottom Bar */
  bottomBar: {
    backgroundColor: WHITE,
    borderTopWidth: 1,
    borderTopColor: BORDER,
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: Platform.OS === "ios" ? 26 : 16,
  },
  saveButton: {
    height: 54,
    borderRadius: 16,
    backgroundColor: PURPLE,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: PURPLE,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 4,
  },
  saveButtonInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  saveButtonText: { fontSize: 16, fontWeight: "800", color: WHITE },

  /* Bottom Sheet Modal */
  sheetOverlay: {
    flex: 1,
    backgroundColor: "rgba(31, 41, 55, 0.52)",
    justifyContent: "flex-end",
  },
  sheet: {
    backgroundColor: BG,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: Platform.OS === "ios" ? 30 : 20,
    maxHeight: "88%",
  },
  sheetHandle: {
    width: 42,
    height: 5,
    borderRadius: 5,
    backgroundColor: LAVENDER,
    alignSelf: "center",
    marginBottom: 14,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 14,
  },
  modalHeaderIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: LAVENDER_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "900",
    color: TEXT_DARK,
  },
  modalSub: {
    fontSize: 12,
    color: TEXT_MUTED,
    marginTop: 2,
  },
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
  modalFieldLabel: {
    fontSize: 13,
    fontWeight: "700",
    color: TEXT_DARK,
    marginBottom: 7,
    marginTop: 4,
  },
  typeToggleRow: {
    flexDirection: "row",
    gap: 10,
    marginBottom: 14,
  },
  typeOption: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: BORDER,
    backgroundColor: WHITE,
  },
  typeOptionAddActive: {
    backgroundColor: GREEN,
    borderColor: GREEN,
  },
  typeOptionDeductActive: {
    backgroundColor: RED,
    borderColor: RED,
  },
  typeOptionText: {
    fontSize: 13,
    fontWeight: "800",
    color: TEXT_DARK,
  },
  modalInputRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: WHITE,
    borderWidth: 1.5,
    borderColor: LAVENDER,
    borderRadius: 14,
    height: 50,
    paddingHorizontal: 14,
    marginBottom: 14,
  },
  modalRupee: {
    fontSize: 18,
    fontWeight: "800",
    color: PURPLE,
    marginRight: 8,
  },
  modalFlexInput: {
    flex: 1,
    fontSize: 16,
    fontWeight: "700",
    color: TEXT_DARK,
  },
  modalInput: {
    backgroundColor: WHITE,
    borderWidth: 1.5,
    borderColor: BORDER,
    borderRadius: 14,
    minHeight: 48,
    paddingHorizontal: 14,
    color: TEXT_DARK,
    fontSize: 14,
    marginBottom: 16,
  },
  modalNotesInput: {
    minHeight: 74,
    paddingTop: 12,
    textAlignVertical: "top",
  },
  modalConfirmBtn: {
    minHeight: 52,
    borderRadius: 15,
    backgroundColor: PURPLE,
    alignItems: "center",
    justifyContent: "center",
  },
  modalConfirmInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  modalConfirmText: {
    fontSize: 15,
    fontWeight: "800",
    color: WHITE,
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
  },
  stampImage: {
    width: "100%",
    height: "100%",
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
});