import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { Feather, FontAwesome5, Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as Notifications from "expo-notifications";
import { LinearGradient } from "expo-linear-gradient";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import AppLoadingScreen from "../../components/AppLoadingScreen";
import { supabase } from "../../lib/supabase";

const PURPLE = "#611CD0";
const PURPLE_DARK = "#44109D";
const NAVY = "#241344";
const BLUE = PURPLE;
const BG = "#F3F3FF";
const MUTED = "#718096";
const WHITE = "#FFFFFF";
const BORDER = "#E8E3F5";
const PINK = "#E94D88";
const PINK_DARK = "#C82D69";
const PINK_SOFT = "#FCE8F1";
const HEADER_GRADIENT = ["#D93877", "#8B1EC4", PURPLE_DARK] as const;

type Teacher = {
  id: string;
  user_id: string;
  institute_id: string;
  full_name: string;
  phone: string | null;
  role: string;
  permissions: Record<string, boolean> | null;
  staff_id: string | null;
};

type Institute = {
  id: string;
  name: string | null;
  logo_url: string | null;
  slogan?: string | null;
};

type SocialLinkItem = {
  id: string;
  platform: string;
  url: string;
  is_active: boolean;
};

type BatchAttendanceSummary = {
  id: string;
  name: string;
  present: number;
  total: number;
};

type AttendanceRow = Record<string, unknown>;

type BatchAttendanceState = {
  topBatches: BatchAttendanceSummary[];
  totalPresent: number;
  totalTracked: number;
};

type TodayScheduleItem = {
  id: string;
  subject: string;
  classBatch: string;
  time: string;
};

type SelfStatusType = "present" | "absent" | "holiday" | "not_marked";

type TeacherSelfSummary = {
  monthSalary: number;
  monthPresentDays: number;
  todayStatus: SelfStatusType;
};

type ModuleItem = {
  title: string;
  label?: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  bgTint: string;
  permission?: string;
};

const MODULES: ModuleItem[] = [
  {
    title: "Attendance",
    icon: "checkmark-done-circle",
    color: "#611CD0",
    bgTint: "#EFE7FF",
    permission: "attendance",
  },
  {
    title: "Students",
    icon: "people",
    color: "#0D9488",
    bgTint: "#E6F7F5",
    permission: "students",
  },
  {
    title: "Timetable",
    icon: "time",
    color: "#7C3AED",
    bgTint: "#F1EAFF",
  },
  {
    title: "Chat",
    icon: "chatbubble",
    color: "#00901d",
    bgTint: "#E4F7E8",
  },
  {
    title: "My Salary",
    icon: "wallet",
    color: "#15803D",
    bgTint: "#E8F7EE",
  },
  {
    title: "Exams",
    icon: "document-text",
    color: "#E11D48",
    bgTint: "#FFEBEF",
    permission: "exams",
  },
  {
    title: "Notices",
    icon: "notifications",
    color: "#4F46E5",
    bgTint: "#ECEBFF",
    permission: "notices",
  },
  {
    title: "Books",
    icon: "library",
    color: "#2563EB",
    bgTint: "#E9F1FF",
  },
  {
    title: "Teachers",
    icon: "school",
    color: "#0891B2",
    bgTint: "#E6F6FA",
  },
  {
    title: "My Attendance",
    label: "Self Attend.",
    icon: "calendar",
    color: "#9333EA",
    bgTint: "#F4E8FF",
  },
  {
    title: "Birthdays",
    icon: "gift",
    color: PINK,
    bgTint: PINK_SOFT,
  },
  {
    title: "WhatsApp Groups",
    label: "Groups",
    icon: "logo-whatsapp",
    color: "#16A34A",
    bgTint: "#E7F8ED",
  },
];

type Tab = "Home" | "Students" | "Attendance" | "Timetable" | "Profile";

function getLocalDateString(now = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function normalizeDateKey(val: unknown): string {
  if (!val) return "";
  return String(val).slice(0, 10);
}

function isPresentStatus(val: unknown): boolean {
  const s = String(val ?? "")
    .trim()
    .toLowerCase();
  return s === "present" || s === "late" || s === "p" || s === "half_day";
}

function parseSelfStatus(val: unknown): SelfStatusType {
  const s = String(val ?? "")
    .trim()
    .toLowerCase();
  if (s === "present" || s === "late" || s === "p" || s === "half_day") {
    return "present";
  }
  if (s === "absent" || s === "a") return "absent";
  if (s === "holiday" || s === "h" || s === "leave") return "holiday";
  return "not_marked";
}

function formatRupeesCompact(value: number): string {
  return `₹${Math.round(Math.max(0, value)).toLocaleString("en-IN")}`;
}

function formatShortTime(raw?: string | null): string {
  if (!raw) return "--:--";
  const cleaned = raw.trim();
  const match = /^(\d{1,2}):(\d{2})/.exec(cleaned);
  if (!match) return cleaned.slice(0, 8);
  let hour = Number(match[1]);
  const minute = match[2];
  const suffix = hour >= 12 ? "PM" : "AM";
  hour = hour % 12 || 12;
  return `${hour}:${minute} ${suffix}`;
}

function matchesTodayWeekday(rawDay: unknown, now = new Date()): boolean {
  if (rawDay === null || rawDay === undefined || String(rawDay).trim() === "") {
    return true;
  }
  const str = String(rawDay).trim().toLowerCase();
  const longName = now
    .toLocaleDateString("en-US", { weekday: "long" })
    .toLowerCase();
  const shortName = now
    .toLocaleDateString("en-US", { weekday: "short" })
    .toLowerCase();
  const jsDay = now.getDay(); // 0=Sun..6=Sat
  const isoDay = jsDay === 0 ? 7 : jsDay; // 1=Mon..7=Sun

  return (
    str === longName ||
    str === shortName ||
    str.startsWith(shortName) ||
    str === String(jsDay) ||
    str === String(isoDay)
  );
}

function summarizeTopTwoBatches(
  batches: { id: string; name: string }[],
  rows: AttendanceRow[],
): BatchAttendanceState {
  const topBatches = batches.slice(0, 2).map((batch) => {
    const batchRows = rows.filter((row) => {
      const bId = String(row.batch_id ?? row.batchId ?? "");
      return bId === batch.id;
    });

    const trackedStudents = new Set<string>();
    const presentStudents = new Set<string>();

    for (const row of batchRows) {
      const studentId = String(row.student_id ?? row.studentId ?? "");
      if (!studentId) continue;
      trackedStudents.add(studentId);
      if (isPresentStatus(row.status ?? row.attendance_status)) {
        presentStudents.add(studentId);
      }
    }

    return {
      id: batch.id,
      name: batch.name,
      present: presentStudents.size,
      total: trackedStudents.size,
    };
  });

  // Fallback if attendance rows exist for today without batch_id set
  const unassignedRows = rows.filter(
    (row) => !String(row.batch_id ?? row.batchId ?? ""),
  );
  let extraPresent = 0;
  let extraTracked = 0;
  if (unassignedRows.length > 0 && topBatches.length === 0) {
    const tracked = new Set<string>();
    const present = new Set<string>();
    for (const row of unassignedRows) {
      const sId = String(row.student_id ?? row.studentId ?? "");
      if (!sId) continue;
      tracked.add(sId);
      if (isPresentStatus(row.status ?? row.attendance_status)) {
        present.add(sId);
      }
    }
    extraPresent = present.size;
    extraTracked = tracked.size;
  }

  return {
    topBatches,
    totalPresent:
      topBatches.reduce((sum, b) => sum + b.present, 0) + extraPresent,
    totalTracked:
      topBatches.reduce((sum, b) => sum + b.total, 0) + extraTracked,
  };
}

function buildTodaySchedule(
  rawEntries: Record<string, unknown>[],
  activeBatches: { id: string; name: string }[],
  activeClasses: { id: string; name: string }[],
): TodayScheduleItem[] {
  const items: TodayScheduleItem[] = rawEntries.slice(0, 6).map((entry, idx) => {
    const fallbackBatch =
      activeBatches[idx % Math.max(activeBatches.length, 1)]?.name ?? "Batch";
    const fallbackClass =
      activeClasses[idx % Math.max(activeClasses.length, 1)]?.name ?? "";

    const subjectName = String(
      entry.subject_name ?? entry.subject ?? entry.title ?? "",
    ).trim();
    const className = String(entry.class_name ?? "").trim();
    const batchName = String(entry.batch_name ?? "").trim();
    const startTime = (entry.start_time ?? entry.startTime ?? null) as
      | string
      | null;
    const endTime = (entry.end_time ?? entry.endTime ?? null) as
      | string
      | null;

    const classBatchLabel =
      className && batchName
        ? `${className} · ${batchName}`
        : batchName ||
          className ||
          `${fallbackClass}${fallbackClass ? " · " : ""}${fallbackBatch}`;

    const timeLabel = startTime
      ? endTime
        ? `${formatShortTime(startTime)}-${formatShortTime(endTime)}`
        : formatShortTime(startTime)
      : "Scheduled";

    return {
      id: String(entry.id ?? `slot-${idx}`),
      subject: subjectName || "Class Session",
      classBatch: classBatchLabel,
      time: timeLabel,
    };
  });

  const minBatches = Math.min(2, activeBatches.length);
  for (let i = 0; i < minBatches && items.length < 6; i += 1) {
    const b = activeBatches[i];
    if (!items.some((it) => it.classBatch.includes(b.name))) {
      items.push({
        id: `batch-slot-${b.id}`,
        subject: "Session",
        classBatch: b.name,
        time: "Batch",
      });
    }
  }

  for (let i = 0; i < activeClasses.length && items.length < 6; i += 1) {
    const c = activeClasses[i];
    if (!items.some((it) => it.classBatch.includes(c.name))) {
      items.push({
        id: `class-slot-${c.id}`,
        subject: "Period",
        classBatch: c.name,
        time: "Class",
      });
    }
  }

  return items.slice(0, 6);
}

function normalizeExternalUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function getSocialStyle(platform: string) {
  switch (platform.trim().toLowerCase()) {
    case "youtube":
      return { color: "#DC2626", bg: "#FEE2E2" };
    case "instagram":
      return { color: "#D946EF", bg: "#FAE8FF" };
    case "whatsapp_channel":
    case "whatsapp":
      return { color: "#16A34A", bg: "#DCFCE7" };
    case "telegram":
      return { color: "#0284C7", bg: "#E0F2FE" };
    case "facebook":
      return { color: "#2563EB", bg: "#DBEAFE" };
    case "x":
    case "twitter":
      return { color: NAVY, bg: "#F3F4F6" };
    default:
      return { color: PINK_DARK, bg: PINK_SOFT };
  }
}

function SocialFooterIcon({
  platform,
  color,
}: {
  platform: string;
  color: string;
}) {
  switch (platform.trim().toLowerCase()) {
    case "youtube":
      return <FontAwesome5 name="youtube" size={17} color={color} />;
    case "instagram":
      return <FontAwesome5 name="instagram" size={17} color={color} />;
    case "whatsapp_channel":
    case "whatsapp":
      return <FontAwesome5 name="whatsapp" size={17} color={color} />;
    case "telegram":
      return <FontAwesome5 name="telegram" size={17} color={color} />;
    case "facebook":
      return <FontAwesome5 name="facebook" size={17} color={color} />;
    case "x":
    case "twitter":
      return <FontAwesome5 name="twitter" size={16} color={color} />;
    default:
      return <Feather name="globe" size={16} color={color} />;
  }
}

async function resolveStoredImage(
  value: string | null,
  bucket: string,
): Promise<string | null> {
  if (!value?.trim()) return null;

  const raw = value.trim();

  if (/^https?:\/\//i.test(raw) && !raw.includes("/storage/v1/object/")) {
    return raw;
  }

  if (raw.startsWith("data:image/")) return raw;

  const publicMarker = `/storage/v1/object/public/${bucket}/`;
  const signMarker = `/storage/v1/object/sign/${bucket}/`;
  const authenticatedMarker = `/storage/v1/object/authenticated/${bucket}/`;

  if (raw.includes(publicMarker)) {
    return raw;
  }

  let objectPath = raw;

  const privateMarker = [signMarker, authenticatedMarker].find((marker) =>
    raw.includes(marker),
  );

  if (privateMarker) {
    objectPath = raw
      .slice(raw.indexOf(privateMarker) + privateMarker.length)
      .split("?")[0];
  } else if (raw.includes("/storage/v1/object/")) {
    console.warn(
      `[teacher-dashboard] Storage URL does not match bucket "${bucket}":`,
      raw,
    );
    return null;
  }

  objectPath = objectPath
    .split("?")[0]
    .replace(/^\/+/, "")
    .replace(new RegExp(`^${bucket}/`), "");

  objectPath = objectPath
    .split("/")
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    })
    .join("/");

  if (!objectPath) return null;

  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(objectPath, 60 * 60);

  if (!error && data?.signedUrl) {
    return data.signedUrl;
  }

  const { data: pubData } = supabase.storage.from(bucket).getPublicUrl(objectPath);
  if (pubData?.publicUrl) {
    return pubData.publicUrl;
  }

  console.warn(
    `[teacher-dashboard] Storage URL failed for ${bucket}/${objectPath}:`,
    error?.message ?? "No signed URL returned",
  );

  return null;
}

