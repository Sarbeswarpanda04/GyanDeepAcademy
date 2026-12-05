import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Linking,
  RefreshControl,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Feather, Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import ViewShot, { captureRef } from "react-native-view-shot";
import * as Sharing from "expo-sharing";
import { supabase } from "../../lib/supabase";
import AppAlert, { type AppAlertType } from "../../components/AppAlert";

const NAVY = "#241344";
const PURPLE = "#611CD0";
const PURPLE_DARK = "#44109D";
const LAVENDER = "#EDE7FF";
const BG = "#F6F3FF";
const WHITE = "#FFFFFF";
const MUTED = "#6B7280";
const BORDER = "#E8E0F7";
const PINK = "#E94D88";
const PINK_DARK = "#C82D69";
const PINK_SOFT = "#FCE8F1";
const GOLD = "#D97706";
const GOLD_SOFT = "#FEF3C7";
const WHATSAPP = "#168A52";

type FilterRange = "all" | "today" | "week" | "month";
type ScopeMode = "my_classes" | "all";

type Student = {
  id: string;
  institute_id: string;
  full_name: string;
  phone: string | null;
  date_of_birth: string | null;
  photo_path: string | null;
  class_id: string | null;
  status: string;
  className: string;
  photoUrl: string | null;
  nextBirthday: Date;
  daysUntil: number;
  turningAge: number | null;
  isMyClass: boolean;
};

function startOfToday(): Date {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now;
}

function birthdayDetails(
  dob: string,
  today: Date,
): { nextBirthday: Date; daysUntil: number; turningAge: number | null } {
  const [birthYear, month, day] = dob.split("-").map(Number);
  const next = new Date(today.getFullYear(), month - 1, day);
  next.setHours(0, 0, 0, 0);
  if (next < today) next.setFullYear(today.getFullYear() + 1);

  const daysUntil = Math.round((next.getTime() - today.getTime()) / 86400000);
  const turningAge =
    Number.isFinite(birthYear) && birthYear > 1950
      ? next.getFullYear() - birthYear
      : null;

  return { nextBirthday: next, daysUntil, turningAge };
}

function displayDate(value: Date): string {
  return value.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    weekday: "short",
  });
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "S";
  return parts
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function normalizePhone(phone: string): string {
  let digits = phone.replace(/\D/g, "");
  if (digits.length === 10) digits = `91${digits}`;
  return digits;
}

function extractStoragePath(raw: string, bucket: string): string {
  let clean = raw.trim();
  const markers = [
    `/storage/v1/object/public/${bucket}/`,
    `/storage/v1/object/sign/${bucket}/`,
    `/storage/v1/object/authenticated/${bucket}/`,
  ];

  for (const marker of markers) {
    if (clean.includes(marker)) {
      clean = clean.slice(clean.indexOf(marker) + marker.length);
      break;
    }
  }

  clean = clean
    .split("?")[0]
    .replace(new RegExp(`^${bucket}/`), "")
    .replace(/^\/+/, "");

  try {
    clean = clean
      .split("/")
      .map((seg) => decodeURIComponent(seg))
      .join("/");
  } catch {
    // keep raw path
  }

  return clean;
}

