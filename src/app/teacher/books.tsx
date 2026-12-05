import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Image,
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
import { supabase } from "../../lib/supabase";

const C = {
  navy: "#241344",
  purple: "#611CD0",
  purpleDark: "#44109D",
  purpleBright: "#4C02F7",
  bg: "#F5F3FF",
  white: "#FFFFFF",
  muted: "#6B7280",
  border: "#E8E3F5",
  lavender: "#EDE7FF",
  green: "#16845D",
  greenSoft: "#EAF8F1",
  red: "#C94F5B",
  redSoft: "#FFF0F1",
};

const THUMB_BUCKET = "book-thumbnails";

type ClassItem = { id: string; name: string };
type SubjectItem = { id: string; name: string; class_id: string };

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
};

function isExternalUrl(path?: string | null) {
  if (!path) return false;
  return /^https?:\/\//i.test(path.trim());
}

async function signedUrl(bucket: string, path: string | null, expires = 3600) {
  if (!path) return null;

  if (/^https?:\/\//i.test(path)) {
    const publicMarker = `/storage/v1/object/public/${bucket}/`;
    const signMarker = `/storage/v1/object/sign/${bucket}/`;

    if (path.includes(publicMarker)) return path;

    if (path.includes(signMarker)) {
      const objectPath = path
        .slice(path.indexOf(signMarker) + signMarker.length)
        .split("?")[0];

      const { data, error } = await supabase.storage
        .from(bucket)
        .createSignedUrl(decodeURIComponent(objectPath), expires);

      return error ? null : data.signedUrl;
    }

    if (!path.includes("/storage/v1/object/")) return path;
    return null;
  }

  const objectPath = path
    .replace(/^\/+/, "")
    .replace(new RegExp(`^${bucket}/`), "");

  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(objectPath, expires);

  return error ? null : data.signedUrl;
}

