import React, { useEffect, useState } from "react";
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
import { Feather, Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";
import { router, useLocalSearchParams } from "expo-router";
import { supabase } from "../lib/supabase";
import AppAlert, { type AppAlertType } from "../components/AppAlert";

const PRIMARY = "#4C02F7";
const PURPLE_DARK = "#351078";
const PURPLE_SOFT = "#EFE9FF";
const BG = "#F5F3FF";
const MUTED = "#6E6884";
const BORDER = "#E4DDF7";
const WHITE = "#FFFFFF";
const DANGER = "#C34C57";

const HOLIDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

type SalaryType = "monthly" | "daily" | "batch";

const dateISO = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const prettyDate = (value: string) =>
  value
    ? new Date(`${value}T12:00:00`).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      })
    : "Select date";

function base64ToBytes(base64: string): Uint8Array {
  const alphabet =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, "");
  const output: number[] = [];
  let buffer = 0;
  let bits = 0;

  for (const char of clean) {
    if (char === "=") break;
    const value = alphabet.indexOf(char);
    if (value < 0) continue;

    buffer = (buffer << 6) | value;
    bits += 6;

    if (bits >= 8) {
      bits -= 8;
      output.push((buffer >> bits) & 0xff);
    }
  }

  return new Uint8Array(output);
}

