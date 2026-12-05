import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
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
import { Feather, Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../../lib/supabase";

const PURPLE = "#611CD0";
const PURPLE_DARK = "#44109D";
const PURPLE_BRIGHT = "#4C02F7";
const LAVENDER = "#EDE7FF";
const NAVY = "#241344";
const BG = "#F3F3FF";
const WHITE = "#FFFFFF";
const MUTED = "#6B7280";
const BORDER = "#E8E3F5";
const GREEN = "#16845D";
const GREEN_SOFT = "#E7F8F0";
const RED = "#D94356";
const RED_SOFT = "#FFF0F2";

type GroupType = "common" | "class" | "teachers";
type ClassRow = { id: string; name: string };
type GroupRow = {
  id: string;
  institute_id: string;
  group_name: string;
  group_type: GroupType;
  class_id: string | null;
  invite_link: string;
  is_active: boolean;
  created_at: string;
  institute_classes?: { name: string } | null;
};

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

const TYPES: {
  key: GroupType;
  label: string;
  sub: string;
  icon: IoniconName;
}[] = [
  {
    key: "common",
    label: "All Students",
    sub: "Institute-wide",
    icon: "people",
  },
  {
    key: "class",
    label: "Class-wise",
    sub: "Specific grade",
    icon: "school",
  },
  {
    key: "teachers",
    label: "Teachers",
    sub: "Faculty only",
    icon: "briefcase",
  },
];

function validWhatsAppLink(value: string) {
  return /^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]+\/?$/i.test(
    value.trim(),
  );
}

