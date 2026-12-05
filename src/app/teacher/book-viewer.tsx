import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Feather } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView, WebViewMessageEvent } from "react-native-webview";
import * as Sharing from "expo-sharing";
import * as FileSystem from "expo-file-system/legacy";
import { supabase } from "../../lib/supabase";

const C = {
  purple: "#611CD0",
  purpleDark: "#44109D",
  purpleBright: "#4C02F7",
  navy: "#241344",
  bg: "#F5F3FF",
  white: "#FFFFFF",
  muted: "#6B7280",
  border: "#E8E3F5",
  lavender: "#EDE7FF",
  red: "#D9535D",
  green: "#16845D",
};

const BUCKET = "institute-books";
const SIGNED_URL_EXPIRY = 3600;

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

function isExternalUrl(path: string) {
  return /^https?:\/\//i.test(path.trim());
}

function normalizeStoragePath(path: string) {
  return path.replace(/^\/+/, "").replace(new RegExp(`^${BUCKET}/`), "");
}

function getSafeFileName(name: string) {
  return (
    name
      .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_")
      .trim()
      .slice(0, 120) || "GyanDeep_Book"
  );
}

function resolveExternalPdfUrl(rawUrl: string) {
  const trimmed = rawUrl.trim();
  const driveMatch = trimmed.match(
    /drive\.google\.com\/(?:file\/d\/|open\?id=)([a-zA-Z0-9_-]+)/,
  );
  if (driveMatch?.[1]) {
    return `https://drive.google.com/uc?export=download&id=${driveMatch[1]}`;
  }
  return trimmed;
}

/**
 * Generates an HTML wrapper powered by Mozilla PDF.js (v3.11)
 * so Android WebView renders large PDFs locally without Google Docs Viewer limits.
 */
