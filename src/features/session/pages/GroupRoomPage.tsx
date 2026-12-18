import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { useAppSelector } from '@/shared/hooks';
import { selectCurrentUser } from '@/features/auth';
import { useGetMeQuery } from '@/core/api/user';
import {
  useJoinGroupRoomMutation,
  useLeaveGroupRoomMutation,
  useCloseGroupRoomMutation,
  useGetRoomChatMessagesQuery,
  useGetGroupRoomStatsQuery,
  useGetGroupRoomPreviewQuery,
  useMuteParticipantMutation,
  useKickParticipantMutation,
  useBlockParticipantMutation,
} from '@/core/api/session';
import {
  useLiveKitRoom,
  useSessionSocket,
  useInRoomChat,
  useWhiteboard,
  useHeartbeat,
} from '../hooks';
import type { InRoomChatMessage, ConnectionStatus } from '../types';
import { Track } from 'livekit-client';
import {
  SessionHeader,
  SessionControlsBar,
  VideoGrid,
  ScreenShareView,
  InRoomChatPanel,
  InRoomParticipantsPanel,
  WhiteboardModal,
  DeviceSettingsModal,
  GroupEscrowModal,
  PreJoinLobby,
} from '../components';
import { ReportViolationModal } from '@/features/moderation';
import { Modal, Button } from '@/shared/components/ui';
import { Loader2, AlertTriangle, ArrowLeft, PauseCircle, Clock, LogOut, Power, ShieldAlert } from 'lucide-react';
import { toast } from '@/shared/utils';

