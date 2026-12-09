import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  Easing,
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
  pink: "#E94D88",
  pinkDark: "#C82D69",
  pinkSoft: "#FCE8F1",
  bg: "#F6F3FF",
  white: "#FFFFFF",
  muted: "#6B7280",
  border: "#E8E0F7",
  lavender: "#EDE7FF",
  skeleton: "#EAE4F8",
  red: "#C94F5B",
  redSoft: "#FFF0F1",
};

const HEADER_GRADIENT = ["#D93877", "#8B1EC4", C.purpleDark] as const;
const THUMB_BUCKET = "book-thumbnails";

type ClassItem = { id: string; name: string };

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

function SkeletonPulse({
  style,
}: {
  style?: object | object[];
}) {
  const opacity = useRef(new Animated.Value(0.42)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, {
          toValue: 0.92,
          duration: 750,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(opacity, {
          toValue: 0.42,
          duration: 750,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [opacity]);

  return <Animated.View style={[s.skeletonBase, style, { opacity }]} />;
}

function BooksGridSkeleton({
  cardWidth,
  count = 4,
}: {
  cardWidth: number;
  count?: number;
}) {
  return (
    <View style={s.bookGrid}>
      {Array.from({ length: count }).map((_, idx) => (
        <View key={idx} style={[s.bookCard, { width: cardWidth }]}>
          <SkeletonPulse style={s.cover} />
          <View style={s.titleBox}>
            <SkeletonPulse style={{ width: "85%", height: 14, borderRadius: 6 }} />
            <SkeletonPulse
              style={{ width: "55%", height: 12, borderRadius: 6, marginTop: 6 }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

export default function TeacherBooksScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const numColumns = width >= 680 ? 3 : 2;
  const cardWidth = useMemo(() => {
    const horizontalPadding = 36;
    const gap = 12;
    return (width - horizontalPadding - gap * (numColumns - 1)) / numColumns;
  }, [width, numColumns]);

  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [selectedClassId, setSelectedClassId] = useState("");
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

      const [classResult, bookResult] = await Promise.all([
        supabase
          .from("institute_classes")
          .select("id,name")
          .eq("institute_id", member.institute_id)
          .eq("is_active", true)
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
      if (bookResult.error) throw bookResult.error;

      setClasses((classResult.data ?? []) as ClassItem[]);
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

  const classBooks = useMemo(
    () => books.filter((book) => book.class_id === selectedClassId),
    [books, selectedClassId],
  );

  const filteredBooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return classBooks.filter(
      (book) => !q || book.name.toLowerCase().includes(q),
    );
  }, [classBooks, search]);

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
      <View style={s.screen}>
        <StatusBar backgroundColor={C.pinkDark} barStyle="light-content" />

        <LinearGradient
          colors={HEADER_GRADIENT}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={[s.header, { paddingTop: Math.max(insets.top, 12) + 10 }]}
        >
          <View style={s.back}>
            <Feather name="arrow-left" size={20} color={C.white} />
          </View>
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
        >
          <SkeletonPulse style={{ width: 95, height: 11, borderRadius: 6, marginBottom: 10 }} />
          <View style={{ flexDirection: "row", gap: 8, marginBottom: 16 }}>
            {[0, 1, 2].map((i) => (
              <SkeletonPulse
                key={i}
                style={{ width: 86, height: 36, borderRadius: 999 }}
              />
            ))}
          </View>

          <SkeletonPulse
            style={{ width: "100%", height: 46, borderRadius: 14, marginBottom: 18 }}
          />

          <View style={s.booksHeading}>
            <SkeletonPulse style={{ width: 120, height: 18, borderRadius: 6 }} />
            <SkeletonPulse style={{ width: 34, height: 26, borderRadius: 10 }} />
          </View>

          <BooksGridSkeleton cardWidth={cardWidth} count={4} />
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={s.screen}>
      <StatusBar backgroundColor={C.pinkDark} barStyle="light-content" />

      <LinearGradient
        colors={HEADER_GRADIENT}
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
            tintColor={C.pink}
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
                onPress={() => setSelectedClassId(item.id)}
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
          <Feather name="search" size={16} color={C.purple} />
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

        {/* Books Section Heading */}
        <View style={s.booksHeading}>
          <Text style={s.sectionTitle}>
            {classes.find((x) => x.id === selectedClassId)?.name ?? "Books"}
          </Text>
          <View style={s.countPill}>
            <Text style={s.countText}>{filteredBooks.length}</Text>
          </View>
        </View>

        {/* Empty or Book Cards Grid */}
        {!classes.length ? (
          <View style={s.empty}>
            <View style={s.emptyIconBox}>
              <Feather name="layers" size={26} color={C.pinkDark} />
            </View>
            <Text style={s.emptyTitle}>No classes available</Text>
            <Text style={s.emptyText}>
              Books will appear here once your institute adds classes.
            </Text>
          </View>
        ) : !filteredBooks.length ? (
          <View style={s.empty}>
            <View style={s.emptyIconBox}>
              <Feather name="book-open" size={26} color={C.pinkDark} />
            </View>
            <Text style={s.emptyTitle}>No books found</Text>
            <Text style={s.emptyText}>
              {search
                ? "No books match your search term."
                : "No books have been added for this class yet."}
            </Text>
          </View>
        ) : (
          <View style={s.bookGrid}>
            {filteredBooks.map((book) => {
              const loadingCover =
                Boolean(book.thumbnail_path) && !(book.id in covers);

              return (
                <TouchableOpacity
                  key={book.id}
                  style={[s.bookCard, { width: cardWidth }]}
                  activeOpacity={0.88}
                  onPress={() => openBook(book)}
                >
                  <View style={s.cover}>
                    {loadingCover ? (
                      <SkeletonPulse style={{ width: "100%", height: "100%" }} />
                    ) : covers[book.id] ? (
                      <Image
                        source={{ uri: covers[book.id]! }}
                        style={s.coverImage}
                        resizeMode="cover"
                      />
                    ) : (
                      <LinearGradient
                        colors={[C.pinkSoft, C.lavender]}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={s.coverFallback}
                      >
                        <Feather name="book" size={32} color={C.pinkDark} />
                      </LinearGradient>
                    )}
                  </View>

                  <View style={s.titleBox}>
                    <Text style={s.bookName} numberOfLines={2}>
                      {book.name}
                    </Text>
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
  skeletonBase: {
    backgroundColor: C.skeleton,
  },

  header: {
    paddingHorizontal: 18,
    paddingBottom: 20,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  back: {
    width: 40,
    height: 40,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.26)",
    backgroundColor: "rgba(255,255,255,0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  eyebrow: {
    color: "#FFE0EC",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.5,
  },
  title: { color: C.white, fontSize: 22, fontWeight: "900", marginTop: 2 },
  headerSub: { color: "#F7E6FF", fontSize: 12, fontWeight: "600", marginTop: 2 },
  headerIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.26)",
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
  retry: { color: C.pinkDark, fontWeight: "900" },

  label: {
    color: C.muted,
    fontSize: 10,
    fontWeight: "900",
    letterSpacing: 1.2,
    marginBottom: 8,
  },
  chips: { gap: 8, paddingBottom: 4 },
  chip: {
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: 999,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.border,
  },
  chipActive: { backgroundColor: C.pink, borderColor: C.pink },
  chipText: { color: C.navy, fontSize: 12.5, fontWeight: "800" },
  chipTextActive: { color: C.white },

  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 14,
    paddingHorizontal: 13,
    marginTop: 14,
    marginBottom: 6,
  },
  searchInput: {
    flex: 1,
    minHeight: 44,
    color: C.navy,
    fontSize: 13,
    fontWeight: "600",
  },

  booksHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
    marginTop: 16,
    marginBottom: 12,
  },
  sectionTitle: { color: C.navy, fontSize: 17, fontWeight: "900" },
  countPill: {
    backgroundColor: C.pinkSoft,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  countText: { color: C.pinkDark, fontSize: 12, fontWeight: "900" },

  bookGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  bookCard: {
    backgroundColor: C.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.border,
    overflow: "hidden",
    shadowColor: C.purpleDark,
    shadowOpacity: 0.05,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  cover: {
    width: "100%",
    aspectRatio: 0.78,
    backgroundColor: C.lavender,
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
  titleBox: {
    paddingHorizontal: 11,
    paddingVertical: 11,
    backgroundColor: C.white,
  },
  bookName: {
    color: C.navy,
    fontSize: 13.5,
    fontWeight: "800",
    lineHeight: 18,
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
    backgroundColor: C.pinkSoft,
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