export default function OwnerWhatsAppGroupsScreen() {
  const insets = useSafeAreaInsets();

  const [instituteId, setInstituteId] = useState("");
  const [classes, setClasses] = useState<ClassRow[]>([]);
  const [groups, setGroups] = useState<GroupRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [groupName, setGroupName] = useState("");
  const [groupType, setGroupType] = useState<GroupType>("common");
  const [classId, setClassId] = useState("");
  const [inviteLink, setInviteLink] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);

  const load = useCallback(async (showLoader = true) => {
    if (showLoader) setLoading(true);
    try {
      const {
        data: { user },
        error: authError,
      } = await supabase.auth.getUser();
      if (authError) throw authError;
      if (!user) {
        router.replace("/login" as never);
        return;
      }

      const { data: membership, error: membershipError } = await supabase
        .from("institute_members")
        .select("institute_id")
        .eq("user_id", user.id)
        .eq("role", "owner")
        .limit(2);

      if (membershipError) throw membershipError;
      if (!membership?.length) {
        throw new Error("No owner institute is linked to this account.");
      }
      if (membership.length > 1) {
        throw new Error(
          "This account is linked to multiple institutes. Institute selection is required.",
        );
      }

      const id = membership[0].institute_id as string;
      setInstituteId(id);

      const [classResult, groupResult] = await Promise.all([
        supabase
          .from("institute_classes")
          .select("id,name")
          .eq("institute_id", id)
          .eq("is_active", true)
          .order("name"),
        supabase
          .from("institute_whatsapp_groups")
          .select(
            "id,institute_id,group_name,group_type,class_id,invite_link,is_active,created_at,institute_classes(name)",
          )
          .eq("institute_id", id)
          .order("created_at", { ascending: false }),
      ]);

      if (classResult.error) throw classResult.error;
      if (groupResult.error) throw groupResult.error;

      setClasses((classResult.data ?? []) as ClassRow[]);
      setGroups((groupResult.data ?? []) as unknown as GroupRow[]);
    } catch (e) {
      Alert.alert(
        "Unable to load groups",
        e instanceof Error ? e.message : "Please try again.",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const resetForm = () => {
    setGroupName("");
    setGroupType("common");
    setClassId("");
    setInviteLink("");
    setEditingId(null);
  };

  const saveGroup = async () => {
    const name = groupName.trim();
    const link = inviteLink.trim();

    if (name.length < 2) {
      Alert.alert(
        "Group name required",
        "Enter a group name with at least 2 characters.",
      );
      return;
    }
    if (!validWhatsAppLink(link)) {
      Alert.alert(
        "Invalid WhatsApp link",
        "Paste a valid invitation link beginning with https://chat.whatsapp.com/.",
      );
      return;
    }
    if (groupType === "class" && !classId) {
      Alert.alert("Select a class", "Choose the class for this WhatsApp group.");
      return;
    }
    if (!instituteId) return;

    setSaving(true);
    try {
      const payload = {
        institute_id: instituteId,
        group_name: name,
        group_type: groupType,
        class_id: groupType === "class" ? classId : null,
        invite_link: link,
      };

      const result = editingId
        ? await supabase
            .from("institute_whatsapp_groups")
            .update(payload)
            .eq("id", editingId)
            .eq("institute_id", instituteId)
        : await supabase.from("institute_whatsapp_groups").insert(payload);

      if (result.error) throw result.error;
      resetForm();
      await load(false);
      Alert.alert("Saved", "WhatsApp group has been saved.");
    } catch (e) {
      const message = e instanceof Error ? e.message : "Please try again.";
      if (
        message.toLowerCase().includes("duplicate") ||
        message.toLowerCase().includes("unique")
      ) {
        Alert.alert(
          "Group already exists",
          "A group of this type is already saved. Edit the existing group instead.",
        );
      } else {
        Alert.alert("Unable to save group", message);
      }
    } finally {
      setSaving(false);
    }
  };

  const editGroup = (group: GroupRow) => {
    setEditingId(group.id);
    setGroupName(group.group_name);
    setGroupType(group.group_type);
    setClassId(group.class_id ?? "");
    setInviteLink(group.invite_link);
  };

  const toggleActive = async (group: GroupRow) => {
    const { error } = await supabase
      .from("institute_whatsapp_groups")
      .update({ is_active: !group.is_active })
      .eq("id", group.id)
      .eq("institute_id", instituteId);

    if (error) Alert.alert("Update failed", error.message);
    else await load(false);
  };

  const deleteGroup = (group: GroupRow) => {
    Alert.alert("Delete WhatsApp group?", `Delete "${group.group_name}"?`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: async () => {
          const { error } = await supabase
            .from("institute_whatsapp_groups")
            .delete()
            .eq("id", group.id)
            .eq("institute_id", instituteId);
          if (error) Alert.alert("Delete failed", error.message);
          else {
            if (editingId === group.id) resetForm();
            await load(false);
          }
        },
      },
    ]);
  };

  const openInviteLink = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert("Cannot open link", "Check that WhatsApp is installed.");
    }
  };

  const shareInviteLink = async (group: GroupRow) => {
    try {
      await Share.share({
        message: `Join ${group.group_name} on WhatsApp:\n${group.invite_link}`,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const linkIsValid = validWhatsAppLink(inviteLink);

  return (
    <View style={styles.screen}>
      <StatusBar barStyle="light-content" backgroundColor={PURPLE_DARK} />

      {/* Header */}
      <LinearGradient
        colors={[PURPLE, PURPLE_DARK, PURPLE_BRIGHT]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: Math.max(insets.top, 12) + 12 }]}
      >
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.backButton}
          activeOpacity={0.8}
          accessibilityLabel="Go back"
        >
          <Feather name="arrow-left" size={20} color={WHITE} />
        </TouchableOpacity>

        <View style={{ flex: 1 }}>
          <Text style={styles.headerEyebrow}>INSTITUTE COMMUNICATION</Text>
          <Text style={styles.headerTitle}>WhatsApp Groups</Text>
          <Text style={styles.headerSubtitle}>
            Manage student, class-wise & teacher invite links
          </Text>
        </View>

        <View style={styles.headerIcon}>
          <Ionicons name="logo-whatsapp" size={23} color={WHITE} />
        </View>
      </LinearGradient>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            { paddingBottom: Math.max(insets.bottom, 18) + 28 },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void load(false);
              }}
              tintColor={PURPLE}
            />
          }
        >
          {/* Add / Edit Group Form Card */}
          <View
            style={[
              styles.formCard,
              editingId && { borderColor: PURPLE, borderWidth: 1.5 },
            ]}
          >
            <View style={styles.cardHeading}>
              <View
                style={[
                  styles.headingIcon,
                  editingId && { backgroundColor: PURPLE },
                ]}
              >
                <Ionicons
                  name={editingId ? "create" : "add-circle"}
                  size={20}
                  color={editingId ? WHITE : PURPLE}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>
                  {editingId ? "Edit WhatsApp Group" : "Add WhatsApp Group"}
                </Text>
                <Text style={styles.cardSubtitle}>
                  {editingId
                    ? "Update group details or invitation link"
                    : "Save an invitation link for your institute"}
                </Text>
              </View>
              {editingId ? (
                <TouchableOpacity
                  onPress={resetForm}
                  style={styles.cancelPill}
                  activeOpacity={0.8}
                >
                  <Ionicons name="close" size={14} color={RED} />
                  <Text style={styles.cancelPillText}>Cancel</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            <Text style={styles.label}>Target audience</Text>
            <View style={styles.typeRow}>
              {TYPES.map((type) => {
                const selected = groupType === type.key;
                return (
                  <Pressable
                    key={type.key}
                    onPress={() => {
                      setGroupType(type.key);
                      if (type.key !== "class") setClassId("");
                    }}
                    style={[
                      styles.typeOption,
                      selected && styles.typeOptionActive,
                    ]}
                  >
                    <View
                      style={[
                        styles.typeIconWrap,
                        selected && styles.typeIconWrapActive,
                      ]}
                    >
                      <Ionicons
                        name={type.icon}
                        size={17}
                        color={selected ? WHITE : PURPLE}
                      />
                    </View>
                    <Text
                      style={[
                        styles.typeText,
                        selected && styles.typeTextActive,
                      ]}
                    >
                      {type.label}
                    </Text>
                    <Text
                      style={[
                        styles.typeSubText,
                        selected && styles.typeSubTextActive,
                      ]}
                    >
                      {type.sub}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {groupType === "class" ? (
              <>
                <Text style={styles.label}>Select class</Text>
                {classes.length ? (
                  <View style={styles.classWrap}>
                    {classes.map((item) => {
                      const activeClass = classId === item.id;
                      return (
                        <Pressable
                          key={item.id}
                          onPress={() => setClassId(item.id)}
                          style={[
                            styles.classChip,
                            activeClass && styles.classChipActive,
                          ]}
                        >
                          <Ionicons
                            name="school-outline"
                            size={13}
                            color={activeClass ? WHITE : PURPLE}
                          />
                          <Text
                            style={[
                              styles.classChipText,
                              activeClass && styles.classChipTextActive,
                            ]}
                          >
                            {item.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : (
                  <View style={styles.warningBox}>
                    <Ionicons
                      name="alert-circle-outline"
                      size={16}
                      color={RED}
                    />
                    <Text style={styles.warningText}>
                      No active classes found. Add a class first.
                    </Text>
                  </View>
                )}
              </>
            ) : null}

            <Text style={styles.label}>Group name</Text>
            <View style={styles.inputWrap}>
              <Ionicons name="people-outline" size={17} color={MUTED} />
              <TextInput
                value={groupName}
                onChangeText={setGroupName}
                placeholder="e.g. GyanDeep Academy Class 10"
                placeholderTextColor="#9CA3AF"
                style={styles.input}
                maxLength={100}
              />
              {groupName.length > 0 ? (
                <TouchableOpacity onPress={() => setGroupName("")}>
                  <Ionicons name="close-circle" size={17} color={MUTED} />
                </TouchableOpacity>
              ) : null}
            </View>

            <Text style={styles.label}>WhatsApp invitation link</Text>
            <View
              style={[
                styles.inputWrap,
                inviteLink.length > 0 &&
                  (linkIsValid
                    ? { borderColor: GREEN }
                    : { borderColor: RED }),
              ]}
            >
              <Ionicons
                name="link-outline"
                size={18}
                color={
                  inviteLink.length === 0
                    ? MUTED
                    : linkIsValid
                      ? GREEN
                      : RED
                }
              />
              <TextInput
                value={inviteLink}
                onChangeText={setInviteLink}
                placeholder="https://chat.whatsapp.com/..."
                placeholderTextColor="#9CA3AF"
                style={styles.input}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
              {inviteLink.length > 0 ? (
                <TouchableOpacity onPress={() => setInviteLink("")}>
                  <Ionicons name="close-circle" size={17} color={MUTED} />
                </TouchableOpacity>
              ) : null}
            </View>

            <View style={styles.helperRow}>
              <Ionicons
                name={
                  inviteLink.length === 0
                    ? "information-circle-outline"
                    : linkIsValid
                      ? "checkmark-circle"
                      : "alert-circle"
                }
                size={14}
                color={
                  inviteLink.length === 0
                    ? MUTED
                    : linkIsValid
                      ? GREEN
                      : RED
                }
              />
              <Text
                style={[
                  styles.helper,
                  inviteLink.length > 0 && {
                    color: linkIsValid ? GREEN : RED,
                    fontWeight: "700",
                  },
                ]}
              >
                {inviteLink.length === 0
                  ? "Paste the group invite link copied from WhatsApp."
                  : linkIsValid
                    ? "Valid WhatsApp invitation link"
                    : "Must begin with https://chat.whatsapp.com/"}
              </Text>
            </View>

            <TouchableOpacity
              onPress={() => void saveGroup()}
              disabled={saving || (groupType === "class" && !classes.length)}
              activeOpacity={0.85}
              style={[
                styles.saveButton,
                (saving || (groupType === "class" && !classes.length)) && {
                  opacity: 0.6,
                },
              ]}
            >
              {saving ? (
                <ActivityIndicator color={WHITE} />
              ) : (
                <Ionicons
                  name={editingId ? "checkmark-circle" : "save-outline"}
                  size={18}
                  color={WHITE}
                />
              )}
              <Text style={styles.saveButtonText}>
                {saving
                  ? "Saving..."
                  : editingId
                    ? "Update WhatsApp Group"
                    : "Save WhatsApp Group"}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Saved Groups Section Header */}
          <View style={styles.listHeading}>
            <View>
              <Text style={styles.listTitle}>Saved groups</Text>
              <Text style={styles.listSubtitle}>
                {groups.length} group{groups.length === 1 ? "" : "s"} configured
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => void load()}
              style={styles.refreshButton}
              activeOpacity={0.8}
            >
              <Ionicons name="refresh" size={17} color={PURPLE} />
            </TouchableOpacity>
          </View>

          {/* Groups List */}
          {loading ? (
            <ActivityIndicator
              color={PURPLE}
              size="large"
              style={{ marginTop: 30 }}
            />
          ) : groups.length === 0 ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIcon}>
                <Ionicons name="logo-whatsapp" size={28} color={GREEN} />
              </View>
              <Text style={styles.emptyTitle}>No WhatsApp groups yet</Text>
              <Text style={styles.emptyText}>
                Add your all-students, class-wise, or teachers group above so
                staff and students can join easily.
              </Text>
            </View>
          ) : (
            groups.map((group) => {
              const category =
                group.group_type === "common"
                  ? "All Students"
                  : group.group_type === "teachers"
                    ? "Teachers"
                    : group.institute_classes?.name ||
                      classes.find((c) => c.id === group.class_id)?.name ||
                      "Class group";

              const categoryIcon: IoniconName =
                group.group_type === "common"
                  ? "people"
                  : group.group_type === "teachers"
                    ? "briefcase"
                    : "school";

              const isBeingEdited = editingId === group.id;

              return (
                <View
                  key={group.id}
                  style={[
                    styles.groupCard,
                    isBeingEdited && {
                      borderColor: PURPLE,
                      borderWidth: 1.5,
                    },
                  ]}
                >
                  {/* Top Info Row */}
                  <View style={styles.groupTopRow}>
                    <View style={styles.groupIcon}>
                      <Ionicons name="logo-whatsapp" size={22} color={GREEN} />
                    </View>

                    <View style={styles.groupInfo}>
                      <Text style={styles.groupName} numberOfLines={1}>
                        {group.group_name}
                      </Text>

                      <View style={styles.groupBadgesRow}>
                        <View style={styles.categoryPill}>
                          <Ionicons
                            name={categoryIcon}
                            size={11}
                            color={PURPLE}
                          />
                          <Text style={styles.categoryText}>{category}</Text>
                        </View>

                        <View
                          style={[
                            styles.statusPill,
                            group.is_active
                              ? styles.statusPillActive
                              : styles.statusPillInactive,
                          ]}
                        >
                          <View
                            style={[
                              styles.statusDot,
                              {
                                backgroundColor: group.is_active ? GREEN : RED,
                              },
                            ]}
                          />
                          <Text
                            style={[
                              styles.statusText,
                              { color: group.is_active ? GREEN : RED },
                            ]}
                          >
                            {group.is_active ? "Visible" : "Hidden"}
                          </Text>
                        </View>
                      </View>
                    </View>
                  </View>

                  {/* Invite Link Strip */}
                  <View style={styles.linkPreviewBar}>
                    <Ionicons name="link-outline" size={14} color={MUTED} />
                    <Text style={styles.linkPreviewText} numberOfLines={1}>
                      {group.invite_link}
                    </Text>
                  </View>

                  {/* Action Buttons Strip */}
                  <View style={styles.groupActionsBar}>
                    <TouchableOpacity
                      onPress={() => void openInviteLink(group.invite_link)}
                      style={[styles.cardBtn, styles.openBtn]}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="open-outline" size={14} color={GREEN} />
                      <Text style={styles.openBtnText}>Open</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => void shareInviteLink(group)}
                      style={[styles.cardBtn, styles.neutralBtn]}
                      activeOpacity={0.8}
                    >
                      <Ionicons
                        name="share-social-outline"
                        size={14}
                        color={NAVY}
                      />
                      <Text style={styles.neutralBtnText}>Share</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => editGroup(group)}
                      style={styles.iconActionBtn}
                      activeOpacity={0.8}
                      accessibilityLabel={`Edit ${group.group_name}`}
                    >
                      <Ionicons
                        name="create-outline"
                        size={17}
                        color={PURPLE}
                      />
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => void toggleActive(group)}
                      style={styles.iconActionBtn}
                      activeOpacity={0.8}
                      accessibilityLabel={`Toggle visibility for ${group.group_name}`}
                    >
                      <Ionicons
                        name={
                          group.is_active ? "eye-off-outline" : "eye-outline"
                        }
                        size={17}
                        color={PURPLE}
                      />
                    </TouchableOpacity>

                    <TouchableOpacity
                      onPress={() => deleteGroup(group)}
                      style={[
                        styles.iconActionBtn,
                        { backgroundColor: RED_SOFT, borderColor: "#FAD2D7" },
                      ]}
                      activeOpacity={0.8}
                      accessibilityLabel={`Delete ${group.group_name}`}
                    >
                      <Ionicons name="trash-outline" size={16} color={RED} />
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: BG },

  header: {
    paddingHorizontal: 18,
    paddingBottom: 22,
    borderBottomLeftRadius: 27,
    borderBottomRightRadius: 27,
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.28)",
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  headerEyebrow: {
    color: "#E3D6FF",
    fontSize: 9,
    fontWeight: "900",
    letterSpacing: 1.4,
  },
  headerTitle: { color: WHITE, fontSize: 22, fontWeight: "900", marginTop: 3 },
  headerSubtitle: { color: "#ECE4FF", fontSize: 11.5, marginTop: 2 },
  headerIcon: {
    width: 43,
    height: 43,
    borderRadius: 15,
    backgroundColor: "rgba(255,255,255,0.17)",
    alignItems: "center",
    justifyContent: "center",
  },

  content: { padding: 16, gap: 15 },

  formCard: {
    backgroundColor: WHITE,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 16,
    shadowColor: PURPLE_DARK,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
  },
  cardHeading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    marginBottom: 14,
  },
  headingIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: LAVENDER,
    alignItems: "center",
    justifyContent: "center",
  },
  cardTitle: { color: NAVY, fontSize: 16, fontWeight: "900" },
  cardSubtitle: { color: MUTED, fontSize: 11.5, marginTop: 2 },

  cancelPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: RED_SOFT,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
  },
  cancelPillText: {
    color: RED,
    fontSize: 11,
    fontWeight: "800",
  },

  label: {
    color: NAVY,
    fontSize: 12,
    fontWeight: "800",
    marginBottom: 7,
    marginTop: 12,
  },
  typeRow: { flexDirection: "row", gap: 8 },
  typeOption: {
    flex: 1,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: BORDER,
    backgroundColor: "#FAF9FF",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 11,
    paddingHorizontal: 4,
  },
  typeOptionActive: { backgroundColor: PURPLE, borderColor: PURPLE },
  typeIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: LAVENDER,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 6,
  },
  typeIconWrapActive: {
    backgroundColor: "rgba(255,255,255,0.2)",
  },
  typeText: {
    color: NAVY,
    fontSize: 11,
    fontWeight: "900",
    textAlign: "center",
  },
  typeTextActive: { color: WHITE },
  typeSubText: {
    color: MUTED,
    fontSize: 9.5,
    fontWeight: "600",
    marginTop: 2,
  },
  typeSubTextActive: {
    color: "#E8DEFF",
  },

  classWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  classChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: "#F7F3FF",
    borderWidth: 1,
    borderColor: BORDER,
  },
  classChipActive: { backgroundColor: PURPLE, borderColor: PURPLE },
  classChipText: { color: NAVY, fontSize: 12, fontWeight: "800" },
  classChipTextActive: { color: WHITE },

  warningBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: RED_SOFT,
    padding: 11,
    borderRadius: 12,
  },
  warningText: {
    color: RED,
    fontSize: 11.5,
    fontWeight: "700",
  },

  inputWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    minHeight: 48,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 14,
    paddingHorizontal: 13,
    backgroundColor: "#FCFBFF",
  },
  input: {
    flex: 1,
    color: NAVY,
    fontSize: 13.5,
    paddingVertical: 10,
  },

  helperRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 7,
  },
  helper: { color: MUTED, fontSize: 11, lineHeight: 15 },

  saveButton: {
    minHeight: 48,
    backgroundColor: PURPLE,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginTop: 18,
    shadowColor: PURPLE_DARK,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 3,
  },
  saveButtonText: { color: WHITE, fontSize: 13.5, fontWeight: "900" },

  listHeading: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 2,
    marginTop: 2,
  },
  listTitle: { color: NAVY, fontSize: 18, fontWeight: "900" },
  listSubtitle: { color: MUTED, fontSize: 11.5, marginTop: 2 },
  refreshButton: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: WHITE,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: BORDER,
  },

  emptyCard: {
    backgroundColor: WHITE,
    borderRadius: 22,
    padding: 26,
    alignItems: "center",
    borderWidth: 1,
    borderColor: BORDER,
  },
  emptyIcon: {
    width: 60,
    height: 60,
    borderRadius: 20,
    backgroundColor: GREEN_SOFT,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyTitle: { color: NAVY, fontSize: 15, fontWeight: "900", marginTop: 13 },
  emptyText: {
    color: MUTED,
    fontSize: 12,
    textAlign: "center",
    marginTop: 6,
    lineHeight: 18,
  },

  // Enhanced Group Card
  groupCard: {
    backgroundColor: WHITE,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 14,
    shadowColor: PURPLE_DARK,
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  groupTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  groupIcon: {
    width: 46,
    height: 46,
    borderRadius: 15,
    backgroundColor: GREEN_SOFT,
    borderWidth: 1,
    borderColor: "#C8ECDA",
    alignItems: "center",
    justifyContent: "center",
  },
  groupInfo: { flex: 1, minWidth: 0 },
  groupName: { color: NAVY, fontSize: 15, fontWeight: "900" },
  groupBadgesRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 5,
  },
  categoryPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: LAVENDER,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
  },
  categoryText: {
    color: PURPLE,
    fontSize: 10.5,
    fontWeight: "800",
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3.5,
  },
  statusPillActive: {
    backgroundColor: GREEN_SOFT,
  },
  statusPillInactive: {
    backgroundColor: RED_SOFT,
  },
  statusDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  statusText: {
    fontSize: 10.5,
    fontWeight: "800",
  },

  linkPreviewBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: BG,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginTop: 11,
  },
  linkPreviewText: {
    flex: 1,
    color: MUTED,
    fontSize: 11.5,
    fontWeight: "600",
  },

  groupActionsBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 12,
  },
  cardBtn: {
    flex: 1,
    minHeight: 38,
    borderRadius: 11,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
  },
  openBtn: {
    backgroundColor: GREEN_SOFT,
    borderColor: "#C8ECDA",
  },
  openBtnText: {
    color: GREEN,
    fontSize: 12,
    fontWeight: "900",
  },
  neutralBtn: {
    backgroundColor: "#F5F3FF",
    borderColor: "#E1D9FF",
  },
  neutralBtnText: {
    color: NAVY,
    fontSize: 12,
    fontWeight: "800",
  },
  iconActionBtn: {
    width: 38,
    height: 38,
    borderRadius: 11,
    backgroundColor: "#F5F3FF",
    borderWidth: 1,
    borderColor: "#E1D9FF",
    alignItems: "center",
    justifyContent: "center",
  },
});