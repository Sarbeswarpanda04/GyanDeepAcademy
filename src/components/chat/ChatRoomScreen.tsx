import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { supabase } from "../../lib/supabase";

type ChatMessage = {
  id: string;
  room_id: string;
  sender_id: string;
  content: string;
  is_deleted: boolean;
  created_at: string;
  pending?: boolean;
};

type ChatRoomScreenProps = {
  roomId: string;
  roomTitle: string;
  onBack?: () => void;
};

const formatTime = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
};

export default function ChatRoomScreen({
  roomId,
  roomTitle,
  onBack,
}: ChatRoomScreenProps) {
  const insets = useSafeAreaInsets();
  const [userId, setUserId] = useState<string>("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(true);
  const [otherTyping, setOtherTyping] = useState(false);
  const [otherLastReadAt, setOtherLastReadAt] = useState<string | null>(null);

  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const markRoomRead = useCallback(
    async (uid: string) => {
      if (!uid || !roomId) return;
      await supabase
        .from("chat_participants")
        .update({ last_read_at: new Date().toISOString() })
        .eq("room_id", roomId)
        .eq("user_id", uid);
    },
    [roomId],
  );

  useEffect(() => {
    let active = true;

    const init = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user || !active) return;
      setUserId(user.id);

      const { data: initialMsgs } = await supabase
        .from("chat_messages")
        .select("id, room_id, sender_id, content, is_deleted, created_at")
        .eq("room_id", roomId)
        .order("created_at", { ascending: false })
        .limit(80);

      if (active && initialMsgs) {
        setMessages(initialMsgs as ChatMessage[]);
      }

      const { data: otherPart } = await supabase
        .from("chat_participants")
        .select("last_read_at")
        .eq("room_id", roomId)
        .neq("user_id", user.id)
        .limit(1)
        .maybeSingle();

      if (active && otherPart?.last_read_at) {
        setOtherLastReadAt(otherPart.last_read_at);
      }

      await markRoomRead(user.id);
      if (active) setLoading(false);

      const channel = supabase
        .channel(`room:${roomId}`)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "chat_messages",
            filter: `room_id=eq.${roomId}`,
          },
          (payload) => {
            const incoming = payload.new as ChatMessage;
            setMessages((prev) => {
              if (prev.some((m) => m.id === incoming.id)) return prev;
              const filtered = prev.filter(
                (m) =>
                  !(
                    m.pending &&
                    m.sender_id === incoming.sender_id &&
                    m.content === incoming.content
                  ),
              );
              return [incoming, ...filtered];
            });

            if (incoming.sender_id !== user.id) {
              setOtherTyping(false);
              void markRoomRead(user.id);
            }
          },
        )
        .on("broadcast", { event: "typing" }, ({ payload }) => {
          if (payload?.userId && payload.userId !== user.id) {
            setOtherTyping(Boolean(payload.isTyping));
          }
        })
        .subscribe();

      channelRef.current = channel;
    };

    void init();

    return () => {
      active = false;
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      if (channelRef.current) {
        void supabase.removeChannel(channelRef.current);
      }
    };
  }, [roomId, markRoomRead]);

  const handleTextChange = (val: string) => {
    setText(val);
    if (!channelRef.current || !userId) return;

    void channelRef.current.send({
      type: "broadcast",
      event: "typing",
      payload: { userId, isTyping: val.trim().length > 0 },
    });

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      void channelRef.current?.send({
        type: "broadcast",
        event: "typing",
        payload: { userId, isTyping: false },
      });
    }, 2000);
  };

  const handleSend = async () => {
    const trimmed = text.trim();
    if (!trimmed || !userId) return;

    setText("");
    const tempId = `temp_${Date.now()}`;
    const optimistic: ChatMessage = {
      id: tempId,
      room_id: roomId,
      sender_id: userId,
      content: trimmed,
      is_deleted: false,
      created_at: new Date().toISOString(),
      pending: true,
    };

    setMessages((prev) => [optimistic, ...prev]);

    void channelRef.current?.send({
      type: "broadcast",
      event: "typing",
      payload: { userId, isTyping: false },
    });

    const { data, error } = await supabase
      .from("chat_messages")
      .insert({
        room_id: roomId,
        sender_id: userId,
        content: trimmed,
      })
      .select("id, room_id, sender_id, content, is_deleted, created_at")
      .single();

    if (error) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setText(trimmed);
      return;
    }

    if (data) {
      setMessages((prev) =>
        prev.map((m) => (m.id === tempId ? (data as ChatMessage) : m)),
      );
    }
  };

  const renderMessage = ({ item }: { item: ChatMessage }) => {
    const isMine = item.sender_id === userId;
    const isSeen =
      isMine &&
      !item.pending &&
      otherLastReadAt &&
      new Date(otherLastReadAt).getTime() >= new Date(item.created_at).getTime();

    return (
      <View
        style={[
          styles.bubbleRow,
          isMine ? styles.bubbleRowRight : styles.bubbleRowLeft,
        ]}
      >
        <View
          style={[
            styles.bubble,
            isMine ? styles.myBubble : styles.theirBubble,
          ]}
        >
          <Text style={[styles.msgText, isMine && styles.myMsgText]}>
            {item.is_deleted ? "This message was deleted" : item.content}
          </Text>

          <View style={styles.metaRow}>
            <Text style={[styles.timeText, isMine && styles.myTimeText]}>
              {formatTime(item.created_at)}
            </Text>
            {isMine && (
              <Ionicons
                name={item.pending ? "time-outline" : "checkmark-done"}
                size={14}
                color={isSeen ? "#7DD3FC" : "rgba(255,255,255,0.75)"}
              />
            )}
          </View>
        </View>
      </View>
    );
  };

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <StatusBar barStyle="light-content" backgroundColor="#8B1EC4" />

      <LinearGradient
        colors={["#D93877", "#8B1EC4", "#4C1D95"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={[styles.header, { paddingTop: Math.max(insets.top + 8, 28) }]}
      >
        {onBack && (
          <TouchableOpacity onPress={onBack} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={21} color="#FFFFFF" />
          </TouchableOpacity>
        )}

        <View style={styles.avatar}>
          <Text style={styles.avatarText}>
            {(roomTitle || "C").charAt(0).toUpperCase()}
          </Text>
        </View>

        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {roomTitle}
          </Text>
          <Text style={styles.headerSub}>
            {otherTyping ? "typing..." : "Online"}
          </Text>
        </View>
      </LinearGradient>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color="#DB2777" />
        </View>
      ) : (
        <FlatList
          data={messages}
          inverted
          keyExtractor={(item) => item.id}
          renderItem={renderMessage}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
        />
      )}

      <View
        style={[
          styles.composerBar,
          { paddingBottom: Math.max(insets.bottom, 10) },
        ]}
      >
        <TextInput
          value={text}
          onChangeText={handleTextChange}
          placeholder="Type a message..."
          placeholderTextColor="#7D7491"
          style={styles.input}
          multiline
          maxLength={2000}
        />

        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => void handleSend()}
          disabled={!text.trim()}
          style={[styles.sendBtn, !text.trim() && { opacity: 0.45 }]}
        >
          <Ionicons name="send" size={18} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F5F1FC" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingBottom: 14,
    gap: 10,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.16)",
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.24)",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: "#FFFFFF", fontSize: 16, fontWeight: "900" },
  headerTitle: { color: "#FFFFFF", fontSize: 16, fontWeight: "800" },
  headerSub: { color: "#FBCFE8", fontSize: 11.5, fontWeight: "600", marginTop: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  listContent: { paddingHorizontal: 12, paddingVertical: 14, gap: 8 },
  bubbleRow: { flexDirection: "row", marginVertical: 2 },
  bubbleRowRight: { justifyContent: "flex-end" },
  bubbleRowLeft: { justifyContent: "flex-start" },
  bubble: {
    maxWidth: "80%",
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  myBubble: {
    backgroundColor: "#6D1ED4",
    borderBottomRightRadius: 4,
  },
  theirBubble: {
    backgroundColor: "#FFFFFF",
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    borderColor: "#E8DCF8",
  },
  msgText: { color: "#2E1065", fontSize: 14.5, lineHeight: 20 },
  myMsgText: { color: "#FFFFFF" },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 4,
    marginTop: 4,
  },
  timeText: { color: "#7D7491", fontSize: 10.5 },
  myTimeText: { color: "rgba(255,255,255,0.78)" },
  composerBar: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingHorizontal: 12,
    paddingTop: 8,
    backgroundColor: "#FFFFFF",
    borderTopWidth: 1,
    borderTopColor: "#ECE3FA",
  },
  input: {
    flex: 1,
    minHeight: 42,
    maxHeight: 110,
    backgroundColor: "#FAF7FF",
    borderWidth: 1,
    borderColor: "#E4D8F8",
    borderRadius: 21,
    paddingHorizontal: 15,
    paddingVertical: 10,
    color: "#2E1065",
    fontSize: 14,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "#DB2777",
    alignItems: "center",
    justifyContent: "center",
  },
});