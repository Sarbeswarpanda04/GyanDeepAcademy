
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";

import {
  Stack,
  useLocalSearchParams,
  useRouter,
} from "expo-router";

import { Feather } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";

import * as Sharing from "expo-sharing";
import * as FileSystem from "expo-file-system/legacy";

import { supabase } from "../../lib/supabase";

// ==================================================
// THEME
// ==================================================

const C = {
  purple: "#611CD0",
  purpleDark: "#44109D",
  purpleBright: "#4C02F7",

  navy: "#241344",
  bg: "#F3F3FF",
  white: "#FFFFFF",

  muted: "#718096",
  border: "#E8E3F5",
  lavender: "#EDE7FF",

  red: "#D9535D",
  green: "#15966A",
};

const BUCKET = "institute-books";
const SIGNED_URL_EXPIRY = 3600;

// ==================================================
// TYPES
// ==================================================

type Book = {
  id: string;
  name: string;
  pdf_path: string;
  is_active: boolean;
  institute_id: string;
};

type TeacherMembership = {
  institute_id: string;
};

// ==================================================
// HELPERS
// ==================================================

function normalizeStoragePath(path: string) {
  return path
    .replace(/^\/+/, "")
    .replace(new RegExp(`^${BUCKET}/`), "");
}

function getSafeFileName(name: string) {
  return (
    name
      .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_")
      .trim()
      .slice(0, 120) || "GyanDeep_Book"
  );
}

// ==================================================
// MAIN SCREEN
// ==================================================