export default function AddTeacherScreen() {
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const teacherId = Array.isArray(params.id) ? params.id[0] : params.id;
  const isEditing = Boolean(teacherId);
  const [appAlert, setAppAlert] = useState<{
    visible: boolean;
    title: string;
    message: string;
    type: AppAlertType;
    confirmLabel: string;
    cancelLabel?: string;
    onConfirm?: () => void;
    onCancel?: () => void;
  }>({
    visible: false,
    title: "",
    message: "",
    type: "info",
    confirmLabel: "OK",
  });

  const showAppAlert = (
    title: string,
    message?: string,
    buttons?: Array<{ text?: string; onPress?: () => void; style?: string }>,
  ) => {
    const confirm = buttons?.[0];
    const cancel = buttons?.[1];
    const normalizedTitle = title.toLowerCase();
    const type: AppAlertType =
      /fail|error|unable|invalid|cannot|could not|permission required|not linked|expired/.test(
        normalizedTitle,
      )
        ? "error"
        : /success|added|updated/.test(normalizedTitle)
          ? "success"
          : /required|holiday|future|warning/.test(normalizedTitle)
            ? "warning"
            : "info";

    setAppAlert({
      visible: true,
      title,
      message: message ?? "",
      type,
      confirmLabel: confirm?.text ?? "OK",
      cancelLabel: cancel?.text,
      onConfirm: confirm?.onPress,
      onCancel: cancel?.onPress,
    });
  };

  const closeAppAlert = () =>
    setAppAlert((current) => ({ ...current, visible: false }));

  const [instituteId, setInstituteId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [photo, setPhoto] = useState("");
  const [photoSelected, setPhotoSelected] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [staffType, setStaffType] = useState("Teacher");

  const [salaryType, setSalaryType] = useState<SalaryType>("monthly");
  const [amount, setAmount] = useState("");
  const [weeklyHolidays, setWeeklyHolidays] = useState<string[]>(["Sun"]);

  const [dob, setDob] = useState("");
  const [joiningDate, setJoiningDate] = useState("");
  const [dateOpen, setDateOpen] = useState(false);
  const [calendarTarget, setCalendarTarget] = useState<"dob" | "joining">(
    "dob",
  );
  const [calendarMonth, setCalendarMonth] = useState(new Date());
  const [showYearPicker, setShowYearPicker] = useState(false);
  const currentYear = new Date().getFullYear();
  const yearOptions = Array.from(
    { length: currentYear + 11 - 1900 },
    (_, index) => currentYear + 10 - index,
  );

  useEffect(() => {
    let mounted = true;

    async function loadInstitute() {
      setLoading(true);
      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError) throw authError;
        if (!user) throw new Error("Please sign in first.");

        const { data: memberships, error } = await supabase
          .from("institute_members")
          .select("institute_id, role")
          .eq("user_id", user.id);

        if (error) throw error;
        if (!memberships?.length) {
          throw new Error("Your account is not linked to an institute.");
        }
        if (memberships.length !== 1) {
          throw new Error("Select one active institute first.");
        }
        if (!["owner", "manager"].includes(memberships[0].role)) {
          throw new Error("Only owners and managers can manage teachers.");
        }

        const activeInstituteId = memberships[0].institute_id;
        if (mounted) setInstituteId(activeInstituteId);

        if (teacherId) {
          const { data: person, error: personError } = await supabase
            .from("institute_staff")
            .select(
              "id,full_name,phone,photo_path,staff_type,salary_type,salary_amount,date_of_birth,joining_date,weekly_holidays,status",
            )
            .eq("id", teacherId)
            .eq("institute_id", activeInstituteId)
            .maybeSingle();

          if (personError) throw personError;
          if (!person) throw new Error("Teacher record was not found.");
          if (!mounted) return;

          setName(person.full_name ?? "");
          setPhone(person.phone ?? "");
          setStaffType(
            (person.staff_type ?? "teacher")
              .toLowerCase()
              .replace(/^\w/, (letter: string) => letter.toUpperCase()),
          );
          setSalaryType((person.salary_type ?? "monthly") as SalaryType);
          setAmount(String(person.salary_amount ?? ""));
          setWeeklyHolidays(
            Array.isArray(person.weekly_holidays) &&
              person.weekly_holidays.length
              ? person.weekly_holidays
              : ["Sun"],
          );
          setDob(person.date_of_birth ?? "");
          setJoiningDate(person.joining_date ?? "");

          if (person.photo_path) {
            const { data: photoData } = await supabase.storage
              .from("staff-photos")
              .createSignedUrl(person.photo_path, 3600);
            if (mounted) setPhoto(photoData?.signedUrl ?? "");
          }
        }
      } catch (error: any) {
        showAppAlert("Cannot open form", error?.message ?? "Please try again.");
      } finally {
        if (mounted) setLoading(false);
      }
    }

    void loadInstitute();
    return () => {
      mounted = false;
    };
  }, [teacherId]);

  const choosePhoto = async () => {
    try {
      const permission =
        await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (!permission.granted) {
        showAppAlert(
          "Permission required",
          "Allow photo library access to select a teacher photo.",
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!result.canceled && result.assets?.[0]?.uri) {
        setPhoto(result.assets[0].uri);
        setPhotoSelected(true);
      }
    } catch (error: any) {
      showAppAlert(
        "Photo selection failed",
        error?.message ?? "Could not open the photo library.",
      );
    }
  };

  const toggleHoliday = (day: string) => {
    setWeeklyHolidays((current) =>
      current.includes(day)
        ? current.filter((item) => item !== day)
        : [...current, day],
    );
  };

  async function uploadTeacherPhoto(staffId: string): Promise<string> {
    if (!photo) {
      throw new Error("Select a teacher photo before uploading.");
    }

    const selectedAsset = photo;
    const extensionFromUri = selectedAsset
      .split("?")[0]
      .split(".")
      .pop()
      ?.toLowerCase();

    const mimeType =
      extensionFromUri === "png"
        ? "image/png"
        : extensionFromUri === "webp"
          ? "image/webp"
          : "image/jpeg";

    const extension =
      mimeType === "image/png"
        ? "png"
        : mimeType === "image/webp"
          ? "webp"
          : "jpg";

    const base64 = await FileSystem.readAsStringAsync(selectedAsset, {
      encoding: FileSystem.EncodingType.Base64,
    });

    if (!base64) {
      throw new Error("The selected image is empty. Please select it again.");
    }

    const bytes = base64ToBytes(base64);
    if (!bytes.length) {
      throw new Error("Could not decode the selected image.");
    }

    const path = `${instituteId}/${staffId}/profile.${extension}`;

    const { error: uploadError } = await supabase.storage
      .from("staff-photos")
      .upload(path, bytes, {
        upsert: true,
        contentType: mimeType,
      });

    if (uploadError) {
      throw new Error(`Supabase Storage: ${uploadError.message}`);
    }

    const { error: updateError } = await supabase
      .from("institute_staff")
      .update({ photo_path: path })
      .eq("id", staffId)
      .eq("institute_id", instituteId);

    if (updateError) {
      throw new Error(`Could not save photo path: ${updateError.message}`);
    }

    return path;
  }

  const saveTeacher = async () => {
    if (!instituteId) {
      showAppAlert("Institute unavailable", "Reopen this page and try again.");
      return;
    }

    if (!name.trim()) {
      showAppAlert("Name required", "Enter the teacher's full name.");
      return;
    }

    if (phone.trim() && !/^\d{10}$/.test(phone.trim())) {
      showAppAlert("Invalid phone", "Enter a 10-digit mobile number.");
      return;
    }

    const salaryAmount = Number(amount);
    if (!amount.trim() || !Number.isFinite(salaryAmount) || salaryAmount < 0) {
      showAppAlert("Invalid salary", "Enter a valid salary amount.");
      return;
    }

    if (!weeklyHolidays.length) {
      showAppAlert("Weekly holidays", "Select at least one holiday.");
      return;
    }

    if (dob && dob > dateISO(new Date())) {
      showAppAlert("Invalid date", "Date of birth cannot be in the future.");
      return;
    }

    setSaving(true);

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) throw authError;
      if (!user) throw new Error("Your session expired. Sign in again.");

      const { data: membership, error: membershipError } = await supabase
        .from("institute_members")
        .select("institute_id, role")
        .eq("user_id", user.id)
        .eq("institute_id", instituteId)
        .maybeSingle();

      if (membershipError) throw membershipError;
      if (!membership || !["owner", "manager"].includes(membership.role)) {
        throw new Error("You do not have permission to manage teachers.");
      }

      const teacherValues = {
        institute_id: instituteId,
        full_name: name.trim(),
        phone: phone.trim() || null,
        staff_type: staffType.toLowerCase(),
        salary_type: salaryType,
        salary_amount: salaryAmount,
        weekly_holidays: weeklyHolidays,
        date_of_birth: dob || null,
        joining_date: joiningDate || null,
      };

      let savedTeacherId = teacherId;

      if (isEditing && teacherId) {
        const { error: updateError } = await supabase
          .from("institute_staff")
          .update(teacherValues)
          .eq("id", teacherId)
          .eq("institute_id", instituteId);
        if (updateError) throw updateError;
      } else {
        const { data: staff, error: insertError } = await supabase
          .from("institute_staff")
          .insert({
            ...teacherValues,
            status: "active",
            created_by: user.id,
          })
          .select("id")
          .single();
        if (insertError) throw insertError;
        if (!staff?.id)
          throw new Error("Teacher was created but no ID was returned.");
        savedTeacherId = staff.id;
      }

      if (photoSelected && photo && savedTeacherId) {
        try {
          await uploadTeacherPhoto(savedTeacherId);
        } catch (photoError: any) {
          showAppAlert(
            isEditing
              ? "Teacher updated, photo upload failed"
              : "Teacher created, photo upload failed",
            `${photoError?.message ?? "Unknown photo error"}\n\nThe teacher details were saved, but the new photo could not be uploaded.`,
            [
              {
                text: "Back to Teachers",
                onPress: () => router.replace("/teacher" as never),
              },
              { text: "Stay here", style: "cancel" },
            ],
          );
          return;
        }
      }

      showAppAlert(
        isEditing ? "Teacher updated" : "Teacher added",
        `${name.trim()} ${isEditing ? "has been updated" : "has been added"} successfully${photoSelected ? " with photo" : ""}.`,
        [{ text: "OK", onPress: () => router.replace("/teacher" as never) }],
      );
    } catch (error: any) {
      showAppAlert(
        "Could not save teacher",
        error?.message ?? "Please try again.",
      );
    } finally {
      setSaving(false);
    }
  };

  const salaryLabel =
    salaryType === "monthly"
      ? "Monthly salary (₹)"
      : salaryType === "daily"
        ? "Daily wages (₹)"
        : "Batch wages (₹)";

  const openDatePicker = (target: "dob" | "joining") => {
    setCalendarTarget(target);
    const currentValue = target === "dob" ? dob : joiningDate;
    let initial = new Date();
    if (/^\d{4}-\d{2}-\d{2}$/.test(currentValue)) {
      const [year, month, day] = currentValue.split("-").map(Number);
      initial = new Date(year, month - 1, day, 12, 0, 0);
    }
    setCalendarMonth(new Date(initial.getFullYear(), initial.getMonth(), 1));
    setShowYearPicker(false);
    setDateOpen(true);
  };

  const todayISO = () => dateISO(new Date());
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

  const selectCalendarDate = (value: string) => {
    if (calendarTarget === "dob") setDob(value);
    else setJoiningDate(value);
    setDateOpen(false);
    setShowYearPicker(false);
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <StatusBar barStyle="light-content" backgroundColor={PURPLE_DARK} />

      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          style={styles.backButton}
          hitSlop={8}
          accessibilityLabel="Go back"
        >
          <Feather name="arrow-left" size={20} color={WHITE} />
        </Pressable>
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle}>
            {isEditing ? "Edit Teacher" : "Add Teacher"}
          </Text>
          <Text style={styles.headerSubtitle}>
            {isEditing
              ? "Update profile, pay & schedule"
              : "Create staff profile & pay rate"}
          </Text>
        </View>
      </View>

      {loading ? (
        <View style={styles.loader}>
          <ActivityIndicator size="large" color={PRIMARY} />
          <Text style={styles.loadingText}>
            {isEditing ? "Loading teacher details…" : "Preparing form…"}
          </Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Basic Profile Card */}
          <View style={styles.card}>
            <Pressable style={styles.photoArea} onPress={choosePhoto}>
              <View style={styles.photoFrame}>
                {photo ? (
                  <Image source={{ uri: photo }} style={styles.photo} />
                ) : (
                  <View style={styles.photoPlaceholder}>
                    <Ionicons
                      name="person-outline"
                      size={32}
                      color={PRIMARY}
                    />
                  </View>
                )}
                <View style={styles.cameraBadge}>
                  <Feather name="camera" size={13} color={WHITE} />
                </View>
              </View>
              <Text style={styles.photoLabel}>
                {photo ? "Change photo" : "Upload photo"}
              </Text>
              <Text style={styles.photoHint}>Square portrait works best</Text>
            </Pressable>

            <Text style={styles.label}>Full name</Text>
            <View style={styles.inputBox}>
              <Feather name="user" size={17} color={MUTED} />
              <TextInput
                value={name}
                onChangeText={setName}
                placeholder="e.g. Anita Sharma"
                placeholderTextColor="#9B94B0"
                style={styles.inputField}
                autoCapitalize="words"
                returnKeyType="next"
              />
            </View>

            <Text style={styles.label}>
              Phone number <Text style={styles.optional}>(optional)</Text>
            </Text>
            <View style={styles.inputBox}>
              <Text style={styles.countryCode}>+91</Text>
              <View style={styles.inputDivider} />
              <TextInput
                value={phone}
                onChangeText={(value) =>
                  setPhone(value.replace(/\D/g, "").slice(0, 10))
                }
                placeholder="10-digit mobile number"
                placeholderTextColor="#9B94B0"
                keyboardType="phone-pad"
                style={styles.inputField}
                maxLength={10}
              />
            </View>

            <Text style={styles.label}>Staff type</Text>
            <View style={styles.chips}>
              {[
                "Teacher",
                "Peon",
                "Driver",
                "Accountant",
                "Receptionist",
                "Other",
              ].map((item) => {
                const selected = staffType === item;
                return (
                  <Pressable
                    key={item}
                    onPress={() => setStaffType(item)}
                    style={[styles.chip, selected && styles.chipSelected]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selected && styles.chipTextSelected,
                      ]}
                    >
                      {item}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* Compensation Card */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Ionicons name="wallet-outline" size={18} color={PRIMARY} />
              <Text style={styles.cardSectionTitle}>Compensation</Text>
            </View>

            <Text style={styles.compactLabel}>Salary type</Text>
            <View style={styles.salarySegment}>
              {(
                [
                  { label: "Monthly", value: "monthly" },
                  { label: "Daily", value: "daily" },
                  { label: "Batch", value: "batch" },
                ] as const
              ).map((item) => {
                const selected = salaryType === item.value;
                return (
                  <Pressable
                    key={item.value}
                    onPress={() => setSalaryType(item.value)}
                    style={[
                      styles.salarySegmentItem,
                      selected && styles.salarySegmentSelected,
                    ]}
                  >
                    <Text
                      style={[
                        styles.salarySegmentText,
                        selected && styles.salarySegmentTextSelected,
                      ]}
                    >
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.label}>{salaryLabel}</Text>
            <View style={styles.inputBox}>
              <Text style={styles.rupee}>₹</Text>
              <TextInput
                value={amount}
                onChangeText={setAmount}
                placeholder="0"
                placeholderTextColor="#9B94B0"
                keyboardType="decimal-pad"
                style={styles.moneyField}
              />
            </View>
          </View>

          {/* Schedule & Dates Card */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Ionicons name="calendar-outline" size={18} color={PRIMARY} />
              <Text style={styles.cardSectionTitle}>Schedule & Dates</Text>
            </View>

            <Text style={styles.compactLabel}>
              Weekly holidays{" "}
              <Text style={styles.optional}>(select multiple)</Text>
            </Text>
            <View style={styles.holidays}>
              {HOLIDAYS.map((day) => {
                const selected = weeklyHolidays.includes(day);
                return (
                  <Pressable
                    key={day}
                    onPress={() => toggleHoliday(day)}
                    style={[styles.day, selected && styles.daySelected]}
                  >
                    <Text
                      style={[
                        styles.dayText,
                        selected && styles.dayTextSelected,
                      ]}
                    >
                      {day}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.label}>
              Joining date <Text style={styles.optional}>(optional)</Text>
            </Text>
            <Pressable
              style={styles.dateInput}
              onPress={() => openDatePicker("joining")}
            >
              <Text
                style={[
                  styles.dateText,
                  !joiningDate && styles.placeholderText,
                ]}
              >
                {joiningDate ? prettyDate(joiningDate) : "Select joining date"}
              </Text>
              <Feather name="calendar" size={18} color={PRIMARY} />
            </Pressable>
            {!!joiningDate && (
              <Pressable
                style={styles.clearDateBtn}
                onPress={() => setJoiningDate("")}
              >
                <Feather name="x" size={13} color={DANGER} />
                <Text style={styles.clearDate}>Clear joining date</Text>
              </Pressable>
            )}

            <Text style={styles.label}>
              Date of birth <Text style={styles.optional}>(optional)</Text>
            </Text>
            <Pressable
              style={styles.dateInput}
              onPress={() => openDatePicker("dob")}
            >
              <Text style={[styles.dateText, !dob && styles.placeholderText]}>
                {dob ? prettyDate(dob) : "Select date"}
              </Text>
              <Feather name="calendar" size={18} color={MUTED} />
            </Pressable>

            {!!dob && (
              <Pressable style={styles.clearDateBtn} onPress={() => setDob("")}>
                <Feather name="x" size={13} color={DANGER} />
                <Text style={styles.clearDate}>Clear date</Text>
              </Pressable>
            )}
          </View>

          <View style={{ height: 96 }} />
        </ScrollView>
      )}

      <View style={styles.footer}>
        <Pressable
          disabled={loading || saving}
          onPress={() => void saveTeacher()}
          style={[
            styles.saveButton,
            (loading || saving) && styles.saveButtonDisabled,
          ]}
        >
          {saving ? (
            <ActivityIndicator color={WHITE} />
          ) : (
            <View style={styles.saveInner}>
              <Feather
                name={isEditing ? "check-circle" : "user-plus"}
                size={18}
                color={WHITE}
              />
              <Text style={styles.saveText}>
                {isEditing ? "Update Teacher" : "Save Teacher"}
              </Text>
            </View>
          )}
        </Pressable>
      </View>

      <Modal
        visible={dateOpen}
        transparent
        animationType="fade"
        onRequestClose={() => {
          setDateOpen(false);
          setShowYearPicker(false);
        }}
      >
        <View style={styles.modalShade}>
          <View style={styles.calendarModal}>
            <View style={styles.calendarTop}>
              <View>
                <Text style={styles.calendarEyebrow}>
                  {calendarTarget === "dob"
                    ? "TEACHER PROFILE"
                    : "EMPLOYMENT DETAILS"}
                </Text>
                <Text style={styles.calendarHint}>
                  {calendarTarget === "dob"
                    ? "Choose date of birth"
                    : "Choose joining date"}
                </Text>
              </View>
              <Pressable
                style={styles.todayButton}
                onPress={() => {
                  const now = new Date();
                  setCalendarMonth(
                    new Date(now.getFullYear(), now.getMonth(), 1),
                  );
                  setShowYearPicker(false);
                }}
                accessibilityRole="button"
                accessibilityLabel="Go to current month"
              >
                <Feather name="calendar" size={13} color={PRIMARY} />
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
                accessibilityLabel="Previous month"
              >
                <Feather name="chevron-left" size={20} color={PRIMARY} />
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
                  color={PRIMARY}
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
                accessibilityLabel="Next month"
              >
                <Feather name="chevron-right" size={20} color={PRIMARY} />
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
                        {selectedYear ? (
                          <Feather
                            name="check-circle"
                            size={18}
                            color={PRIMARY}
                          />
                        ) : null}
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            ) : (
              <>
                <View style={styles.calendarGrid}>
                  {["S", "M", "T", "W", "T", "F", "S"].map((day, index) => (
                    <Text key={`${day}${index}`} style={styles.weekday}>
                      {day}
                    </Text>
                  ))}
                  {calendarCells.map((day, index) => {
                    if (day === 0)
                      return (
                        <View key={`blank${index}`} style={styles.dayCell} />
                      );
                    const value = `${calendarMonth.getFullYear()}-${String(calendarMonth.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                    const activeDate =
                      calendarTarget === "dob" ? dob : joiningDate;
                    const selected = value === activeDate;
                    const isToday = value === todayISO();
                    const futureDob =
                      calendarTarget === "dob" && value > todayISO();
                    return (
                      <Pressable
                        key={day}
                        disabled={futureDob}
                        style={[
                          styles.dayCell,
                          selected && styles.dayCellSelected,
                          !selected && isToday && styles.dayCellToday,
                          futureDob && styles.dayCellDisabled,
                        ]}
                        onPress={() => selectCalendarDate(value)}
                        accessibilityRole="button"
                        accessibilityLabel={`${day} ${calendarMonth.toLocaleDateString("en-US", { month: "long" })} ${calendarMonth.getFullYear()}`}
                        accessibilityState={{ selected, disabled: futureDob }}
                      >
                        <Text
                          style={[
                            styles.calendarDayText,
                            selected && styles.calendarDayTextSelected,
                            !selected && isToday && styles.dayTextToday,
                            futureDob && styles.dayTextDisabled,
                          ]}
                        >
                          {day}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <View style={styles.calendarFooter}>
                  <View style={styles.legendDot} />
                  <Text style={styles.calendarFooterText}>Today</Text>
                  <View style={[styles.legendDot, styles.legendDotSelected]} />
                  <Text style={styles.calendarFooterText}>Selected date</Text>
                </View>
              </>
            )}
            <Pressable
              style={styles.calendarCancel}
              onPress={() => {
                setDateOpen(false);
                setShowYearPicker(false);
              }}
              accessibilityRole="button"
            >
              <Text style={styles.calendarCancelText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      <AppAlert
        visible={appAlert.visible}
        title={appAlert.title}
        message={appAlert.message}
        type={appAlert.type}
        confirmLabel={appAlert.confirmLabel}
        cancelLabel={appAlert.cancelLabel}
        onConfirm={() => {
          const callback = appAlert.onConfirm;
          closeAppAlert();
          callback?.();
        }}
        onCancel={() => {
          const callback = appAlert.onCancel;
          closeAppAlert();
          callback?.();
        }}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },
  header: {
    backgroundColor: PURPLE_DARK,
    flexDirection: "row",
    alignItems: "center",
    paddingTop: Platform.OS === "android" ? 36 : 44,
    paddingBottom: 14,
    paddingHorizontal: 16,
    gap: 12,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTextWrap: { flex: 1 },
  headerTitle: {
    fontSize: 19,
    fontWeight: "800",
    color: WHITE,
    letterSpacing: 0.15,
  },
  headerSubtitle: {
    fontSize: 12,
    color: "#D8CCFF",
    marginTop: 1,
    fontWeight: "500",
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 24,
    gap: 14,
  },
  card: {
    backgroundColor: WHITE,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 16,
    shadowColor: PURPLE_DARK,
    shadowOpacity: 0.04,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  cardHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
  },
  cardSectionTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: PURPLE_DARK,
  },
  photoArea: {
    alignItems: "center",
    paddingTop: 2,
    paddingBottom: 8,
  },
  photoFrame: {
    position: "relative",
    width: 96,
    height: 96,
  },
  photoPlaceholder: {
    width: 96,
    height: 96,
    borderRadius: 26,
    backgroundColor: PURPLE_SOFT,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: "#C5B4F5",
    alignItems: "center",
    justifyContent: "center",
  },
  photo: {
    width: 96,
    height: 96,
    borderRadius: 26,
    backgroundColor: PURPLE_SOFT,
  },
  cameraBadge: {
    position: "absolute",
    right: -2,
    bottom: -2,
    width: 28,
    height: 28,
    borderRadius: 10,
    backgroundColor: PRIMARY,
    borderWidth: 2,
    borderColor: WHITE,
    alignItems: "center",
    justifyContent: "center",
  },
  photoLabel: {
    fontSize: 14,
    fontWeight: "700",
    color: PRIMARY,
    marginTop: 9,
  },
  photoHint: {
    fontSize: 11.5,
    color: MUTED,
    marginTop: 2,
  },
  compactLabel: {
    fontSize: 13,
    fontWeight: "700",
    color: PURPLE_DARK,
    marginBottom: 8,
  },
  label: {
    fontSize: 13,
    fontWeight: "700",
    color: PURPLE_DARK,
    marginTop: 14,
    marginBottom: 8,
  },
  optional: { fontWeight: "500", fontSize: 12, color: "#8E87A3" },
  inputBox: {
    height: 50,
    borderRadius: 14,
    borderWidth: 1.25,
    borderColor: BORDER,
    backgroundColor: "#FCFBFF",
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  inputField: {
    flex: 1,
    fontSize: 15,
    fontWeight: "500",
    color: PURPLE_DARK,
    paddingVertical: 0,
  },
  countryCode: { fontSize: 14, fontWeight: "800", color: PURPLE_DARK },
  inputDivider: {
    width: 1,
    height: 22,
    backgroundColor: BORDER,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    borderWidth: 1.25,
    borderColor: BORDER,
    backgroundColor: "#FCFBFF",
    borderRadius: 20,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  chipSelected: { backgroundColor: PRIMARY, borderColor: PRIMARY },
  chipText: { fontSize: 13, fontWeight: "600", color: MUTED },
  chipTextSelected: { color: WHITE, fontWeight: "700" },
  salarySegment: {
    backgroundColor: PURPLE_SOFT,
    padding: 4,
    borderRadius: 14,
    flexDirection: "row",
    gap: 4,
  },
  salarySegmentItem: {
    flex: 1,
    paddingVertical: 10,
    alignItems: "center",
    borderRadius: 11,
  },
  salarySegmentSelected: {
    backgroundColor: WHITE,
    elevation: 2,
    shadowColor: PRIMARY,
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
  },
  salarySegmentText: { fontSize: 13.5, fontWeight: "600", color: MUTED },
  salarySegmentTextSelected: { color: PRIMARY, fontWeight: "800" },
  rupee: { fontSize: 16, fontWeight: "800", color: PRIMARY },
  moneyField: {
    flex: 1,
    fontSize: 16,
    fontWeight: "700",
    color: PURPLE_DARK,
    paddingVertical: 0,
  },
  holidays: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 6,
  },
  day: {
    flex: 1,
    height: 42,
    borderRadius: 12,
    borderWidth: 1.25,
    borderColor: BORDER,
    backgroundColor: "#FCFBFF",
    alignItems: "center",
    justifyContent: "center",
  },
  daySelected: { backgroundColor: PRIMARY, borderColor: PRIMARY },
  dayText: { fontSize: 12.5, fontWeight: "700", color: MUTED },
  dayTextSelected: { color: WHITE },
  dateInput: {
    height: 50,
    borderRadius: 14,
    borderWidth: 1.25,
    borderColor: BORDER,
    backgroundColor: "#FCFBFF",
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  dateText: { fontSize: 14.5, fontWeight: "600", color: PURPLE_DARK },
  placeholderText: { color: "#9B94B0", fontWeight: "500" },
  clearDateBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 6,
    alignSelf: "flex-end",
    paddingVertical: 2,
  },
  clearDate: {
    color: DANGER,
    fontSize: 12,
    fontWeight: "700",
  },
  footer: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: Platform.OS === "ios" ? 24 : 14,
    backgroundColor: WHITE,
    borderTopWidth: 1,
    borderTopColor: BORDER,
  },
  saveButton: {
    height: 52,
    borderRadius: 15,
    backgroundColor: PRIMARY,
    alignItems: "center",
    justifyContent: "center",
    elevation: 3,
    shadowColor: PRIMARY,
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 3 },
  },
  saveInner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  saveButtonDisabled: { opacity: 0.65 },
  saveText: { fontSize: 16, fontWeight: "800", color: WHITE },
  loader: { flex: 1, alignItems: "center", justifyContent: "center" },
  loadingText: { color: MUTED, fontSize: 13.5, marginTop: 10 },
  modalShade: {
    flex: 1,
    backgroundColor: "rgba(20, 12, 46, 0.55)",
    alignItems: "center",
    justifyContent: "center",
    padding: 18,
  },
  calendarModal: {
    width: "100%",
    maxWidth: 400,
    maxHeight: "90%",
    backgroundColor: WHITE,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: BORDER,
  },
  calendarTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  calendarEyebrow: {
    color: PRIMARY,
    fontSize: 10,
    letterSpacing: 1,
    fontWeight: "900",
    marginBottom: 3,
  },
  calendarHint: { color: MUTED, fontSize: 12.5, fontWeight: "600" },
  todayButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: PURPLE_SOFT,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  todayButtonText: { color: PRIMARY, fontSize: 12, fontWeight: "800" },
  monthRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 6,
    marginBottom: 10,
  },
  monthArrow: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: "#F6F2FF",
    alignItems: "center",
    justifyContent: "center",
  },
  monthTitleButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 11,
    backgroundColor: PURPLE_SOFT,
  },
  monthTitle: { color: PURPLE_DARK, fontSize: 13.5, fontWeight: "800" },
  yearPickerPanel: {
    borderWidth: 1,
    borderColor: "#E9E0FF",
    borderRadius: 14,
    backgroundColor: "#FCFBFF",
    padding: 10,
  },
  yearPickerTitle: {
    color: PURPLE_DARK,
    fontSize: 12.5,
    fontWeight: "800",
    marginBottom: 6,
    paddingHorizontal: 6,
  },
  yearList: { maxHeight: 280 },
  yearListContent: { paddingBottom: 4 },
  yearOption: {
    minHeight: 42,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#F0ECF8",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 10,
  },
  yearOptionActive: { backgroundColor: PURPLE_SOFT },
  yearOptionText: { color: PURPLE_DARK, fontSize: 13.5, fontWeight: "600" },
  yearOptionTextActive: { color: PRIMARY, fontWeight: "800" },
  calendarGrid: { flexDirection: "row", flexWrap: "wrap" },
  weekday: {
    width: "14.285%",
    textAlign: "center",
    color: "#8E87A3",
    fontSize: 12,
    fontWeight: "800",
    paddingVertical: 8,
  },
  dayCell: {
    width: "14.285%",
    aspectRatio: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 12,
    marginVertical: 1,
  },
  dayCellSelected: { backgroundColor: PRIMARY },
  dayCellToday: { borderWidth: 1.5, borderColor: "#B79CFF" },
  dayCellDisabled: { opacity: 0.35 },
  calendarDayText: { color: PURPLE_DARK, fontSize: 13.5, fontWeight: "700" },
  calendarDayTextSelected: { color: WHITE, fontWeight: "800" },
  dayTextToday: { color: PRIMARY, fontWeight: "800" },
  dayTextDisabled: { color: "#AAB2C0" },
  calendarFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderTopWidth: 1,
    borderTopColor: BORDER,
    marginTop: 10,
    paddingTop: 10,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#B79CFF",
  },
  legendDotSelected: { backgroundColor: PRIMARY, marginLeft: 10 },
  calendarFooterText: { color: MUTED, fontSize: 11, fontWeight: "700" },
  calendarCancel: {
    minHeight: 42,
    marginTop: 10,
    borderRadius: 11,
    backgroundColor: PURPLE_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },
  calendarCancelText: { color: PRIMARY, fontSize: 13.5, fontWeight: "800" },
});