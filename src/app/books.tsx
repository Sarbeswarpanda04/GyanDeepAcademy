import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router, useFocusEffect } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { File } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { supabase } from "../lib/supabase";

const C = {
  navy: "#241344",
  purple: "#611CD0",
  purpleDark: "#44109D",
  purpleBright: "#4C02F7",
  lavender: "#EDE7FF",
  lavenderBorder: "#D8CCFF",
  bg: "#F5F3FF",
  white: "#FFFFFF",
  muted: "#6B7280",
  border: "#E8E3F5",
  green: "#16845D",
  greenSoft: "#EAF8F1",
  red: "#D94356",
  redSoft: "#FFF0F2",
};

const BOOK_BUCKET = "institute-books";
const THUMB_BUCKET = "book-thumbnails";
const MAX_PDF_BYTES = 50 * 1024 * 1024;

type ClassItem = {
  id: string;
  name: string;
  institute_id: string;
  is_active?: boolean;
};

type SubjectItem = {
  id: string;
  name: string;
  class_id: string;
  institute_id: string;
};

type Book = {
  id: string;
  institute_id: string;
  class_id: string;
  subject_id: string;
  name: string;
  pdf_path: string;
  thumbnail_path: string | null;
  file_size: number | null;
  updated_at: string;
  is_active: boolean;
};

type PickedFile = {
  uri: string;
  name: string;
  size?: number | null;
  mimeType?: string | null;
  base64?: string | null;
};

type PdfSourceMode = "upload" | "url";

function isExternalUrl(path?: string | null) {
  if (!path) return false;
  return /^https?:\/\//i.test(path.trim());
}

function isStoragePath(path?: string | null) {
  if (!path) return false;
  return !isExternalUrl(path);
}