export default function TeacherBookViewer() {
  const router = useRouter();

  const params = useLocalSearchParams<{
    bookId?: string | string[];
  }>();

  const bookId = Array.isArray(params.bookId)
    ? params.bookId[0]
    : params.bookId;

  // ------------------------------------------------
  // STATE
  // ------------------------------------------------

  const [book, setBook] = useState<Book | null>(null);

  const [pdfUrl, setPdfUrl] = useState("");

  const [loading, setLoading] = useState(true);

  const [webLoading, setWebLoading] = useState(true);

  const [viewerError, setViewerError] = useState(false);

  const [error, setError] = useState("");

  const [downloading, setDownloading] = useState(false);

  const [viewerAttempt, setViewerAttempt] = useState(0);

  // Prevent outdated requests from updating state.
  const requestId = useRef(0);

  // Prevent duplicate download actions.
  const downloadLock = useRef(false);

  // ------------------------------------------------
  // CREATE SIGNED URL
  // ------------------------------------------------

  const createPdfUrl = useCallback(async (path: string) => {
    const objectPath = normalizeStoragePath(path);

    if (!objectPath) {
      throw new Error("Invalid PDF storage path.");
    }

    const { data, error: storageError } = await supabase.storage
      .from(BUCKET)
      .createSignedUrl(objectPath, SIGNED_URL_EXPIRY);

    if (storageError) throw storageError;

    if (!data?.signedUrl) {
      throw new Error("Unable to generate secure PDF link.");
    }

    return data.signedUrl;
  }, []);

  // ------------------------------------------------
  // LOAD BOOK
  // ------------------------------------------------

  const loadBook = useCallback(async () => {
    const currentRequest = ++requestId.current;

    const isCurrent = () => currentRequest === requestId.current;

    if (!bookId) {
      setError("Book ID is missing.");
      setLoading(false);
      return;
    }

    setLoading(true);
    setError("");
    setBook(null);
    setPdfUrl("");
    setViewerError(false);
    setWebLoading(true);
    setViewerAttempt(0);

    try {
      // 1. Authenticate teacher

      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();

      if (authError) throw authError;

      if (!isCurrent()) return;

      if (!user) {
        router.replace("/teacher/teacher-login" as never);
        return;
      }

      // 2. Verify active teacher membership.
      // A teacher with multiple active institutes must
      // have an explicit institute-selection flow.

      const { data: memberships, error: memberError } = await supabase
        .from("institute_team_members")
        .select("institute_id")
        .eq("user_id", user.id)
        .eq("role", "teacher")
        .eq("is_active", true)
        .limit(2);

      if (memberError) throw memberError;

      if (!isCurrent()) return;

      const activeMemberships =
        (memberships ?? []) as TeacherMembership[];

      if (activeMemberships.length === 0) {
        throw new Error("Your active teacher profile was not found.");
      }

      if (activeMemberships.length > 1) {
        throw new Error(
          "Multiple active institute profiles found. Please select your institute first."
        );
      }

      const instituteId = activeMemberships[0].institute_id;

      // 3. Fetch only this institute's active book.

      const { data, error: dbError } = await supabase
        .from("institute_books")
        .select("id,name,pdf_path,is_active,institute_id")
        .eq("id", bookId)
        .eq("institute_id", instituteId)
        .eq("is_active", true)
        .single();

      if (dbError) throw dbError;

      if (!isCurrent()) return;

      if (!data?.pdf_path) {
        throw new Error("PDF file not found.");
      }

      // 4. Generate signed URL.

      const signedUrl = await createPdfUrl(data.pdf_path);

      if (!isCurrent()) return;

      setBook(data as Book);
      setPdfUrl(signedUrl);

      setWebLoading(true);
      setViewerError(false);

    } catch (err) {
      if (!isCurrent()) return;

      console.error("Book loading error:", err);

      setError(
        err instanceof Error
          ? err.message
          : "Unable to load this book."
      );

    } finally {
      if (isCurrent()) {
        setLoading(false);
      }
    }
  }, [bookId, router, createPdfUrl]);

  // ------------------------------------------------
  // INITIAL LOAD AND CLEANUP
  // ------------------------------------------------

  useEffect(() => {
    void loadBook();

    return () => {
      requestId.current += 1;
    };
  }, [loadBook]);

  // ------------------------------------------------
  // REFRESH PDF URL
  // ------------------------------------------------

  const refreshPdfUrl = useCallback(async () => {
    if (!book?.pdf_path) {
      throw new Error("Book information is unavailable.");
    }

    const freshUrl = await createPdfUrl(book.pdf_path);

    setPdfUrl(freshUrl);

    return freshUrl;
  }, [book, createPdfUrl]);

  // ------------------------------------------------
  // DOWNLOAD AND SHARE
  // ------------------------------------------------

  const downloadBook = async () => {
    if (!book || downloading || downloadLock.current) return;

    downloadLock.current = true;
    setDownloading(true);

    try {
      // Generate a fresh signed URL before downloading.

      const freshUrl = await refreshPdfUrl();

      const directory = FileSystem.cacheDirectory;

      if (!directory) {
        throw new Error("File storage is unavailable.");
      }

      const safeName = getSafeFileName(book.name);

      const destination =
        `${directory}${safeName}_${Date.now()}.pdf`;

      const result = await FileSystem.downloadAsync(
        freshUrl,
        destination
      );

      if (result.status < 200 || result.status >= 300) {
        throw new Error("Unable to download PDF.");
      }

      // Verify sharing support.

      const canShare = await Sharing.isAvailableAsync();

      if (!canShare) {
        Alert.alert(
          "PDF downloaded",
          "The PDF is stored in temporary app storage. Sharing is unavailable on this device."
        );
        return;
      }

      await Sharing.shareAsync(result.uri, {
        mimeType: "application/pdf",
        dialogTitle: "Save or share your book",
        UTI: "com.adobe.pdf",
      });

    } catch (err) {
      console.error("PDF download error:", err);

      Alert.alert(
        "Download failed",
        err instanceof Error
          ? err.message
          : "Please try again."
      );

    } finally {
      downloadLock.current = false;
      setDownloading(false);
    }
  };

  // ------------------------------------------------
  // OPEN PDF EXTERNALLY
  // ------------------------------------------------

  const openExternal = async () => {
    if (!book) return;

    try {
      // Use a fresh URL to avoid expired links.

      const freshUrl = await refreshPdfUrl();

      await Linking.openURL(freshUrl);

    } catch (err) {
      Alert.alert(
        "Unable to open PDF",
        err instanceof Error
          ? err.message
          : "Please try again."
      );
    }
  };

  // ------------------------------------------------
  // RETRY PDF PREVIEW
  // ------------------------------------------------

  const retryViewer = () => {
    setViewerError(false);
    setWebLoading(true);
    setViewerAttempt((old) => old + 1);
  };

  // ==================================================
  // LOADING SCREEN
  // ==================================================

  if (loading) {
    return (
      <SafeAreaView
        style={styles.screen}
        edges={["top", "bottom"]}
      >
        <StatusBar
          backgroundColor={C.bg}
          barStyle="dark-content"
        />

        <View style={styles.center}>
          <View style={styles.loadingIcon}>
            <ActivityIndicator
              size="large"
              color={C.purple}
            />
          </View>

          <Text style={styles.loadingText}>
            Loading book...
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  // ==================================================
  // MAIN SCREEN
  // ==================================================

  return (
    <SafeAreaView
      style={styles.screen}
      edges={["top", "bottom"]}
    >
      <StatusBar
        backgroundColor={C.purpleDark}
        barStyle="light-content"
      />

      <Stack.Screen
        options={{
          headerShown: false,
        }}
      />

      {/* --------------------------------------------
          HEADER
      -------------------------------------------- */}

      <LinearGradient
        colors={[
          "#611CD0",
          "#44109D",
          "#4C02F7",
        ]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.header}
      >
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={styles.headerButton}
          onPress={() => router.back()}
          activeOpacity={0.75}
        >
          <Feather
            name="arrow-left"
            size={21}
            color={C.white}
          />
        </TouchableOpacity>

        <View style={styles.headerTitleBox}>
          <Text
            style={styles.headerTitle}
            numberOfLines={1}
          >
            {book?.name ?? "Book Reader"}
          </Text>

          <Text style={styles.headerSubtitle}>
            GyanDeep Academy
          </Text>
        </View>

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Download or share PDF"
          style={[
            styles.headerButton,
            downloading && styles.disabledButton,
          ]}
          onPress={downloadBook}
          disabled={!pdfUrl || downloading}
          activeOpacity={0.75}
        >
          {downloading ? (
            <ActivityIndicator
              size="small"
              color={C.white}
            />
          ) : (
            <Feather
              name="download"
              size={19}
              color={C.white}
            />
          )}
        </TouchableOpacity>
      </LinearGradient>

      {/* --------------------------------------------
          ERROR STATE
      -------------------------------------------- */}

      {error ? (
        <View style={styles.center}>
          <View style={styles.errorIcon}>
            <Feather
              name="alert-circle"
              size={27}
              color={C.red}
            />
          </View>

          <Text style={styles.errorTitle}>
            Unable to open book
          </Text>

          <Text style={styles.errorMessage}>
            {error}
          </Text>

          <TouchableOpacity
            accessibilityRole="button"
            style={styles.primaryButton}
            onPress={() => void loadBook()}
            activeOpacity={0.8}
          >
            <Feather
              name="refresh-cw"
              size={16}
              color={C.white}
            />

            <Text style={styles.primaryButtonText}>
              Try again
            </Text>
          </TouchableOpacity>
        </View>

      ) : pdfUrl ? (

        /* --------------------------------------------
           PDF READER
        -------------------------------------------- */

        <View style={styles.readerContainer}>

          {/* DOCUMENT */}

          <View style={styles.viewer}>

            {!viewerError && (
              <WebView
                key={`${pdfUrl}-${viewerAttempt}`}
                source={{
                  uri:
                    "https://docs.google.com/gview?embedded=1&url=" +
                    encodeURIComponent(pdfUrl),
                }}
                style={styles.webview}
                originWhitelist={["*"]}
                javaScriptEnabled
                domStorageEnabled
                startInLoadingState={false}
                onLoadStart={() => {
                  setWebLoading(true);
                }}
                onLoadEnd={() => {
                  setWebLoading(false);
                }}
                onError={(event) => {
                  console.error(
                    "PDF WebView error:",
                    event.nativeEvent.description
                  );

                  setWebLoading(false);
                  setViewerError(true);
                }}
                onHttpError={(event) => {
                  if (event.nativeEvent.statusCode >= 400) {
                    setWebLoading(false);
                    setViewerError(true);
                  }
                }}
              />
            )}

            {/* LOADING OVERLAY */}

            {webLoading && !viewerError && (
              <View style={styles.loadingOverlay}>
                <ActivityIndicator
                  size="large"
                  color={C.purple}
                />

                <Text style={styles.overlayText}>
                  Opening book...
                </Text>
              </View>
            )}

            {/* PREVIEW ERROR */}

            {viewerError && (
              <View style={styles.viewerError}>

                <View style={styles.errorIcon}>
                  <Feather
                    name="file-text"
                    size={26}
                    color={C.purple}
                  />
                </View>

                <Text style={styles.errorTitle}>
                  Preview unavailable
                </Text>

                <Text style={styles.errorMessage}>
                  Try opening the PDF directly.
                </Text>

                <TouchableOpacity
                  style={styles.primaryButton}
                  onPress={openExternal}
                  activeOpacity={0.8}
                >
                  <Feather
                    name="external-link"
                    size={16}
                    color={C.white}
                  />

                  <Text style={styles.primaryButtonText}>
                    Open PDF
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.tryAgain}
                  onPress={retryViewer}
                  activeOpacity={0.7}
                >
                  <Text style={styles.tryAgainText}>
                    Try preview again
                  </Text>
                </TouchableOpacity>
              </View>
            )}

          </View>

          {/* ----------------------------------------
              BOTTOM ACTION BAR
          ---------------------------------------- */}

          <View style={styles.bottomBar}>
            <TouchableOpacity
              accessibilityRole="button"
              style={styles.bottomAction}
              onPress={openExternal}
              activeOpacity={0.75}
            >
              <Feather
                name="external-link"
                size={17}
                color={C.purple}
              />

              <Text style={styles.bottomActionText}>
                Open externally
              </Text>
            </TouchableOpacity>

            <View style={styles.actionDivider} />

            <TouchableOpacity
              accessibilityRole="button"
              style={styles.bottomAction}
              onPress={downloadBook}
              disabled={downloading}
              activeOpacity={0.75}
            >
              {downloading ? (
                <ActivityIndicator
                  size="small"
                  color={C.purple}
                />
              ) : (
                <Feather
                  name="download"
                  size={17}
                  color={C.purple}
                />
              )}

              <Text style={styles.bottomActionText}>
                {downloading ? "Saving..." : "Save PDF"}
              </Text>
            </TouchableOpacity>
          </View>

        </View>
      ) : (
        /* --------------------------------------------
           EMPTY STATE
        -------------------------------------------- */

        <View style={styles.center}>
          <View style={styles.errorIcon}>
            <Feather
              name="book-open"
              size={27}
              color={C.purple}
            />
          </View>

          <Text style={styles.errorTitle}>
            No PDF available
          </Text>

          <Text style={styles.errorMessage}>
            This book does not have a PDF document.
          </Text>
        </View>
      )}
    </SafeAreaView>
  );
}

// ==================================================
// STYLES
// ==================================================

const styles = StyleSheet.create({

  screen: {
    flex: 1,
    backgroundColor: C.bg,
  },

  // HEADER

  header: {
    minHeight: 68,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },

  headerButton: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },

  disabledButton: {
    opacity: 0.55,
  },

  headerTitleBox: {
    flex: 1,
    minWidth: 0,
  },

  headerTitle: {
    color: C.white,
    fontSize: 15,
    fontWeight: "800",
  },

  headerSubtitle: {
    color: "#E9DDFF",
    fontSize: 10,
    marginTop: 3,
    fontWeight: "500",
  },

  // READER

  readerContainer: {
    flex: 1,
    paddingHorizontal: 10,
    paddingTop: 10,
    paddingBottom: 5,
  },

  viewer: {
    flex: 1,
    backgroundColor: C.white,
    borderRadius: 17,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: C.border,
  },

  webview: {
    flex: 1,
    backgroundColor: C.white,
  },

  // LOADING

  loadingIcon: {
    width: 65,
    height: 65,
    borderRadius: 21,
    backgroundColor: C.lavender,
    alignItems: "center",
    justifyContent: "center",
  },

  loadingText: {
    color: C.muted,
    fontSize: 12,
    fontWeight: "600",
    marginTop: 13,
  },

loadingOverlay: {
  position: "absolute",
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  zIndex: 2,
  backgroundColor: C.white,
  alignItems: "center",
  justifyContent: "center",
  gap: 12,
},

  overlayText: {
    color: C.muted,
    fontSize: 12,
    fontWeight: "600",
  },

  // BOTTOM BAR

  bottomBar: {
    minHeight: 57,
    marginTop: 9,
    marginBottom: 3,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 15,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-evenly",
  },

  bottomAction: {
    flex: 1,
    minHeight: 55,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },

  bottomActionText: {
    color: C.navy,
    fontSize: 11,
    fontWeight: "800",
  },

  actionDivider: {
    width: 1,
    height: 23,
    backgroundColor: C.border,
  },

  // COMMON CENTER

  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
  },

  // ERROR

  errorIcon: {
    width: 62,
    height: 62,
    borderRadius: 20,
    backgroundColor: C.lavender,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },

  errorTitle: {
    color: C.navy,
    fontSize: 17,
    fontWeight: "900",
    textAlign: "center",
  },

  errorMessage: {
    color: C.muted,
    fontSize: 12,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 8,
  },

  // BUTTONS

  primaryButton: {
    marginTop: 20,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 13,
    backgroundColor: C.purple,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },

  primaryButtonText: {
    color: C.white,
    fontSize: 12,
    fontWeight: "800",
  },

  tryAgain: {
    marginTop: 17,
    padding: 8,
  },

  tryAgainText: {
    color: C.purple,
    fontSize: 12,
    fontWeight: "800",
  },

  // VIEWER ERROR

viewerError: {
  position: "absolute",
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  zIndex: 3,
  backgroundColor: C.white,
  alignItems: "center",
  justifyContent: "center",
  padding: 25,
},
});