function buildPdfJsHtml(fileUri: string) {
  const safeUri = JSON.stringify(fileUri);
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=4.0, user-scalable=yes" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      background: #ECE9F7;
      width: 100%;
      min-height: 100%;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    }
    #viewer {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 10px 8px 28px;
      gap: 12px;
      transform-origin: top center;
    }
    .page-wrap {
      background: #FFFFFF;
      box-shadow: 0 2px 10px rgba(36, 19, 68, 0.12);
      border-radius: 6px;
      overflow: hidden;
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    canvas {
      display: block;
      max-width: 100%;
      height: auto !important;
    }
    .page-badge {
      position: absolute;
      bottom: 8px;
      right: 8px;
      background: rgba(36, 19, 68, 0.72);
      color: #fff;
      font-size: 10px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 6px;
      pointer-events: none;
    }
  </style>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
</head>
<body>
  <div id="viewer"></div>
  <script>
    (function() {
      const FILE_URI = ${safeUri};
      const viewer = document.getElementById('viewer');
      let pdfDoc = null;
      let currentScale = 1.0;
      const renderedPages = new Set();
      const renderingPages = new Set();

      function post(payload) {
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify(payload));
        }
      }

      if (!window.pdfjsLib) {
        post({ type: 'error', message: 'PDF engine failed to initialize.' });
        return;
      }

      pdfjsLib.GlobalWorkerOptions.workerSrc =
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

      async function renderPage(pageNum) {
        if (!pdfDoc || renderedPages.has(pageNum) || renderingPages.has(pageNum)) return;
        renderingPages.add(pageNum);

        try {
          const page = await pdfDoc.getPage(pageNum);
          const containerWidth = Math.max(window.innerWidth - 16, 280);
          const unscaledViewport = page.getViewport({ scale: 1 });
          const fitScale = (containerWidth / unscaledViewport.width) * currentScale;
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const viewport = page.getViewport({ scale: fitScale * dpr });

          const wrap = document.getElementById('page-wrap-' + pageNum);
          if (!wrap) return;

          let canvas = wrap.querySelector('canvas');
          if (!canvas) {
            canvas = document.createElement('canvas');
            wrap.insertBefore(canvas, wrap.firstChild);
          }

          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          canvas.style.width = Math.floor(viewport.width / dpr) + 'px';
          wrap.style.minHeight = 'auto';

          const ctx = canvas.getContext('2d', { alpha: false });
          await page.render({ canvasContext: ctx, viewport }).promise;

          renderedPages.add(pageNum);
        } catch (err) {
          console.error('Page render error', pageNum, err);
        } finally {
          renderingPages.delete(pageNum);
        }
      }

      function updateVisiblePages() {
        if (!pdfDoc) return;
        const wraps = document.querySelectorAll('.page-wrap');
        const viewTop = window.scrollY - window.innerHeight * 1.2;
        const viewBottom = window.scrollY + window.innerHeight * 2.2;
        let activePage = 1;
        let closestDist = Infinity;
        const centerY = window.scrollY + window.innerHeight * 0.4;

        wraps.forEach((wrap) => {
          const pageNum = Number(wrap.dataset.page);
          const top = wrap.offsetTop;
          const bottom = top + wrap.offsetHeight;

          const dist = Math.abs((top + bottom) / 2 - centerY);
          if (dist < closestDist) {
            closestDist = dist;
            activePage = pageNum;
          }

          if (bottom >= viewTop && top <= viewBottom) {
            renderPage(pageNum);
          }
        });

        post({ type: 'page', current: activePage, total: pdfDoc.numPages });
      }

      window.__setZoom = function(nextScale) {
        currentScale = Math.max(0.75, Math.min(2.5, nextScale));
        renderedPages.clear();
        updateVisiblePages();
      };

      async function init() {
        try {
          const loadingTask = pdfjsLib.getDocument({
            url: FILE_URI,
            disableAutoFetch: false,
            disableStream: false,
          });

          pdfDoc = await loadingTask.promise;
          const total = pdfDoc.numPages;

          // Estimate initial page aspect ratio from page 1 for smooth scrolling
          const firstPage = await pdfDoc.getPage(1);
          const firstVp = firstPage.getViewport({ scale: 1 });
          const estWidth = Math.max(window.innerWidth - 16, 280);
          const estHeight = Math.round((firstVp.height / firstVp.width) * estWidth);

          for (let i = 1; i <= total; i++) {
            const wrap = document.createElement('div');
            wrap.className = 'page-wrap';
            wrap.id = 'page-wrap-' + i;
            wrap.dataset.page = String(i);
            wrap.style.width = estWidth + 'px';
            wrap.style.minHeight = estHeight + 'px';

            const badge = document.createElement('div');
            badge.className = 'page-badge';
            badge.textContent = i + ' / ' + total;
            wrap.appendChild(badge);

            viewer.appendChild(wrap);
          }

          post({ type: 'loaded', total });
          await renderPage(1);
          if (total > 1) renderPage(2);
          updateVisiblePages();
        } catch (err) {
          post({
            type: 'error',
            message: (err && err.message) ? err.message : 'Unable to render PDF.'
          });
        }
      }

      let scrollTimer = null;
      window.addEventListener('scroll', function() {
        if (scrollTimer) clearTimeout(scrollTimer);
        scrollTimer = setTimeout(updateVisiblePages, 80);
      }, { passive: true });

      window.addEventListener('resize', function() {
        renderedPages.clear();
        updateVisiblePages();
      });

      init();
    })();
  </script>