async function resolveFromBucket(
  bucket: string,
  objectPath: string,
): Promise<string | null> {
  if (!objectPath) return null;

  const { data: signed, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(objectPath, 3600);

  if (!error && signed?.signedUrl) {
    return signed.signedUrl;
  }

  const { data: pub } = supabase.storage.from(bucket).getPublicUrl(objectPath);
  if (pub?.publicUrl) {
    return pub.publicUrl;
  }

  return null;
}

async function getPhotoUrl(path: string | null): Promise<string | null> {
  if (!path?.trim()) return null;
  const raw = path.trim();

  if (raw.startsWith("data:image/")) return raw;

  if (/^https?:\/\//i.test(raw) && !raw.includes("/storage/v1/object/")) {
    return raw;
  }

  const studentPath = extractStoragePath(raw, "student-photos");
  const fromStudentBucket = await resolveFromBucket(
    "student-photos",
    studentPath,
  );
  if (fromStudentBucket) return fromStudentBucket;

  // Fallback in case the path is stored in institute-assets
  const assetPath = extractStoragePath(raw, "institute-assets");
  const fromAssetBucket = await resolveFromBucket(
    "institute-assets",
    assetPath,
  );
  if (fromAssetBucket) return fromAssetBucket;

  return /^https?:\/\//i.test(raw) ? raw : null;
}

function wishMessage(
  studentName: string,
  teacherName: string,
  institute: string,
): string {
  const sender = teacherName ? `${teacherName} (${institute})` : institute;
  return `🎉🎂 Happy Birthday, ${studentName}! 🎂🎉\n\nWishing you a wonderful year filled with happiness, curiosity, confidence, and success in your studies. Keep learning, keep smiling, and keep shining! ✨📚\n\nWarm wishes,\n${sender}\n“Learn Today, Lead Tomorrow” 💜`;
}

export default function TeacherBirthdaysScreen() {
  const insets = useSafeAreaInsets();
  const [students, setStudents] = useState<Student[]>([]);
  const [instituteName, setInstituteName] = useState("GyanDeep Academy");
  const [teacherName, setTeacherName] = useState("");
  const [hasAssignedClasses, setHasAssignedClasses] = useState(false);
  const [scope, setScope] = useState<ScopeMode>("my_classes");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [rangeFilter, setRangeFilter] = useState<FilterRange>("all");
  const [failedPhotos, setFailedPhotos] = useState<Record<string, boolean>>({});

  // Birthday animations
  const floatAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const sparkleAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const floatLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(floatAnim, {
          toValue: -5,
          duration: 1600,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(floatAnim, {
          toValue: 0,
          duration: 1600,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );

    const pulseLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.06,
          duration: 1100,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1100,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );

    const sparkleLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(sparkleAnim, {
          toValue: 1,
          duration: 1400,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(sparkleAnim, {
          toValue: 0,
          duration: 1400,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );

    floatLoop.start();
    pulseLoop.start();
    sparkleLoop.start();

    return () => {
      floatLoop.stop();
      pulseLoop.stop();
      sparkleLoop.stop();
    };
  }, [floatAnim, pulseAnim, sparkleAnim]);

  const imageRefs = useRef<
    Record<string, React.ElementRef<typeof ViewShot> | null>
  >({});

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
  ) => setAlert({ visible: true, title, message, type });

  const loadBirthdays = useCallback(async (showLoader = true) => {
    if (showLoader) setLoading(true);
    try {
      const { data: auth, error: authError } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!auth.user) {
        router.replace("/login");
        return;
      }

      const { data: teacherProfile, error: teacherProfileError } =
        await supabase
          .from("institute_team_members")
          .select("id,institute_id,staff_id,full_name,role,is_active")
          .eq("user_id", auth.user.id)
          .eq("role", "teacher")
          .eq("is_active", true)
          .maybeSingle();

      if (teacherProfileError) throw teacherProfileError;
      if (!teacherProfile) {
        throw new Error(
          "Your active teacher profile was not found. Ask the institute owner to check your account.",
        );
      }

      const instituteId = teacherProfile.institute_id as string;
      const staffId = teacherProfile.staff_id as string | null;
      const today = startOfToday();

      const [
        studentResult,
        classResult,
        instituteResult,
        staffResult,
        timetableResult,
      ] = await Promise.all([
        supabase
          .from("institute_students")
          .select(
            "id,institute_id,full_name,phone,date_of_birth,photo_path,class_id,status",
          )
          .eq("institute_id", instituteId)
          .eq("status", "active")
          .not("date_of_birth", "is", null),
        supabase
          .from("institute_classes")
          .select("id,name")
          .eq("institute_id", instituteId),
        supabase
          .from("institutes")
          .select("name")
          .eq("id", instituteId)
          .maybeSingle(),
        staffId
          ? supabase
              .from("institute_staff")
              .select("full_name")
              .eq("id", staffId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        staffId
          ? supabase
              .from("institute_timetable_entries")
              .select("class_id")
              .eq("institute_id", instituteId)
              .eq("staff_id", staffId)
          : Promise.resolve({ data: [], error: null }),
      ]);

      if (studentResult.error) throw studentResult.error;
      if (classResult.error) throw classResult.error;
      if (instituteResult.error) throw instituteResult.error;

      const myClassIds = new Set<string>(
        ((timetableResult.data as { class_id: string | null }[]) ?? [])
          .map((row) => row.class_id)
          .filter((id): id is string => Boolean(id)),
      );

      const hasClasses = myClassIds.size > 0;
      setHasAssignedClasses(hasClasses);
      if (!hasClasses) {
        setScope("all");
      }

      const classNames = new Map(
        (classResult.data ?? []).map((c: any) => [c.id, c.name]),
      );

      const mapped = await Promise.all(
        (studentResult.data ?? []).map(async (s: any) => {
          const { nextBirthday, daysUntil, turningAge } = birthdayDetails(
            s.date_of_birth,
            today,
          );
          const photoUrl = await getPhotoUrl(s.photo_path);
          return {
            ...s,
            className: classNames.get(s.class_id) ?? "Class not assigned",
            photoUrl,
            nextBirthday,
            daysUntil,
            turningAge,
            isMyClass: Boolean(s.class_id && myClassIds.has(s.class_id)),
          } as Student;
        }),
      );

      mapped.sort(
        (a, b) =>
          a.daysUntil - b.daysUntil || a.full_name.localeCompare(b.full_name),
      );

      const resolvedTeacherName =
        (staffResult.data as { full_name?: string } | null)?.full_name?.trim() ||
        (teacherProfile.full_name as string | null)?.trim() ||
        "";

      setFailedPhotos({});
      setStudents(mapped);
      setTeacherName(resolvedTeacherName);
      setInstituteName(
        instituteResult.data?.name?.trim() || "GyanDeep Academy",
      );
    } catch (e) {
      showAlert(
        "Unable to load birthdays",
        e instanceof Error ? e.message : "Please try again.",
        "error",
      );
      setStudents([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadBirthdays(true);
    }, [loadBirthdays]),
  );

  const scopedStudents = useMemo(() => {
    if (scope === "my_classes" && hasAssignedClasses) {
      return students.filter((s) => s.isMyClass);
    }
    return students;
  }, [students, scope, hasAssignedClasses]);

  const filteredStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return scopedStudents.filter((s) => {
      if (rangeFilter === "today" && s.daysUntil !== 0) return false;
      if (rangeFilter === "week" && s.daysUntil > 7) return false;
      if (rangeFilter === "month" && s.daysUntil > 30) return false;
      if (!q) return true;
      return (
        s.full_name.toLowerCase().includes(q) ||
        s.className.toLowerCase().includes(q)
      );
    });
  }, [scopedStudents, query, rangeFilter]);

  const todays = useMemo(
    () => filteredStudents.filter((s) => s.daysUntil === 0),
    [filteredStudents],
  );
  const upcoming = useMemo(
    () => filteredStudents.filter((s) => s.daysUntil > 0),
    [filteredStudents],
  );

  const todayCountTotal = useMemo(
    () => scopedStudents.filter((s) => s.daysUntil === 0).length,
    [scopedStudents],
  );
  const thisWeekCountTotal = useMemo(
    () =>
      scopedStudents.filter((s) => s.daysUntil > 0 && s.daysUntil <= 7).length,
    [scopedStudents],
  );

  async function openWhatsApp(student: Student) {
    if (!student.phone) {
      showAlert(
        "Phone number missing",
        "This student does not have a phone number saved yet.",
        "warning",
      );
      return;
    }
    const phone = normalizePhone(student.phone);
    if (phone.length < 10) {
      showAlert(
        "Invalid phone number",
        "Check the phone number saved in the student's profile.",
        "warning",
      );
      return;
    }
    const url = `https://wa.me/${phone}?text=${encodeURIComponent(
      wishMessage(student.full_name, teacherName, instituteName),
    )}`;
    try {
      await Linking.openURL(url);
    } catch {
      showAlert(
        "WhatsApp unavailable",
        "Install WhatsApp or check the phone number and try again.",
        "error",
      );
    }
  }

  async function callStudent(student: Student) {
    if (!student.phone) return;
    const cleaned = student.phone.replace(/[^+\d]/g, "");
    if (!cleaned) return;
    try {
      await Linking.openURL(`tel:${cleaned}`);
    } catch {
      showAlert(
        "Unable to place call",
        "Please check the phone number.",
        "error",
      );
    }
  }

  async function shareBirthdayImage(student: Student) {
    setSharingId(student.id);
    try {
      const ref = imageRefs.current[student.id];
      if (!ref)
        throw new Error(
          "Birthday greeting is still preparing. Please try again.",
        );
      const uri = await captureRef(ref, {
        format: "png",
        quality: 1,
        result: "tmpfile",
      });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, {
          mimeType: "image/png",
          dialogTitle: `Birthday wishes for ${student.full_name}`,
          UTI: "public.png",
        });
      } else {
        await Share.share({
          message: wishMessage(student.full_name, teacherName, instituteName),
        });
      }
    } catch (e) {
      showAlert(
        "Unable to share image",
        e instanceof Error ? e.message : "Please try again.",
        "error",
      );
    } finally {
      setSharingId(null);
    }
  }

  function StudentBirthday({
    student,
    isToday,
  }: {
    student: Student;
    isToday: boolean;
  }) {
    const showPhoto = Boolean(student.photoUrl && !failedPhotos[student.id]);
    const isSoon = !isToday && student.daysUntil <= 3;

    return (
      <View style={[styles.studentCard, isToday && styles.studentCardToday]}>
        <View style={styles.studentRow}>
          <View style={styles.avatarWrap}>
            {showPhoto ? (
              <Image
                key={student.photoUrl}
                source={{ uri: student.photoUrl! }}
                style={[styles.avatar, isToday && styles.avatarToday]}
                resizeMode="cover"
                onError={() =>
                  setFailedPhotos((prev) => ({ ...prev, [student.id]: true }))
                }
              />
            ) : (
              <LinearGradient
                colors={
                  isToday ? ["#FCE4EF", "#F8C8DE"] : [LAVENDER, "#DFD3FF"]
                }
                style={[
                  styles.avatar,
                  styles.avatarFallback,
                  isToday && styles.avatarToday,
                ]}
              >
                <Text
                  style={[
                    styles.avatarInitials,
                    { color: isToday ? PINK : PURPLE },
                  ]}
                >
                  {getInitials(student.full_name)}
                </Text>
              </LinearGradient>
            )}

            {isToday ? (
              <Animated.View
                style={[
                  styles.avatarCrownBadge,
                  { transform: [{ scale: pulseAnim }] },
                ]}
              >
                <MaterialCommunityIcons
                  name="cake-variant"
                  size={13}
                  color={WHITE}
                />
              </Animated.View>
            ) : null}
          </View>

          <View style={styles.studentInfo}>
            <View style={styles.nameLine}>
              <Text style={styles.studentName} numberOfLines={1}>
                {student.full_name}
              </Text>
              {student.isMyClass && scope === "all" ? (
                <View style={styles.myClassTag}>
                  <Text style={styles.myClassTagText}>My Class</Text>
                </View>
              ) : null}
            </View>

            <View style={styles.metaBadgeRow}>
              <View style={styles.classBadge}>
                <Ionicons name="school-outline" size={11} color={PURPLE} />
                <Text style={styles.classBadgeText}>{student.className}</Text>
              </View>
            </View>

            <View style={styles.dateBadgeRow}>
              <View
                style={[
                  styles.datePill,
                  isToday
                    ? { backgroundColor: PINK_SOFT }
                    : isSoon
                      ? { backgroundColor: GOLD_SOFT }
                      : { backgroundColor: LAVENDER },
                ]}
              >
                <MaterialCommunityIcons
                  name={isToday ? "party-popper" : "cake-layered"}
                  size={13}
                  color={isToday ? PINK : isSoon ? GOLD : PURPLE}
                />
                <Text
                  style={[
                    styles.birthdayDate,
                    { color: isToday ? PINK : isSoon ? GOLD : PURPLE },
                  ]}
                >
                  {isToday
                    ? "Celebrating Today!"
                    : student.daysUntil === 1
                      ? `Tomorrow · ${displayDate(student.nextBirthday)}`
                      : `${displayDate(student.nextBirthday)} · In ${student.daysUntil} days`}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {isToday && (
          <>
            {/* Capturable Teacher Birthday Greeting Card */}
            <ViewShot
              ref={(ref) => {
                imageRefs.current[student.id] = ref;
              }}
              options={{ format: "png", quality: 1 }}
              style={styles.viewShotWrap}
            >
              <LinearGradient
                colors={["#FFF1F8", "#F9EFFF", "#ECE3FF"]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={styles.greetingImage}
              >
                <View style={styles.greetingTopBadge}>
                  <Text style={styles.greetingEmoji}>🎂 🎉 🎈 ✨</Text>
                </View>

                <Text style={styles.greetingKicker}>
                  SPECIAL BIRTHDAY WISHES
                </Text>

                <Text style={styles.greetingTitle}>Happy Birthday!</Text>

                {showPhoto ? (
                  <View style={styles.cardPhotoFrame}>
                    <Image
                      key={`card-${student.photoUrl}`}
                      source={{ uri: student.photoUrl! }}
                      style={styles.cardStudentPhoto}
                      resizeMode="cover"
                    />
                  </View>
                ) : (
                  <View style={styles.cardInitialCircle}>
                    <Text style={styles.cardInitialText}>
                      {getInitials(student.full_name)}
                    </Text>
                  </View>
                )}

                <Text style={styles.greetingName}>{student.full_name}</Text>

                <View style={styles.greetingClassPill}>
                  <Text style={styles.greetingClassLine}>
                    {student.className}
                    {student.turningAge
                      ? ` · Turning ${student.turningAge}`
                      : ""}
                  </Text>
                </View>

                <Text style={styles.greetingMessage}>
                  Wishing you a year filled with curiosity, bright ideas,
                  confidence, and wonderful achievements in your studies!
                </Text>

                <View style={styles.greetingDivider} />

                {teacherName ? (
                  <Text style={styles.greetingTeacher}>
                    With warm wishes, {teacherName}
                  </Text>
                ) : null}
                <Text style={styles.greetingInstitute}>{instituteName}</Text>
                <Text style={styles.greetingTagline}>
                  Learn Today, Lead Tomorrow ✨
                </Text>
              </LinearGradient>
            </ViewShot>

            {/* Quick Action Buttons */}
            <View style={styles.actionsRow}>
              <TouchableOpacity
                activeOpacity={0.85}
                style={[styles.actionButton, styles.whatsappButton]}
                onPress={() => void openWhatsApp(student)}
              >
                <Ionicons name="logo-whatsapp" size={16} color={WHITE} />
                <Text style={styles.actionText}>Wish on WhatsApp</Text>
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.85}
                style={[styles.actionButton, styles.imageButton]}
                onPress={() => void shareBirthdayImage(student)}
                disabled={sharingId === student.id}
              >
                {sharingId === student.id ? (
                  <ActivityIndicator size="small" color={PURPLE} />
                ) : (
                  <Ionicons name="share-social" size={16} color={PURPLE} />
                )}
                <Text style={[styles.actionText, { color: PURPLE }]}>
                  Share Card
                </Text>
              </TouchableOpacity>

              {student.phone ? (
                <TouchableOpacity
                  activeOpacity={0.85}
                  style={styles.callIconBtn}
                  onPress={() => void callStudent(student)}
                  accessibilityLabel={`Call ${student.full_name}`}
                >
                  <Ionicons name="call" size={16} color={NAVY} />
                </TouchableOpacity>
              ) : null}
            </View>
          </>
        )}
      </View>
    );
  }

  const filterTabs: { key: FilterRange; label: string; count: number }[] = [
    { key: "all", label: "All", count: scopedStudents.length },
    { key: "today", label: "Today", count: todayCountTotal },
    {
      key: "week",
      label: "This Week",
      count: scopedStudents.filter((s) => s.daysUntil <= 7).length,
    },
    {
      key: "month",
      label: "This Month",
      count: scopedStudents.filter((s) => s.daysUntil <= 30).length,
    },
  ];

  const sparkleOpacity = sparkleAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.45, 1],
  });

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor={PINK_DARK} />

      <LinearGradient
        colors={["#D93877", "#8B1EC4", PURPLE_DARK]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 8 }]}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            styles.confettiOrbOne,
            { opacity: sparkleOpacity, transform: [{ translateY: floatAnim }] },
          ]}
        />
        <Animated.View
          pointerEvents="none"
          style={[styles.confettiOrbTwo, { opacity: sparkleOpacity }]}
        />

        <View style={styles.headerTopRow}>
          <TouchableOpacity
            activeOpacity={0.8}
            style={styles.backButton}
            onPress={() => router.back()}
            accessibilityLabel="Go back"
          >
            <Feather name="arrow-left" size={20} color={WHITE} />
          </TouchableOpacity>

          <View style={{ flex: 1 }}>
            <Text style={styles.eyebrow}>BIRTHDAY CORNER</Text>
            <Text style={styles.headerTitle}>Student Birthdays</Text>
            <Text style={styles.headerSubtitle}>
              {new Date().toLocaleDateString("en-IN", {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
            </Text>
          </View>

          <TouchableOpacity
            activeOpacity={0.8}
            style={styles.refreshButton}
            onPress={() => void loadBirthdays(false)}
            accessibilityLabel="Refresh birthdays"
          >
            <Ionicons name="refresh" size={19} color={WHITE} />
          </TouchableOpacity>
        </View>

        {/* Birthday Celebration Banner (2-row layout prevents any counter clipping) */}
        <View style={styles.heroStrip}>
          <View style={styles.heroTopRow}>
            <Animated.View
              style={[
                styles.heroIcon,
                {
                  transform: [{ translateY: floatAnim }, { scale: pulseAnim }],
                },
              ]}
            >
              <MaterialCommunityIcons
                name="cake-variant"
                size={24}
                color={PINK_DARK}
              />
            </Animated.View>

            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={styles.heroTitleRow}>
                <Text style={styles.heroTitle} numberOfLines={1}>
                  {todayCountTotal > 0
                    ? `${todayCountTotal} Birthday${todayCountTotal === 1 ? "" : "s"} Today!`
                    : "Birthday Celebrations"}
                </Text>
                <Animated.View style={{ opacity: sparkleOpacity }}>
                  <Ionicons name="sparkles" size={15} color="#FDE68A" />
                </Animated.View>
              </View>
              <Text style={styles.heroSub} numberOfLines={1}>
                {todayCountTotal > 0
                  ? "Send a wish or share a greeting card"
                  : thisWeekCountTotal > 0
                    ? `${thisWeekCountTotal} student${thisWeekCountTotal === 1 ? "" : "s"} celebrating this week`
                    : `Upcoming birthdays · ${instituteName}`}
              </Text>
            </View>
          </View>

          <View style={styles.heroCounters}>
            <View
              style={[
                styles.heroCountBox,
                todayCountTotal > 0 && styles.heroCountBoxActive,
              ]}
            >
              <Text style={styles.heroCountNumber}>{todayCountTotal}</Text>
              <Text style={styles.heroCountLabel} numberOfLines={1}>
                TODAY
              </Text>
            </View>

            <View style={styles.heroCountBox}>
              <Text style={styles.heroCountNumber}>{thisWeekCountTotal}</Text>
              <Text style={styles.heroCountLabel} numberOfLines={1}>
                THIS WEEK
              </Text>
            </View>
          </View>
        </View>
      </LinearGradient>

      {loading ? (
        <View style={styles.loading}>
          <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
            <View style={styles.loadingCakeWrap}>
              <MaterialCommunityIcons
                name="cake-variant"
                size={34}
                color={PINK}
              />
            </View>
          </Animated.View>
          <Text style={styles.muted}>Finding student birthdays…</Text>
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          {/* Scope Switch + Search + Timeframe Filter */}
          <View style={styles.controlsWrap}>
            {hasAssignedClasses ? (
              <View style={styles.scopeSwitch}>
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => setScope("my_classes")}
                  style={[
                    styles.scopeTab,
                    scope === "my_classes" && styles.scopeTabActive,
                  ]}
                >
                  <Ionicons
                    name="school-outline"
                    size={14}
                    color={scope === "my_classes" ? WHITE : PURPLE}
                  />
                  <Text
                    style={[
                      styles.scopeTabText,
                      scope === "my_classes" && styles.scopeTabTextActive,
                    ]}
                  >
                    My Classes ({students.filter((s) => s.isMyClass).length})
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => setScope("all")}
                  style={[
                    styles.scopeTab,
                    scope === "all" && styles.scopeTabActive,
                  ]}
                >
                  <Ionicons
                    name="people-outline"
                    size={14}
                    color={scope === "all" ? WHITE : PURPLE}
                  />
                  <Text
                    style={[
                      styles.scopeTabText,
                      scope === "all" && styles.scopeTabTextActive,
                    ]}
                  >
                    All Students ({students.length})
                  </Text>
                </TouchableOpacity>
              </View>
            ) : null}

            <View style={styles.searchBox}>
              <Ionicons name="search" size={17} color={MUTED} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search student name or class…"
                placeholderTextColor="#9CA3AF"
                style={styles.searchInput}
              />
              {query.length > 0 && (
                <TouchableOpacity onPress={() => setQuery("")}>
                  <Ionicons name="close-circle" size={18} color={MUTED} />
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.filterWrap}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterPillsRow}
              >
                {filterTabs.map((tab) => {
                  const active = rangeFilter === tab.key;
                  return (
                    <TouchableOpacity
                      key={tab.key}
                      activeOpacity={0.8}
                      onPress={() => setRangeFilter(tab.key)}
                      style={[styles.pill, active && styles.pillActive]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.pillText,
                          active && styles.pillTextActive,
                        ]}
                      >
                        {tab.label}
                      </Text>
                      <View
                        style={[
                          styles.pillCountBadge,
                          active && styles.pillCountBadgeActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.pillCountText,
                            active && styles.pillCountTextActive,
                          ]}
                        >
                          {tab.count}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          </View>

          <ScrollView
            contentContainerStyle={[
              styles.content,
              { paddingBottom: Math.max(insets.bottom, 16) + 24 },
            ]}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  void loadBirthdays(false);
                }}
                tintColor={PINK}
              />
            }
          >
            {/* Today's Birthdays Section */}
            <View style={styles.sectionHeading}>
              <View style={styles.sectionTitleRow}>
                <View
                  style={[
                    styles.sectionIconBadge,
                    { backgroundColor: PINK_SOFT },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="party-popper"
                    size={16}
                    color={PINK}
                  />
                </View>
                <View>
                  <Text style={styles.sectionTitle}>Today&apos;s birthdays</Text>
                  <Text style={styles.sectionSubtitle}>
                    Send a wish or share a greeting card
                  </Text>
                </View>
              </View>
              <View style={[styles.countPill, { backgroundColor: PINK_SOFT }]}>
                <Text style={[styles.countPillText, { color: PINK }]}>
                  {todays.length}
                </Text>
              </View>
            </View>

            {todays.length ? (
              todays.map((s) => (
                <StudentBirthday key={s.id} student={s} isToday />
              ))
            ) : (
              <View style={styles.emptyCard}>
                <View style={styles.emptyIcon}>
                  <MaterialCommunityIcons
                    name="cake-variant-outline"
                    size={26}
                    color={PINK}
                  />
                </View>
                <Text style={styles.emptyTitle}>No birthdays today</Text>
                <Text style={styles.emptyText}>
                  {query || rangeFilter !== "all"
                    ? "No matching birthdays today for this filter."
                    : scope === "my_classes" && hasAssignedClasses
                      ? "None of your assigned class students have a birthday today."
                      : "There are no student birthdays today. Check the upcoming list below."}
                </Text>
              </View>
            )}

            {/* Upcoming Birthdays Section */}
            <View style={[styles.sectionHeading, { marginTop: 22 }]}>
              <View style={styles.sectionTitleRow}>
                <View
                  style={[
                    styles.sectionIconBadge,
                    { backgroundColor: LAVENDER },
                  ]}
                >
                  <MaterialCommunityIcons
                    name="balloon"
                    size={16}
                    color={PURPLE}
                  />
                </View>
                <View>
                  <Text style={styles.sectionTitle}>Upcoming birthdays</Text>
                  <Text style={styles.sectionSubtitle}>
                    Next student celebrations on the calendar
                  </Text>
                </View>
              </View>
              <View style={styles.countPill}>
                <Text style={styles.countPillText}>{upcoming.length}</Text>
              </View>
            </View>

            {upcoming.length ? (
              upcoming.map((s) => (
                <StudentBirthday key={s.id} student={s} isToday={false} />
              ))
            ) : (
              <View style={styles.emptyCard}>
                <View
                  style={[styles.emptyIcon, { backgroundColor: LAVENDER }]}
                >
                  <MaterialCommunityIcons
                    name="calendar-heart"
                    size={26}
                    color={PURPLE}
                  />
                </View>
                <Text style={styles.emptyTitle}>
                  No upcoming birthdays found
                </Text>
                <Text style={styles.emptyText}>
                  {query || rangeFilter !== "all"
                    ? "Try clearing your search or selecting All."
                    : "Active students with a saved date of birth will appear here."}
                </Text>
              </View>
            )}

            <Text style={styles.footer}>
              {instituteName} · Learn Today, Lead Tomorrow
            </Text>
          </ScrollView>
        </View>
      )}

      <AppAlert
        visible={alert.visible}
        title={alert.title}
        message={alert.message}
        type={alert.type}
        confirmLabel="OK"
        onConfirm={() => setAlert((a) => ({ ...a, visible: false }))}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },

  header: {
    paddingHorizontal: 18,
    paddingBottom: 18,
    borderBottomLeftRadius: 28,
    borderBottomRightRadius: 28,
    gap: 14,
    overflow: "hidden",
  },
  confettiOrbOne: {
    position: "absolute",
    top: -18,
    right: -14,
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: "rgba(255, 224, 130, 0.14)",
  },
  confettiOrbTwo: {
    position: "absolute",
    bottom: -26,
    left: 24,
    width: 86,
    height: 86,
    borderRadius: 43,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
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
    backgroundColor: "rgba(255,255,255,0.18)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.26)",
    alignItems: "center",
    justifyContent: "center",
  },
  refreshButton: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: "rgba(255,255,255,0.18)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.26)",
    alignItems: "center",
    justifyContent: "center",
  },
  eyebrow: {
    color: "#FFE0EC",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.5,
  },
  headerTitle: {
    color: WHITE,
    fontSize: 23,
    fontWeight: "900",
    letterSpacing: -0.4,
    marginTop: 2,
  },
  headerSubtitle: { color: "#F7E6FF", fontSize: 11.5, marginTop: 2 },

  heroStrip: {
    borderRadius: 20,
    padding: 13,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.26)",
    gap: 11,
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  heroIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: "#FFF1F7",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#4A0A26",
    shadowOpacity: 0.16,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  heroTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  heroTitle: {
    color: WHITE,
    fontSize: 15,
    fontWeight: "900",
    flexShrink: 1,
  },
  heroSub: { color: "#F7E6FF", fontSize: 11.5, marginTop: 2 },
  heroCounters: {
    flexDirection: "row",
    gap: 9,
  },
  heroCountBox: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 13,
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  heroCountBoxActive: {
    backgroundColor: "rgba(255,255,255,0.28)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.45)",
  },
  heroCountNumber: { color: WHITE, fontSize: 16, fontWeight: "900" },
  heroCountLabel: {
    color: "#FFE4F0",
    fontSize: 9.5,
    fontWeight: "900",
    letterSpacing: 0.6,
  },

  controlsWrap: {
    paddingHorizontal: 16,
    paddingTop: 14,
    gap: 10,
  },
  scopeSwitch: {
    flexDirection: "row",
    backgroundColor: WHITE,
    borderRadius: 14,
    padding: 4,
    borderWidth: 1,
    borderColor: BORDER,
    gap: 6,
  },
  scopeTab: {
    flex: 1,
    height: 36,
    borderRadius: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  scopeTabActive: {
    backgroundColor: PURPLE,
  },
  scopeTabText: {
    color: PURPLE,
    fontSize: 12,
    fontWeight: "800",
  },
  scopeTabTextActive: {
    color: WHITE,
  },

  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: BORDER,
    backgroundColor: WHITE,
    paddingHorizontal: 13,
    height: 44,
  },
  searchInput: {
    flex: 1,
    color: NAVY,
    fontSize: 13.5,
    paddingVertical: 0,
  },
  filterWrap: {
    height: 36,
    justifyContent: "center",
  },
  filterPillsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingRight: 8,
  },
  pill: {
    height: 34,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: WHITE,
    borderRadius: 11,
    paddingHorizontal: 11,
    borderWidth: 1,
    borderColor: BORDER,
  },
  pillActive: {
    backgroundColor: PINK,
    borderColor: PINK,
  },
  pillText: {
    color: NAVY,
    fontSize: 12,
    fontWeight: "800",
  },
  pillTextActive: { color: WHITE },
  pillCountBadge: {
    minWidth: 19,
    height: 19,
    borderRadius: 6,
    paddingHorizontal: 5,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },
  pillCountBadgeActive: {
    backgroundColor: "rgba(255,255,255,0.24)",
  },
  pillCountText: {
    color: PINK,
    fontSize: 10.5,
    fontWeight: "900",
  },
  pillCountTextActive: { color: WHITE },

  content: { paddingHorizontal: 16, paddingTop: 12 },

  sectionHeading: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 11,
  },
  sectionTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  sectionIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionTitle: { color: NAVY, fontSize: 17, fontWeight: "900" },
  sectionSubtitle: { color: MUTED, fontSize: 11.5, marginTop: 1 },
  countPill: {
    minWidth: 30,
    height: 28,
    borderRadius: 10,
    paddingHorizontal: 9,
    backgroundColor: LAVENDER,
    alignItems: "center",
    justifyContent: "center",
  },
  countPillText: { color: PURPLE, fontSize: 13, fontWeight: "900" },

  studentCard: {
    backgroundColor: WHITE,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 13,
    marginBottom: 12,
    shadowColor: PURPLE_DARK,
    shadowOpacity: 0.045,
    shadowRadius: 9,
    shadowOffset: { width: 0, height: 3 },
    elevation: 1,
  },
  studentCardToday: {
    borderColor: "#F5B8D2",
    borderWidth: 1.5,
  },
  studentRow: { flexDirection: "row", alignItems: "center", gap: 13 },
  avatarWrap: {
    position: "relative",
    width: 64,
    height: 64,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 20,
    backgroundColor: LAVENDER,
  },
  avatarToday: {
    borderWidth: 2.5,
    borderColor: PINK,
  },
  avatarFallback: { alignItems: "center", justifyContent: "center" },
  avatarInitials: {
    fontSize: 21,
    fontWeight: "900",
  },
  avatarCrownBadge: {
    position: "absolute",
    bottom: -3,
    right: -3,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: PINK,
    borderWidth: 2,
    borderColor: WHITE,
    alignItems: "center",
    justifyContent: "center",
  },
  studentInfo: { flex: 1, minWidth: 0 },
  nameLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  studentName: {
    color: NAVY,
    fontSize: 16,
    fontWeight: "900",
    flexShrink: 1,
  },
  myClassTag: {
    backgroundColor: "#E7F8F0",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  myClassTagText: {
    color: "#16845D",
    fontSize: 9.5,
    fontWeight: "800",
  },
  metaBadgeRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 5,
  },
  classBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: LAVENDER,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
  },
  classBadgeText: {
    color: PURPLE,
    fontSize: 11,
    fontWeight: "800",
  },
  dateBadgeRow: {
    flexDirection: "row",
    marginTop: 6,
  },
  datePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8.5,
    paddingVertical: 3.5,
    borderRadius: 8,
  },
  birthdayDate: { fontSize: 11.5, fontWeight: "800" },

  // Greeting Card (ViewShot)
  viewShotWrap: {
    marginTop: 14,
    borderRadius: 18,
    overflow: "hidden",
  },
  greetingImage: {
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 18,
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: "#F3C4D8",
  },
  greetingTopBadge: {
    backgroundColor: "rgba(255,255,255,0.85)",
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 20,
    marginBottom: 6,
  },
  greetingEmoji: { fontSize: 18 },
  greetingKicker: {
    color: "#9D3566",
    fontSize: 8.5,
    fontWeight: "900",
    letterSpacing: 1.4,
    textAlign: "center",
  },
  greetingTitle: {
    color: NAVY,
    fontSize: 24,
    fontWeight: "900",
    marginTop: 3,
  },
  cardPhotoFrame: {
    width: 78,
    height: 78,
    borderRadius: 39,
    borderWidth: 3,
    borderColor: PINK,
    overflow: "hidden",
    backgroundColor: WHITE,
    marginTop: 10,
    marginBottom: 8,
  },
  cardStudentPhoto: {
    width: "100%",
    height: "100%",
  },
  cardInitialCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: WHITE,
    borderWidth: 2.5,
    borderColor: PINK,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 10,
    marginBottom: 8,
  },
  cardInitialText: {
    color: PINK,
    fontSize: 24,
    fontWeight: "900",
  },
  greetingName: {
    color: PINK_DARK,
    fontSize: 20,
    fontWeight: "900",
    textAlign: "center",
  },
  greetingClassPill: {
    backgroundColor: "rgba(97, 28, 208, 0.1)",
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 10,
    marginTop: 4,
  },
  greetingClassLine: {
    color: PURPLE,
    fontSize: 11,
    fontWeight: "800",
  },
  greetingMessage: {
    color: "#4B4453",
    fontSize: 11.5,
    textAlign: "center",
    lineHeight: 17,
    marginTop: 9,
    maxWidth: 280,
  },
  greetingDivider: {
    width: 48,
    height: 2.5,
    borderRadius: 2,
    backgroundColor: PINK,
    marginTop: 12,
    marginBottom: 8,
  },
  greetingTeacher: {
    color: PURPLE,
    fontSize: 11.5,
    fontWeight: "800",
    marginBottom: 2,
  },
  greetingInstitute: { color: NAVY, fontSize: 12.5, fontWeight: "900" },
  greetingTagline: {
    color: "#6B6275",
    fontSize: 10,
    fontWeight: "700",
    marginTop: 2,
  },

  // Actions
  actionsRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  actionButton: {
    flex: 1,
    minHeight: 43,
    borderRadius: 13,
    paddingHorizontal: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  whatsappButton: { backgroundColor: WHATSAPP },
  imageButton: {
    backgroundColor: LAVENDER,
    borderWidth: 1,
    borderColor: "#DDD0FF",
  },
  callIconBtn: {
    width: 43,
    height: 43,
    borderRadius: 13,
    backgroundColor: "#F3F4F6",
    borderWidth: 1,
    borderColor: BORDER,
    alignItems: "center",
    justifyContent: "center",
  },
  actionText: { color: WHITE, fontSize: 12.5, fontWeight: "800" },

  emptyCard: {
    backgroundColor: WHITE,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 22,
    alignItems: "center",
  },
  emptyIcon: {
    width: 50,
    height: 50,
    borderRadius: 17,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 10,
  },
  emptyTitle: {
    color: NAVY,
    fontSize: 15,
    fontWeight: "900",
    textAlign: "center",
  },
  emptyText: {
    color: MUTED,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 5,
  },
  loadingCakeWrap: {
    width: 68,
    height: 68,
    borderRadius: 24,
    backgroundColor: PINK_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },
  muted: { color: MUTED, marginTop: 12, fontSize: 13, fontWeight: "700" },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  footer: {
    color: MUTED,
    fontSize: 11,
    fontWeight: "600",
    textAlign: "center",
    marginTop: 22,
    marginBottom: 8,
  },
});