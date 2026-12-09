import React, { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { supabase } from "../../lib/supabase";
import { registerUserPushToken } from "../../lib/pushNotifications";
import ChatListScreen from "../../components/chat/ChatListScreen";
import ChatRoomScreen from "../../components/chat/ChatRoomScreen";

type TeacherChatTabProps = {
  instituteId?: string;
  initialRoomId?: string;
  initialRoomTitle?: string;
};

export default function TeacherChatTab({
  instituteId: propInstituteId,
  initialRoomId,
  initialRoomTitle,
}: TeacherChatTabProps) {
  const [instituteId, setInstituteId] = useState(propInstituteId ?? "");
  const [loading, setLoading] = useState(!propInstituteId);
  const [error, setError] = useState("");
  const [activeRoom, setActiveRoom] = useState<{
    id: string;
    title: string;
  } | null>(
    initialRoomId
      ? { id: initialRoomId, title: initialRoomTitle || "Chat" }
      : null,
  );

  useEffect(() => {
    if (initialRoomId) {
      setActiveRoom({ id: initialRoomId, title: initialRoomTitle || "Chat" });
    }
  }, [initialRoomId, initialRoomTitle]);

  useEffect(() => {
    if (propInstituteId) {
      setInstituteId(propInstituteId);
      setError("");
      setLoading(false);
      return;
    }

    let mounted = true;

    const resolveInstitute = async () => {
      setLoading(true);
      setError("");

      try {
        const {
          data: { user },
          error: authError,
        } = await supabase.auth.getUser();

        if (authError || !user) {
          throw new Error("Please sign in first.");
        }

        const { data: teamMember, error: teamErr } = await supabase
          .from("institute_team_members")
          .select("institute_id")
          .eq("user_id", user.id)
          .eq("role", "teacher")
          .eq("is_active", true)
          .limit(1)
          .maybeSingle();

        if (teamErr) {
          throw teamErr;
        }

        let resolvedId = teamMember?.institute_id ?? "";

        if (!resolvedId) {
          const { data: member, error: memberErr } = await supabase
            .from("institute_members")
            .select("institute_id")
            .eq("user_id", user.id)
            .limit(1)
            .maybeSingle();

          if (memberErr) {
            throw memberErr;
          }

          resolvedId = member?.institute_id ?? "";
        }

        if (!resolvedId) {
          throw new Error("Teacher institute not found.");
        }

        if (mounted) {
          setInstituteId(resolvedId);
        }
      } catch (err: any) {
        if (mounted) {
          setError(err?.message || "Could not load teacher chat.");
        }
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    };

    void resolveInstitute();

    return () => {
      mounted = false;
    };
  }, [propInstituteId]);

  useEffect(() => {
    if (!instituteId) return;
    void registerUserPushToken(instituteId);
  }, [instituteId]);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#DB2777" />
      </View>
    );
  }

  if (error || !instituteId) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>{error || "No institute linked."}</Text>
      </View>
    );
  }

  if (activeRoom) {
    return (
      <ChatRoomScreen
        roomId={activeRoom.id}
        roomTitle={activeRoom.title}
        onBack={() => setActiveRoom(null)}
      />
    );
  }

  return (
    <ChatListScreen
      instituteId={instituteId}
      role="teacher"
      allowGroupCreate
      onOpenRoom={(id, title) => setActiveRoom({ id, title })}
    />
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    backgroundColor: "#FAF7FF",
    alignItems: "center",
    justifyContent: "center",
    padding: 20,
  },
  errorText: {
    color: "#DC2626",
    fontSize: 13.5,
    fontWeight: "700",
    textAlign: "center",
  },
});