function sizeLabel(bytes: number | null, isLink: boolean) {
  if (isLink) return "External link";
  if (!bytes || bytes <= 0) return "PDF book";
  return bytes < 1024 * 1024
    ? `${Math.ceil(bytes / 1024)} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export default function TeacherBooksScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  // Responsive columns: 2 on phones, 3 on tablets/wide screens
  const numColumns = width >= 680 ? 3 : 2;
  const cardWidth = useMemo(() => {
    const horizontalPadding = 36; // 18 * 2
    const gap = 12;
    return (width - horizontalPadding - gap * (numColumns - 1)) / numColumns;
  }, [width, numColumns]);

  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [selectedClassId, setSelectedClassId] = useState("");
  const [selectedSubjectId, setSelectedSubjectId] = useState("");
  const [search, setSearch] = useState("");

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [covers, setCovers] = useState<Record<string, string | null>>({});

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
        router.replace("/teacher/teacher-login" as never);
        return;
      }

      const { data: member, error: memberError } = await supabase
        .from("institute_team_members")
        .select("institute_id,role,is_active")
        .eq("user_id", user.id)
        .eq("role", "teacher")
        .eq("is_active", true)
        .maybeSingle();

      if (memberError) throw memberError;
      if (!member?.institute_id) {
        throw new Error("Your active teacher profile could not be found.");
      }

      const [classResult, subjectResult, bookResult] = await Promise.all([
        supabase
          .from("institute_classes")
          .select("id,name")
          .eq("institute_id", member.institute_id)
          .eq("is_active", true)
          .order("name"),

        supabase
          .from("institute_subjects")
          .select("id,name,class_id")
          .eq("institute_id", member.institute_id)
          .order("name"),

        supabase
          .from("institute_books")
          .select(
            "id,institute_id,class_id,subject_id,name,pdf_path,thumbnail_path,file_size,updated_at",
          )
          .eq("institute_id", member.institute_id)
          .eq("is_active", true)
          .order("name"),
      ]);

      if (classResult.error) throw classResult.error;
      if (subjectResult.error) throw subjectResult.error;
      if (bookResult.error) throw bookResult.error;

      setClasses((classResult.data ?? []) as ClassItem[]);
      setSubjects((subjectResult.data ?? []) as SubjectItem[]);
      setBooks((bookResult.data ?? []) as Book[]);

      setSelectedClassId((old) =>
        (classResult.data ?? []).some((item: any) => item.id === old)
          ? old
          : (classResult.data?.[0]?.id ?? ""),
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "Unable to load the book library.",
      );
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

  useEffect(() => {
    let alive = true;
    const missing = filteredBooks.filter(
      (book) => book.thumbnail_path && !(book.id in covers),
    );

    if (missing.length) {
      void Promise.all(
        missing.map(
          async (book) =>
            [
              book.id,
              await signedUrl(THUMB_BUCKET, book.thumbnail_path),
            ] as const,
        ),
      ).then((entries) => {
        if (alive) {
          setCovers((old) => ({ ...old, ...Object.fromEntries(entries) }));
        }
      });
    }

    return () => {
      alive = false;
    };
  }, [filteredBooks, covers]);

  const openBook = (book: Book) => {
    router.push({
      pathname: "/teacher/book-viewer",
      params: { bookId: book.id },
    } as never);
  };

  if (loading) {
    return (
      <View style={s.center}>
        <StatusBar backgroundColor={C.bg} barStyle="dark-content" />
        <View style={s.loaderBadge}>
          <ActivityIndicator size="large" color={C.purple} />
        </View>
        <Text style={s.muted}>Loading books…</Text>
      </View>
    );
  }

  return (
    <View style={s.screen}>
      <StatusBar backgroundColor={C.purpleDark} barStyle="light-content" />

      {/* Header */}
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
        >
          <Feather name="arrow-left" size={20} color={C.white} />
        </TouchableOpacity>

        <View style={{ flex: 1 }}>
          <Text style={s.eyebrow}>STUDY RESOURCES</Text>
          <Text style={s.title}>Books Library</Text>
          <Text style={s.headerSub}>Class-wise textbooks & reference PDFs</Text>
        </View>

        <View style={s.headerIcon}>
          <Feather name="book-open" size={20} color={C.white} />
        </View>
      </LinearGradient>

      <ScrollView
        contentContainerStyle={[
          s.content,
          { paddingBottom: Math.max(insets.bottom, 24) + 12 },
        ]}
        showsVerticalScrollIndicator={false}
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

        {/* Class Selector */}
        <Text style={s.label}>SELECT CLASS</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={s.chips}
        >
          {classes.map((item) => {
            const active = selectedClassId === item.id;
            return (
              <TouchableOpacity
                key={item.id}
                style={[s.chip, active && s.chipActive]}
                onPress={() => {
                  setSelectedClassId(item.id);
                  setSelectedSubjectId("");
                }}
                activeOpacity={0.85}
              >
                <Text style={[s.chipText, active && s.chipTextActive]}>
                  {item.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Search Input */}
        <View style={s.searchBox}>
          <Feather name="search" size={16} color={C.muted} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search books by title…"
            placeholderTextColor="#9CA3AF"
            style={s.searchInput}
          />
          {search.length > 0 ? (
            <TouchableOpacity
              onPress={() => setSearch("")}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Feather name="x-circle" size={16} color={C.muted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Subject Filter Pills */}
        {classSubjects.length > 0 ? (
          <>
            <Text style={s.label}>FILTER BY SUBJECT</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={s.subjectChips}
            >
              <TouchableOpacity
                style={[
                  s.subjectChip,
                  !selectedSubjectId && s.subjectChipActive,
                ]}
                onPress={() => setSelectedSubjectId("")}
                activeOpacity={0.85}
              >
                <Text
                  style={[
                    s.subjectChipText,
                    !selectedSubjectId && s.subjectChipTextActive,
                  ]}
                >
                  All ({classBooks.length})
                </Text>
              </TouchableOpacity>

              {classSubjects.map((subject) => {
                const count = classBooks.filter(
                  (b) => b.subject_id === subject.id,
                ).length;
                const active = selectedSubjectId === subject.id;
                return (
                  <TouchableOpacity
                    key={subject.id}
                    style={[s.subjectChip, active && s.subjectChipActive]}
                    onPress={() => setSelectedSubjectId(subject.id)}
                    activeOpacity={0.85}
                  >
                    <Text
                      style={[
                        s.subjectChipText,
                        active && s.subjectChipTextActive,
                      ]}
                    >
                      {subject.name} ({count})
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </>
        ) : null}

        {/* Books Section Heading */}
        <View style={s.booksHeading}>
          <View style={{ flex: 1 }}>
            <Text style={s.sectionTitle}>
              {classes.find((x) => x.id === selectedClassId)?.name ?? "Books"}
            </Text>
            <Text style={s.sectionSub}>
              {selectedSubjectId
                ? classSubjects.find((x) => x.id === selectedSubjectId)?.name
                : "All subjects"}{" "}
              · {filteredBooks.length}{" "}
              {filteredBooks.length === 1 ? "book" : "books"}
            </Text>
          </View>

          <View style={s.countPill}>
            <Text style={s.countText}>{filteredBooks.length}</Text>
          </View>
        </View>

        {/* Empty or Book Cards Grid */}
        {!classes.length ? (
          <View style={s.empty}>
            <View style={s.emptyIconBox}>
              <Feather name="layers" size={26} color={C.purple} />
            </View>
            <Text style={s.emptyTitle}>No classes available</Text>
            <Text style={s.emptyText}>
              Books will appear here once your institute adds classes.
            </Text>
          </View>
        ) : !filteredBooks.length ? (
          <View style={s.empty}>
            <View style={s.emptyIconBox}>
              <Feather name="book-open" size={26} color={C.purple} />
            </View>
            <Text style={s.emptyTitle}>No books found</Text>
            <Text style={s.emptyText}>
              {search
                ? "No books match your search term."
                : "No books have been added for this class or subject yet."}
            </Text>
          </View>
        ) : (
          <View style={s.bookGrid}>
            {filteredBooks.map((book) => {
              const isLink = isExternalUrl(book.pdf_path);
              const subjectName =
                classSubjects.find((s) => s.id === book.subject_id)?.name ??
                subjects.find((s) => s.id === book.subject_id)?.name ??
                "Subject";

              return (
                <TouchableOpacity
                  key={book.id}
                  style={[s.bookCard, { width: cardWidth }]}
                  activeOpacity={0.86}
                  onPress={() => openBook(book)}
                >
                  <View style={s.cover}>
                    {covers[book.id] ? (
                      <Image
                        source={{ uri: covers[book.id]! }}
                        style={s.coverImage}
                        resizeMode="cover"
                      />
                    ) : (
                      <LinearGradient
                        colors={["#F1EBFF", "#DFD3FF", "#CBB6FF"]}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={s.coverFallback}
                      >
                        <View style={s.fallbackIcon}>
                          <Feather
                            name={isLink ? "link" : "book-open"}
                            size={30}
                            color={C.purple}
                          />
                        </View>
                      </LinearGradient>
                    )}

                    {/* Source Type Tag */}
                    <View
                      style={[
                        s.sourcePill,
                        isLink ? s.sourcePillLink : s.sourcePillFile,
                      ]}
                    >
                      <Feather
                        name={isLink ? "link-2" : "file-text"}
                        size={10}
                        color={isLink ? C.green : C.purple}
                      />
                      <Text
                        style={[
                          s.sourcePillText,
                          { color: isLink ? C.green : C.purple },
                        ]}
                      >
                        {isLink ? "Link" : "PDF"}
                      </Text>
                    </View>
                  </View>

                  <View style={s.bookInfo}>
                    <Text style={s.bookSubject} numberOfLines={1}>
                      {subjectName}
                    </Text>

                    <Text style={s.bookName} numberOfLines={2}>
                      {book.name}
                    </Text>

                    <View style={s.metaRow}>
                      <Feather
                        name={isLink ? "globe" : "hard-drive"}
                        size={11}
                        color={C.muted}
                      />
                      <Text style={s.metaText} numberOfLines={1}>
                        {sizeLabel(book.file_size, isLink)}
                      </Text>
                    </View>

                    <View style={s.readRow}>
                      <Text style={s.readText}>Read Book</Text>
                      <Feather name="arrow-right" size={13} color={C.purple} />
                    </View>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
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

  content: { padding: 18 },
  errorBox: {
    backgroundColor: C.redSoft,
    padding: 12,
    borderRadius: 13,
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
    marginBottom: 14,
  },
  errorText: { color: C.red, flex: 1, fontSize: 12 },
  retry: { color: C.purple, fontWeight: "900" },

  label: {
    color: C.muted,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.1,
    marginBottom: 8,
  },
  chips: { gap: 8, paddingBottom: 4 },
  chip: {
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.border,
  },
  chipActive: { backgroundColor: C.purple, borderColor: C.purple },
  chipText: { color: C.navy, fontSize: 13, fontWeight: "800" },
  chipTextActive: { color: C.white },

  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 13,
    paddingHorizontal: 13,
    marginTop: 14,
    marginBottom: 18,
  },
  searchInput: { flex: 1, minHeight: 44, color: C.navy, fontSize: 13 },

  subjectChips: { gap: 8, paddingBottom: 6 },
  subjectChip: {
    borderRadius: 11,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.border,
    paddingHorizontal: 13,
    paddingVertical: 8,
  },
  subjectChipActive: { backgroundColor: C.lavender, borderColor: "#C4B5FD" },
  subjectChipText: { color: C.navy, fontSize: 12, fontWeight: "700" },
  subjectChipTextActive: { color: C.purple, fontWeight: "800" },

  booksHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginTop: 16,
    marginBottom: 12,
  },
  sectionTitle: { color: C.navy, fontSize: 17, fontWeight: "900" },
  sectionSub: { color: C.muted, fontSize: 12, marginTop: 2 },
  countPill: {
    backgroundColor: C.lavender,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  countText: { color: C.purple, fontSize: 12, fontWeight: "900" },

  bookGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  bookCard: {
    backgroundColor: C.white,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: C.border,
    overflow: "hidden",
  },
  cover: {
    height: 168,
    backgroundColor: C.lavender,
    position: "relative",
    overflow: "hidden",
  },
  coverImage: {
    width: "100%",
    height: "100%",
  },
  coverFallback: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  fallbackIcon: {
    width: 60,
    height: 60,
    borderRadius: 18,
    backgroundColor: "rgba(255,255,255,0.7)",
    alignItems: "center",
    justifyContent: "center",
  },
  sourcePill: {
    position: "absolute",
    left: 9,
    top: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  sourcePillFile: {
    backgroundColor: "rgba(255,255,255,0.92)",
  },
  sourcePillLink: {
    backgroundColor: "rgba(234,248,241,0.95)",
  },
  sourcePillText: {
    fontSize: 10,
    fontWeight: "800",
  },

  bookInfo: {
    padding: 12,
  },
  bookSubject: {
    color: C.purple,
    fontSize: 10,
    fontWeight: "800",
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  bookName: {
    color: C.navy,
    fontSize: 14,
    fontWeight: "800",
    lineHeight: 19,
    minHeight: 38,
    marginTop: 4,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 7,
  },
  metaText: {
    color: C.muted,
    fontSize: 11,
  },
  readRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: C.border,
    paddingTop: 9,
    marginTop: 10,
  },
  readText: {
    color: C.purple,
    fontSize: 12,
    fontWeight: "800",
  },

  empty: {
    alignItems: "center",
    backgroundColor: C.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.border,
    padding: 26,
    marginTop: 8,
  },
  emptyIconBox: {
    width: 54,
    height: 54,
    borderRadius: 16,
    backgroundColor: C.lavender,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { color: C.navy, fontSize: 15, fontWeight: "900", marginTop: 12 },
  emptyText: {
    color: C.muted,
    fontSize: 12,
    lineHeight: 18,
    textAlign: "center",
    marginTop: 5,
  },
});