</body>
</html>`;
}

export default function TeacherBookViewer() {
  const router = useRouter();
  const params = useLocalSearchParams<{
    bookId?: string | string[];
  }>();

  const bookId = Array.isArray(params.bookId)
    ? params.bookId[0]
    : params.bookId;

  const [book, setBook] = useState<Book | null>(null);
  const [remotePdfUrl, setRemotePdfUrl] = useState("");
  const [localPdfUri, setLocalPdfUri] = useState("");
  const [isExternalSource, setIsExternalSource] = useState(false);

  const [loading, setLoading] = useState(true);
  const [downloadProgress, setDownloadProgress] = useState<number | null>(null);
  const [webLoading, setWebLoading] = useState(true);
  const [viewerError, setViewerError] = useState(false);
  const [viewerErrorMessage, setViewerErrorMessage] = useState("");
  const [error, setError] = useState("");
  const [sharingFile, setSharingFile] = useState(false);
  const [viewerAttempt, setViewerAttempt] = useState(0);

  const [pageInfo, setPageInfo] = useState({ current: 1, total: 0 });
  const [zoom, setZoom] = useState(1);

  const requestId = useRef(0);
  const webViewRef = useRef<WebView>(null);
  const shareLock = useRef(false);

  const resolvePdfAccessUrl = useCallback(async (rawPath: string) => {
    const trimmed = rawPath.trim();
    if (!trimmed) {
      throw new Error("Invalid PDF path.");
    }

    if (isExternalUrl(trimmed)) {
      const publicMarker = `/storage/v1/object/public/${BUCKET}/`;
      const signMarker = `/storage/v1/object/sign/${BUCKET}/`;

      if (trimmed.includes(publicMarker)) {
        return { url: trimmed, external: false };
      }

      if (trimmed.includes(signMarker)) {
        const objectPath = trimmed
          .slice(trimmed.indexOf(signMarker) + signMarker.length)
          .split("?")[0];

        const { data, error: storageError } = await supabase.storage
          .from(BUCKET)
          .createSignedUrl(decodeURIComponent(objectPath), SIGNED_URL_EXPIRY);

        if (storageError) throw storageError;
        if (!data?.signedUrl) {
          throw new Error("Unable to generate secure PDF link.");
        }
        return { url: data.signedUrl, external: false };
      }

      return { url: resolveExternalPdfUrl(trimmed), external: true };
    }

    const objectPath = normalizeStoragePath(trimmed);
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

    return { url: data.signedUrl, external: false };
  }, []);

  /**
   * Downloads the PDF to local cache so large files (up to 50MB+) open reliably
   * without Google Docs Viewer's 25MB proxy size error.
   */
  const downloadToLocalCache = useCallback(
    async (url: string, bookRecord: Book, isCurrent: () => boolean) => {
      const cacheDir = FileSystem.cacheDirectory;
      if (!cacheDir) {
        throw new Error("Local cache storage is unavailable.");
      }

      const safeName = getSafeFileName(bookRecord.name);
      const localPath = `${cacheDir}book_${bookRecord.id}_${safeName}.pdf`;

      const existingInfo = await FileSystem.getInfoAsync(localPath);
      if (
        existingInfo.exists &&
        typeof existingInfo.size === "number" &&
        existingInfo.size > 1024
      ) {
        return existingInfo.uri;
      }

      if (isCurrent()) setDownloadProgress(0);

      const downloadResumable = FileSystem.createDownloadResumable(
        url,
        localPath,
        {},
        (progress) => {
          if (!isCurrent()) return;
          if (progress.totalBytesExpectedToWrite > 0) {
            const pct = Math.min(
              100,
              Math.round(
                (progress.totalBytesWritten /
                  progress.totalBytesExpectedToWrite) *
                  100,
              ),
            );
            setDownloadProgress(pct);
          }
        },
      );

      const result = await downloadResumable.downloadAsync();
      if (!result || result.status < 200 || result.status >= 300) {
        await FileSystem.deleteAsync(localPath, { idempotent: true });
        throw new Error(
          "Could not download the PDF file. If this is an external link, try opening it externally.",
        );
      }

      return result.uri;
    },
    [],
  );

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
    setRemotePdfUrl("");
    setLocalPdfUri("");
    setDownloadProgress(null);
    setViewerError(false);
    setViewerErrorMessage("");
    setWebLoading(true);
    setPageInfo({ current: 1, total: 0 });
    setZoom(1);
    setViewerAttempt(0);

    try {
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

      const { data: memberships, error: memberError } = await supabase
        .from("institute_team_members")
        .select("institute_id")
        .eq("user_id", user.id)
        .eq("role", "teacher")
        .eq("is_active", true)
        .limit(2);

      if (memberError) throw memberError;
      if (!isCurrent()) return;

      const activeMemberships = (memberships ?? []) as TeacherMembership[];

      if (activeMemberships.length === 0) {
        throw new Error("Your active teacher profile was not found.");
      }

      if (activeMemberships.length > 1) {
        throw new Error(
          "Multiple active institute profiles found. Please select your institute first.",
        );
      }

      const instituteId = activeMemberships[0].institute_id;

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
        throw new Error("PDF document not found.");
      }

      const bookRecord = data as Book;
      const resolved = await resolvePdfAccessUrl(bookRecord.pdf_path);
      if (!isCurrent()) return;

      setBook(bookRecord);
      setRemotePdfUrl(resolved.url);
      setIsExternalSource(resolved.external);

      // Download locally so even 30-50 MB PDFs render smoothly
      const cachedUri = await downloadToLocalCache(
        resolved.url,
        bookRecord,
        isCurrent,
      );
      if (!isCurrent()) return;

      setLocalPdfUri(cachedUri);
      setDownloadProgress(null);
      setWebLoading(true);
      setViewerError(false);
    } catch (err) {
      if (!isCurrent()) return;
      console.error("Book loading error:", err);
      setError(
        err instanceof Error ? err.message : "Unable to load this book.",
      );
    } finally {
      if (isCurrent()) {
        setLoading(false);
      }
    }
  }, [bookId, router, resolvePdfAccessUrl, downloadToLocalCache]);

  useEffect(() => {
    void loadBook();
    return () => {
      requestId.current += 1;
    };
  }, [loadBook]);

  const handleZoom = (delta: number) => {
    const next = Math.max(0.75, Math.min(2.5, Number((zoom + delta).toFixed(2))));
    setZoom(next);
    if (Platform.OS === "android") {
      webViewRef.current?.injectJavaScript(
        `window.__setZoom && window.__setZoom(${next}); true;`,
      );
    }
  };

  const shareOrSaveBook = async () => {
    if (!book || sharingFile || shareLock.current) return;

    shareLock.current = true;
    setSharingFile(true);

    try {
      let fileUri = localPdfUri;

      if (!fileUri) {
        const resolved = await resolvePdfAccessUrl(book.pdf_path);
        fileUri = await downloadToLocalCache(resolved.url, book, () => true);
        setLocalPdfUri(fileUri);
      }

      const canShare = await Sharing.isAvailableAsync();
      if (!canShare) {
        Alert.alert(
          "PDF ready",
          "Sharing is not available on this device.",
        );
        return;
      }

      await Sharing.shareAsync(fileUri, {
        mimeType: "application/pdf",
        dialogTitle: `Save or share "${book.name}"`,
        UTI: "com.adobe.pdf",
      });
    } catch (err) {
      console.error("PDF share error:", err);
      Alert.alert(
        "Could not save PDF",
        err instanceof Error ? err.message : "Please try again.",
      );
    } finally {
      shareLock.current = false;
      setSharingFile(false);
    }
  };

  const openExternal = async () => {
    if (!book) return;

    try {
      const targetUrl = isExternalUrl(book.pdf_path)
        ? book.pdf_path.trim()
        : remotePdfUrl || (await resolvePdfAccessUrl(book.pdf_path)).url;

      await Linking.openURL(targetUrl);
    } catch (err) {
      Alert.alert(
        "Unable to open PDF",
        err instanceof Error ? err.message : "Please try again.",
      );
    }
  };

  const retryViewer = async () => {
    if (localPdfUri) {
      await FileSystem.deleteAsync(localPdfUri, { idempotent: true });
    }
    void loadBook();
  };

  const onWebMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === "loaded") {
        setWebLoading(false);
        setPageInfo({ current: 1, total: msg.total || 1 });
      } else if (msg.type === "page") {
        setPageInfo({
          current: msg.current || 1,
          total: msg.total || pageInfo.total,
        });
      } else if (msg.type === "error") {
        setWebLoading(false);
        setViewerError(true);
        setViewerErrorMessage(
          msg.message || "Unable to render this PDF in the in-app viewer.",
        );
      }
    } catch {
      // Ignore non-JSON messages
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
        <StatusBar backgroundColor={C.bg} barStyle="dark-content" />
        <View style={styles.center}>
          <View style={styles.loadingIcon}>
            <ActivityIndicator size="large" color={C.purple} />
          </View>
          <Text style={styles.loadingTitle}>
            {downloadProgress !== null
              ? `Preparing book (${downloadProgress}%)…`
              : "Loading book…"}
          </Text>
          {downloadProgress !== null ? (
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${downloadProgress}%` },
                ]}
              />
            </View>
          ) : null}
          <Text style={styles.loadingHint}>
            Caching locally for fast, lag-free reading
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
      <StatusBar backgroundColor={C.purpleDark} barStyle="light-content" />
      <Stack.Screen options={{ headerShown: false }} />

      {/* Header */}
      <LinearGradient
        colors={[C.purple, C.purpleDark, C.purpleBright]}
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
          <Feather name="arrow-left" size={20} color={C.white} />
        </TouchableOpacity>

        <View style={styles.headerTitleBox}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {book?.name ?? "Book Reader"}
          </Text>
          <View style={styles.headerMetaRow}>
            <Feather
              name={isExternalSource ? "link-2" : "check-circle"}
              size={11}
              color="#E9DDFF"
            />
            <Text style={styles.headerSubtitle}>
              {pageInfo.total > 0
                ? `Page ${pageInfo.current} of ${pageInfo.total}`
                : isExternalSource
                  ? "External PDF"
                  : "Offline Cached PDF"}
            </Text>
          </View>
        </View>

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Reload book"
          style={styles.headerButton}
          onPress={() => void retryViewer()}
          activeOpacity={0.75}
        >
          <Feather name="refresh-cw" size={18} color={C.white} />
        </TouchableOpacity>
      </LinearGradient>

      {/* Body */}
      {error ? (
        <View style={styles.center}>
          <View style={styles.errorIcon}>
            <Feather name="alert-circle" size={26} color={C.red} />
          </View>
          <Text style={styles.errorTitle}>Unable to open book</Text>
          <Text style={styles.errorMessage}>{error}</Text>

          <View style={styles.errorActions}>
            <TouchableOpacity
              accessibilityRole="button"
              style={styles.primaryButton}
              onPress={() => void loadBook()}
              activeOpacity={0.85}
            >
              <Feather name="refresh-cw" size={15} color={C.white} />
              <Text style={styles.primaryButtonText}>Try Again</Text>
            </TouchableOpacity>

            {book?.pdf_path ? (
              <TouchableOpacity
                accessibilityRole="button"
                style={styles.secondaryButton}
                onPress={openExternal}
                activeOpacity={0.85}
              >
                <Feather name="external-link" size={15} color={C.purple} />
                <Text style={styles.secondaryButtonText}>Open in Browser</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      ) : localPdfUri ? (
        <View style={styles.readerContainer}>
          <View style={styles.viewer}>
            {!viewerError && (
              <WebView
                ref={webViewRef}
                key={`${localPdfUri}-${viewerAttempt}`}
                source={
                  Platform.OS === "ios"
                    ? { uri: localPdfUri }
                    : {
                        html: buildPdfJsHtml(localPdfUri),
                        baseUrl: "file:///",
                      }
                }
                style={styles.webview}
                originWhitelist={["*"]}
                javaScriptEnabled
                domStorageEnabled
                allowFileAccess
                allowFileAccessFromFileURLs
                allowUniversalAccessFromFileURLs
                scalesPageToFit
                onMessage={onWebMessage}
                onLoadStart={() => {
                  if (Platform.OS === "ios") setWebLoading(true);
                }}
                onLoadEnd={() => {
                  if (Platform.OS === "ios") setWebLoading(false);
                }}
                onError={(event) => {
                  console.error(
                    "PDF WebView error:",
                    event.nativeEvent.description,
                  );
                  setWebLoading(false);
                  setViewerError(true);
                  setViewerErrorMessage(
                    "Could not display PDF pages in the embedded viewer.",
                  );
                }}
              />
            )}

            {webLoading && !viewerError && (
              <View style={styles.loadingOverlay}>
                <ActivityIndicator size="large" color={C.purple} />
                <Text style={styles.overlayText}>Rendering pages…</Text>
              </View>
            )}

            {viewerError && (
              <View style={styles.viewerError}>
                <View style={styles.errorIcon}>
                  <Feather name="file-text" size={26} color={C.purple} />
                </View>
                <Text style={styles.errorTitle}>In-app preview failed</Text>
                <Text style={styles.errorMessage}>
                  {viewerErrorMessage ||
                    "Open the PDF directly in your device's PDF reader app."}
                </Text>

                <TouchableOpacity
                  style={styles.primaryButton}
                  onPress={shareOrSaveBook}
                  activeOpacity={0.85}
                >
                  <Feather name="book-open" size={15} color={C.white} />
                  <Text style={styles.primaryButtonText}>
                    Open in PDF App
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.tryAgain}
                  onPress={() => void retryViewer()}
                  activeOpacity={0.75}
                >
                  <Text style={styles.tryAgainText}>Reload Reader</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

          {/* Bottom Control & Action Bar */}
          <View style={styles.bottomBar}>
            {Platform.OS === "android" && !viewerError ? (
              <>
                <View style={styles.zoomGroup}>
                  <TouchableOpacity
                    accessibilityLabel="Zoom out"
                    style={styles.zoomBtn}
                    onPress={() => handleZoom(-0.25)}
                    disabled={zoom <= 0.75}
                  >
                    <Feather
                      name="minus"
                      size={15}
                      color={zoom <= 0.75 ? C.muted : C.navy}
                    />
                  </TouchableOpacity>

                  <Text style={styles.zoomText}>
                    {Math.round(zoom * 100)}%
                  </Text>

                  <TouchableOpacity
                    accessibilityLabel="Zoom in"
                    style={styles.zoomBtn}
                    onPress={() => handleZoom(0.25)}
                    disabled={zoom >= 2.5}
                  >
                    <Feather
                      name="plus"
                      size={15}
                      color={zoom >= 2.5 ? C.muted : C.navy}
                    />
                  </TouchableOpacity>
                </View>

                <View style={styles.actionDivider} />
              </>
            ) : null}

            <TouchableOpacity
              accessibilityRole="button"
              style={styles.bottomAction}
              onPress={openExternal}
              activeOpacity={0.8}
            >
              <Feather name="external-link" size={16} color={C.purple} />
              <Text style={styles.bottomActionText}>External</Text>
            </TouchableOpacity>

            <View style={styles.actionDivider} />

            <TouchableOpacity
              accessibilityRole="button"
              style={styles.bottomAction}
              onPress={shareOrSaveBook}
              disabled={sharingFile}
              activeOpacity={0.8}
            >
              {sharingFile ? (
                <ActivityIndicator size="small" color={C.purple} />
              ) : (
                <Feather name="share" size={16} color={C.purple} />
              )}
              <Text style={styles.bottomActionText}>
                {sharingFile ? "Opening…" : "Save / Open"}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: C.bg,
  },
  header: {
    minHeight: 66,
    paddingHorizontal: 16,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  headerButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitleBox: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    color: C.white,
    fontSize: 16,
    fontWeight: "800",
  },
  headerMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 2,
  },
  headerSubtitle: {
    color: "#E9DDFF",
    fontSize: 11,
    fontWeight: "600",
  },

  readerContainer: {
    flex: 1,
    paddingHorizontal: 10,
    paddingTop: 10,
    paddingBottom: 6,
  },
  viewer: {
    flex: 1,
    backgroundColor: C.white,
    borderRadius: 18,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: C.border,
  },
  webview: {
    flex: 1,
    backgroundColor: "#ECE9F7",
  },

  loadingIcon: {
    width: 62,
    height: 62,
    borderRadius: 20,
    backgroundColor: C.lavender,
    alignItems: "center",
    justifyContent: "center",
  },
  loadingTitle: {
    color: C.navy,
    fontSize: 15,
    fontWeight: "800",
    marginTop: 14,
  },
  loadingHint: {
    color: C.muted,
    fontSize: 12,
    marginTop: 6,
  },
  progressTrack: {
    width: 210,
    height: 6,
    borderRadius: 3,
    backgroundColor: C.lavender,
    overflow: "hidden",
    marginTop: 12,
  },
  progressFill: {
    height: "100%",
    backgroundColor: C.purple,
    borderRadius: 3,
  },
  loadingOverlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 2,
    backgroundColor: C.white,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  overlayText: {
    color: C.muted,
    fontSize: 13,
    fontWeight: "600",
  },

  bottomBar: {
    minHeight: 54,
    marginTop: 9,
    marginBottom: 2,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 15,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
  },
  zoomGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 6,
  },
  zoomBtn: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: C.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  zoomText: {
    minWidth: 42,
    textAlign: "center",
    color: C.navy,
    fontSize: 11,
    fontWeight: "800",
  },
  bottomAction: {
    flex: 1,
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  bottomActionText: {
    color: C.navy,
    fontSize: 12,
    fontWeight: "800",
  },
  actionDivider: {
    width: 1,
    height: 24,
    backgroundColor: C.border,
  },

  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
  },
  errorIcon: {
    width: 60,
    height: 60,
    borderRadius: 18,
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
    fontSize: 13,
    lineHeight: 19,
    textAlign: "center",
    marginTop: 6,
  },
  errorActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 10,
    marginTop: 18,
  },
  primaryButton: {
    paddingHorizontal: 18,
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
    fontSize: 13,
    fontWeight: "800",
  },
  secondaryButton: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 13,
    backgroundColor: C.lavender,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  secondaryButtonText: {
    color: C.purple,
    fontSize: 13,
    fontWeight: "800",
  },
  tryAgain: {
    marginTop: 14,
    padding: 8,
  },
  tryAgainText: {
    color: C.purple,
    fontSize: 13,
    fontWeight: "800",
  },
  viewerError: {
    ...StyleSheet.absoluteFill,
    zIndex: 3,
    backgroundColor: C.white,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
});