async function findInstituteLogo(
  instituteId: string,
  storedLogo: string | null,
) {
  const stored = await resolveStoredImage(storedLogo, "institute-assets");
  if (stored) return stored;

  try {
    const { data, error } = await supabase.storage
      .from("institute-assets")
      .list(instituteId, {
        limit: 100,
        sortBy: { column: "created_at", order: "desc" },
      });

    if (error) throw error;

    const logo = (data ?? []).find(
      (item) =>
        item.id &&
        /\.(png|jpg|jpeg|webp)$/i.test(item.name) &&
        /logo|brand|institute/i.test(item.name),
    );

    if (!logo) return null;

    return await resolveStoredImage(
      `${instituteId}/${logo.name}`,
      "institute-assets",
    );
  } catch (error) {
    console.warn("[teacher-dashboard] Could not find institute logo:", error);
    return null;
  }
}

function formatFieldLabel(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatFieldValue(value: unknown): string {
  if (value === null || value === undefined || value === "")
    return "Not provided";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export default function TeacherDashboard() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const [teacher, setTeacher] = useState<Teacher | null>(null);
  const [institute, setInstitute] = useState<Institute | null>(null);
  const [socialLinks, setSocialLinks] = useState<SocialLinkItem[]>([]);
  const [batchAttendance, setBatchAttendance] = useState<BatchAttendanceState>({
    topBatches: [],
    totalPresent: 0,
    totalTracked: 0,
  });
  const [todaySchedule, setTodaySchedule] = useState<TodayScheduleItem[]>([]);
  const [selfSummary, setSelfSummary] = useState<TeacherSelfSummary>({
    monthSalary: 0,
    monthPresentDays: 0,
    todayStatus: "not_marked",
  });
  const [teacherPhoto, setTeacherPhoto] = useState<string | null>(null);
  const [photoModalVisible, setPhotoModalVisible] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [instituteLogo, setInstituteLogo] = useState<string | null>(null);
  const [todayBirthdays, setTodayBirthdays] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [notificationBlocked, setNotificationBlocked] = useState(false);
  const [notificationNeedsSettings, setNotificationNeedsSettings] =
    useState(false);
  const [notificationBusy, setNotificationBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>("Home");

  const hasLoadedOnceRef = useRef(false);
  const cardAnim = useRef(new Animated.Value(0)).current;
  const statusPulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.timing(cardAnim, {
      toValue: 1,
      duration: 420,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(statusPulse, {
          toValue: 1.04,
          duration: 1100,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(statusPulse, {
          toValue: 1,
          duration: 1100,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [cardAnim, statusPulse]);

  const ensureTeacherNotifications = useCallback(async (instituteId: string) => {
    setNotificationBusy(true);
    setNotificationBlocked(false);
    setNotificationNeedsSettings(false);

    try {
      if (Platform.OS === "android") {
        await Notifications.setNotificationChannelAsync("default", {
          name: "General Notifications",
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 250, 250, 250],
          sound: "default",
        });
      }

      let permission = await Notifications.getPermissionsAsync();

      if (!permission.granted && permission.canAskAgain) {
        permission = await Notifications.requestPermissionsAsync();
      }

      if (!permission.granted) {
        setNotificationNeedsSettings(!permission.canAskAgain);
        setNotificationBlocked(true);
        return false;
      }

      const { registerTeacherPushNotifications } =
        await import("../../lib/pushNotifications");

      const registered = await registerTeacherPushNotifications(instituteId);

      if (!registered) {
        console.warn(
          "[teacher-dashboard] Notification permission is granted, but push-token registration did not complete.",
        );
      }

      return true;
    } catch (error) {
      console.error("[teacher-dashboard] Notification setup failed:", error);
      setNotificationBlocked(true);
      setNotificationNeedsSettings(false);
      return false;
    } finally {
      setNotificationBusy(false);
    }
  }, []);

  const loadDashboard = useCallback(
    async (showFullScreenLoader = false) => {
      if (showFullScreenLoader && !hasLoadedOnceRef.current) {
        setLoading(true);
      }
      setErrorMessage("");

      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
          router.replace("/teacher/teacher-login" as never);
          return;
        }

        const { data: member, error: memberError } = await supabase
          .from("institute_team_members")
          .select(
            "id,user_id,institute_id,full_name,phone,role,permissions,is_active,staff_id",
          )
          .eq("user_id", user.id)
          .eq("role", "teacher")
          .eq("is_active", true)
          .maybeSingle();

        if (memberError) throw memberError;

        if (!member) {
          setTeacher(null);
          setSocialLinks([]);
          setBatchAttendance({
            topBatches: [],
            totalPresent: 0,
            totalTracked: 0,
          });
          setTodaySchedule([]);
          setErrorMessage(
            "No active teacher profile is linked to this login. Please contact your institute owner.",
          );
          return;
        }

        const notificationsReady = await ensureTeacherNotifications(
          member.institute_id,
        );
        if (!notificationsReady) {
          setTeacher(null);
          return;
        }

        const now = new Date();
        const todayIso = getLocalDateString(now);
        const monthStartIso = getLocalDateString(
          new Date(now.getFullYear(), now.getMonth(), 1),
        );
        const nextMonthStartIso = getLocalDateString(
          new Date(now.getFullYear(), now.getMonth() + 1, 1),
        );

        const staffFilterId = member.staff_id || member.id;

        const [
          instituteResponse,
          staffResponse,
          timetableResponse,
          dobResponse,
          socialResponse,
          activeBatchesResponse,
          activeClassesResponse,
          attendanceResponse,
          salaryResponse,
          staffAttendanceResponse,
        ] = await Promise.all([
          supabase
            .from("institutes")
            .select("id,name,logo_url,slogan")
            .eq("id", member.institute_id)
            .maybeSingle(),
          supabase
            .from("institute_staff")
            .select("*")
            .eq("institute_id", member.institute_id)
            .or(`id.eq.${staffFilterId},user_id.eq.${user.id}`)
            .limit(1)
            .maybeSingle(),
          supabase
            .from("institute_timetable_entries")
            .select("*")
            .eq("institute_id", member.institute_id)
            .limit(30),
          supabase
            .from("institute_students")
            .select("date_of_birth,class_id")
            .eq("institute_id", member.institute_id)
            .eq("status", "active")
            .not("date_of_birth", "is", null),
          supabase
            .from("institute_social_links")
            .select("id,platform,url,is_active")
            .eq("institute_id", member.institute_id)
            .eq("is_active", true)
            .order("sort_order", { ascending: true }),
          supabase
            .from("institute_batches")
            .select("id,name")
            .eq("institute_id", member.institute_id)
            .eq("is_active", true)
            .limit(6),
          supabase
            .from("institute_classes")
            .select("id,name")
            .eq("institute_id", member.institute_id)
            .limit(6),
          supabase
            .from("institute_attendance_records")
            .select("*")
            .eq("institute_id", member.institute_id)
            .eq("attendance_date", todayIso),
          supabase
            .from("institute_staff_salary_payments")
            .select("*")
            .eq("institute_id", member.institute_id)
            .limit(30),
          supabase
            .from("institute_staff_attendance")
            .select("*")
            .eq("institute_id", member.institute_id)
            .limit(90),
        ]);

        if (instituteResponse.error) {
          console.error("[dashboard] institute:", instituteResponse.error);
        }
        if (staffResponse.error) {
          console.error("[dashboard] staff:", staffResponse.error);
        }
        if (timetableResponse.error) {
          console.error("[dashboard] timetable:", timetableResponse.error);
        }
        if (attendanceResponse.error) {
          console.error("[dashboard] attendance:", attendanceResponse.error);
        }
        if (salaryResponse.error) {
          console.error("[dashboard] salary:", salaryResponse.error);
        }
        if (staffAttendanceResponse.error) {
          console.error(
            "[dashboard] staff_attendance:",
            staffAttendanceResponse.error,
          );
        }

        const instituteData = (instituteResponse.data ?? null) as Institute | null;
        const staffRecord = (staffResponse.data ?? null) as Record<
          string,
          unknown
        > | null;
        const resolvedStaffId = String(
          member.staff_id || staffRecord?.id || "",
        );

        const allTimetableRows =
          (timetableResponse.data as Record<string, unknown>[]) ?? [];

        const teacherTimetableRows = resolvedStaffId
          ? allTimetableRows.filter((row) => {
              const tId = String(
                row.staff_id ?? row.teacher_id ?? row.user_id ?? "",
              );
              return !tId || tId === resolvedStaffId || tId === user.id;
            })
          : allTimetableRows;

        const todayTimetable = teacherTimetableRows.filter((row) =>
          matchesTodayWeekday(
            row.day_of_week ?? row.weekday ?? row.day,
            now,
          ),
        );

        const myClassIds = new Set<string>(
          teacherTimetableRows
            .map((row) => String(row.class_id ?? row.classId ?? ""))
            .filter(Boolean),
        );

        const todayMonth = now.getMonth() + 1;
        const todayDay = now.getDate();
        let todayBdayCount = 0;

        for (const row of dobResponse.data ?? []) {
          if (
            myClassIds.size > 0 &&
            (!row.class_id || !myClassIds.has(String(row.class_id)))
          ) {
            continue;
          }
          const [, m, d] = String(row.date_of_birth).split("-").map(Number);
          if (m === todayMonth && d === todayDay) {
            todayBdayCount += 1;
          }
        }

        const activeBatchRows = (activeBatchesResponse.data ?? []) as {
          id: string;
          name: string;
        }[];
        const activeClassRows = (activeClassesResponse.data ?? []) as {
          id: string;
          name: string;
        }[];

        const rawPhotoPath = String(
          staffRecord?.photo_path ??
            staffRecord?.avatar_url ??
            staffRecord?.photo_url ??
            "",
        ).trim();

        const [logoUrl, photoUrl] = await Promise.all([
          findInstituteLogo(
            member.institute_id,
            instituteData?.logo_url ?? null,
          ),
          resolveStoredImage(rawPhotoPath || null, "staff-photos"),
        ]);

        const validSocialLinks = (
          (socialResponse.data ?? []) as SocialLinkItem[]
        ).filter((item) => item.is_active && normalizeExternalUrl(item.url));

        const summary = summarizeTopTwoBatches(
          activeBatchRows.slice(0, 2),
          (attendanceResponse.data ?? []) as AttendanceRow[],
        );

        const scheduleItems = buildTodaySchedule(
          todayTimetable.length > 0 ? todayTimetable : teacherTimetableRows,
          activeBatchRows,
          activeClassRows,
        );

        // Salary: filter to teacher if staff_id/teacher_id present, and match current month if date/month present
        const allSalaryRows =
          (salaryResponse.data as Record<string, unknown>[]) ?? [];
        const teacherSalaryRows = allSalaryRows.filter((r) => {
          const idVal = String(r.staff_id ?? r.teacher_id ?? "");
          return !idVal || !resolvedStaffId || idVal === resolvedStaffId;
        });
        const monthSalaryRows = teacherSalaryRows.filter((r) => {
          const dKey = normalizeDateKey(
            r.payment_date ?? r.paid_date ?? r.payment_month ?? r.created_at,
          );
          if (!dKey) return true;
          return dKey >= monthStartIso && dKey < nextMonthStartIso;
        });

        const paidSum = (
          monthSalaryRows.length > 0 ? monthSalaryRows : teacherSalaryRows
        ).reduce((acc, r) => {
          const rawAmt =
            r.paid_amount ?? r.net_amount ?? r.salary_amount ?? r.amount ?? 0;
          const val = Number(rawAmt);
          return acc + (Number.isFinite(val) ? Math.max(0, val) : 0);
        }, 0);

        const baseSalary = Number(
          staffRecord?.monthly_salary ??
            staffRecord?.salary ??
            staffRecord?.base_salary ??
            0,
        );
        const monthSalaryValue =
          paidSum > 0
            ? paidSum
            : Number.isFinite(baseSalary)
              ? Math.max(0, baseSalary)
              : 0;

        // Teacher self attendance: match staff/user and current month
        const allStaffAttRows =
          (staffAttendanceResponse.data as Record<string, unknown>[]) ?? [];
        const myStaffAttRows = allStaffAttRows.filter((r) => {
          const idVal = String(r.staff_id ?? r.teacher_id ?? r.user_id ?? "");
          return (
            !idVal ||
            !resolvedStaffId ||
            idVal === resolvedStaffId ||
            idVal === user.id
          );
        });

        const monthStaffAttRows = myStaffAttRows.filter((r) => {
          const dKey = normalizeDateKey(
            r.attendance_date ?? r.date ?? r.created_at,
          );
          if (!dKey) return true;
          return dKey >= monthStartIso && dKey < nextMonthStartIso;
        });

        const monthPresentDays = monthStaffAttRows.filter((r) =>
          isPresentStatus(r.status ?? r.attendance_status),
        ).length;

        const todayAttRow = myStaffAttRows.find(
          (r) =>
            normalizeDateKey(r.attendance_date ?? r.date) === todayIso,
        );

        const todayStatus: SelfStatusType = todayAttRow
          ? parseSelfStatus(
              todayAttRow.status ?? todayAttRow.attendance_status,
            )
          : "not_marked";

        setTeacher({
          ...(member as Teacher),
          staff_id: resolvedStaffId || member.staff_id,
        });
        setInstitute(instituteData);
        setSocialLinks(validSocialLinks);
        setBatchAttendance(summary);
        setTodaySchedule(scheduleItems);
        setSelfSummary({
          monthSalary: monthSalaryValue,
          monthPresentDays,
          todayStatus,
        });
        setInstituteLogo(logoUrl);
        setTeacherPhoto(photoUrl);
        setTodayBirthdays(todayBdayCount);
        hasLoadedOnceRef.current = true;
      } catch (error) {
        console.error("[teacher-dashboard] Load failed:", error);
        setErrorMessage(
          error instanceof Error
            ? error.message
            : "Unable to load the dashboard.",
        );
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [ensureTeacherNotifications],
  );

  useFocusEffect(
    useCallback(() => {
      void loadDashboard(!hasLoadedOnceRef.current);
    }, [loadDashboard]),
  );

  const openSocialUrl = async (rawUrl: string) => {
    const target = normalizeExternalUrl(rawUrl);
    if (!target) return;
    try {
      await Linking.openURL(target);
    } catch {
      Alert.alert("Unable to open link", "Could not open this social link.");
    }
  };

  const changeTeacherPhoto = async () => {
    if (!teacher?.staff_id) {
      Alert.alert(
        "Profile not linked",
        "Your teacher login is not linked to a staff profile. Please contact your institute owner.",
      );
      return;
    }

    try {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          "Permission required",
          "Allow photo-library access to choose a profile picture.",
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
        base64: true,
      });

      if (result.canceled || !result.assets?.[0]) return;

      const asset = result.assets[0];
      if (!asset.base64) {
        throw new Error(
          "The selected image could not be read. Please choose another image.",
        );
      }

      setUploadingPhoto(true);

      const { data: currentStaff, error: currentStaffError } = await supabase
        .from("institute_staff")
        .select("photo_path")
        .eq("id", teacher.staff_id)
        .eq("institute_id", teacher.institute_id)
        .maybeSingle();

      if (currentStaffError) throw currentStaffError;
      if (!currentStaff) {
        throw new Error("Your linked staff profile could not be found.");
      }

      const previousPhotoPath = currentStaff.photo_path as string | null;

      const binary = globalThis.atob(asset.base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }

      const mimeType = (asset.mimeType || "image/jpeg").toLowerCase();
      const extension =
        mimeType === "image/png"
          ? "png"
          : mimeType === "image/webp"
            ? "webp"
            : "jpg";
      const contentType =
        extension === "png"
          ? "image/png"
          : extension === "webp"
            ? "image/webp"
            : "image/jpeg";

      const objectPath = `${teacher.institute_id}/${teacher.staff_id}/profile-${Date.now()}.${extension}`;

      const { error: uploadError } = await supabase.storage
        .from("staff-photos")
        .upload(objectPath, bytes, {
          upsert: false,
          contentType,
          cacheControl: "0",
        });

      if (uploadError) throw uploadError;

      const { data: updatedRows, error: updateError } = await supabase
        .from("institute_staff")
        .update({ photo_path: objectPath })
        .eq("id", teacher.staff_id)
        .eq("institute_id", teacher.institute_id)
        .select("id,photo_path");

      if (updateError) throw updateError;
      if (!updatedRows?.length) {
        throw new Error(
          "The image uploaded, but the staff profile was not updated. Check the institute_staff UPDATE policy.",
        );
      }

      const { data: signedData, error: signedError } = await supabase.storage
        .from("staff-photos")
        .createSignedUrl(objectPath, 60 * 60);

      if (signedError || !signedData?.signedUrl) {
        throw (
          signedError ||
          new Error(
            "The image uploaded, but its preview URL could not be created.",
          )
        );
      }

      const freshPhotoUrl = `${signedData.signedUrl}${signedData.signedUrl.includes("?") ? "&" : "?"}v=${Date.now()}`;
      setTeacherPhoto(freshPhotoUrl);
      setPhotoModalVisible(false);

      let previousObjectPath: string | null = null;
      if (previousPhotoPath?.trim()) {
        const previous = previousPhotoPath.trim();
        const publicMarker = "/storage/v1/object/public/staff-photos/";
        const signMarker = "/storage/v1/object/sign/staff-photos/";
        const authMarker = "/storage/v1/object/authenticated/staff-photos/";

        if (previous.includes(publicMarker)) {
          previousObjectPath =
            previous.split(publicMarker)[1]?.split("?")[0] ?? null;
        } else if (previous.includes(signMarker)) {
          previousObjectPath =
            previous.split(signMarker)[1]?.split("?")[0] ?? null;
        } else if (previous.includes(authMarker)) {
          previousObjectPath =
            previous.split(authMarker)[1]?.split("?")[0] ?? null;
        } else if (
          !/^https?:\/\//i.test(previous) &&
          !previous.startsWith("data:")
        ) {
          previousObjectPath = previous
            .replace(/^staff-photos\//, "")
            .replace(/^\/+/, "")
            .split("?")[0];
        }

        if (previousObjectPath) {
          try {
            previousObjectPath = previousObjectPath
              .split("/")
              .map((part) => decodeURIComponent(part))
              .join("/");
          } catch {
            // Keep original path
          }
        }
      }

      if (previousObjectPath && previousObjectPath !== objectPath) {
        await supabase.storage
          .from("staff-photos")
          .remove([previousObjectPath]);
      }

      Alert.alert(
        "Photo updated",
        "Your profile photo has been updated successfully.",
      );
    } catch (error) {
      console.error("[teacher-dashboard] Photo update failed:", error);
      const message =
        error instanceof Error ? error.message : "Please try again.";
      Alert.alert("Unable to update photo", message);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const logout = () => {
    Alert.alert("Sign out", "Do you want to sign out of your teacher account?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Sign out",
        style: "destructive",
        onPress: async () => {
          const { error } = await supabase.auth.signOut();
          if (error) {
            Alert.alert("Unable to sign out", error.message);
            return;
          }
          router.replace("/" as never);
        },
      },
    ]);
  };

  const visibleModules = MODULES.filter(
    (item) =>
      !item.permission || teacher?.permissions?.[item.permission] === true,
  );

  const openModule = (item: ModuleItem) => {
    if (item.title === "Attendance") {
      router.push("/teacher/attendance" as never);
      return;
    }

    if (item.title === "Timetable") {
      router.push("/teacher/timetable" as never);
      return;
    }

    if (item.title === "Students") {
      router.push("/teacher/students" as never);
      return;
    }

    if (item.title === "Chat") {
      router.push("/teacher/chat" as never);
      return;
    }

    if (item.title === "Exams") {
      router.push("/teacher/exams" as never);
      return;
    }

    if (item.title === "Books") {
      router.push("/teacher/books" as never);
      return;
    }

    if (item.title === "Teachers") {
      router.push("/teacher/teachers" as never);
      return;
    }

    if (item.title === "My Salary") {
      router.push("/teacher/mysalary" as never);
      return;
    }

    if (item.title === "My Attendance") {
      router.push("/teacher/myattendance" as never);
      return;
    }

    if (item.title === "Birthdays") {
      router.push("/teacher/birthdays" as never);
      return;
    }

    if (item.title === "WhatsApp Groups") {
      router.push("/teacher/whatsapp-groups" as never);
      return;
    }

    Alert.alert(
      item.title,
      `${item.title} will appear here when its module screen is connected.`,
    );
  };

  if (loading) {
    return <AppLoadingScreen message="Preparing your workspace..." />;
  }

  if (notificationBlocked) {
    return (
      <View style={styles.notificationGate}>
        <StatusBar barStyle="dark-content" backgroundColor={BG} />
        <View style={styles.notificationGateIcon}>
          <Feather name="bell" size={34} color={PURPLE} />
        </View>
        <Text style={styles.notificationGateTitle}>Enable Notifications</Text>
        <Text style={styles.notificationGateText}>
          Notifications are required for your daily teaching timetable and
          important institute updates. Please allow notifications to continue
          to your teacher dashboard.
        </Text>
        <TouchableOpacity
          style={styles.notificationGateButton}
          onPress={() => {
            if (notificationNeedsSettings) {
              void Linking.openSettings();
            } else {
              void loadDashboard(true);
            }
          }}
          disabled={notificationBusy}
          activeOpacity={0.85}
        >
          {notificationBusy ? (
            <ActivityIndicator color={WHITE} />
          ) : (
            <>
              <Feather
                name={notificationNeedsSettings ? "settings" : "bell"}
                size={18}
                color={WHITE}
              />
              <Text style={styles.notificationGateButtonText}>
                {notificationNeedsSettings
                  ? "Open Notification Settings"
                  : "Allow Notifications"}
              </Text>
            </>
          )}
        </TouchableOpacity>
        <Text style={styles.notificationGateFootnote}>
          {notificationNeedsSettings
            ? `Notifications are disabled in Android settings. Enable them for ${institute?.name?.trim() || "your institute"}, then return to the app.`
            : "Your dashboard will open after notification permission is granted."}
        </Text>
      </View>
    );
  }

  if (!teacher) {
    return (
      <View style={[styles.center, styles.errorScreen]}>
        <Feather name="alert-circle" size={44} color="#D65B69" />
        <Text style={styles.errorTitle}>Dashboard unavailable</Text>
        <Text style={styles.errorText}>
          {errorMessage || "Your teacher profile could not be loaded."}
        </Text>
        <TouchableOpacity
          style={styles.primaryButton}
          onPress={() => void loadDashboard(true)}
        >
          <Text style={styles.primaryButtonText}>Try again</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.textButton}
          onPress={() => router.replace("/teacher/teacher-login" as never)}
        >
          <Text style={styles.textButtonLabel}>Back to login</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const firstName = teacher.full_name.trim().split(/\s+/)[0] || "Teacher";

  const today = new Date().toLocaleDateString("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  const columns = 4;
  const gridGap = 8;
  const horizontalPadding = 28;
  const cardSize = Math.floor(
    (width - horizontalPadding - gridGap * (columns - 1)) / columns,
  );

  const statusMeta = (() => {
    switch (selfSummary.todayStatus) {
      case "present":
        return {
          label: "Present",
          icon: "checkmark-circle" as const,
          color: "#15803D",
          bg: "#DCFCE7",
        };
      case "absent":
        return {
          label: "Absent",
          icon: "close-circle" as const,
          color: "#DC2626",
          bg: "#FEE2E2",
        };
      case "holiday":
        return {
          label: "Holiday",
          icon: "sparkles" as const,
          color: "#0284C7",
          bg: "#E0F2FE",
        };
      default:
        return {
          label: "Not Marked",
          icon: "time" as const,
          color: "#B45309",
          bg: "#FEF3C7",
        };
    }
  })();

  const cardAnimatedStyle = {
    opacity: cardAnim,
    transform: [
      {
        translateY: cardAnim.interpolate({
          inputRange: [0, 1],
          outputRange: [10, 0],
        }),
      },
    ],
  };

  const renderBottomTab = (tab: Tab, icon: keyof typeof Feather.glyphMap) => {
    const selected = activeTab === tab;

    return (
      <TouchableOpacity
        key={tab}
        style={styles.tabButton}
        onPress={() => {
          if (tab === "Students") {
            router.push("/teacher/students" as never);
            return;
          }
          if (tab === "Attendance") {
            router.push("/teacher/attendance" as never);
            return;
          }
          if (tab === "Timetable") {
            router.push("/teacher/timetable" as never);
            return;
          }
          setActiveTab(tab);
        }}
        accessibilityRole="button"
        accessibilityState={{ selected }}
      >
        <View
          style={[styles.tabIconWrap, selected && styles.tabIconWrapActive]}
        >
          <Feather name={icon} size={20} color={selected ? BLUE : MUTED} />
        </View>

        <Text style={[styles.tabLabel, selected && styles.tabLabelActive]}>
          {tab}
        </Text>
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor={PINK_DARK} />

      {activeTab === "Home" ? (
        <ScrollView
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void loadDashboard(false);
              }}
              tintColor={PINK}
            />
          }
          contentContainerStyle={{ paddingBottom: 34 }}
        >
          <LinearGradient
            colors={HEADER_GRADIENT}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[
              styles.header,
              { paddingTop: Math.max(insets.top, 12) + 12 },
            ]}
          >
            <View style={styles.headerTop}>
              <View style={styles.brand}>
                <View style={styles.brandLogo}>
                  {instituteLogo ? (
                    <Image
                      source={{ uri: instituteLogo }}
                      style={styles.logoImage}
                      resizeMode="contain"
                    />
                  ) : (
                    <Feather name="book-open" size={22} color={NAVY} />
                  )}
                </View>

                <View style={styles.brandTextWrap}>
                  <Text style={styles.brandName} numberOfLines={1}>
                    {institute?.name?.trim() || "Your Institute"}
                  </Text>
                  <Text style={styles.brandCaption}>TEACHER PORTAL</Text>
                </View>
              </View>

              <TouchableOpacity
                style={styles.headerButton}
                onPress={logout}
                accessibilityLabel="Sign out"
              >
                <Feather name="log-out" size={19} color={WHITE} />
              </TouchableOpacity>
            </View>

            <View style={styles.welcomeRow}>
              <View style={styles.welcomeTextWrap}>
                <Text style={styles.eyebrow}>YOUR TEACHING SPACE</Text>
                <Text style={styles.greeting}>Hello, {firstName} 👋</Text>
                <Text style={styles.headerSubtitle}>
                  Let’s make today a great learning day.
                </Text>
              </View>

              <TouchableOpacity
                style={styles.teacherPhotoFrame}
                onPress={() => setPhotoModalVisible(true)}
                activeOpacity={0.82}
                accessibilityRole="button"
                accessibilityLabel="View or change profile photo"
              >
                {teacherPhoto ? (
                  <Image
                    source={{ uri: teacherPhoto }}
                    style={styles.teacherPhoto}
                  />
                ) : (
                  <View style={styles.teacherPhotoFallback}>
                    <Text style={styles.teacherInitials}>
                      {teacher.full_name
                        .trim()
                        .split(/\s+/)
                        .slice(0, 2)
                        .map((part) => part[0]?.toUpperCase())
                        .join("")}
                    </Text>
                  </View>
                )}

                <View style={styles.photoEditBadge}>
                  <Feather name="camera" size={13} color={WHITE} />
                </View>
              </TouchableOpacity>
            </View>

            <View style={styles.datePill}>
              <Feather name="calendar" size={14} color="#FFE4F0" />
              <Text style={styles.dateText}>{today}</Text>
            </View>

            <Animated.View style={[styles.profileCard, cardAnimatedStyle]}>
              <View style={styles.profileTopRow}>
                <View style={styles.profileTextWrap}>
                  <Text style={styles.profileName} numberOfLines={1}>
                    {teacher.full_name}
                  </Text>
                  <Text style={styles.profilePhone}>
                    {teacher.phone
                      ? `+91 ${teacher.phone}`
                      : "Mobile number not added"}
                  </Text>
                </View>

                <View style={styles.activeBadge}>
                  <View style={styles.activeDot} />
                  <Text style={styles.activeText}>Active</Text>
                </View>
              </View>

              <View style={styles.teacherPulseDivider} />

              <View style={styles.teacherPulseRow}>
                <TouchableOpacity
                  style={styles.pulseChip}
                  activeOpacity={0.8}
                  onPress={() => router.push("/teacher/mysalary" as never)}
                >
                  <Ionicons name="wallet" size={14} color="#15803D" />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.pulseMiniLabel}>Salary</Text>
                    <Text style={styles.pulseSalaryValue} numberOfLines={1}>
                      {formatRupeesCompact(selfSummary.monthSalary)}
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.pulseChip}
                  activeOpacity={0.8}
                  onPress={() => router.push("/teacher/myattendance" as never)}
                >
                  <Ionicons name="calendar" size={14} color={PURPLE} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.pulseMiniLabel}>Present</Text>
                    <Text style={styles.pulseDaysValue} numberOfLines={1}>
                      {selfSummary.monthPresentDays}d
                    </Text>
                  </View>
                </TouchableOpacity>

                <Animated.View
                  style={[
                    styles.pulseStatusPill,
                    {
                      backgroundColor: statusMeta.bg,
                      transform: [{ scale: statusPulse }],
                    },
                  ]}
                >
                  <Ionicons
                    name={statusMeta.icon}
                    size={14}
                    color={statusMeta.color}
                  />
                  <Text
                    style={[styles.pulseStatusText, { color: statusMeta.color }]}
                    numberOfLines={1}
                  >
                    {statusMeta.label}
                  </Text>
                </Animated.View>
              </View>
            </Animated.View>
          </LinearGradient>

          <View style={styles.content}>
            <Animated.View style={[styles.attendanceSection, cardAnimatedStyle]}>
              <View style={styles.sectionHeading}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sectionTitle}>Attendance & schedule</Text>
                  <Text style={styles.sectionSubtitle}>
                    Present count & today&apos;s classes
                  </Text>
                </View>

                <TouchableOpacity
                  style={styles.attendanceActionPill}
                  onPress={() => router.push("/teacher/attendance" as never)}
                  activeOpacity={0.8}
                >
                  <Text style={styles.attendanceActionText}>Open</Text>
                  <Feather name="chevron-right" size={13} color={PURPLE} />
                </TouchableOpacity>
              </View>

              <View style={styles.attendanceGrid}>
                <TouchableOpacity
                  style={styles.presentSummaryCard}
                  activeOpacity={0.88}
                  onPress={() => router.push("/teacher/attendance" as never)}
                >
                  <View style={styles.attendanceCardHeader}>
                    <Text style={styles.attendanceEyebrow}>TODAY PRESENT</Text>
                    <View style={styles.attendanceBadge}>
                      <Ionicons
                        name="checkmark-done-circle"
                        size={13}
                        color="#16845D"
                      />
                    </View>
                  </View>

                  <View style={styles.presentCenterWrap}>
                    <View style={styles.attendanceBigRow}>
                      <Text style={styles.attendanceBigPresent}>
                        {batchAttendance.totalPresent}
                      </Text>
                      <Text style={styles.attendanceBigDenom}>
                        /{batchAttendance.totalTracked}
                      </Text>
                    </View>
                    <Text style={styles.attendanceSubCaption}>
                      {batchAttendance.topBatches.length > 0
                        ? `${batchAttendance.topBatches.length} active batches`
                        : "No batches"}
                    </Text>
                  </View>

                  {batchAttendance.topBatches.length > 0 ? (
                    <View style={styles.presentMiniList}>
                      {batchAttendance.topBatches.map((b) => (
                        <View key={b.id} style={styles.presentMiniRow}>
                          <Text style={styles.presentMiniName} numberOfLines={1}>
                            {b.name}
                          </Text>
                          <Text style={styles.presentMiniNum}>
                            {b.present}/{b.total}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.timetableCard}
                  activeOpacity={0.88}
                  onPress={() => router.push("/teacher/timetable" as never)}
                >
                  <View style={styles.attendanceCardHeader}>
                    <Text style={styles.attendanceEyebrow}>TODAY TIMETABLE</Text>
                    <View style={styles.attendanceBadgePurple}>
                      <Ionicons name="time" size={13} color={PURPLE} />
                    </View>
                  </View>

                  {todaySchedule.length === 0 ? (
                    <Text style={styles.attendanceEmpty}>No classes today</Text>
                  ) : (
                    <View style={styles.scheduleList}>
                      {todaySchedule.map((slot, idx) => (
                        <React.Fragment key={slot.id}>
                          {idx > 0 ? (
                            <View style={styles.scheduleDivider} />
                          ) : null}
                          <View style={styles.scheduleRow}>
                            <View style={{ flex: 1, minWidth: 0 }}>
                              <Text
                                style={styles.scheduleSubject}
                                numberOfLines={1}
                              >
                                {slot.subject}
                              </Text>
                              <Text
                                style={styles.scheduleMeta}
                                numberOfLines={1}
                              >
                                {slot.classBatch}
                              </Text>
                            </View>
                            <Text style={styles.scheduleTime} numberOfLines={1}>
                              {slot.time}
                            </Text>
                          </View>
                        </React.Fragment>
                      ))}
                    </View>
                  )}
                </TouchableOpacity>
              </View>
            </Animated.View>

            <View style={styles.sectionHeading}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionTitle}>Quick access</Text>
                <Text style={styles.sectionSubtitle}>
                  Jump directly to your daily tools
                </Text>
              </View>

              <View style={styles.moduleCountPill}>
                <Text style={styles.moduleCount}>
                  {visibleModules.length} tools
                </Text>
              </View>
            </View>

            <View style={[styles.moduleGrid, { gap: gridGap }]}>
              {visibleModules.map((item) => {
                const isBirthdays = item.title === "Birthdays";
                return (
                  <TouchableOpacity
                    key={item.title}
                    style={[
                      styles.moduleCard,
                      { width: cardSize, height: cardSize },
                    ]}
                    activeOpacity={0.78}
                    onPress={() => openModule(item)}
                    accessibilityRole="button"
                    accessibilityLabel={item.title}
                  >
                    {isBirthdays && todayBirthdays > 0 ? (
                      <View style={styles.moduleBadge}>
                        <Text style={styles.moduleBadgeText}>
                          {todayBirthdays}
                        </Text>
                      </View>
                    ) : null}

                    <View
                      style={[
                        styles.moduleIcon,
                        {
                          backgroundColor: item.bgTint,
                          borderColor: `${item.color}28`,
                        },
                      ]}
                    >
                      <Ionicons name={item.icon} size={22} color={item.color} />
                    </View>

                    <Text style={styles.moduleTitle} numberOfLines={1}>
                      {item.label ?? item.title}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {socialLinks.length > 0 ? (
              <View style={styles.scrollFooterSocial}>
                <Text style={styles.scrollFooterCaption}>CONNECT WITH US</Text>
                <View style={styles.scrollFooterIcons}>
                  {socialLinks.map((item) => {
                    const palette = getSocialStyle(item.platform);
                    return (
                      <TouchableOpacity
                        key={item.id}
                        accessibilityRole="button"
                        accessibilityLabel={item.platform}
                        style={[
                          styles.socialIconBtn,
                          { backgroundColor: palette.bg },
                        ]}
                        onPress={() => void openSocialUrl(item.url)}
                        activeOpacity={0.78}
                      >
                        <SocialFooterIcon
                          platform={item.platform}
                          color={palette.color}
                        />
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            ) : null}
          </View>
        </ScrollView>
      ) : (
        <View
          style={[
            styles.secondaryPage,
            { paddingTop: Math.max(insets.top, 16) + 18 },
          ]}
        >
          {activeTab === "Profile" ? (
            <>
              <View style={styles.profilePageHeading}>
                <View style={styles.profileHeadingIcon}>
                  <Feather name="user" size={20} color={BLUE} />
                </View>

                <View style={{ flex: 1 }}>
                  <Text style={styles.secondaryEyebrow}>YOUR ACCOUNT</Text>
                  <Text style={styles.secondaryTitle}>My Profile</Text>
                  <Text style={styles.profilePageSubtitle}>
                    Your teacher account information
                  </Text>
                </View>
              </View>

              <ScrollView
                style={{ flex: 1, width: "100%" }}
                contentContainerStyle={{ paddingBottom: 32, flexGrow: 1 }}
                showsVerticalScrollIndicator
                nestedScrollEnabled
                keyboardShouldPersistTaps="handled"
              >
                <LinearGradient
                  colors={HEADER_GRADIENT}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.profileHeroCard}
                >
                  <View style={styles.profileAvatarRing}>
                    {teacherPhoto ? (
                      <Image
                        source={{ uri: teacherPhoto }}
                        style={styles.profileLargePhoto}
                      />
                    ) : (
                      <View style={styles.profileLargeFallback}>
                        <Text style={styles.profileLargeInitials}>
                          {teacher.full_name
                            .trim()
                            .split(/\s+/)
                            .slice(0, 2)
                            .map((p) => p[0]?.toUpperCase())
                            .join("")}
                        </Text>
                      </View>
                    )}
                  </View>

                  <Text style={styles.profileDetailName}>
                    {teacher.full_name}
                  </Text>

                  <View style={styles.profileRolePill}>
                    <Feather name="book-open" size={13} color={BLUE} />
                    <Text style={styles.profileRoleText}>Teacher</Text>
                  </View>

                  <Text style={styles.profileHeroCaption}>
                    {institute?.name?.trim() || "Institute"} Teacher Portal
                  </Text>
                </LinearGradient>

                <View style={styles.profileInfoCard}>
                  <View style={styles.profileInfoHeading}>
                    <View style={styles.profileInfoHeadingIcon}>
                      <Feather name="user-check" size={17} color={BLUE} />
                    </View>

                    <View>
                      <Text style={styles.profileInfoTitle}>
                        Personal information
                      </Text>
                      <Text style={styles.profileInfoSubtitle}>
                        Basic account details
                      </Text>
                    </View>
                  </View>

                  <View style={styles.profileDetailRow}>
                    <View style={styles.profileFieldIcon}>
                      <Feather name="user" size={16} color={MUTED} />
                    </View>

                    <View style={styles.profileFieldText}>
                      <Text style={styles.profileDetailLabel}>Full name</Text>
                      <Text style={styles.profileDetailValue}>
                        {teacher.full_name || "Not provided"}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.profileDetailRow}>
                    <View style={styles.profileFieldIcon}>
                      <Feather name="phone" size={16} color={MUTED} />
                    </View>

                    <View style={styles.profileFieldText}>
                      <Text style={styles.profileDetailLabel}>
                        Phone number
                      </Text>
                      <Text style={styles.profileDetailValue}>
                        {teacher.phone || "Not provided"}
                      </Text>
                    </View>
                  </View>

                  <View
                    style={[styles.profileDetailRow, { borderBottomWidth: 0 }]}
                  >
                    <View style={styles.profileFieldIcon}>
                      <Feather name="briefcase" size={16} color={MUTED} />
                    </View>

                    <View style={styles.profileFieldText}>
                      <Text style={styles.profileDetailLabel}>Role</Text>
                      <Text style={styles.profileDetailValue}>
                        {formatFieldValue(teacher.role)}
                      </Text>
                    </View>
                  </View>
                </View>

                <View style={styles.profileInfoCard}>
                  <View style={styles.profileInfoHeading}>
                    <View style={styles.profileInfoHeadingIcon}>
                      <Feather name="shield" size={17} color="#159A82" />
                    </View>

                    <View>
                      <Text style={styles.profileInfoTitle}>
                        Access & permissions
                      </Text>
                      <Text style={styles.profileInfoSubtitle}>
                        Modules available to your account
                      </Text>
                    </View>
                  </View>

                  {teacher.permissions &&
                  Object.entries(teacher.permissions).some(
                    ([, allowed]) => allowed === true,
                  ) ? (
                    <View style={styles.permissionChips}>
                      {Object.entries(teacher.permissions)
                        .filter(([, allowed]) => allowed === true)
                        .map(([key]) => (
                          <View key={key} style={styles.permissionChip}>
                            <Feather
                              name="check-circle"
                              size={13}
                              color="#16845D"
                            />
                            <Text style={styles.permissionChipText}>
                              {formatFieldLabel(key)}
                            </Text>
                          </View>
                        ))}
                    </View>
                  ) : (
                    <Text style={styles.profileNoDetails}>
                      No additional module permissions are listed for this
                      account.
                    </Text>
                  )}
                </View>

                <TouchableOpacity
                  style={styles.profileSignOutButton}
                  onPress={logout}
                  activeOpacity={0.8}
                >
                  <Feather name="log-out" size={18} color="#C94F5B" />
                  <Text style={styles.signOutText}>Sign out of account</Text>
                  <Feather name="chevron-right" size={18} color="#C94F5B" />
                </TouchableOpacity>
              </ScrollView>
            </>
          ) : (
            <>
              <Text style={styles.secondaryEyebrow}>TEACHER PORTAL</Text>
              <Text style={styles.secondaryTitle}>{activeTab}</Text>
              <Text style={styles.secondarySubtitle}>
                {activeTab === "Attendance"
                  ? "Manage attendance for your classes."
                  : "Choose a section from the bottom navigation."}
              </Text>

              {activeTab === "Attendance" ? (
                <TouchableOpacity
                  style={styles.primaryButton}
                  onPress={() => router.push("/teacher/attendance" as never)}
                >
                  <Feather name="check-square" size={18} color={WHITE} />
                  <Text style={styles.primaryButtonText}>Open attendance</Text>
                </TouchableOpacity>
              ) : null}
            </>
          )}
        </View>
      )}

      <Modal
        visible={photoModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => !uploadingPhoto && setPhotoModalVisible(false)}
      >
        <Pressable
          style={styles.photoModalBackdrop}
          onPress={() => !uploadingPhoto && setPhotoModalVisible(false)}
        >
          <Pressable style={styles.photoModalCard} onPress={() => {}}>
            <TouchableOpacity
              style={styles.photoModalClose}
              onPress={() => !uploadingPhoto && setPhotoModalVisible(false)}
              disabled={uploadingPhoto}
              accessibilityLabel="Close photo preview"
            >
              <Feather name="x" size={21} color={NAVY} />
            </TouchableOpacity>

            <LinearGradient
              colors={HEADER_GRADIENT}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.photoModalImageWrap}
            >
              {teacherPhoto ? (
                <Image
                  key={teacherPhoto}
                  source={{ uri: teacherPhoto }}
                  style={styles.photoModalImage}
                  resizeMode="cover"
                />
              ) : (
                <View style={styles.photoModalFallback}>
                  <Text style={styles.photoModalInitials}>
                    {teacher.full_name
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => part[0]?.toUpperCase())
                      .join("")}
                  </Text>
                </View>
              )}
            </LinearGradient>

            <Text style={styles.photoModalTitle}>{teacher.full_name}</Text>
            <Text style={styles.photoModalSubtitle}>Teacher profile photo</Text>

            <TouchableOpacity
              style={[
                styles.changePhotoButton,
                uploadingPhoto && { opacity: 0.7 },
              ]}
              onPress={() => void changeTeacherPhoto()}
              disabled={uploadingPhoto}
              activeOpacity={0.85}
            >
              {uploadingPhoto ? (
                <ActivityIndicator color={WHITE} />
              ) : (
                <>
                  <Feather name="camera" size={17} color={WHITE} />
                  <Text style={styles.changePhotoButtonText}>Change photo</Text>
                </>
              )}
            </TouchableOpacity>

            <Text style={styles.photoModalHint}>
              Choose and crop a new photo. It will replace your current profile
              image.
            </Text>
          </Pressable>
        </Pressable>
      </Modal>

      <View
        style={[
          styles.bottomNav,
          { paddingBottom: Math.max(insets.bottom, 8) },
        ]}
      >
        {renderBottomTab("Home", "home")}
        {renderBottomTab("Students", "users")}
        {renderBottomTab("Attendance", "check-square")}
        {renderBottomTab("Timetable", "calendar")}
        {renderBottomTab("Profile", "user")}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  notificationGate: {
    flex: 1,
    backgroundColor: BG,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 30,
  },
  notificationGateIcon: {
    width: 82,
    height: 82,
    borderRadius: 26,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 22,
  },
  notificationGateTitle: {
    color: NAVY,
    fontSize: 24,
    fontWeight: "900",
    textAlign: "center",
  },
  notificationGateText: {
    color: MUTED,
    fontSize: 14,
    lineHeight: 22,
    textAlign: "center",
    marginTop: 12,
    maxWidth: 360,
  },
  notificationGateButton: {
    minHeight: 52,
    width: "100%",
    maxWidth: 360,
    borderRadius: 15,
    backgroundColor: PINK,
    paddingHorizontal: 18,
    paddingVertical: 14,
    marginTop: 25,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  notificationGateButtonText: {
    color: WHITE,
    fontSize: 14,
    fontWeight: "900",
  },
  notificationGateFootnote: {
    color: MUTED,
    fontSize: 11,
    lineHeight: 17,
    textAlign: "center",
    marginTop: 15,
    maxWidth: 340,
  },
  screen: { flex: 1, backgroundColor: BG },

  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: BG,
    padding: 28,
  },
  errorScreen: { gap: 14 },
  errorTitle: {
    color: NAVY,
    fontSize: 23,
    fontWeight: "800",
    textAlign: "center",
  },
  errorText: {
    color: MUTED,
    fontSize: 14,
    lineHeight: 21,
    textAlign: "center",
  },
  primaryButton: {
    backgroundColor: NAVY,
    paddingHorizontal: 22,
    paddingVertical: 14,
    borderRadius: 14,
    marginTop: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
  },
  primaryButtonText: { color: WHITE, fontWeight: "800", fontSize: 14 },
  textButton: { padding: 10 },
  textButtonLabel: { color: BLUE, fontWeight: "700" },

  header: {
    paddingHorizontal: 20,
    paddingBottom: 24,
    borderBottomLeftRadius: 30,
    borderBottomRightRadius: 30,
    overflow: "hidden",
  },
  headerTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  brand: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginRight: 12,
  },
  brandLogo: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: WHITE,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  logoImage: { width: 38, height: 38 },
  brandTextWrap: { flex: 1 },
  brandName: { color: WHITE, fontSize: 15, fontWeight: "900" },
  brandCaption: {
    color: "#FFE4F0",
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 1.6,
    marginTop: 4,
  },
  headerButton: {
    width: 42,
    height: 42,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  welcomeRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 22,
    gap: 12,
  },
  welcomeTextWrap: { flex: 1 },
  eyebrow: {
    color: "#FFE0EC",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.5,
  },
  greeting: { color: WHITE, fontSize: 22, fontWeight: "900", marginTop: 6 },
  headerSubtitle: {
    color: "#F7E6FF",
    fontSize: 12,
    lineHeight: 18,
    marginTop: 5,
    maxWidth: 245,
  },
  teacherPhotoFrame: {
    width: 96,
    height: 96,
    borderRadius: 23,
    borderWidth: 2,
    borderColor: "#FFD1E6",
    overflow: "hidden",
    backgroundColor: PINK_SOFT,
  },
  teacherPhoto: { width: "100%", height: "100%" },
  teacherPhotoFallback: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  teacherInitials: { color: PINK_DARK, fontSize: 22, fontWeight: "900" },
  datePill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: "rgba(255,255,255,0.18)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.24)",
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 12,
    marginTop: 16,
  },
  dateText: { color: "#FFE4F0", fontSize: 11, fontWeight: "700" },

  profileCard: {
    backgroundColor: WHITE,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 15,
    shadowColor: "#1A0938",
    shadowOpacity: 0.1,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 3,
  },
  profileTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  profileTextWrap: { flex: 1, minWidth: 0 },
  profileName: { color: NAVY, fontSize: 14, fontWeight: "900" },
  profilePhone: { color: MUTED, fontSize: 11.5, marginTop: 2 },
  activeBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#E7F8F0",
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 10,
  },
  activeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: "#159A68",
  },
  activeText: { color: "#16845D", fontSize: 10, fontWeight: "800" },
  teacherPulseDivider: {
    height: 1,
    backgroundColor: BORDER,
    marginVertical: 10,
  },
  teacherPulseRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
  },
  pulseChip: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#F8F6FF",
    borderRadius: 11,
    paddingHorizontal: 7,
    paddingVertical: 6,
    minWidth: 0,
  },
  pulseMiniLabel: {
    color: MUTED,
    fontSize: 9,
    fontWeight: "700",
  },
  pulseSalaryValue: {
    color: "#15803D",
    fontSize: 11,
    fontWeight: "900",
  },
  pulseDaysValue: {
    color: PURPLE,
    fontSize: 11,
    fontWeight: "900",
  },
  pulseStatusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: 11,
  },
  pulseStatusText: {
    fontSize: 10,
    fontWeight: "900",
  },

  content: { paddingHorizontal: 14, paddingTop: 22 },

  attendanceSection: {
    marginBottom: 22,
  },
  attendanceActionPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "#EFE7FF",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 11,
  },
  attendanceActionText: {
    color: PURPLE,
    fontSize: 11,
    fontWeight: "900",
  },
  attendanceGrid: {
    flexDirection: "row",
    gap: 10,
    alignItems: "stretch",
  },
  presentSummaryCard: {
    width: "38%",
    backgroundColor: WHITE,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 12,
    justifyContent: "space-between",
    shadowColor: PINK_DARK,
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  timetableCard: {
    flex: 1,
    minWidth: 0,
    backgroundColor: WHITE,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 12,
    justifyContent: "space-between",
    shadowColor: PINK_DARK,
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  attendanceCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 4,
    marginBottom: 6,
  },
  attendanceEyebrow: {
    color: MUTED,
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.4,
    flexShrink: 1,
  },
  attendanceBadge: {
    width: 22,
    height: 22,
    borderRadius: 7,
    backgroundColor: "#E7F8F0",
    alignItems: "center",
    justifyContent: "center",
  },
  attendanceBadgePurple: {
    width: 22,
    height: 22,
    borderRadius: 7,
    backgroundColor: "#EFE7FF",
    alignItems: "center",
    justifyContent: "center",
  },
  presentCenterWrap: {
    alignItems: "center",
    paddingVertical: 6,
  },
  attendanceBigRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 2,
  },
  attendanceBigPresent: {
    color: "#16845D",
    fontSize: 24,
    fontWeight: "900",
  },
  attendanceBigDenom: {
    color: MUTED,
    fontSize: 13,
    fontWeight: "700",
  },
  attendanceSubCaption: {
    color: MUTED,
    fontSize: 10,
    fontWeight: "600",
    marginTop: 2,
    textAlign: "center",
  },
  presentMiniList: {
    borderTopWidth: 1,
    borderTopColor: BORDER,
    paddingTop: 6,
    gap: 4,
  },
  presentMiniRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 4,
  },
  presentMiniName: {
    flex: 1,
    color: NAVY,
    fontSize: 10,
    fontWeight: "800",
  },
  presentMiniNum: {
    color: "#16845D",
    fontSize: 10,
    fontWeight: "900",
  },
  scheduleList: {
    gap: 3,
  },
  scheduleDivider: {
    height: 1,
    backgroundColor: BORDER,
    marginVertical: 3,
  },
  scheduleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    paddingVertical: 1,
  },
  scheduleSubject: {
    color: NAVY,
    fontSize: 10.5,
    fontWeight: "800",
  },
  scheduleMeta: {
    color: MUTED,
    fontSize: 9,
    fontWeight: "600",
  },
  scheduleTime: {
    color: PURPLE,
    fontSize: 9,
    fontWeight: "800",
  },
  attendanceEmpty: {
    color: MUTED,
    fontSize: 11,
    fontWeight: "600",
    paddingVertical: 14,
    textAlign: "center",
  },

  sectionHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 15,
    paddingHorizontal: 4,
    gap: 10,
  },
  sectionTitle: {
    color: "#241344",
    fontSize: 20,
    fontWeight: "900",
    letterSpacing: -0.3,
  },
  sectionSubtitle: { color: MUTED, fontSize: 12, marginTop: 2 },
  moduleCountPill: {
    backgroundColor: PINK_SOFT,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 11,
  },
  moduleCount: {
    color: PINK_DARK,
    fontSize: 11,
    fontWeight: "900",
  },

  moduleGrid: {
    width: "100%",
    flexDirection: "row",
    flexWrap: "wrap",
  },
  moduleCard: {
    backgroundColor: WHITE,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#E7E0FA",
    paddingHorizontal: 4,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: PINK_DARK,
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  moduleBadge: {
    position: "absolute",
    top: 6,
    right: 6,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: PINK,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  moduleBadgeText: {
    color: WHITE,
    fontSize: 9.5,
    fontWeight: "900",
  },
  moduleIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 7,
    borderWidth: 1,
  },
  moduleTitle: {
    width: "100%",
    color: "#241344",
    fontSize: 10,
    fontWeight: "800",
    textAlign: "center",
    lineHeight: 12,
  },

  scrollFooterSocial: {
    marginTop: 24,
    paddingTop: 18,
    borderTopWidth: 1,
    borderTopColor: BORDER,
    alignItems: "center",
    gap: 10,
  },
  scrollFooterCaption: {
    color: MUTED,
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.2,
  },
  scrollFooterIcons: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
  },
  socialIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },

  bottomNav: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    backgroundColor: WHITE,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: BORDER,
    shadowColor: "#1D2D44",
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: -3 },
    elevation: 12,
  },
  tabButton: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    paddingHorizontal: 2,
  },
  tabIconWrap: {
    width: 39,
    height: 29,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 11,
  },
  tabIconWrapActive: { backgroundColor: PINK_SOFT },
  tabLabel: { color: MUTED, fontSize: 9, fontWeight: "700" },
  tabLabelActive: { color: PINK_DARK, fontWeight: "900" },

  secondaryPage: { flex: 1, paddingHorizontal: 22, backgroundColor: BG },
  secondaryEyebrow: {
    color: PINK_DARK,
    fontSize: 11,
    fontWeight: "900",
    letterSpacing: 1,
  },
  secondaryTitle: {
    color: NAVY,
    fontSize: 29,
    fontWeight: "900",
    marginTop: 8,
  },
  secondarySubtitle: {
    color: MUTED,
    fontSize: 14,
    lineHeight: 21,
    marginTop: 10,
  },

  profilePageHeading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    marginBottom: 18,
  },
  profileHeadingIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },
  profilePageSubtitle: { color: MUTED, fontSize: 12, marginTop: 5 },
  profileHeroCard: {
    borderRadius: 24,
    alignItems: "center",
    paddingHorizontal: 22,
    paddingVertical: 25,
    marginBottom: 15,
    overflow: "hidden",
  },
  profileAvatarRing: {
    padding: 4,
    borderRadius: 35,
    borderWidth: 2,
    borderColor: "#FFD1E6",
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  profileHeroCaption: { color: "#F7E6FF", fontSize: 11, marginTop: 8 },
  profileRolePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: PINK_SOFT,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 20,
    marginTop: 10,
  },
  profileRoleText: { color: PINK_DARK, fontSize: 11, fontWeight: "900" },
  profileInfoCard: {
    backgroundColor: WHITE,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: BORDER,
    paddingHorizontal: 16,
    paddingVertical: 17,
    marginBottom: 14,
  },
  profileInfoHeading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    marginBottom: 8,
  },
  profileInfoHeadingIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },
  profileInfoTitle: { color: NAVY, fontSize: 14, fontWeight: "900" },
  profileInfoSubtitle: { color: MUTED, fontSize: 11, marginTop: 3 },
  profileFieldIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: "#F2F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  profileFieldText: { flex: 1, gap: 4 },
  permissionChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 7,
  },
  permissionChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#EAF8F1",
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  permissionChipText: { color: "#167650", fontSize: 11, fontWeight: "800" },
  profileSignOutButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    backgroundColor: "#FFF1F2",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#F8DADD",
    paddingHorizontal: 16,
    paddingVertical: 15,
    marginTop: 2,
  },
  profileLargePhoto: {
    width: 90,
    height: 90,
    borderRadius: 30,
    backgroundColor: PINK_SOFT,
  },
  profileLargeFallback: {
    width: 90,
    height: 90,
    borderRadius: 30,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },
  profileLargeInitials: { color: PINK_DARK, fontSize: 26, fontWeight: "900" },
  profileDetailName: {
    color: WHITE,
    fontSize: 19,
    fontWeight: "900",
    marginTop: 14,
  },
  profileDetailRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: BORDER,
  },
  profileDetailLabel: { color: MUTED, fontSize: 11, fontWeight: "600" },
  profileDetailValue: { color: NAVY, fontSize: 13, fontWeight: "800" },
  profileNoDetails: {
    color: MUTED,
    fontSize: 12,
    lineHeight: 18,
    marginVertical: 8,
  },
  signOutText: { color: "#C94F5B", fontSize: 14, fontWeight: "800" },

  photoEditBadge: {
    position: "absolute",
    right: 5,
    bottom: 5,
    width: 28,
    height: 28,
    borderRadius: 10,
    backgroundColor: PINK,
    borderWidth: 2,
    borderColor: WHITE,
    alignItems: "center",
    justifyContent: "center",
  },
  photoModalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(24, 12, 48, 0.68)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  photoModalCard: {
    width: "100%",
    maxWidth: 360,
    borderRadius: 28,
    backgroundColor: WHITE,
    paddingHorizontal: 22,
    paddingTop: 26,
    paddingBottom: 22,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E7E0FA",
    shadowColor: "#1B0B39",
    shadowOpacity: 0.2,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 12,
  },
  photoModalClose: {
    position: "absolute",
    top: 12,
    right: 12,
    zIndex: 2,
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: "#F3F0FC",
    alignItems: "center",
    justifyContent: "center",
  },
  photoModalImageWrap: {
    width: 190,
    height: 190,
    borderRadius: 32,
    padding: 4,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 12,
  },
  photoModalImage: {
    width: "100%",
    height: "100%",
    borderRadius: 29,
    backgroundColor: PINK_SOFT,
  },
  photoModalFallback: {
    width: "100%",
    height: "100%",
    borderRadius: 29,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },
  photoModalInitials: { color: PINK_DARK, fontSize: 42, fontWeight: "900" },
  photoModalTitle: {
    color: NAVY,
    fontSize: 20,
    fontWeight: "900",
    marginTop: 18,
    textAlign: "center",
  },
  photoModalSubtitle: { color: MUTED, fontSize: 12, marginTop: 5 },
  changePhotoButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    width: "100%",
    backgroundColor: PINK,
    borderRadius: 15,
    paddingVertical: 15,
    marginTop: 22,
  },
  changePhotoButtonText: { color: WHITE, fontSize: 14, fontWeight: "900" },
  photoModalHint: {
    color: MUTED,
    fontSize: 11,
    lineHeight: 17,
    textAlign: "center",
    marginTop: 12,
  },
});