export const GroupRoomPage: React.FC = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const authUser = useAppSelector(selectCurrentUser);
  const { data: userProfile } = useGetMeQuery(undefined, { skip: !authUser });

  const [joinGroup, { data: tokenData, isLoading: isJoining, error: joinError }] =
    useJoinGroupRoomMutation();
  const [leaveGroup] = useLeaveGroupRoomMutation();
  const [closeGroupRoom, { isLoading: isClosingRoom }] = useCloseGroupRoomMutation();
  const [muteParticipantApi] = useMuteParticipantMutation();
  const [kickParticipantApi] = useKickParticipantMutation();
  const [blockParticipantApi] = useBlockParticipantMutation();

  // Pre-join Lobby State: Bỏ qua màn hình chờ nếu Mentor vừa tạo phòng
  const isAutoJoin = useMemo(() => {
    if ((location.state as any)?.autoJoin) return true;
    if (roomId && sessionStorage.getItem(`just_created_room_${roomId}`)) {
      sessionStorage.removeItem(`just_created_room_${roomId}`);
      return true;
    }
    return false;
  }, [location.state, roomId]);

  const [hasJoinedRoom, setHasJoinedRoom] = useState(isAutoJoin);

  useEffect(() => {
    if (isAutoJoin && !hasJoinedRoom) {
      setHasJoinedRoom(true);
    }
  }, [isAutoJoin, hasJoinedRoom]);

  // Chỉ lấy thông tin preview khi chưa vào phòng (đang ở màn hình chờ PreJoinLobby)
  // Tuyệt đối KHÔNG gọi joinGroup khi đang ở màn hình chờ để tránh ghi nhận học viên ảo
  const {
    data: previewData,
    isLoading: isLoadingPreview,
    error: previewError,
  } = useGetGroupRoomPreviewQuery(roomId || '', {
    skip: !roomId || hasJoinedRoom,
  });

  const isHost =
    tokenData?.role === 'MENTOR' ||
    previewData?.isHost ||
    Boolean(previewData?.mentorId && previewData.mentorId === authUser?.id);

  // Thống kê quỹ tạm giữ dành cho Host (Cập nhật theo dữ liệu thực tế)
  const {
    data: roomStats,
    isLoading: isLoadingStats,
    refetch: refetchStats,
  } = useGetGroupRoomStatsQuery(tokenData?.roomId || '', {
    skip: !tokenData?.roomId || !isHost,
    pollingInterval: 10000,
  });

  const { data: initialMessages } = useGetRoomChatMessagesQuery(tokenData?.roomId || '', {
    skip: !tokenData?.roomId,
  });

  const [preJoinSettings, setPreJoinSettings] = useState<{
    isMicEnabled: boolean;
    isCameraEnabled: boolean;
    audioDeviceId?: string;
    videoDeviceId?: string;
  }>({
    isMicEnabled: true,
    isCameraEnabled: true,
  });

  // Modals & States
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isEscrowModalOpen, setIsEscrowModalOpen] = useState(false);

  useEffect(() => {
    if (isEscrowModalOpen && isHost) {
      refetchStats();
    }
  }, [isEscrowModalOpen, isHost, refetchStats]);
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [isDisputed, setIsDisputed] = useState(false);
  const isDisputedRef = useRef(false);

  useEffect(() => {
    if (roomStats?.isDisputed) {
      setIsDisputed(true);
      isDisputedRef.current = true;
    }
  }, [roomStats?.isDisputed]);
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false);
  const [isCloseModalOpen, setIsCloseModalOpen] = useState(false);
  const [isParticipantsOpen, setIsParticipantsOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<{
    userId: string;
    userName: string;
    initialFiles?: File[];
  } | null>(null);

  // Trạng thái hiện diện của Chủ phòng (Host) & Đóng băng phòng
  const [socketHostPresent, setSocketHostPresent] = useState<boolean | null>(null);
  const [hostAbsentSecondsRemaining, setHostAbsentSecondsRemaining] = useState<number>(300);
  const hostDisconnectedAtRef = useRef<number | null>(null);

  // Theo dõi số Credit đóng góp thời gian thực từ các học viên đang có mặt trong phòng
  const [liveLearnerEscrows, setLiveLearnerEscrows] = useState<
    Record<string, { activeSeconds: number; paidSeconds: number; credits: number }>
  >({});

  const displayName =
    userProfile?.displayName ||
    authUser?.email?.split('@')[0] ||
    'Người học';
  const avatarUrl = userProfile?.avatarUrl;

  const hostAccumulatedCredits = useMemo(() => {
    if (!isHost) return 0;
    const serverTotal = roomStats?.accumulatedCredits ?? 0;
    const liveTotal = Object.values(liveLearnerEscrows).reduce((sum, item) => sum + item.credits, 0);
    return Math.max(serverTotal, liveTotal);
  }, [isHost, roomStats?.accumulatedCredits, liveLearnerEscrows]);

  // 1. Initial Join Group Room (Chỉ tự động gọi join nếu isAutoJoin = true, ví dụ Mentor vừa tạo phòng)
  // Đối với học viên bình thường, chỉ gọi joinGroup khi bấm nút "Vào phòng học ngay" trên PreJoinLobby
  useEffect(() => {
    if (isAutoJoin && roomId && !tokenData && !isJoining) {
      joinGroup(roomId)
        .unwrap()
        .catch((err) => {
          console.error('Failed to auto-join group room:', err);
        });
    }
  }, [isAutoJoin, roomId, tokenData, isJoining, joinGroup]);

  // Đồng bộ trạng thái hiện diện và đồng hồ đếm ngược phòng từ backend khi load xong tokenData
  useEffect(() => {
    if (tokenData && !isHost) {
      if (tokenData.isHostPresent !== undefined) {
        setSocketHostPresent(tokenData.isHostPresent);
      }
      if (tokenData.hostDisconnectedAt) {
        const absentMs = new Date(tokenData.hostDisconnectedAt).getTime();
        hostDisconnectedAtRef.current = absentMs;
        const elapsed = Math.floor((Date.now() - absentMs) / 1000);
        setHostAbsentSecondsRemaining(Math.max(0, 300 - elapsed));
      } else if (tokenData.hostAbsentSecondsRemaining !== undefined) {
        setHostAbsentSecondsRemaining(tokenData.hostAbsentSecondsRemaining);
      }
    }
  }, [tokenData, isHost]);

  // 2. WebRTC LiveKit
  // 3. In-Room Chat
  const {
    messages,
    unreadCount,
    isChatOpen,
    addMessage,
    toggleChat,
    closeChat,
  } = useInRoomChat(initialMessages || []);

  // Lưu ref giá trị tính phí hiện tại để dùng an toàn trong các callback ngắt kết nối
  const heartbeatRef = useRef<{ totalCreditsCharged: number; durationFormatted: string }>({
    totalCreditsCharged: 0,
    durationFormatted: '00:00',
  });

  const {
    localParticipant,
    remoteParticipants,
    activeSpeakers,
    screenShareTrack,
    isMicEnabled,
    isCameraEnabled,
    isScreenSharing,
    setMicrophoneEnabled,
    setCameraEnabled,
    toggleMicrophone,
    toggleCamera,
    toggleScreenShare,
    stopScreenShare,
    switchAudioDevice,
    switchVideoDevice,
    publishChatMessage,
    publishControlEvent,
    disconnect,
  } = useLiveKitRoom({
    wsUrl: tokenData?.livekitWsUrl,
    token: tokenData?.livekitToken,
    autoConnect: hasJoinedRoom && !!tokenData?.livekitToken,
    initialMicEnabled: preJoinSettings.isMicEnabled,
    initialCameraEnabled: preJoinSettings.isCameraEnabled,
    preferredAudioDeviceId: preJoinSettings.audioDeviceId,
    preferredVideoDeviceId: preJoinSettings.videoDeviceId,
    onDataReceived: (msg) => {
      addMessage(msg);
    },
    onHostControlEvent: (evt) => {
      if (evt.action === 'ROOM_CLOSED') {
        if (!isHost) {
          disconnect();
          navigate('/manage/group-sessions', {
            replace: true,
            state: {
              sessionEnded: {
                creditsTransferred: isDisputedRef.current ? 0 : heartbeatRef.current.totalCreditsCharged,
                escrowFrozen: isDisputedRef.current,
                isHost: false,
                roomId: tokenData?.roomId || roomId,
                sessionType: 'GROUP',
                mentorId: tokenData?.mentorId,
                mentorName: tokenData?.mentorName || 'Người hướng dẫn',
                mentorAvatar: tokenData?.mentorAvatar,
                durationFormatted: heartbeatRef.current.durationFormatted,
                title: 'Phòng học đã kết thúc',
                description: evt.message || 'Chủ phòng đã kết thúc buổi học nhóm.',
              },
            },
          });
        }
        return;
      }

      if (!evt.targetUserId || evt.targetUserId !== authUser?.id) return;

      if (evt.action === 'MUTE_MIC') {
        setMicrophoneEnabled(false);
        toast.info('Chủ phòng (Host) đã tắt micro của bạn.');
      } else if (evt.action === 'MUTE_CAMERA') {
        setCameraEnabled(false);
        toast.info('Chủ phòng (Host) đã tắt camera của bạn.');
      } else if (evt.action === 'STOP_SCREEN_SHARE') {
        stopScreenShare();
        toast.info('Chủ phòng (Host) đã tắt chia sẻ màn hình của bạn.');
      } else if (evt.action === 'KICK') {
        toast.error(
          evt.reason
            ? `Bạn đã bị mời ra khỏi phòng học nhóm: ${evt.reason}`
            : 'Bạn đã bị mời ra khỏi phòng học nhóm.',
        );
        disconnect();
        navigate('/manage/group-sessions', { replace: true });
      } else if (evt.action === 'BLOCK') {
        toast.error(
          evt.reason
            ? `Bạn đã bị chủ phòng cấm vĩnh viễn: ${evt.reason}`
            : 'Bạn đã bị chủ phòng cấm vĩnh viễn khỏi phòng học này.',
        );
        disconnect();
        navigate('/manage/group-sessions', { replace: true });
      }
    },
    onParticipantConnected: (participant) => {
      if (isHost) {
        refetchStats();
      } else if (tokenData?.mentorId && participant.identity === tokenData.mentorId) {
        if (hostDisconnectedAtRef.current !== null) {
          toast.success('Chủ phòng đã trở lại! Buổi học tiếp tục.');
        }
        hostDisconnectedAtRef.current = null;
        setSocketHostPresent(true);
        setHostAbsentSecondsRemaining(300);
      }
    },
    onParticipantDisconnected: (participant) => {
      if (isHost) {
        refetchStats();
      } else if (tokenData?.mentorId && participant.identity === tokenData.mentorId) {
        setSocketHostPresent(false);
        if (hostDisconnectedAtRef.current === null) {
          hostDisconnectedAtRef.current = Date.now();
          setHostAbsentSecondsRemaining(300);
          toast.warning(
            'Chủ phòng tạm vắng mặt',
            'Thời gian tính phí đã tạm dừng. Phòng sẽ tự đóng sau 5 phút nếu chủ phòng không quay lại.',
          );
        }
      }
    },
    onDisconnected: () => {
      // Khi ngắt kết nối, thoát ra sảnh quản lý lớp học nhóm
      if (!isHost) {
        navigate('/manage/group-sessions', {
          replace: true,
          state: {
            sessionEnded: {
              creditsTransferred: heartbeatRef.current.totalCreditsCharged,
              isHost: false,
              roomId: tokenData?.roomId || roomId,
              sessionType: 'GROUP',
              mentorId: tokenData?.mentorId,
              mentorName: tokenData?.mentorName || 'Người hướng dẫn',
              mentorAvatar: tokenData?.mentorAvatar,
              durationFormatted: heartbeatRef.current.durationFormatted,
            },
          },
        });
      } else {
        navigate('/manage/group-sessions');
      }
    },
  });

  // Hợp nhất dữ liệu thống kê Quỹ tạm giữ với LiveKit WebRTC Ground Truth:
  // Nếu học viên không có trong remoteParticipants của phòng WebRTC, chắc chắn họ đã ngắt kết nối (DISCONNECTED).
  const mergedStats = useMemo(() => {
    if (!roomStats) return null;
    const remoteIdentities = new Set(remoteParticipants.map((p) => p.identity));

    const learners = roomStats.learners.map((l) => {
      const live = liveLearnerEscrows[l.userId];
      const isActuallyOnline = remoteIdentities.has(l.userId);
      const effectiveConnectionStatus: ConnectionStatus = isActuallyOnline ? 'ONLINE' : 'DISCONNECTED';

      if (live) {
        return {
          ...l,
          connectionStatus: effectiveConnectionStatus,
          activeSeconds: Math.max(l.activeSeconds, live.activeSeconds),
          paidMinutes: Math.max(l.paidMinutes, Math.floor(live.paidSeconds / 60)),
          creditsContributed: Math.max(l.creditsContributed, live.credits),
        };
      }
      return {
        ...l,
        connectionStatus: effectiveConnectionStatus,
      };
    });

    const activeLearnersCount = learners.filter((l) => l.connectionStatus === 'ONLINE').length;

    return {
      ...roomStats,
      accumulatedCredits: hostAccumulatedCredits,
      totalLearnersCount: learners.length,
      activeLearnersCount,
      learners,
    };
  }, [roomStats, liveLearnerEscrows, hostAccumulatedCredits, remoteParticipants]);

  // Dọn dẹp và dừng mọi luồng Mic/Cam khi unmount trang (điều hướng ra trang khác)
  useEffect(() => {
    return () => {
      disconnect();
    };
  }, [disconnect]);

  // Tạo stream xem trước từ camera của localParticipant nếu có
  const localCameraStream = useMemo(() => {
    const track = localParticipant?.getTrackPublication(Track.Source.Camera)?.track?.mediaStreamTrack;
    return track ? new MediaStream([track]) : undefined;
  }, [localParticipant, isCameraEnabled]);

  // 4. Whiteboard
  const {
    elements: whiteboardElements,
    currentTool,
    currentColor,
    currentWidth,
    isWhiteboardOpen,
    setCurrentTool,
    setCurrentColor,
    setCurrentWidth,
    setIsWhiteboardOpen,
    addElement: addWhiteboardElement,
    clearBoard: clearWhiteboard,
    undo: undoWhiteboard,
    handleRemoteUpdate: handleRemoteWhiteboardUpdate,
  } = useWhiteboard((payload) => {
    socketHelper.sendWhiteboardDraw(payload);
  });

  // 5. Socket.IO Real-time Helper
  const socketHelper = useSessionSocket({
    roomId: hasJoinedRoom ? tokenData?.roomId : undefined,
    userId: authUser?.id,
    role: tokenData?.role,
    displayName,
    onNewMessage: (msg) => {
      addMessage(msg);
    },
    onWhiteboardUpdate: (data) => {
      handleRemoteWhiteboardUpdate(data);
    },
    onEscrowMeteringUpdate: (data) => {
      if (isHost) {
        if (data.connectionStatus === 'DISCONNECTED') {
          setLiveLearnerEscrows((prev) => {
            const next = { ...prev };
            delete next[data.userId];
            return next;
          });
          refetchStats();
        } else {
          setLiveLearnerEscrows((prev) => ({
            ...prev,
            [data.userId]: {
              activeSeconds: data.activeSeconds ?? 0,
              paidSeconds: data.paidSeconds ?? 0,
              credits: data.credits ?? 0,
            },
          }));
        }
      }
    },
    onUserLeftRoom: (data) => {
      if (isHost && data.userId) {
        setLiveLearnerEscrows((prev) => {
          const next = { ...prev };
          delete next[data.userId];
          return next;
        });
        refetchStats();
      }
    },
    onParticipantMuted: (evt) => {
      if (
        (evt.userId === authUser?.id || evt.participantId === authUser?.id) &&
        evt.isMuted
      ) {
        setMicrophoneEnabled(false);
        toast.info('Chủ phòng (Host) đã tắt micro của bạn.');
      }
    },
    onParticipantKicked: (evt) => {
      if (evt.userId === authUser?.id) {
        toast.error('Bạn đã bị mời ra khỏi phòng học nhóm.');
        disconnect();
        navigate('/manage/group-sessions');
      }
    },
    onParticipantBlocked: (evt) => {
      if (evt.userId === authUser?.id) {
        toast.error(
          evt.reason
            ? `Bạn đã bị chủ phòng chặn vĩnh viễn: ${evt.reason}`
            : 'Bạn đã bị chủ phòng chặn vĩnh viễn khỏi phòng học này do vi phạm quy chế.',
        );
        disconnect();
        navigate('/manage/group-sessions');
      }
    },
    onHostPresenceChanged: (evt) => {
      setSocketHostPresent(evt.isHostPresent);
      if (evt.isHostPresent) {
        // Chỉ thông báo cho học viên và CHỈ KHI trước đó Host thực sự bị ngắt kết nối
        if (!isHost && hostDisconnectedAtRef.current !== null) {
          toast.success('Chủ phòng đã trở lại! Buổi học tiếp tục.');
        }
        hostDisconnectedAtRef.current = null;
        setHostAbsentSecondsRemaining(300);
      } else {
        if (!isHost) {
          toast.warning(
            'Chủ phòng tạm vắng mặt',
            'Thời gian tính phí đã tạm dừng. Phòng sẽ tự đóng sau 5 phút nếu chủ phòng không quay lại.',
          );
        }
        if (evt.absentSince) {
          const absentMs = new Date(evt.absentSince).getTime();
          hostDisconnectedAtRef.current = absentMs;
          const elapsed = Math.floor((Date.now() - absentMs) / 1000);
          setHostAbsentSecondsRemaining(Math.max(0, 300 - elapsed));
        } else if (evt.killCountdownSeconds) {
          hostDisconnectedAtRef.current = Date.now() - (300 - evt.killCountdownSeconds) * 1000;
          setHostAbsentSecondsRemaining(evt.killCountdownSeconds);
        } else {
          hostDisconnectedAtRef.current = Date.now();
          setHostAbsentSecondsRemaining(300);
        }
      }
    },
    onRoomClosed: (evt) => {
      disconnect();
      navigate('/manage/group-sessions', {
        replace: true,
        state: {
          sessionEnded: {
            creditsTransferred: heartbeatRef.current.totalCreditsCharged,
            isHost: false,
            roomId: tokenData?.roomId || roomId,
            sessionType: 'GROUP',
            mentorId: tokenData?.mentorId,
            mentorName: tokenData?.mentorName || 'Người hướng dẫn',
            mentorAvatar: tokenData?.mentorAvatar,
            durationFormatted: heartbeatRef.current.durationFormatted,
            title: 'Phòng học đã kết thúc',
            description: evt.message || 'Phòng học nhóm đã tự động đóng do chủ phòng vắng mặt quá 5 phút.',
          },
        },
      });
    },
  });

  // Kiểm tra sự hiện diện của Chủ phòng (Mentor)
  const isHostPresent = useMemo(() => {
    if (isHost) return true;
    if (!tokenData) return true;

    // 1. Socket presence là nguồn sự kiện cập nhật thời gian thực
    if (socketHostPresent !== null) {
      return socketHostPresent;
    }

    // 2. Dữ liệu từ session API khi vừa join phòng
    if (tokenData.isHostPresent !== undefined) {
      return tokenData.isHostPresent;
    }

    // 3. Mặc định là true khi đang kết nối, không tự ý hiện banner vắng mặt
    return true;
  }, [isHost, tokenData, socketHostPresent]);

  // Bộ đếm ngược 5 phút (300 giây) tự động giải tán phòng khi Host vắng mặt
  useEffect(() => {
    if (isHost || isHostPresent) return;

    const timer = setInterval(() => {
      setHostAbsentSecondsRemaining((prev) => {
        let remaining = prev - 1;
        if (hostDisconnectedAtRef.current) {
          const elapsed = Math.floor((Date.now() - hostDisconnectedAtRef.current) / 1000);
          remaining = Math.max(0, 300 - elapsed);
        }

        if (remaining <= 0) {
          clearInterval(timer);
          disconnect();
          navigate('/manage/group-sessions', {
            replace: true,
            state: {
              sessionEnded: {
                creditsTransferred: isDisputedRef.current ? 0 : heartbeatRef.current.totalCreditsCharged,
                escrowFrozen: isDisputedRef.current,
                isHost: false,
                roomId: tokenData?.roomId || roomId,
                sessionType: 'GROUP',
                mentorId: tokenData?.mentorId,
                mentorName: tokenData?.mentorName || 'Người hướng dẫn',
                mentorAvatar: tokenData?.mentorAvatar,
                durationFormatted: heartbeatRef.current.durationFormatted,
                title: 'Phòng học nhóm đã kết thúc',
                description:
                  'Chủ phòng (Mentor) đã vắng mặt quá 5 phút. Buổi học đã tự động đóng để đảm bảo quyền lợi và không trừ credit của bạn.',
              },
            },
          });
          return 0;
        }
        return remaining;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [isHost, isHostPresent, disconnect, navigate, tokenData, roomId]);

  // 7. Session Billing Timer Hook (Optimistic Metering)
  // Khi isHostPresent = false hoặc khi đang ở phòng chờ, đồng hồ ĐÓNG BĂNG, không tăng giây và không trừ credit
  const heartbeatHelper = useHeartbeat({
    roomId: tokenData?.roomId,
    isGroupRoom: true,
    isLearner: tokenData?.role === 'LEARNER',
    isFrozen: !hasJoinedRoom || !isHostPresent,
    initialBalance:
      tokenData?.availableBalance ??
      (authUser as any)?.wallet?.availableBalance ??
      0,
    initialActiveSeconds: tokenData?.activeSeconds ?? 0,
    initialCreditsCharged: tokenData?.creditsCharged ?? 0,
    onTick: (data) => {
      socketHelper.sendMeteringTick(data.activeSeconds, data.paidSeconds, data.credits);
    },
    onInsufficientBalance: () => {
      disconnect();
      navigate('/manage/wallet');
    },
  });

  useEffect(() => {
    heartbeatRef.current = {
      totalCreditsCharged: heartbeatHelper.totalCreditsCharged,
      durationFormatted: heartbeatHelper.durationFormatted,
    };
  }, [heartbeatHelper.totalCreditsCharged, heartbeatHelper.durationFormatted]);

  // 8. Leave Group Call (Learners & Host Temporary Leave)
  const handleConfirmLeave = useCallback(async () => {
    setIsLeaveModalOpen(false);
    if (roomId) {
      try {
        await leaveGroup(roomId).unwrap();
      } catch (err) {
        console.error('Error leaving group room:', err);
      }
    }
    disconnect();
    if (!isHost) {
      navigate('/manage/group-sessions', {
        replace: true,
        state: {
          sessionEnded: {
            creditsTransferred: heartbeatHelper.totalCreditsCharged,
            isHost: false,
            roomId: tokenData?.roomId || roomId,
            sessionType: 'GROUP',
            mentorId: tokenData?.mentorId,
            mentorName: tokenData?.mentorName || 'Người hướng dẫn',
            mentorAvatar: tokenData?.mentorAvatar,
            durationFormatted: heartbeatHelper.durationFormatted,
          },
        },
      });
    } else {
      navigate('/manage/group-sessions');
    }
  }, [roomId, leaveGroup, disconnect, navigate, isHost, heartbeatHelper, tokenData]);

  const handleLeaveClick = useCallback(() => {
    if (isHost) {
      setIsLeaveModalOpen(true);
    } else {
      handleConfirmLeave();
    }
  }, [isHost, handleConfirmLeave]);

  // 9. Close Group Call (Host permanently closes room for everyone)
  const handleCloseRoomClick = useCallback(() => {
    setIsCloseModalOpen(true);
  }, []);

  const handleConfirmCloseRoom = useCallback(async () => {
    if (!roomId) return;
    let frozen = isDisputed || Boolean(roomStats?.isDisputed);
    let transferred = hostAccumulatedCredits;
    try {
      const closeRes = await closeGroupRoom(roomId).unwrap();
      frozen = Boolean(closeRes?.escrowFrozen || closeRes?.status === 'DISPUTED' || frozen);
      if (typeof closeRes?.creditsTransferred === 'number') {
        transferred = closeRes.creditsTransferred;
      }
      // Phát tín hiệu đóng phòng ngay qua LiveKit WebRTC DataChannel để toàn bộ học viên bị out tức thì
      await publishControlEvent({
        action: 'ROOM_CLOSED',
        message: frozen
          ? 'Chủ phòng đã kết thúc phòng học nhóm. Quỹ Credit đang được tạm giữ chờ Kiểm duyệt viên xử lý.'
          : 'Chủ phòng đã kết thúc phòng học nhóm.',
      });
      toast.success(
        frozen
          ? 'Đã đóng phòng. Quỹ Credit đang được tạm giữ chờ Kiểm duyệt viên xử lý.'
          : 'Đã đóng phòng học nhóm thành công.',
      );
    } catch (err) {
      console.error('Error closing group room:', err);
      toast.error('Không thể đóng phòng học, vui lòng thử lại.');
    } finally {
      setIsCloseModalOpen(false);
      disconnect();
      navigate('/manage/group-sessions', {
        replace: true,
        state: {
          sessionEnded: {
            creditsTransferred: frozen ? 0 : transferred,
            escrowFrozen: frozen,
            isHost: true,
            roomId: tokenData?.roomId || roomId,
            sessionType: 'GROUP',
            durationFormatted: heartbeatHelper.durationFormatted,
            title: 'Buổi học nhóm đã kết thúc',
            description: frozen
              ? 'Phòng học đã đóng. Quỹ Credit đang được tạm giữ chờ Kiểm duyệt viên xem xét báo cáo.'
              : 'Bạn đã đóng phòng học nhóm thành công.',
          },
        },
      });
    }
  }, [roomId, isDisputed, roomStats?.isDisputed, publishControlEvent, closeGroupRoom, disconnect, navigate, hostAccumulatedCredits, tokenData, heartbeatHelper]);

  // Loading Screen (Chỉ hiển thị khi người dùng đã bấm tham gia hoặc autoJoin)
  if (isJoining && hasJoinedRoom) {
    return (
      <div className="fixed inset-0 w-full h-full bg-slate-50 flex flex-col items-center justify-center text-center p-6 select-none animate-in fade-in duration-200 z-50">
        <div className="w-16 h-16 rounded-3xl bg-primary-50 border border-primary-200/80 flex items-center justify-center mb-4 shadow-sm">
          <Loader2 className="w-8 h-8 text-primary-600 animate-spin" />
        </div>
        <h2 className="text-base font-bold text-slate-800">Đang vào phòng học nhóm...</h2>
        <p className="text-xs text-slate-500 mt-1 max-w-sm font-medium">
          Đang kết nối luồng WebRTC và kiểm tra trạng thái số dư ví...
        </p>
      </div>
    );
  }

  // Preview Error Screen (Lỗi khi tải thông tin xem trước phòng chờ)
  if (!hasJoinedRoom && previewError) {
    const errorMessage =
      (previewError as any)?.data?.message || 'Không thể xem thông tin phòng học nhóm này.';
    return (
      <div className="fixed inset-0 w-full h-full bg-slate-50 flex flex-col items-center justify-center text-center p-6 select-none z-50">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-3xl p-8 space-y-4 shadow-xl">
          <div className="w-14 h-14 rounded-2xl bg-rose-50 border border-rose-200/80 flex items-center justify-center mx-auto text-rose-500">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-800">Không thể vào phòng học</h2>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed font-medium">{errorMessage}</p>
          </div>
          <button
            onClick={() => navigate('/manage/group-sessions')}
            className="w-full py-2.5 px-4 bg-primary-700 hover:bg-primary-800 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-xs cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Quay lại danh sách phòng</span>
          </button>
        </div>
      </div>
    );
  }

  // Join Error Screen
  if (hasJoinedRoom && joinError) {
    const errorMessage =
      (joinError as any)?.data?.message || 'Không thể tham gia phòng học nhóm này.';
    return (
      <div className="fixed inset-0 w-full h-full bg-slate-50 flex flex-col items-center justify-center text-center p-6 select-none z-50">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-3xl p-8 space-y-4 shadow-xl">
          <div className="w-14 h-14 rounded-2xl bg-rose-50 border border-rose-200/80 flex items-center justify-center mx-auto text-rose-500">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-800">Lỗi tham gia phòng nhóm</h2>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed font-medium">{errorMessage}</p>
          </div>
          <button
            onClick={() => {
              setHasJoinedRoom(false);
              navigate('/manage/group-sessions');
            }}
            className="w-full py-2.5 px-4 bg-primary-700 hover:bg-primary-800 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-xs cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Quay lại danh sách phòng</span>
          </button>
        </div>
      </div>
    );
  }

  // ════════════════════════════════════════════════════════════
  // PRE-JOIN WAITING LOBBY (Google Meet / Zoom style)
  // ════════════════════════════════════════════════════════════
  if (!hasJoinedRoom) {
    return (
      <PreJoinLobby
        title={previewData?.title || tokenData?.title || 'Lớp học nhóm trực tuyến'}
        roomType="GROUP"
        currentUser={{
          name: displayName,
          avatar: avatarUrl,
          role: previewData?.role || tokenData?.role || (isHost ? 'MENTOR' : 'LEARNER'),
        }}
        partnerInfo={
          !isHost && (previewData?.mentorName || tokenData?.mentorName)
            ? {
                name: previewData?.mentorName || tokenData?.mentorName || 'Người hướng dẫn',
                avatar: previewData?.mentorAvatar || tokenData?.mentorAvatar,
                role: 'MENTOR',
              }
            : undefined
        }
        sessionMeta={{
          category: previewData?.category || tokenData?.category,
          skills: previewData?.skills,
          activeParticipants:
            previewData?.currentParticipants ??
            tokenData?.currentParticipants ??
            (isHost ? 0 : isHostPresent ? 1 : 0),
          isFreeTier: true,
        }}
        isLoading={isLoadingPreview}
        isJoining={isJoining}
        onJoin={async (settings) => {
          setPreJoinSettings(settings);
          if (roomId) {
            try {
              await joinGroup(roomId).unwrap();
              setHasJoinedRoom(true);
            } catch (err: any) {
              console.error('Join group error:', err);
              toast.error(err?.data?.message || 'Không thể tham gia phòng học nhóm.');
            }
          }
        }}
        onBack={() => {
          navigate('/manage/group-sessions');
        }}
      />
    );
  }

  return (
    <div className="fixed inset-0 w-full h-full bg-slate-100 flex flex-col overflow-hidden select-none z-40">
      {/* 1. Header */}
      <SessionHeader
        title="Phòng học nhóm trực tuyến"
        roomType="GROUP"
        participantCount={1 + remoteParticipants.length}
        isHost={isHost}
        hostAccumulatedCredits={hostAccumulatedCredits}
        onOpenEscrowModal={() => {
          refetchStats();
          setIsEscrowModalOpen(true);
        }}
        currentBalance={
          tokenData?.role === 'LEARNER'
            ? (heartbeatHelper.currentBalance ?? tokenData.availableBalance)
            : undefined
        }
        freeSecondsRemaining={
          tokenData?.role === 'LEARNER'
            ? heartbeatHelper.freeSecondsRemaining
            : undefined
        }
        paidSeconds={
          tokenData?.role === 'LEARNER'
            ? heartbeatHelper.paidSeconds
            : undefined
        }
        totalCreditsCharged={
          tokenData?.role === 'LEARNER'
            ? heartbeatHelper.totalCreditsCharged
            : undefined
        }
        onLeave={handleLeaveClick}
      />

      {isDisputed && (
        <div className="w-full bg-amber-50 border-b border-amber-200 px-4 py-2 flex items-center justify-center gap-2 text-xs font-medium text-amber-800 shrink-0 select-none z-20">
          <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
          <span>
            Phòng học nhóm đang có báo cáo vi phạm — Khi kết thúc, toàn bộ quỹ Credit sẽ được tạm giữ chờ Kiểm duyệt viên xử lý.
          </span>
        </div>
      )}

      {/* Banner Đóng băng thời gian khi Chủ phòng vắng mặt */}
      {!isHost && !isHostPresent && (
        <div className="w-full bg-amber-50/90 border-b border-amber-200/90 px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0 select-none z-20 transition-all">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-full bg-amber-100 border border-amber-200 flex items-center justify-center text-amber-700 shrink-0">
              <PauseCircle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-800 text-xs sm:text-sm">Thời gian đang tạm dừng</span>
                <span className="px-2 py-0.5 rounded-full bg-amber-100 border border-amber-200 text-[11px] font-semibold text-amber-800">
                  Tạm dừng tính phí
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-slate-600 mt-0.5">
                Chủ phòng (Mentor) đang tạm vắng mặt. Hệ thống không trừ credit của bạn trong thời gian này.
              </p>
            </div>
          </div>

          <div
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-full border shadow-2xs transition-colors shrink-0 ${
              hostAbsentSecondsRemaining <= 60
                ? 'bg-rose-50 border-rose-200 text-rose-700'
                : 'bg-white border-amber-200 text-slate-700'
            }`}
          >
            <Clock
              className={`w-3.5 h-3.5 shrink-0 ${
                hostAbsentSecondsRemaining <= 60 ? 'text-rose-600 animate-pulse' : 'text-amber-600'
              }`}
            />
            <span className="text-xs font-medium">Tự động hủy phòng sau:</span>
            <span
              className={`font-mono text-xs font-bold tracking-wide ${
                hostAbsentSecondsRemaining <= 60 ? 'text-rose-700' : 'text-amber-800'
              }`}
            >
              {String(Math.floor(hostAbsentSecondsRemaining / 60)).padStart(2, '0')}:
              {String(hostAbsentSecondsRemaining % 60).padStart(2, '0')}
            </span>
          </div>
        </div>
      )}

      {/* 2. Main Content Area */}
      <main className="flex-1 relative flex overflow-hidden">
        <div className="flex-1 relative h-full flex flex-col items-center justify-center p-2 pb-24 md:pb-28">
          {screenShareTrack ? (
            /* Screen Share Spotlight */
            <div className="w-full h-full max-w-7xl mx-auto">
              <ScreenShareView
                screenTrack={screenShareTrack.track}
                participantIdentity={screenShareTrack.participantIdentity}
                participantName={
                  screenShareTrack.participantIdentity === authUser?.id
                    ? displayName
                    : screenShareTrack.participantName
                }
              />
            </div>
          ) : (
            /* Group Video Grid */
            <VideoGrid
              localParticipant={localParticipant}
              remoteParticipants={remoteParticipants}
              activeSpeakers={activeSpeakers}
              mentorId={tokenData?.mentorId}
              currentUserId={authUser?.id}
              is1on1={false}
              onMuteParticipant={(id) => {
                publishControlEvent({ action: 'MUTE_MIC', targetUserId: id });
                if (tokenData?.roomId || roomId) {
                  muteParticipantApi({ roomId: tokenData?.roomId || roomId || '', participantId: id, isMuted: true }).catch(() => {});
                }
                socketHelper.muteParticipant(id, true);
                toast.success('Đã tắt micro của thành viên');
              }}
              onKickParticipant={(id) => {
                publishControlEvent({ action: 'KICK', targetUserId: id, reason: 'Vi phạm quy định' });
                if (tokenData?.roomId || roomId) {
                  kickParticipantApi({ roomId: tokenData?.roomId || roomId || '', participantId: id, reason: 'Vi phạm quy định' }).catch(() => {});
                }
                socketHelper.kickParticipant(id, 'Vi phạm quy định');
                toast.success('Đã mời thành viên ra khỏi phòng');
              }}
            />
          )}
        </div>

        {/* Chat Sidebar */}
        <InRoomChatPanel
          isOpen={isChatOpen}
          roomId={tokenData?.roomId || roomId}
          messages={messages}
          currentUserId={authUser?.id}
          onClose={closeChat}
          onSendMessage={(content, attachmentUrl, attachmentName, attachmentAsset) => {
            const newMsg: InRoomChatMessage = {
              id: `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              roomId: tokenData?.roomId || roomId || '',
              senderId: authUser?.id || '',
              senderName: displayName,
              senderAvatar: avatarUrl,
              content: content || (attachmentName ? `Đã gửi tệp: ${attachmentName}` : ''),
              attachmentUrl,
              attachmentName,
              sentAt: new Date().toISOString(),
            };
            addMessage(newMsg);
            publishChatMessage(newMsg);
            socketHelper.sendMessage(
              content,
              displayName,
              avatarUrl,
              attachmentUrl,
              attachmentName,
              attachmentAsset?.publicId,
              attachmentAsset?.resourceType,
            );
          }}
        />

        {/* Participants Sidebar */}
        <InRoomParticipantsPanel
          isOpen={isParticipantsOpen}
          onClose={() => setIsParticipantsOpen(false)}
          localParticipant={localParticipant}
          remoteParticipants={remoteParticipants}
          mentorId={tokenData?.mentorId}
          currentUserId={authUser?.id}
          currentUserDisplayName={displayName}
          currentUserAvatarUrl={avatarUrl}
          roomStats={mergedStats || undefined}
          onMuteParticipant={(id) => {
            publishControlEvent({ action: 'MUTE_MIC', targetUserId: id });
            if (tokenData?.roomId || roomId) {
              muteParticipantApi({ roomId: tokenData?.roomId || roomId || '', participantId: id, isMuted: true }).catch(() => {});
            }
            socketHelper.muteParticipant(id, true);
            toast.success('Đã tắt micro của thành viên');
          }}
          onMuteCameraParticipant={(id) => {
            publishControlEvent({ action: 'MUTE_CAMERA', targetUserId: id });
            toast.success('Đã tắt camera của thành viên');
          }}
          onStopScreenShareParticipant={(id) => {
            publishControlEvent({ action: 'STOP_SCREEN_SHARE', targetUserId: id });
            toast.success('Đã tắt chia sẻ màn hình của thành viên');
          }}
          onKickParticipant={async (id, reason) => {
            const activeRoomId = tokenData?.roomId || roomId || '';
            if (activeRoomId) {
              try {
                await kickParticipantApi({ roomId: activeRoomId, participantId: id, reason }).unwrap();
              } catch (err) {
                console.error('kickParticipantApi failed:', err);
              }
            }
            publishControlEvent({ action: 'KICK', targetUserId: id, reason });
            socketHelper.kickParticipant(id, reason);
            toast.success('Đã mời thành viên ra khỏi phòng');
          }}
          onBlockParticipant={async (id, reason) => {
            const activeRoomId = tokenData?.roomId || roomId || '';
            if (activeRoomId) {
              try {
                await blockParticipantApi({ roomId: activeRoomId, participantId: id, reason }).unwrap();
              } catch (err) {
                console.error('blockParticipantApi failed:', err);
                toast.error('Không thể lưu lệnh cấm lên máy chủ. Vui lòng thử lại.');
                return;
              }
            }
            publishControlEvent({ action: 'BLOCK', targetUserId: id, reason });
            socketHelper.blockParticipant(id, reason);
            toast.success('Đã cấm vĩnh viễn thành viên khỏi phòng học');
          }}
          onReportParticipant={(id, name) => {
            setReportTarget({ userId: id, userName: name || 'Học viên' });
            setIsReportOpen(true);
          }}
        />
      </main>

      {/* 3. Controls Bar */}
      <SessionControlsBar
        isMicEnabled={isMicEnabled}
        isCameraEnabled={isCameraEnabled}
        isScreenSharing={isScreenSharing}
        isChatOpen={isChatOpen}
        isParticipantsOpen={isParticipantsOpen}
        isWhiteboardOpen={isWhiteboardOpen}
        unreadCount={unreadCount}
        isHost={isHost}
        participantCount={1 + remoteParticipants.length}
        onOpenParticipants={() => {
          setIsParticipantsOpen((prev) => {
            const next = !prev;
            if (next) {
              closeChat();
            }
            return next;
          });
        }}
        onToggleMic={toggleMicrophone}
        onToggleCamera={toggleCamera}
        onToggleScreenShare={toggleScreenShare}
        onToggleChat={() => {
          if (!isChatOpen) {
            setIsParticipantsOpen(false);
          }
          toggleChat();
        }}
        onToggleWhiteboard={() => setIsWhiteboardOpen((prev) => !prev)}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onReport={!isHost ? () => setIsReportOpen(true) : undefined}
        onLeave={handleLeaveClick}
        onCloseRoom={handleCloseRoomClick}
      />

      {/* 4. Whiteboard Modal */}
      <WhiteboardModal
        isOpen={isWhiteboardOpen}
        elements={whiteboardElements}
        currentTool={currentTool}
        currentColor={currentColor}
        currentWidth={currentWidth}
        onClose={() => setIsWhiteboardOpen(false)}
        onToolChange={setCurrentTool}
        onColorChange={setCurrentColor}
        onWidthChange={setCurrentWidth}
        onAddElement={addWhiteboardElement}
        onClear={clearWhiteboard}
        onUndo={undoWhiteboard}
      />

      {/* 5. Settings Modal */}
      <DeviceSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        currentAudioDeviceId={preJoinSettings.audioDeviceId}
        currentVideoDeviceId={preJoinSettings.videoDeviceId}
        onSelectAudioDevice={switchAudioDevice}
        onSelectVideoDevice={switchVideoDevice}
        previewStream={localCameraStream}
      />

      {/* 6. Violation Report Modal */}
      <ReportViolationModal
        isOpen={isReportOpen}
        onClose={() => {
          setIsReportOpen(false);
          setReportTarget(null);
        }}
        targetUserId={reportTarget?.userId || tokenData?.mentorId || ''}
        targetUserName={reportTarget?.userName || (isHost ? 'Học viên' : 'Chủ phòng (Mentor)')}
        targetRole={isHost ? 'LEARNER' : 'MENTOR'}
        targetType="SESSION"
        targetId={roomId}
        initialFiles={reportTarget?.initialFiles}
        onSuccess={() => {
          const reportedId = reportTarget?.userId || tokenData?.mentorId || '';
          const isReportingMentor = !isHost && Boolean(tokenData?.mentorId) && reportedId === tokenData?.mentorId;
          if (isReportingMentor) {
            setIsDisputed(true);
            isDisputedRef.current = true;
            toast.success(
              'Báo cáo vi phạm đã được gửi. Khi phòng kết thúc, quỹ Credit sẽ được tạm giữ cho đến khi Kiểm duyệt viên xử lý.',
            );
          } else {
            toast.success('Báo cáo vi phạm đã được gửi đến ban kiểm duyệt.');
          }
          setIsReportOpen(false);
          setReportTarget(null);
        }}
      />

      {/* 7. Host Leave Confirmation Modal */}
      <Modal
        isOpen={isLeaveModalOpen}
        onClose={() => setIsLeaveModalOpen(false)}
        size="sm"
        title={
          <div className="flex items-center gap-2.5 text-slate-800">
            <div className="p-2 rounded-full bg-amber-50 text-amber-600">
              <LogOut className="w-5 h-5" />
            </div>
            <span>Tạm rời phòng học?</span>
          </div>
        }
      >
        <div className="space-y-4 pt-1">
          <p className="text-xs text-slate-600 leading-relaxed">
            Bạn đang là <strong className="text-slate-900">Chủ phòng (Host)</strong>. Khi bạn rời đi mà không đóng phòng, phòng học sẽ tiếp tục duy trì và tạm đóng băng tính phí trong tối đa <strong className="text-amber-700">5 phút</strong> chờ bạn quay lại.
          </p>
          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsLeaveModalOpen(false)}
              className="text-xs"
            >
              Ở lại
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleConfirmLeave}
              className="bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold"
            >
              Rời phòng
            </Button>
          </div>
        </div>
      </Modal>

      {/* 8. Host Close Room Confirmation Modal */}
      <Modal
        isOpen={isCloseModalOpen}
        onClose={() => setIsCloseModalOpen(false)}
        size="sm"
        title={
          <div className="flex items-center gap-2.5 text-slate-800">
            <div className="p-2 rounded-full bg-rose-50 text-rose-600">
              <Power className="w-5 h-5" />
            </div>
            <span>Đóng phòng học nhóm?</span>
          </div>
        }
      >
        <div className="space-y-4 pt-1">
          <p className="text-xs text-slate-600 leading-relaxed">
            Hành động này sẽ <strong className="text-slate-900">kết thúc hoàn toàn buổi học</strong> cho tất cả học viên trong phòng, quyết toán quỹ tạm giữ và giải tán phòng.
          </p>
          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setIsCloseModalOpen(false)}
              disabled={isClosingRoom}
              className="text-xs"
            >
              Hủy
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleConfirmCloseRoom}
              disabled={isClosingRoom}
              className="bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold min-w-[110px]"
            >
              {isClosingRoom ? 'Đang đóng...' : 'Xác nhận đóng'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* 9. Group Escrow & Participant Breakdown Modal (Host) */}
      <GroupEscrowModal
        isOpen={isEscrowModalOpen}
        onClose={() => setIsEscrowModalOpen(false)}
        stats={mergedStats}
        isLoading={isLoadingStats}
        onRefresh={refetchStats}
      />
    </div>
  );
};
