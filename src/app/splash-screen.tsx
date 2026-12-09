import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  ImageBackground,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { Feather, Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { supabase } from "../lib/supabase";
import AppAlert from "../components/AppAlert";

type SplashItem = {
  id: string;
  institute_id: string;
  title: string | null;
  image_url: string;
  storage_path: string;
  is_active: boolean;
  created_at: string;
};

type AppAlertType = "success" | "error" | "info" | "warning";

const BUCKET = "splashscreen";
const ACCENT_GRADIENT = ["#DB2777", "#6D1ED4"] as const;
const HEADER_GRADIENT = ["#D93877", "#8B1EC4", "#4C1D95"] as const;
const NAVY = "#2E1065";
const PURPLE = "#6D1ED4";
const PURPLE_DARK = "#4C1D95";
const PURPLE_SOFT = "#F3E8FF";
const PINK = "#DB2777";
const PINK_SOFT = "#FCE7F3";
const BG = "#FAF7FF";
const WHITE = "#FFFFFF";
const MUTED = "#6B6480";
const GREEN = "#15803D";
const RED = "#DC2626";
const BORDER = "#ECE3FA";

const formatDate = (iso: string) => {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return parsed.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

export default function AdminSplashScreen({
  instituteId: propInstituteId,
}: {
  instituteId?: string;
}) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const [instituteId, setInstituteId] = useState(propInstituteId ?? "");
  const [instituteName, setInstituteName] = useState("GyanDeep Academy");
  const [canManage, setCanManage] = useState(true);

  const [items, setItems] = useState<SplashItem[]>([]);
  const [titleInput, setTitleInput] = useState("");
  const [pickedPreviewUri, setPickedPreviewUri] = useState<string | null>(null);
  const [pickedAsset, setPickedAsset] =
    useState<ImagePicker.ImagePickerAsset | null>(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState("");

  // Full-screen splash preview modal state
  const [previewSplash, setPreviewSplash] = useState<SplashItem | null>(null);

  // Rename splash modal state
  const [editingItem, setEditingItem] = useState<SplashItem | null>(null);
  const [renameText, setRenameText] = useState("");
  const [savingRename, setSavingRename] = useState(false);

  const [appAlert, setAppAlert] = useState<{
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
    options?: {
      confirmLabel?: string;
      cancelLabel?: string;
      onConfirm?: () => void;
    },
  ) => {
    setAppAlert({
      visible: true,
      title,
      message,
      type,
      ...options,
    });
  };

  const closeAlert = () => {
    setAppAlert((prev) => ({
      ...prev,
      visible: false,
      onConfirm: undefined,
    }));
  };

  const resolveInstituteContext = useCallback(async () => {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError) throw authError;
    if (!user) throw new Error("Please sign in first.");

    let query = supabase
      .from("institute_members")
      .select("institute_id, role")
      .eq("user_id", user.id);

    if (propInstituteId) {
      query = query.eq("institute_id", propInstituteId);
    }

    const { data: member, error: memberError } = await query
      .limit(1)
      .maybeSingle();

    if (memberError) throw memberError;

    const resolvedId = propInstituteId || member?.institute_id;
    if (!resolvedId) {
      throw new Error("No institute membership found for this account.");
    }

    setInstituteId(resolvedId);
    setCanManage(
      !member?.role || ["owner", "manager", "admin"].includes(member.role),
    );

    const { data: inst } = await supabase
      .from("institutes")
      .select("name")
      .eq("id", resolvedId)
      .maybeSingle();

    if (inst?.name) {
      setInstituteName(inst.name);
    }

    return resolvedId as string;
  }, [propInstituteId]);

  const loadSplashes = useCallback(async () => {
    setErrorMessage("");
    try {
      const activeInstId = instituteId || (await resolveInstituteContext());
      const { data, error } = await supabase
        .from("institute_splash_screens")
        .select(
          "id, institute_id, title, image_url, storage_path, is_active, created_at",
        )
        .eq("institute_id", activeInstId)
        .order("is_active", { ascending: false })
        .order("created_at", { ascending: false });

      if (error) throw error;
      setItems((data ?? []) as SplashItem[]);
    } catch (err: any) {
      const msg = err?.message || "Failed to load splash screens.";
      setErrorMessage(msg);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [instituteId, resolveInstituteContext]);

  useEffect(() => {
    void loadSplashes();
  }, [loadSplashes]);

  const activeSplash = useMemo(
    () => items.find((item) => item.is_active) ?? null,
    [items],
  );

  const handlePickImage = async () => {
    if (!canManage) {
      showAlert(
        "View only",
        "Only owners or managers can upload splash images.",
        "warning",
      );
      return;
    }

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      showAlert(
        "Permission required",
        "Allow media library access to select a splash image.",
        "warning",
      );
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      aspect: [9, 16],
      quality: 0.9,
    });

    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      setPickedAsset(asset);
      setPickedPreviewUri(asset.uri);
    }
  };

  const handleUploadSplash = async () => {
    if (!canManage) {
      showAlert(
        "View only",
        "Only owners or managers can upload splash images.",
        "warning",
      );
      return;
    }

    if (!pickedAsset) {
      await handlePickImage();
      return;
    }

    setUploading(true);
    try {
      const activeInstId = instituteId || (await resolveInstituteContext());

      const response = await fetch(pickedAsset.uri);
      const arrayBuffer = await response.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);

      const ext = (
        pickedAsset.fileName?.split(".").pop() ||
        pickedAsset.mimeType?.split("/").pop() ||
        "png"
      )
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
      const safeExt = ext || "png";
      const contentType =
        safeExt === "jpg" || safeExt === "jpeg"
          ? "image/jpeg"
          : `image/${safeExt}`;

      const storagePath = `${activeInstId}/${Date.now()}_${Math.random()
        .toString(36)
        .slice(2, 7)}.${safeExt}`;

      const { error: uploadError } = await supabase.storage
        .from(BUCKET)
        .upload(storagePath, bytes, {
          contentType,
          upsert: false,
        });

      if (uploadError) throw uploadError;

      const { data: pub } = supabase.storage
        .from(BUCKET)
        .getPublicUrl(storagePath);

      const shouldActivate = items.length === 0;
      const computedTitle =
        titleInput.trim() || `Splash ${items.length + 1}`;

      const { error: insertError } = await supabase
        .from("institute_splash_screens")
        .insert({
          institute_id: activeInstId,
          title: computedTitle,
          image_url: pub.publicUrl,
          storage_path: storagePath,
          is_active: shouldActivate,
        });

      if (insertError) throw insertError;

      setTitleInput("");
      setPickedAsset(null);
      setPickedPreviewUri(null);
      await loadSplashes();

      showAlert(
        "Splash uploaded",
        shouldActivate
          ? `"${computedTitle}" is now live as your active splash screen.`
          : `"${computedTitle}" was added. Toggle its switch ON anytime to make it live.`,
        "success",
      );
    } catch (err: any) {
      showAlert(
        "Upload failed",
        err?.message || "Could not upload splash image.",
        "error",
      );
    } finally {
      setUploading(false);
    }
  };

  const handleToggleSplash = async (target: SplashItem, nextValue: boolean) => {
    if (!canManage) {
      showAlert(
        "View only",
        "Only owners or managers can change the active splash screen.",
        "warning",
      );
      return;
    }

    if (!nextValue && target.is_active) {
      showAlert(
        "Active splash required",
        "Turn ON another splash switch to switch which image is live.",
        "info",
      );
      return;
    }

    setTogglingId(target.id);
    try {
      const activeInstId = instituteId || (await resolveInstituteContext());

      const { error: clearError } = await supabase
        .from("institute_splash_screens")
        .update({ is_active: false })
        .eq("institute_id", activeInstId);

      if (clearError) throw clearError;

      const { error: activateError } = await supabase
        .from("institute_splash_screens")
        .update({ is_active: true })
        .eq("id", target.id)
        .eq("institute_id", activeInstId);

      if (activateError) throw activateError;

      setItems((prev) =>
        prev.map((row) => ({
          ...row,
          is_active: row.id === target.id,
        })),
      );
    } catch (err: any) {
      showAlert(
        "Update failed",
        err?.message || "Could not switch active splash screen.",
        "error",
      );
      await loadSplashes();
    } finally {
      setTogglingId(null);
    }
  };

  const openRenameModal = (item: SplashItem) => {
    if (!canManage) return;
    setEditingItem(item);
    setRenameText(item.title || "");
  };

  const handleSaveRename = async () => {
    if (!editingItem || !canManage) return;
    const trimmed = renameText.trim();
    if (!trimmed) {
      showAlert("Title required", "Enter a title for this splash screen.", "error");
      return;
    }

    setSavingRename(true);
    try {
      const { error } = await supabase
        .from("institute_splash_screens")
        .update({ title: trimmed })
        .eq("id", editingItem.id);

      if (error) throw error;

      setItems((prev) =>
        prev.map((row) =>
          row.id === editingItem.id ? { ...row, title: trimmed } : row,
        ),
      );
      setEditingItem(null);
    } catch (err: any) {
      showAlert(
        "Rename failed",
        err?.message || "Could not update splash title.",
        "error",
      );
    } finally {
      setSavingRename(false);
    }
  };

  const handleDeleteSplash = (item: SplashItem) => {
    if (!canManage) {
      showAlert(
        "View only",
        "Only owners or managers can delete splash images.",
        "warning",
      );
      return;
    }

    if (item.is_active) {
      showAlert(
        "Active splash protected",
        "Toggle another splash image ON first, then delete this one.",
        "warning",
      );
      return;
    }

    showAlert(
      "Delete splash image?",
      `Remove "${item.title || "this splash image"}" from storage and your gallery?`,
      "warning",
      {
        confirmLabel: "Delete",
        cancelLabel: "Cancel",
        onConfirm: () => {
          void confirmDelete(item);
        },
      },
    );
  };

  const confirmDelete = async (item: SplashItem) => {
    setDeletingId(item.id);
    try {
      if (item.storage_path) {
        const { error: storageError } = await supabase.storage
          .from(BUCKET)
          .remove([item.storage_path]);
        if (storageError) throw storageError;
      }

      const { error: dbError } = await supabase
        .from("institute_splash_screens")
        .delete()
        .eq("id", item.id);

      if (dbError) throw dbError;

      setItems((prev) => prev.filter((row) => row.id !== item.id));
    } catch (err: any) {
      showAlert(
        "Delete failed",
        err?.message || "Could not delete splash image.",
        "error",
      );
    } finally {
      setDeletingId(null);
    }
  };

  const renderSplashCard = ({ item }: { item: SplashItem }) => {
    const isBusy = togglingId === item.id;
    const isDeleting = deletingId === item.id;
    const previewUri = `${item.image_url}${
      item.image_url.includes("?") ? "&" : "?"
    }v=${encodeURIComponent(item.id)}`;

    return (
      <View style={[styles.card, item.is_active && styles.activeCard]}>
        <TouchableOpacity
          activeOpacity={0.88}
          onPress={() => setPreviewSplash(item)}
          style={styles.previewTouch}
        >
          <Image
            source={{ uri: previewUri }}
            style={styles.previewImage}
            resizeMode="cover"
          />
          <View style={styles.previewTag}>
            <Ionicons name="expand-outline" size={12} color={WHITE} />
            <Text style={styles.previewTagText}>Preview</Text>
          </View>
        </TouchableOpacity>

        <View style={styles.cardBody}>
          <View style={styles.cardTopRow}>
            <View style={{ flex: 1 }}>
              <View style={styles.titleRow}>
                <Text style={styles.cardTitle} numberOfLines={1}>
                  {item.title || "Untitled Splash"}
                </Text>
                {canManage && (
                  <TouchableOpacity
                    onPress={() => openRenameModal(item)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Feather name="edit-2" size={13} color={PURPLE} />
                  </TouchableOpacity>
                )}
              </View>
              <Text style={styles.statusCaption}>
                {item.is_active
                  ? "Currently active in app"
                  : `Uploaded ${formatDate(item.created_at) || "recently"}`}
              </Text>
            </View>

            <View style={styles.switchWrap}>
              {isBusy ? (
                <ActivityIndicator size="small" color={PURPLE} />
              ) : (
                <Switch
                  value={item.is_active}
                  onValueChange={(val) => void handleToggleSplash(item, val)}
                  disabled={!canManage || isDeleting}
                  trackColor={{ false: "#D8D0E8", true: "#F5B8D8" }}
                  thumbColor={item.is_active ? PINK : WHITE}
                />
              )}
            </View>
          </View>

          <View style={styles.cardFooter}>
            <View
              style={[
                styles.badge,
                item.is_active ? styles.activeBadge : styles.inactiveBadge,
              ]}
            >
              <Ionicons
                name={item.is_active ? "checkmark-circle" : "ellipse-outline"}
                size={13}
                color={item.is_active ? GREEN : MUTED}
              />
              <Text
                style={[
                  styles.badgeText,
                  item.is_active
                    ? styles.activeBadgeText
                    : styles.inactiveBadgeText,
                ]}
              >
                {item.is_active ? "LIVE SPLASH" : "INACTIVE"}
              </Text>
            </View>

            {!item.is_active && canManage && (
              <TouchableOpacity
                style={styles.deleteBtn}
                onPress={() => handleDeleteSplash(item)}
                disabled={isDeleting || isBusy}
              >
                {isDeleting ? (
                  <ActivityIndicator size="small" color={RED} />
                ) : (
                  <>
                    <Feather name="trash-2" size={14} color={RED} />
                    <Text style={styles.deleteText}>Delete</Text>
                  </>
                )}
              </TouchableOpacity>
            )}
          </View>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor="#D93877" />

      <LinearGradient
        colors={HEADER_GRADIENT}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.heroHeader}
      >
        <View style={styles.heroTopRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.heroEyebrow} numberOfLines={1}>
              {instituteName}
            </Text>
            <Text style={styles.heroTitle}>Splash Screen Manager</Text>
          </View>

          <TouchableOpacity
            style={styles.heroRefreshBtn}
            onPress={() => {
              setRefreshing(true);
              void loadSplashes();
            }}
            disabled={loading || refreshing}
          >
            {loading || refreshing ? (
              <ActivityIndicator size="small" color={WHITE} />
            ) : (
              <Ionicons name="refresh" size={18} color={WHITE} />
            )}
          </TouchableOpacity>
        </View>

        <Text style={styles.heroSubtitle}>
          Upload multiple splash banners and flip any switch to set the live app
          splash screen.
        </Text>

        <View style={styles.heroStatsRow}>
          <View style={styles.heroChip}>
            <Ionicons name="images-outline" size={13} color="#FBCFE8" />
            <Text style={styles.heroChipText}>{items.length} uploaded</Text>
          </View>
          <View style={styles.heroChip}>
            <Ionicons name="flash-outline" size={13} color="#FBCFE8" />
            <Text style={styles.heroChipText} numberOfLines={1}>
              Active: {activeSplash?.title || "None"}
            </Text>
          </View>
        </View>
      </LinearGradient>

      {!!errorMessage && (
        <TouchableOpacity
          style={styles.errorBanner}
          onPress={() => setErrorMessage("")}
        >
          <Ionicons name="alert-circle" size={17} color={RED} />
          <Text style={styles.errorText}>{errorMessage}</Text>
          <Feather name="x" size={16} color={RED} />
        </TouchableOpacity>
      )}

      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        renderItem={renderSplashCard}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              void loadSplashes();
            }}
            tintColor={PINK}
            colors={[PURPLE, PINK]}
          />
        }
        ListHeaderComponent={
          <View style={styles.uploadBox}>
            <View style={styles.uploadHeaderRow}>
              <Text style={styles.uploadSectionTitle}>Add Splash Image</Text>
              <TouchableOpacity
                style={styles.pickChip}
                onPress={() => void handlePickImage()}
                disabled={uploading || !canManage}
              >
                <Feather name="image" size={13} color={PURPLE} />
                <Text style={styles.pickChipText}>
                  {pickedAsset ? "Change Photo" : "Choose Photo"}
                </Text>
              </TouchableOpacity>
            </View>

            {pickedPreviewUri && (
              <View style={styles.draftPreviewRow}>
                <Image
                  source={{ uri: pickedPreviewUri }}
                  style={styles.draftThumb}
                  resizeMode="cover"
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.draftLabel}>Selected 9:16 Splash</Text>
                  <Text style={styles.draftSub} numberOfLines={2}>
                    {pickedAsset?.fileName || "Ready to upload to bucket"}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => {
                    setPickedAsset(null);
                    setPickedPreviewUri(null);
                  }}
                  style={styles.clearDraftBtn}
                >
                  <Feather name="x" size={15} color={RED} />
                </TouchableOpacity>
              </View>
            )}

            <TextInput
              value={titleInput}
              onChangeText={setTitleInput}
              placeholder="Label (e.g., New Batch 2027, Exam Season)"
              placeholderTextColor={MUTED}
              style={styles.input}
              editable={!uploading && canManage}
            />

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => void handleUploadSplash()}
              disabled={uploading || !canManage}
              style={(!canManage || uploading) && { opacity: 0.6 }}
            >
              <LinearGradient
                colors={ACCENT_GRADIENT}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
                style={styles.uploadBtn}
              >
                {uploading ? (
                  <ActivityIndicator color={WHITE} />
                ) : (
                  <>
                    <Ionicons
                      name={
                        pickedAsset
                          ? "cloud-upload-outline"
                          : "add-circle-outline"
                      }
                      size={18}
                      color={WHITE}
                    />
                    <Text style={styles.uploadBtnText}>
                      {pickedAsset
                        ? "Upload Splash Screen"
                        : "Pick & Upload Splash Image"}
                    </Text>
                  </>
                )}
              </LinearGradient>
            </TouchableOpacity>

            <View style={styles.galleryHeadingRow}>
              <Text style={styles.galleryHeading}>Splash Gallery</Text>
              <Text style={styles.galleryHint}>Tap toggle to go live</Text>
            </View>
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator size="large" color={PINK} />
              <Text style={styles.emptySub}>Loading splash screens…</Text>
            </View>
          ) : (
            <View style={styles.emptyCard}>
              <Ionicons name="sparkles-outline" size={34} color={PINK} />
              <Text style={styles.emptyTitle}>No splash screens yet</Text>
              <Text style={styles.emptySub}>
                Upload your first splash image above, then toggle its switch ON
                to show it in the app.
              </Text>
            </View>
          )
        }
      />

      {/* Full-screen simulated splash preview */}
      <Modal
        visible={Boolean(previewSplash)}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewSplash(null)}
      >
        <View style={styles.previewModalRoot}>
          {previewSplash && (
            <ImageBackground
              source={{ uri: previewSplash.image_url }}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
            >
              <View
                style={[
                  styles.previewTopBar,
                  { paddingTop: Math.max(insets.top + 8, 24) },
                ]}
              >
                <View style={styles.previewPill}>
                  <Text style={styles.previewPillText} numberOfLines={1}>
                    {previewSplash.title || "Splash Preview"}
                  </Text>
                </View>

                <TouchableOpacity
                  style={styles.previewCloseBtn}
                  onPress={() => setPreviewSplash(null)}
                >
                  <Feather name="x" size={20} color={WHITE} />
                </TouchableOpacity>
              </View>

              <View
                style={[
                  styles.previewLoaderBox,
                  {
                    top: height * 0.72,
                    width,
                    paddingBottom: insets.bottom,
                  },
                ]}
              >
                <ActivityIndicator size="large" color="#2585F5" />
                <Text style={styles.previewLoaderText}>Loading...</Text>
              </View>
            </ImageBackground>
          )}
        </View>
      </Modal>

      {/* Rename modal */}
      <Modal
        visible={Boolean(editingItem)}
        transparent
        animationType="slide"
        onRequestClose={() => !savingRename && setEditingItem(null)}
      >
        <View style={styles.modalBackdrop}>
          <TouchableOpacity
            style={styles.backdropTouch}
            activeOpacity={1}
            onPress={() => !savingRename && setEditingItem(null)}
          />
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
          >
            <View style={styles.sheetCard}>
              <View style={styles.sheetHandle} />
              <Text style={styles.sheetTitle}>Rename Splash Screen</Text>
              <Text style={styles.sheetSub}>
                Give this splash banner a clear name for quick switching.
              </Text>

              <TextInput
                value={renameText}
                onChangeText={setRenameText}
                placeholder="Splash title"
                placeholderTextColor={MUTED}
                style={styles.input}
                editable={!savingRename}
              />

              <View style={styles.sheetBtnRow}>
                <TouchableOpacity
                  style={styles.cancelBtn}
                  onPress={() => setEditingItem(null)}
                  disabled={savingRename}
                >
                  <Text style={styles.cancelBtnText}>Cancel</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={{ flex: 1 }}
                  onPress={() => void handleSaveRename()}
                  disabled={savingRename}
                >
                  <LinearGradient
                    colors={ACCENT_GRADIENT}
                    start={{ x: 0, y: 0 }}
                    end={{ x: 1, y: 0 }}
                    style={styles.saveBtn}
                  >
                    {savingRename ? (
                      <ActivityIndicator color={WHITE} size="small" />
                    ) : (
                      <Text style={styles.saveBtnText}>Save Title</Text>
                    )}
                  </LinearGradient>
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>

      <AppAlert
        visible={appAlert.visible}
        title={appAlert.title}
        message={appAlert.message}
        type={appAlert.type}
        confirmLabel={appAlert.confirmLabel}
        cancelLabel={appAlert.cancelLabel}
        onConfirm={appAlert.onConfirm}
        onCancel={closeAlert}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },
  heroHeader: {
    paddingTop: Platform.OS === "android" ? 32 : 16,
    paddingHorizontal: 18,
    paddingBottom: 18,
    borderBottomLeftRadius: 26,
    borderBottomRightRadius: 26,
    marginBottom: 10,
  },
  heroTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  heroEyebrow: {
    color: "#FBCFE8",
    fontSize: 11.5,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  heroTitle: {
    color: WHITE,
    fontSize: 21,
    fontWeight: "900",
    marginTop: 2,
  },
  heroRefreshBtn: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.18)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
  },
  heroSubtitle: {
    color: "rgba(255,255,255,0.88)",
    fontSize: 12,
    lineHeight: 17,
    marginTop: 10,
  },
  heroStatsRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 12,
  },
  heroChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(255,255,255,0.16)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
    maxWidth: "60%",
  },
  heroChipText: {
    color: WHITE,
    fontSize: 11,
    fontWeight: "700",
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#FFF1F2",
    borderWidth: 1,
    borderColor: "#FECDD3",
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 11,
    borderRadius: 13,
  },
  errorText: { color: RED, fontSize: 12, flex: 1, fontWeight: "600" },
  listContent: { paddingHorizontal: 16, paddingBottom: 36, gap: 12 },
  uploadBox: {
    backgroundColor: WHITE,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: BORDER,
    marginBottom: 4,
    gap: 10,
    shadowColor: NAVY,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  uploadHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  uploadSectionTitle: {
    color: NAVY,
    fontSize: 14.5,
    fontWeight: "800",
  },
  pickChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: PURPLE_SOFT,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  pickChipText: {
    color: PURPLE,
    fontSize: 11.5,
    fontWeight: "800",
  },
  draftPreviewRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    backgroundColor: "#FBF8FF",
    borderWidth: 1,
    borderColor: "#E8DCF8",
    borderRadius: 13,
    padding: 8,
  },
  draftThumb: {
    width: 44,
    height: 76,
    borderRadius: 9,
    backgroundColor: PURPLE_SOFT,
  },
  draftLabel: { color: NAVY, fontSize: 13, fontWeight: "800" },
  draftSub: { color: MUTED, fontSize: 11, marginTop: 2 },
  clearDraftBtn: {
    width: 30,
    height: 30,
    borderRadius: 10,
    backgroundColor: "#FFF1F2",
    alignItems: "center",
    justifyContent: "center",
  },
  input: {
    backgroundColor: BG,
    borderWidth: 1,
    borderColor: "#E4D8F8",
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    color: NAVY,
    fontSize: 13.5,
  },
  uploadBtn: {
    height: 46,
    borderRadius: 13,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  uploadBtnText: { color: WHITE, fontWeight: "800", fontSize: 13.5 },
  galleryHeadingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 4,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: "#F3ECFC",
  },
  galleryHeading: { color: NAVY, fontSize: 14, fontWeight: "800" },
  galleryHint: { color: MUTED, fontSize: 11, fontWeight: "600" },

  card: {
    flexDirection: "row",
    backgroundColor: WHITE,
    borderRadius: 18,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: BORDER,
    shadowColor: NAVY,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  activeCard: {
    borderColor: PINK,
    borderWidth: 1.5,
  },
  previewTouch: {
    position: "relative",
    width: 92,
    height: 136,
    backgroundColor: PURPLE_SOFT,
  },
  previewImage: {
    width: "100%",
    height: "100%",
  },
  previewTag: {
    position: "absolute",
    bottom: 6,
    left: 6,
    right: 6,
    backgroundColor: "rgba(46, 16, 101, 0.78)",
    borderRadius: 7,
    paddingVertical: 3,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  previewTagText: {
    color: WHITE,
    fontSize: 10,
    fontWeight: "800",
  },
  cardBody: {
    flex: 1,
    padding: 12,
    justifyContent: "space-between",
  },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  cardTitle: { color: NAVY, fontSize: 15, fontWeight: "800", flexShrink: 1 },
  statusCaption: { color: MUTED, fontSize: 11.5, marginTop: 3 },
  switchWrap: { minWidth: 48, alignItems: "flex-end" },
  cardFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 10,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8.5,
    paddingVertical: 4.5,
    borderRadius: 9,
  },
  activeBadge: { backgroundColor: "#DCFCE7" },
  inactiveBadge: { backgroundColor: PURPLE_SOFT },
  badgeText: { fontSize: 10, fontWeight: "800", letterSpacing: 0.4 },
  activeBadgeText: { color: GREEN },
  inactiveBadgeText: { color: PURPLE_DARK },
  deleteBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#FFF1F2",
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 9,
  },
  deleteText: { color: RED, fontSize: 11.5, fontWeight: "700" },

  loadingBox: { alignItems: "center", paddingVertical: 40 },
  emptyCard: {
    alignItems: "center",
    backgroundColor: WHITE,
    borderRadius: 18,
    padding: 26,
    borderWidth: 1,
    borderColor: BORDER,
  },
  emptyTitle: { color: NAVY, fontSize: 15, fontWeight: "800", marginTop: 10 },
  emptySub: {
    color: MUTED,
    fontSize: 12,
    textAlign: "center",
    marginTop: 6,
    lineHeight: 18,
  },

  previewModalRoot: {
    flex: 1,
    backgroundColor: "#F4F9FF",
  },
  previewTopBar: {
    position: "absolute",
    left: 16,
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    zIndex: 10,
  },
  previewPill: {
    backgroundColor: "rgba(22, 10, 48, 0.72)",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    maxWidth: "80%",
  },
  previewPillText: {
    color: WHITE,
    fontSize: 12.5,
    fontWeight: "800",
  },
  previewCloseBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: "rgba(22, 10, 48, 0.72)",
    alignItems: "center",
    justifyContent: "center",
  },
  previewLoaderBox: {
    position: "absolute",
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
  },
  previewLoaderText: {
    fontSize: 16,
    color: "#526782",
    fontWeight: "500",
    letterSpacing: 0.3,
  },

  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(22, 10, 48, 0.52)",
    justifyContent: "flex-end",
  },
  backdropTouch: { ...StyleSheet.absoluteFill },
  sheetCard: {
    backgroundColor: BG,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: Platform.OS === "ios" ? 30 : 20,
    gap: 10,
  },
  sheetHandle: {
    alignSelf: "center",
    width: 40,
    height: 5,
    borderRadius: 5,
    backgroundColor: "#D8CCF0",
    marginBottom: 6,
  },
  sheetTitle: { color: NAVY, fontSize: 17, fontWeight: "800" },
  sheetSub: { color: MUTED, fontSize: 12, marginBottom: 4 },
  sheetBtnRow: { flexDirection: "row", gap: 10, marginTop: 4 },
  cancelBtn: {
    paddingHorizontal: 18,
    height: 44,
    borderRadius: 12,
    backgroundColor: WHITE,
    borderWidth: 1,
    borderColor: BORDER,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelBtnText: { color: MUTED, fontWeight: "700", fontSize: 13 },
  saveBtn: {
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtnText: { color: WHITE, fontWeight: "800", fontSize: 13.5 },
});