function isValidHttpUrl(value: string) {
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function extension(name: string, fallback: string) {
  const match = name.toLowerCase().match(/\.([a-z0-9]+)$/);
  return match?.[1] ?? fallback;
}

function prettySize(bytes?: number | null, isLink = false) {
  if (isLink) return "External link";
  if (!bytes || bytes <= 0) return "Uploaded PDF";
  return bytes < 1024 * 1024
    ? `${Math.ceil(bytes / 1024)} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function friendlyError(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Please try again.";
}

async function signedUrl(bucket: string, path: string | null, expires = 3600) {
  if (!path) return null;

  if (/^https?:\/\//i.test(path)) {
    const marker = `/storage/v1/object/sign/${bucket}/`;
    const publicMarker = `/storage/v1/object/public/${bucket}/`;

    if (path.includes(publicMarker)) return path;

    if (path.includes(marker)) {
      const objectPath = path
        .slice(path.indexOf(marker) + marker.length)
        .split("?")[0];

      const result = await supabase.storage
        .from(bucket)
        .createSignedUrl(decodeURIComponent(objectPath), expires);

      return result.error ? null : result.data.signedUrl;
    }

    return path;
  }

  const objectPath = path
    .replace(/^\/+/, "")
    .replace(new RegExp(`^${bucket}/`), "");

  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(objectPath, expires);

  return error ? null : data.signedUrl;
}

export default function BooksManagementScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  // Responsive subject grid columns (2 on narrow phones, 3 on regular/wide)
  const subjectColumns = width < 390 ? 2 : 3;
  const subjectCardWidth = useMemo(() => {
    const horizontalPadding = 36; // 18 * 2
    const gap = 10;
    const totalGap = gap * (subjectColumns - 1);
    return (width - horizontalPadding - totalGap) / subjectColumns;
  }, [width, subjectColumns]);

  const [instituteId, setInstituteId] = useState("");
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [search, setSearch] = useState("");

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [modalVisible, setModalVisible] = useState(false);
  const [editing, setEditing] = useState<Book | null>(null);
  const [bookName, setBookName] = useState("");

  // Mutually exclusive PDF input state: either "upload" OR "url"
  const [pdfSourceMode, setPdfSourceMode] = useState<PdfSourceMode>("upload");
  const [pickedPdf, setPickedPdf] = useState<PickedFile | null>(null);
  const [pdfUrl, setPdfUrl] = useState("");

  const [pickedThumb, setPickedThumb] = useState<PickedFile | null>(null);
  const [existingThumbUrl, setExistingThumbUrl] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  const loadData = useCallback(async (showLoader = true) => {
    if (showLoader) setLoading(true);
    setErrorMessage("");

    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) throw authError;
      if (!user) {
        router.replace("/" as never);
        return;
      }

      const { data: memberships, error: memberError } = await supabase
        .from("institute_members")
        .select("institute_id,role")
        .eq("user_id", user.id);

      if (memberError) throw memberError;

      const membership = (memberships ?? []).find((row: any) =>
        ["owner", "manager"].includes(String(row.role).toLowerCase()),
      );

      if (!membership?.institute_id) {
        throw new Error("No owner/manager institute membership was found.");
      }

      const institute = membership.institute_id as string;
      setInstituteId(institute);

      const [classResult, subjectResult, bookResult] = await Promise.all([
        supabase
          .from("institute_classes")
          .select("id,name,institute_id,is_active")
          .eq("institute_id", institute)
          .eq("is_active", true)
          .order("name"),

        supabase
          .from("institute_subjects")
          .select("id,name,class_id,institute_id")
          .eq("institute_id", institute)
          .order("name"),

        supabase
          .from("institute_books")
          .select(
            "id,institute_id,class_id,subject_id,name,pdf_path,thumbnail_path,file_size,updated_at,is_active",
          )
          .eq("institute_id", institute)
          .eq("is_active", true)
          .order("updated_at", { ascending: false }),
      ]);

      if (classResult.error) throw classResult.error;
      if (subjectResult.error) throw subjectResult.error;
      if (bookResult.error) throw bookResult.error;

      setClasses((classResult.data ?? []) as ClassItem[]);
      setSubjects((subjectResult.data ?? []) as SubjectItem[]);
      setBooks((bookResult.data ?? []) as Book[]);

      setSelectedClassId((old) =>
        (classResult.data ?? []).some((x: any) => x.id === old)
          ? old
          : (classResult.data?.[0]?.id ?? ""),
      );
    } catch (error) {
      setErrorMessage(friendlyError(error));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadData();
    }, [loadData]),
  );

  const classSubjects = useMemo(
    () => subjects.filter((subject) => subject.class_id === selectedClassId),
    [subjects, selectedClassId],
  );

  useEffect(() => {
    setSelectedSubjectId((old) =>
      classSubjects.some((subject) => subject.id === old) ? old : "",
    );
  }, [classSubjects]);

  const classBooks = useMemo(
    () => books.filter((book) => book.class_id === selectedClassId),
    [books, selectedClassId],
  );

  const filteredBooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return classBooks.filter(
      (book) =>
        (!selectedSubjectId || book.subject_id === selectedSubjectId) &&
        (!q || book.name.toLowerCase().includes(q)),
    );
  }, [classBooks, selectedSubjectId, search]);

  const selectedClass = classes.find((item) => item.id === selectedClassId);
  const selectedSubject = subjects.find(
    (item) => item.id === selectedSubjectId,
  );

  const resetModal = () => {
    setModalVisible(false);
    setEditing(null);
    setBookName("");
    setPdfSourceMode("upload");
    setPickedPdf(null);
    setPdfUrl("");
    setPickedThumb(null);
    setExistingThumbUrl(null);
  };

  const switchPdfMode = (mode: PdfSourceMode) => {
    setPdfSourceMode(mode);
    if (mode === "upload") {
      setPdfUrl("");
    } else {
      setPickedPdf(null);
    }
  };

  const openAdd = () => {
    if (!selectedClassId || !selectedSubjectId) {
      Alert.alert(
        "Select a subject first",
        "Tap a subject card above before adding a book.",
      );
      return;
    }

    setEditing(null);
    setBookName("");
    setPdfSourceMode("upload");
    setPickedPdf(null);
    setPdfUrl("");
    setPickedThumb(null);
    setExistingThumbUrl(null);
    setModalVisible(true);
  };

  const openEdit = async (book: Book) => {
    const existingIsUrl = isExternalUrl(book.pdf_path);
    setEditing(book);
    setBookName(book.name);
    setPdfSourceMode(existingIsUrl ? "url" : "upload");
    setPickedPdf(null);
    setPdfUrl(existingIsUrl ? book.pdf_path : "");
    setPickedThumb(null);
    setExistingThumbUrl(await signedUrl(THUMB_BUCKET, book.thumbnail_path));
    setModalVisible(true);
  };

  const choosePdf = async () => {
    try {
      const result = await File.pickFileAsync({
        mimeTypes: ["application/pdf"],
        multipleFiles: false,
      });

      if (result.canceled || !result.result) return;

      const file = result.result;
      const originalName = (file.name || "book").trim();

      if (file.size > MAX_PDF_BYTES) {
        Alert.alert(
          "File too large",
          "Please choose a PDF smaller than 50 MB.",
        );
        return;
      }

      const base64 = await file.base64();
      if (!base64) {
        throw new Error(
          "Android returned an empty file. Please choose the PDF again.",
        );
      }

      if (!base64.startsWith("JVBERi0")) {
        Alert.alert(
          "PDF required",
          "The selected file does not appear to be a valid PDF. Please choose a PDF file.",
        );
        return;
      }

      const name = originalName.toLowerCase().endsWith(".pdf")
        ? originalName
        : `${originalName.replace(/\.[^.]+$/, "")}.pdf`;

      setPdfSourceMode("upload");
      setPdfUrl("");
      setPickedPdf({
        uri: file.uri,
        name,
        size: file.size,
        mimeType: "application/pdf",
        base64,
      });
    } catch (error) {
      console.error("PDF picker/read failed:", error);
      Alert.alert("Could not select PDF", friendlyError(error));
    }
  };

  const chooseThumbnail = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [3, 4],
        quality: 0.78,
        base64: true,
      });

      if (result.canceled || !result.assets?.[0]) return;

      const asset = result.assets[0];
      setPickedThumb({
        uri: asset.uri,
        name: `cover.${extension(asset.uri, "jpg")}`,
        mimeType: asset.mimeType ?? "image/jpeg",
        base64: asset.base64 ?? null,
      });
    } catch (error) {
      Alert.alert("Could not select cover", friendlyError(error));
    }
  };

  const uploadFile = async (
    file: PickedFile,
    bucket: string,
    path: string,
    contentType: string,
  ) => {
    if (bucket === BOOK_BUCKET && file.size && file.size > MAX_PDF_BYTES) {
      throw new Error("The PDF exceeds the 50 MB upload limit.");
    }

    if (!file.base64) {
      throw new Error(
        `Could not read "${file.name}" from the file picker. Please choose the file again.`,
      );
    }

    const binary = globalThis.atob(file.base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }

    if (!bytes.length) throw new Error(`"${file.name}" is empty.`);
    if (bucket === BOOK_BUCKET && bytes.byteLength > MAX_PDF_BYTES) {
      throw new Error("The PDF exceeds the 50 MB upload limit.");
    }

    const { error } = await supabase.storage.from(bucket).upload(path, bytes, {
      upsert: true,
      contentType,
      cacheControl: "3600",
    });

    if (error) throw new Error(`Upload failed: ${error.message}`);
    return path;
  };

  const saveBook = async () => {
    const targetSubjectId = editing ? editing.subject_id : selectedSubjectId;

    if (!instituteId || !selectedClassId || !targetSubjectId) {
      Alert.alert("Missing selection", "Choose a class and subject first.");
      return;
    }

    if (!bookName.trim()) {
      Alert.alert("Book name required", "Enter the name of the book.");
      return;
    }

    const trimmedUrl = pdfUrl.trim();
    const hasUploadedFile = pdfSourceMode === "upload" && Boolean(pickedPdf);
    const hasUrlInput = pdfSourceMode === "url" && Boolean(trimmedUrl);

    if (hasUploadedFile && hasUrlInput) {
      Alert.alert(
        "Choose one source only",
        "Provide either a PDF file upload or a PDF URL, not both.",
      );
      return;
    }

    if (pdfSourceMode === "url") {
      if (!trimmedUrl) {
        Alert.alert(
          "PDF URL required",
          "Paste a valid PDF link (starting with https://) or switch to Upload PDF.",
        );
        return;
      }
      if (!isValidHttpUrl(trimmedUrl)) {
        Alert.alert(
          "Invalid PDF URL",
          "Please enter a valid URL starting with http:// or https://.",
        );
        return;
      }
    } else {
      const keepingExistingStoragePdf =
        Boolean(editing) && isStoragePath(editing?.pdf_path);
      if (!pickedPdf && !keepingExistingStoragePdf) {
        Alert.alert(
          "PDF file required",
          "Choose a PDF file to upload, or switch to PDF URL.",
        );
        return;
      }
    }

    setSaving(true);

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) throw new Error("Your session expired. Please sign in again.");

      let pdfPath = editing?.pdf_path ?? "";
      let thumbPath = editing?.thumbnail_path ?? null;
      let fileSize = editing?.file_size ?? null;

      const safeBase = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

      if (pdfSourceMode === "url") {
        pdfPath = trimmedUrl;
        fileSize = null;
      } else if (pickedPdf) {
        pdfPath = `${instituteId}/${selectedClassId}/${targetSubjectId}/${safeBase}.pdf`;
        await uploadFile(pickedPdf, BOOK_BUCKET, pdfPath, "application/pdf");
        fileSize = pickedPdf.size ?? null;
      }

      if (pickedThumb) {
        const ext = extension(pickedThumb.name, "jpg");
        thumbPath = `${instituteId}/${selectedClassId}/${targetSubjectId}/${safeBase}-cover.${ext}`;
        await uploadFile(
          pickedThumb,
          THUMB_BUCKET,
          thumbPath,
          pickedThumb.mimeType || "image/jpeg",
        );
      }

      const payload = {
        institute_id: instituteId,
        class_id: selectedClassId,
        subject_id: targetSubjectId,
        name: bookName.trim(),
        pdf_path: pdfPath,
        thumbnail_path: thumbPath,
        file_size: fileSize,
        is_active: true,
        updated_at: new Date().toISOString(),
        ...(editing ? {} : { created_by: user.id }),
      };

      const result = editing
        ? await supabase
            .from("institute_books")
            .update(payload)
            .eq("id", editing.id)
            .eq("institute_id", instituteId)
            .select("id")
            .single()
        : await supabase
            .from("institute_books")
            .insert(payload)
            .select("id")
            .single();

      if (result.error) throw result.error;

      if (
        editing &&
        isStoragePath(editing.pdf_path) &&
        editing.pdf_path !== pdfPath
      ) {
        await supabase.storage.from(BOOK_BUCKET).remove([editing.pdf_path]);
      }

      if (
        editing &&
        pickedThumb &&
        editing.thumbnail_path &&
        editing.thumbnail_path !== thumbPath
      ) {
        await supabase.storage
          .from(THUMB_BUCKET)
          .remove([editing.thumbnail_path]);
      }

      resetModal();
      await loadData(false);

      Alert.alert(
        "Book saved",
        `${bookName.trim()} is now available in the library.`,
      );
    } catch (error) {
      Alert.alert("Could not save book", friendlyError(error));
    } finally {
      setSaving(false);
    }
  };

  const deleteBook = (book: Book) => {
    Alert.alert(
      "Remove book",
      `Remove "${book.name}" from the teacher library?`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: async () => {
            try {
              const { error } = await supabase
                .from("institute_books")
                .update({
                  is_active: false,
                  updated_at: new Date().toISOString(),
                })
                .eq("id", book.id)
                .eq("institute_id", instituteId);

              if (error) throw error;
              setBooks((old) => old.filter((item) => item.id !== book.id));
            } catch (error) {
              Alert.alert("Could not remove book", friendlyError(error));
            }
          },
        },
      ],
    );
  };

  if (loading) {
    return (
      <View style={s.center}>
        <StatusBar backgroundColor={C.bg} barStyle="dark-content" />
        <View style={s.loaderBadge}>
          <ActivityIndicator color={C.purple} size="large" />
        </View>
        <Text style={s.muted}>Loading book library…</Text>
      </View>
    );
  }

  return (
    <View style={s.screen}>
      <StatusBar backgroundColor={C.purpleDark} barStyle="light-content" />

      {/* Gradient Header */}
      <LinearGradient
        colors={[C.purple, C.purpleDark, C.purpleBright]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[s.header, { paddingTop: Math.max(insets.top, 12) + 10 }]}
      >
        <TouchableOpacity
          style={s.back}
          onPress={() => router.back()}
          accessibilityLabel="Go back"
          activeOpacity={0.8}
        >
          <Feather name="arrow-left" size={20} color={C.white} />
        </TouchableOpacity>

        <View style={{ flex: 1 }}>
          <Text style={s.eyebrow}>ADMIN · STUDY RESOURCES</Text>
          <Text style={s.title}>Books Library</Text>
          <Text style={s.headerSub}>Upload PDFs or attach book links</Text>
        </View>

        {selectedSubjectId ? (
          <TouchableOpacity
            style={s.headerAddBtn}
            onPress={openAdd}
            activeOpacity={0.85}
          >
            <Feather name="plus" size={16} color={C.purple} />
            <Text style={s.headerAddText}>Add</Text>
          </TouchableOpacity>
        ) : (
          <View style={s.headerIcon}>
            <Feather name="book-open" size={20} color={C.white} />
          </View>
        )}
      </LinearGradient>

      <ScrollView
        contentContainerStyle={[
          s.content,
          { paddingBottom: Math.max(insets.bottom, 24) + 14 },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadData(false);
            }}
            tintColor={C.purple}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        {errorMessage ? (
          <View style={s.errorBox}>
            <Feather name="alert-circle" size={18} color={C.red} />
            <Text style={s.errorText}>{errorMessage}</Text>
            <TouchableOpacity onPress={() => void loadData()}>
              <Text style={s.retry}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {/* 1. Class Selector */}
        <Text style={s.label}>1. SELECT CLASS</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.chipRow}
        >
          {classes.map((item) => {
            const active = selectedClassId === item.id;
            return (
              <TouchableOpacity
                key={item.id}
                style={[s.classChip, active && s.classChipActive]}
                onPress={() => {
                  setSelectedClassId(item.id);
                  setSelectedSubjectId("");
                  setSearch("");
                }}
                activeOpacity={0.85}
              >
                <Text
                  style={[s.classChipText, active && s.classChipTextActive]}
                >
                  {item.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* 2. Subject Grid */}
        <View style={s.sectionRow}>
          <View style={{ flex: 1 }}>
            <Text style={s.sectionTitle}>
              {selectedClass?.name ?? "Select a class"}
            </Text>
            <Text style={s.sectionSub}>2. Choose a subject to manage books</Text>
          </View>

          <View style={s.countPill}>
            <Text style={s.countText}>
              {classBooks.length} {classBooks.length === 1 ? "Book" : "Books"}
            </Text>
          </View>
        </View>

        <View style={s.subjectGrid}>
          {classSubjects.map((subject) => {
            const count = classBooks.filter(
              (book) => book.subject_id === subject.id,
            ).length;
            const active = selectedSubjectId === subject.id;

            return (
              <TouchableOpacity
                key={subject.id}
                style={[
                  s.subjectCard,
                  { width: subjectCardWidth },
                  active && s.subjectCardActive,
                ]}
                onPress={() => setSelectedSubjectId(subject.id)}
                activeOpacity={0.85}
              >
                <View style={s.subjectTopRow}>
                  <View
                    style={[s.subjectIcon, active && s.subjectIconActive]}
                  >
                    <Feather
                      name="book-open"
                      size={15}
                      color={active ? C.white : C.purple}
                    />
                  </View>
                  {active ? (
                    <View style={s.activeDot}>
                      <Feather name="check" size={11} color={C.purple} />
                    </View>
                  ) : null}
                </View>

                <Text
                  style={[s.subjectName, active && { color: C.white }]}
                  numberOfLines={2}
                >
                  {subject.name}
                </Text>

                <Text
                  style={[
                    s.subjectCount,
                    active && { color: "rgba(255,255,255,0.82)" },
                  ]}
                >
                  {count} {count === 1 ? "book" : "books"}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* 3. Books Management Area */}
        {!selectedClassId ? (
          <View style={s.empty}>
            <View style={s.emptyIconBox}>
              <Feather name="layers" size={26} color={C.purple} />
            </View>
            <Text style={s.emptyTitle}>No classes available</Text>
            <Text style={s.emptySub}>Add classes before uploading books.</Text>
          </View>
        ) : !classSubjects.length ? (
          <View style={s.empty}>
            <View style={s.emptyIconBox}>
              <Feather name="book-open" size={26} color={C.purple} />
            </View>
            <Text style={s.emptyTitle}>No subjects for this class</Text>
            <Text style={s.emptySub}>
              Add subjects in Subject Management first.
            </Text>
          </View>
        ) : !selectedSubjectId ? (
          <View style={s.hint}>
            <View style={s.hintIcon}>
              <Feather name="grid" size={16} color={C.purple} />
            </View>
            <Text style={s.hintText}>
              Tap any subject card above to view, upload, or edit its books.
            </Text>
          </View>
        ) : (
          <View style={s.booksSection}>
            <View style={s.sectionRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.sectionTitle}>{selectedSubject?.name}</Text>
                <Text style={s.sectionSub}>
                  {selectedClass?.name} · {filteredBooks.length}{" "}
                  {filteredBooks.length === 1 ? "book" : "books"}
                </Text>
              </View>
            </View>

            {/* Quick Search if multiple books exist */}
            {classBooks.filter((b) => b.subject_id === selectedSubjectId)
              .length > 2 ? (
              <View style={s.searchBox}>
                <Feather name="search" size={16} color={C.muted} />
                <TextInput
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Filter books in this subject…"
                  placeholderTextColor="#9CA3AF"
                  style={s.searchInput}
                />
                {search.length > 0 ? (
                  <TouchableOpacity onPress={() => setSearch("")}>
                    <Feather name="x-circle" size={16} color={C.muted} />
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}

            {/* Add Book CTA Card */}
            <TouchableOpacity
              style={s.addBookCard}
              onPress={openAdd}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel="Add a book"
            >
              <LinearGradient
                colors={[C.purple, C.purpleBright]}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={s.addBookIcon}
              >
                <Feather name="plus" size={22} color={C.white} />
              </LinearGradient>

              <View style={{ flex: 1 }}>
                <Text style={s.addBookTitle}>Add a New Book</Text>
                <Text style={s.addBookSubtitle}>
                  Upload a PDF or paste a PDF URL for {selectedSubject?.name}
                </Text>
              </View>

              <View style={s.addChevron}>
                <Feather name="chevron-right" size={18} color={C.purple} />
              </View>
            </TouchableOpacity>

            {/* Book Cards */}
            {filteredBooks.length === 0 && search ? (
              <View style={s.empty}>
                <Text style={s.emptyTitle}>No matching books</Text>
                <Text style={s.emptySub}>
                  Try clearing your search filter.
                </Text>
              </View>
            ) : (
              filteredBooks.map((book) => (
                <BookAdminCard
                  key={book.id}
                  book={book}
                  onEdit={() => void openEdit(book)}
                  onDelete={() => deleteBook(book)}
                />
              ))
            )}
          </View>
        )}
      </ScrollView>

      {/* Add / Edit Book Modal */}
      <Modal
        visible={modalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => !saving && resetModal()}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : undefined}
          style={s.modalBackdrop}
        >
          <View
            style={[
              s.modalSheet,
              { paddingBottom: Math.max(insets.bottom, 18) },
            ]}
          >
            <View style={s.modalHandle} />

            <View style={s.modalTitleRow}>
              <View style={{ flex: 1 }}>
                <Text style={s.modalTitle}>
                  {editing ? "Edit Book" : "Add a Book"}
                </Text>
                <Text style={s.modalSubtitle}>
                  {selectedClass?.name} ·{" "}
                  {editing
                    ? (subjects.find((sub) => sub.id === editing.subject_id)
                        ?.name ?? selectedSubject?.name)
                    : selectedSubject?.name}
                </Text>
              </View>
              <TouchableOpacity
                disabled={saving}
                onPress={resetModal}
                style={s.closeButton}
              >
                <Feather name="x" size={19} color={C.navy} />
              </TouchableOpacity>
            </View>

            <ScrollView
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {/* Book Name */}
              <Text style={s.inputLabel}>BOOK TITLE *</Text>
              <TextInput
                value={bookName}
                onChangeText={setBookName}
                placeholder="e.g. Mathematics Textbook"
                placeholderTextColor="#9CA3AF"
                style={s.input}
                maxLength={120}
              />

              {/* Cover Image */}
              <Text style={s.inputLabel}>COVER IMAGE (OPTIONAL)</Text>
              <TouchableOpacity
                style={s.filePicker}
                onPress={() => void chooseThumbnail()}
                activeOpacity={0.85}
              >
                <View style={s.coverPreview}>
                  {pickedThumb ? (
                    <Image
                      source={{ uri: pickedThumb.uri }}
                      style={s.coverImage}
                    />
                  ) : existingThumbUrl ? (
                    <Image
                      source={{ uri: existingThumbUrl }}
                      style={s.coverImage}
                    />
                  ) : (
                    <Feather name="image" size={20} color={C.purple} />
                  )}
                </View>

                <View style={{ flex: 1 }}>
                  <Text style={s.fileTitle}>
                    {pickedThumb
                      ? pickedThumb.name
                      : existingThumbUrl
                        ? "Current cover image"
                        : "Select cover thumbnail"}
                  </Text>
                  <Text style={s.fileSub}>JPG, PNG or WebP · 3:4 ratio</Text>
                </View>

                <Feather name="chevron-right" size={18} color={C.muted} />
              </TouchableOpacity>

              {/* Mutually Exclusive Source Selector */}
              <Text style={s.inputLabel}>BOOK PDF SOURCE * (CHOOSE ONE)</Text>
              <View style={s.segmentWrap}>
                <TouchableOpacity
                  style={[
                    s.segmentBtn,
                    pdfSourceMode === "upload" && s.segmentBtnActive,
                  ]}
                  onPress={() => switchPdfMode("upload")}
                  activeOpacity={0.85}
                >
                  <Feather
                    name="upload"
                    size={15}
                    color={pdfSourceMode === "upload" ? C.white : C.navy}
                  />
                  <Text
                    style={[
                      s.segmentText,
                      pdfSourceMode === "upload" && s.segmentTextActive,
                    ]}
                  >
                    Upload PDF
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    s.segmentBtn,
                    pdfSourceMode === "url" && s.segmentBtnActive,
                  ]}
                  onPress={() => switchPdfMode("url")}
                  activeOpacity={0.85}
                >
                  <Feather
                    name="link"
                    size={15}
                    color={pdfSourceMode === "url" ? C.white : C.navy}
                  />
                  <Text
                    style={[
                      s.segmentText,
                      pdfSourceMode === "url" && s.segmentTextActive,
                    ]}
                  >
                    PDF URL
                  </Text>
                </TouchableOpacity>
              </View>

              {/* Conditional Input: Either File Upload OR URL Input */}
              {pdfSourceMode === "upload" ? (
                <TouchableOpacity
                  style={s.pdfPicker}
                  onPress={() => void choosePdf()}
                  activeOpacity={0.85}
                >
                  <View style={s.pdfIcon}>
                    <Feather name="file-text" size={22} color={C.purple} />
                  </View>

                  <View style={{ flex: 1 }}>
                    <Text style={s.fileTitle} numberOfLines={1}>
                      {pickedPdf?.name ??
                        (editing && isStoragePath(editing.pdf_path)
                          ? "Keep current uploaded PDF"
                          : "Choose PDF file from device")}
                    </Text>
                    <Text style={s.fileSub}>
                      {pickedPdf
                        ? prettySize(pickedPdf.size)
                        : editing && isStoragePath(editing.pdf_path)
                          ? "Tap to replace with a new PDF"
                          : "PDF only · maximum 50 MB"}
                    </Text>
                  </View>

                  <Feather name="upload-cloud" size={20} color={C.purple} />
                </TouchableOpacity>
              ) : (
                <View style={s.urlBox}>
                  <View style={s.urlInputRow}>
                    <Feather name="globe" size={17} color={C.purple} />
                    <TextInput
                      value={pdfUrl}
                      onChangeText={(text) => {
                        setPdfUrl(text);
                        if (pickedPdf) setPickedPdf(null);
                      }}
                      placeholder="https://example.com/textbook.pdf"
                      placeholderTextColor="#9CA3AF"
                      autoCapitalize="none"
                      autoCorrect={false}
                      keyboardType="url"
                      style={s.urlInput}
                    />
                    {pdfUrl.length > 0 ? (
                      <TouchableOpacity onPress={() => setPdfUrl("")}>
                        <Feather name="x-circle" size={17} color={C.muted} />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  <Text style={s.urlHelper}>
                    Paste a direct PDF link or Google Drive shareable PDF URL.
                    File upload is disabled while using a URL.
                  </Text>
                </View>
              )}

              <TouchableOpacity
                disabled={saving}
                style={[s.saveWrap, saving && { opacity: 0.65 }]}
                onPress={() => void saveBook()}
                activeOpacity={0.85}
              >
                <LinearGradient
                  colors={[C.purple, C.purpleBright]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={s.saveButton}
                >
                  {saving ? (
                    <ActivityIndicator color={C.white} />
                  ) : (
                    <>
                      <Feather name="check-circle" size={18} color={C.white} />
                      <Text style={s.saveText}>
                        {editing ? "Save Changes" : "Save Book"}
                      </Text>
                    </>
                  )}
                </LinearGradient>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

function BookAdminCard({
  book,
  onEdit,
  onDelete,
}: {
  book: Book;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [cover, setCover] = useState<string | null>(null);
  const isLink = isExternalUrl(book.pdf_path);

  useEffect(() => {
    let active = true;
    void signedUrl(THUMB_BUCKET, book.thumbnail_path).then((url) => {
      if (active) setCover(url);
    });
    return () => {
      active = false;
    };
  }, [book.thumbnail_path]);

  return (
    <TouchableOpacity style={s.bookCard} onPress={onEdit} activeOpacity={0.86}>
      <View style={s.bookThumb}>
        {cover ? (
          <Image
            source={{ uri: cover }}
            style={s.bookCover}
            resizeMode="cover"
          />
        ) : (
          <LinearGradient
            colors={["#F1EBFF", "#DFD3FF", "#CCB7FF"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={s.bookPlaceholder}
          >
            <Feather
              name={isLink ? "link" : "book-open"}
              size={24}
              color={C.purple}
            />
            <Text style={s.placeholderPdf}>{isLink ? "URL" : "PDF"}</Text>
          </LinearGradient>
        )}
      </View>

      <View style={s.bookDetails}>
        <View style={s.bookTitleRow}>
          <Text style={s.bookName} numberOfLines={2}>
            {book.name}
          </Text>

          <View style={[s.sourceBadge, isLink && s.sourceBadgeLink]}>
            <Feather
              name={isLink ? "link-2" : "file-text"}
              size={10}
              color={isLink ? C.green : C.purple}
            />
            <Text style={[s.sourceBadgeText, isLink && { color: C.green }]}>
              {isLink ? "Link" : "File"}
            </Text>
          </View>
        </View>

        <Text style={s.bookMeta}>
          {prettySize(book.file_size, isLink)} · Updated{" "}
          {new Date(book.updated_at).toLocaleDateString("en-IN")}
        </Text>

        <View style={s.bookActions}>
          <TouchableOpacity
            style={s.editChip}
            onPress={onEdit}
            activeOpacity={0.8}
          >
            <Feather name="edit-2" size={12} color={C.purple} />
            <Text style={s.editChipText}>Edit</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={s.deleteAction}
            onPress={onDelete}
            activeOpacity={0.8}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Feather name="trash-2" size={14} color={C.red} />
          </TouchableOpacity>
        </View>
      </View>
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
    backgroundColor: C.bg,
  },
  loaderBadge: {
    width: 60,
    height: 60,
    borderRadius: 18,
    backgroundColor: C.lavender,
    alignItems: "center",
    justifyContent: "center",
  },
  muted: { color: C.muted, fontSize: 13, fontWeight: "600" },

  header: {
    paddingHorizontal: 18,
    paddingBottom: 20,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  back: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.24)",
    backgroundColor: "rgba(255,255,255,0.12)",
    alignItems: "center",
    justifyContent: "center",
  },
  eyebrow: {
    color: "#E9DDFF",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.3,
  },
  title: { color: C.white, fontSize: 22, fontWeight: "900", marginTop: 2 },
  headerSub: { color: "#F0EAFE", fontSize: 12, marginTop: 2 },
  headerIcon: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerAddBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: C.white,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 12,
  },
  headerAddText: {
    color: C.purple,
    fontSize: 13,
    fontWeight: "900",
  },

  content: { padding: 18 },
  label: {
    color: C.muted,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.1,
    marginBottom: 9,
  },
  chipRow: { gap: 8, paddingBottom: 4 },
  classChip: {
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.border,
  },
  classChipActive: { backgroundColor: C.purple, borderColor: C.purple },
  classChipText: { color: C.navy, fontWeight: "800", fontSize: 13 },
  classChipTextActive: { color: C.white },

  sectionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginTop: 18,
    marginBottom: 12,
  },
  sectionTitle: { color: C.navy, fontSize: 17, fontWeight: "900" },
  sectionSub: { color: C.muted, fontSize: 12, marginTop: 2 },
  countPill: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    borderRadius: 10,
    backgroundColor: C.lavender,
  },
  countText: { color: C.purple, fontWeight: "900", fontSize: 12 },

  subjectGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  subjectCard: {
    minHeight: 102,
    borderRadius: 16,
    padding: 12,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.border,
    justifyContent: "space-between",
  },
  subjectCardActive: {
    backgroundColor: C.purple,
    borderColor: C.purple,
  },
  subjectTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  subjectIcon: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: C.lavender,
    alignItems: "center",
    justifyContent: "center",
  },
  subjectIconActive: { backgroundColor: "rgba(255,255,255,0.18)" },
  activeDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: C.white,
    alignItems: "center",
    justifyContent: "center",
  },
  subjectName: { color: C.navy, fontSize: 12, fontWeight: "800" },
  subjectCount: { color: C.muted, fontSize: 11, marginTop: 4 },

  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 13,
    paddingHorizontal: 13,
    marginBottom: 12,
  },
  searchInput: { flex: 1, minHeight: 42, color: C.navy, fontSize: 13 },

  booksSection: { marginTop: 4 },
  addBookCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: C.white,
    borderWidth: 1.5,
    borderColor: C.lavenderBorder,
    borderStyle: "dashed",
    borderRadius: 17,
    padding: 14,
    marginBottom: 12,
  },
  addBookIcon: {
    width: 44,
    height: 44,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  addBookTitle: { color: C.navy, fontSize: 14, fontWeight: "900" },
  addBookSubtitle: {
    color: C.muted,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  addChevron: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: C.lavender,
    alignItems: "center",
    justifyContent: "center",
  },

  bookCard: {
    flexDirection: "row",
    gap: 13,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 18,
    padding: 12,
    marginBottom: 11,
  },
  bookThumb: {
    width: 72,
    height: 94,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: C.lavender,
  },
  bookCover: { width: "100%", height: "100%" },
  bookPlaceholder: { flex: 1, alignItems: "center", justifyContent: "center" },
  placeholderPdf: {
    color: C.purple,
    fontSize: 9,
    fontWeight: "900",
    marginTop: 5,
  },
  bookDetails: { flex: 1, justifyContent: "space-between" },
  bookTitleRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  bookName: {
    flex: 1,
    color: C.navy,
    fontSize: 14,
    fontWeight: "800",
    lineHeight: 19,
  },
  sourceBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: C.lavender,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 7,
  },
  sourceBadgeLink: {
    backgroundColor: C.greenSoft,
  },
  sourceBadgeText: {
    fontSize: 10,
    fontWeight: "800",
    color: C.purple,
  },
  bookMeta: { color: C.muted, fontSize: 11, marginTop: 4 },
  bookActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 9,
  },
  editChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: C.lavender,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  editChipText: {
    color: C.purple,
    fontSize: 11,
    fontWeight: "800",
  },
  deleteAction: {
    width: 32,
    height: 30,
    borderRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.redSoft,
  },

  empty: {
    alignItems: "center",
    backgroundColor: C.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.border,
    padding: 25,
    marginTop: 10,
  },
  emptyIconBox: {
    width: 54,
    height: 54,
    borderRadius: 16,
    backgroundColor: C.lavender,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { color: C.navy, fontSize: 15, fontWeight: "900", marginTop: 11 },
  emptySub: {
    color: C.muted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 4,
  },
  hint: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    padding: 14,
    borderRadius: 15,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.lavenderBorder,
    marginTop: 14,
  },
  hintIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: C.lavender,
    alignItems: "center",
    justifyContent: "center",
  },
  hintText: { flex: 1, color: C.navy, fontSize: 12, lineHeight: 18 },
  errorBox: {
    backgroundColor: C.redSoft,
    padding: 12,
    borderRadius: 13,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    marginBottom: 12,
  },
  errorText: { color: C.red, flex: 1, fontSize: 12 },
  retry: { color: C.purple, fontWeight: "900" },

  modalBackdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(24, 12, 48, 0.56)",
  },
  modalSheet: {
    backgroundColor: C.white,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingHorizontal: 20,
    paddingTop: 10,
    maxHeight: "90%",
  },
  modalHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#DCD5EE",
    alignSelf: "center",
    marginBottom: 14,
  },
  modalTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 16,
  },
  modalTitle: { color: C.navy, fontSize: 20, fontWeight: "900" },
  modalSubtitle: { color: C.purple, fontSize: 12, fontWeight: "700", marginTop: 3 },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: C.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  inputLabel: {
    color: C.muted,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 0.9,
    marginBottom: 7,
    marginTop: 4,
  },
  input: {
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 13,
    paddingHorizontal: 14,
    paddingVertical: Platform.OS === "ios" ? 13 : 10,
    color: C.navy,
    fontSize: 14,
    marginBottom: 14,
  },
  filePicker: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 11,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    backgroundColor: C.bg,
    marginBottom: 14,
  },
  coverPreview: {
    width: 42,
    height: 54,
    borderRadius: 9,
    backgroundColor: C.lavender,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  coverImage: { width: "100%", height: "100%" },
  fileTitle: { color: C.navy, fontSize: 13, fontWeight: "800" },
  fileSub: { color: C.muted, fontSize: 11, marginTop: 2 },

  segmentWrap: {
    flexDirection: "row",
    backgroundColor: C.lavender,
    borderRadius: 13,
    padding: 4,
    gap: 4,
    marginBottom: 12,
  },
  segmentBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    paddingVertical: 10,
    borderRadius: 10,
  },
  segmentBtnActive: {
    backgroundColor: C.purple,
  },
  segmentText: {
    fontSize: 13,
    fontWeight: "800",
    color: C.navy,
  },
  segmentTextActive: {
    color: C.white,
  },

  pdfPicker: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 13,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.lavenderBorder,
    marginBottom: 18,
    backgroundColor: C.bg,
  },
  pdfIcon: {
    width: 42,
    height: 44,
    borderRadius: 11,
    backgroundColor: C.lavender,
    alignItems: "center",
    justifyContent: "center",
  },

  urlBox: {
    marginBottom: 18,
  },
  urlInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 13,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === "ios" ? 12 : 4,
  },
  urlInput: {
    flex: 1,
    color: C.navy,
    fontSize: 13,
  },
  urlHelper: {
    color: C.muted,
    fontSize: 11,
    lineHeight: 16,
    marginTop: 6,
  },

  saveWrap: {
    borderRadius: 14,
    overflow: "hidden",
    marginBottom: 8,
  },
  saveButton: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  saveText: { color: C.white, fontSize: 14, fontWeight: "900" },
});