import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Room,
  RoomEvent,
  Track,
  RemoteParticipant,
  LocalParticipant,
  RemoteTrackPublication,
  RemoteTrack,
  ConnectionState,
} from 'livekit-client';
import { toast } from '@/shared/utils';
import type { InRoomChatMessage } from '../types';

export interface HostControlEvent {
  action: 'MUTE_MIC' | 'MUTE_CAMERA' | 'STOP_SCREEN_SHARE' | 'KICK' | 'BLOCK' | 'ROOM_CLOSED';
  targetUserId?: string;
  reason?: string;
  message?: string;
}

export interface UseLiveKitRoomProps {
  wsUrl?: string;
  token?: string;
  autoConnect?: boolean;
  initialMicEnabled?: boolean;
  initialCameraEnabled?: boolean;
  preferredAudioDeviceId?: string;
  preferredVideoDeviceId?: string;
  onDisconnected?: () => void;
  onDataReceived?: (msg: InRoomChatMessage) => void;
  onHostControlEvent?: (evt: HostControlEvent) => void;
  onParticipantConnected?: (participant: RemoteParticipant) => void;
  onParticipantDisconnected?: (participant: RemoteParticipant) => void;
}

export const useLiveKitRoom = ({
  wsUrl,
  token,
  autoConnect = true,
  initialMicEnabled = true,
  initialCameraEnabled = true,
  preferredAudioDeviceId,
  preferredVideoDeviceId,
  onDisconnected,
  onDataReceived,
  onHostControlEvent,
  onParticipantConnected,
  onParticipantDisconnected,
}: UseLiveKitRoomProps) => {
  const roomRef = useRef<Room | null>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>(
    ConnectionState.Disconnected,
  );
  const [isConnecting, setIsConnecting] = useState(false);
  const [isConnected, setIsConnected] = useState(false);

  const onDataReceivedRef = useRef(onDataReceived);
  const onHostControlEventRef = useRef(onHostControlEvent);
  useEffect(() => {
    onDataReceivedRef.current = onDataReceived;
    onHostControlEventRef.current = onHostControlEvent;
  }, [onDataReceived, onHostControlEvent]);

  // Local Media States
  const [isMicEnabled, setIsMicEnabled] = useState(initialMicEnabled);
  const [isCameraEnabled, setIsCameraEnabled] = useState(initialCameraEnabled);
  const [isScreenSharing, setIsScreenSharing] = useState(false);

  // Participants & Tracks
  const [localParticipant, setLocalParticipant] = useState<LocalParticipant | null>(null);
  const [remoteParticipants, setRemoteParticipants] = useState<RemoteParticipant[]>([]);
  const [activeSpeakers, setActiveSpeakers] = useState<string[]>([]);
  const [screenShareTrack, setScreenShareTrack] = useState<{
    participantIdentity: string;
    participantName: string;
    track: Track;
  } | null>(null);

  // Initialize Room & Event Handlers
  useEffect(() => {
    if (!wsUrl || !token || !autoConnect) return;

    let isMounted = true;
    const currentRoom = new Room({
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: {
        resolution: { width: 1280, height: 720, frameRate: 30 },
      },
    });

    roomRef.current = currentRoom;
    setRoom(currentRoom);
    setIsConnecting(true);

    const updateParticipants = () => {
      if (!isMounted) return;
      setRemoteParticipants(Array.from(currentRoom.remoteParticipants.values()));
      setLocalParticipant(currentRoom.localParticipant);
    };

    // Setup Listeners
    currentRoom
      .on(RoomEvent.ConnectionStateChanged, (state) => {
        if (!isMounted) return;
        setConnectionState(state);
        setIsConnected(state === ConnectionState.Connected);
        setIsConnecting(state === ConnectionState.Connecting);
      })
      .on(RoomEvent.Connected, async () => {
        if (!isMounted) return;
        setIsConnected(true);
        setIsConnecting(false);
        setLocalParticipant(currentRoom.localParticipant);
        updateParticipants();

        // Switch preferred devices if provided AND device is enabled
        if (preferredAudioDeviceId && initialMicEnabled) {
          try {
            await currentRoom.switchActiveDevice('audioinput', preferredAudioDeviceId);
          } catch (err) {
            console.warn('Could not switch to preferred audio device:', err);
          }
        }
        if (preferredVideoDeviceId && initialCameraEnabled) {
          try {
            await currentRoom.switchActiveDevice('videoinput', preferredVideoDeviceId);
          } catch (err) {
            console.warn('Could not switch to preferred video device:', err);
          }
        }

        // Enable / disable camera according to initial user choice
        if (initialCameraEnabled) {
          try {
            await currentRoom.localParticipant.setCameraEnabled(true);
            setIsCameraEnabled(true);
          } catch (err: any) {
            console.warn('Could not enable initial camera:', err);
            setIsCameraEnabled(false);
          }
        } else {
          setIsCameraEnabled(false);
        }

        // Enable / disable microphone according to initial user choice
        if (initialMicEnabled) {
          try {
            await currentRoom.localParticipant.setMicrophoneEnabled(true);
            setIsMicEnabled(true);
          } catch (err: any) {
            console.warn('Could not enable initial microphone:', err);
            setIsMicEnabled(false);
          }
        } else {
          setIsMicEnabled(false);
        }

        updateParticipants();

        // Check if any remote participant is already sharing their screen
        for (const rp of currentRoom.remoteParticipants.values()) {
          const existingSharePub = rp.getTrackPublication(Track.Source.ScreenShare);
          if (existingSharePub?.track) {
            setScreenShareTrack({
              participantIdentity: rp.identity,
              participantName: rp.name || rp.identity,
              track: existingSharePub.track,
            });
            break;
          }
        }
      })
      .on(RoomEvent.Disconnected, () => {
        if (!isMounted) return;
        setIsConnected(false);
        setIsConnecting(false);
        setScreenShareTrack(null);
        if (onDisconnected) onDisconnected();
      })
      .on(RoomEvent.ParticipantConnected, (participant) => {
        toast.info(`${participant.name || 'Người tham gia'} đã vào phòng.`);
        updateParticipants();
        onParticipantConnected?.(participant);
      })
      .on(RoomEvent.ParticipantDisconnected, (participant) => {
        toast.info(`${participant.name || 'Người tham gia'} đã rời phòng.`);
        setScreenShareTrack((prev) =>
          prev?.participantIdentity === participant.identity ? null : prev,
        );
        updateParticipants();
        onParticipantDisconnected?.(participant);
      })
      .on(RoomEvent.TrackMuted, () => {
        if (!isMounted) return;
        updateParticipants();
      })
      .on(RoomEvent.TrackUnmuted, () => {
        if (!isMounted) return;
        updateParticipants();
      })
      .on(
        RoomEvent.TrackSubscribed,
        (track: RemoteTrack, _publication: RemoteTrackPublication, participant: RemoteParticipant) => {
          updateParticipants();
          if (track.source === Track.Source.ScreenShare) {
            const sharerName = participant.name || participant.identity;
            // Enforce single active screen share: automatically stop local screen share if another user starts sharing
            if (currentRoom.localParticipant?.isScreenShareEnabled) {
              currentRoom.localParticipant
                .setScreenShareEnabled(false)
                .catch((err) => console.warn('Failed to auto-stop local screen share:', err));
              setIsScreenSharing(false);
              toast.info(`${sharerName} đang chia sẻ màn hình. Chia sẻ của bạn đã tự động tắt.`);
            }
            setScreenShareTrack({
              participantIdentity: participant.identity,
              participantName: sharerName,
              track,
            });
          }
        },
      )
      .on(
        RoomEvent.TrackUnsubscribed,
        (track: RemoteTrack, _pub: RemoteTrackPublication, participant: RemoteParticipant) => {
          updateParticipants();
          if (track.source === Track.Source.ScreenShare) {
            setScreenShareTrack((prev) =>
              prev?.participantIdentity === participant.identity ? null : prev,
            );
          }
        },
      )
      .on(RoomEvent.ActiveSpeakersChanged, (speakers) => {
        if (!isMounted) return;
        setActiveSpeakers(speakers.map((s) => s.identity));
      })
      .on(RoomEvent.LocalTrackPublished, (pub) => {
        if (!isMounted) return;
        updateParticipants();
        if (pub.source === Track.Source.Camera) {
          setIsCameraEnabled(true);
        }
        if (pub.source === Track.Source.Microphone) {
          setIsMicEnabled(true);
        }
        if (pub.source === Track.Source.ScreenShare && pub.track) {
          setIsScreenSharing(true);
          const localName = currentRoom.localParticipant.name || 'Bạn';
          setScreenShareTrack({
            participantIdentity: currentRoom.localParticipant.identity,
            participantName: localName,
            track: pub.track,
          });
          // Notify other participants to stop their screen share so only 1 screen share is active at a time
          try {
            const takeoverPayload = new TextEncoder().encode(
              JSON.stringify({
                type: 'SCREEN_SHARE_TAKEOVER',
                sharerIdentity: currentRoom.localParticipant.identity,
                sharerName: localName,
              }),
            );
            currentRoom.localParticipant
              .publishData(takeoverPayload, { reliable: true })
              .catch(() => {});
          } catch {}
        }
      })
      .on(RoomEvent.LocalTrackUnpublished, (pub) => {
        if (!isMounted) return;
        updateParticipants();
        if (pub.source === Track.Source.Camera) {
          setIsCameraEnabled(false);
        }
        if (pub.source === Track.Source.Microphone) {
          setIsMicEnabled(false);
        }
        if (pub.source === Track.Source.ScreenShare) {
          setIsScreenSharing(false);
          setScreenShareTrack((prev) =>
            prev?.participantIdentity === currentRoom.localParticipant.identity ? null : prev,
          );
        }
      })
      .on(RoomEvent.DataReceived, (payload: Uint8Array, _participant?: RemoteParticipant) => {
        try {
          const text = new TextDecoder().decode(payload);
          const parsed = JSON.parse(text);
          if (parsed && parsed.type === 'CHAT_MESSAGE' && parsed.payload) {
            onDataReceivedRef.current?.(parsed.payload);
          } else if (parsed && parsed.type === 'HOST_MODERATION' && parsed.payload) {
            onHostControlEventRef.current?.(parsed.payload);
          } else if (
            parsed &&
            parsed.type === 'SCREEN_SHARE_TAKEOVER' &&
            parsed.sharerIdentity !== currentRoom.localParticipant?.identity
          ) {
            if (currentRoom.localParticipant?.isScreenShareEnabled) {
              currentRoom.localParticipant
                .setScreenShareEnabled(false)
                .catch((err) => console.warn('Failed to stop local screen share on takeover:', err));
              setIsScreenSharing(false);
              toast.info(
                `${parsed.sharerName || 'Thành viên khác'} đã bắt đầu chia sẻ màn hình. Chia sẻ của bạn đã tự động tắt.`,
              );
            }
          }
        } catch (err) {
          console.warn('Error handling RoomEvent.DataReceived:', err);
        }
      });

    // Connect
    currentRoom
      .connect(wsUrl, token)
      .catch((err) => {
        console.error('Failed to connect to LiveKit room:', err);
        if (isMounted) {
          setIsConnecting(false);
          setIsConnected(false);
          toast.error('Kết nối phòng học thất bại. Vui lòng thử lại!');
        }
      });

    return () => {
      isMounted = false;
      try {
        if (currentRoom.localParticipant) {
          currentRoom.localParticipant.getTrackPublications().forEach((pub) => {
            try {
              if (pub.track) {
                pub.track.stop();
              }
            } catch (err) {
              console.warn('Error stopping local track on unmount:', err);
            }
          });
        }
      } catch (err) {
        console.warn('Error cleaning local tracks on unmount:', err);
      }
      try {
        currentRoom.disconnect(true);
      } catch (err) {
        console.warn('Error disconnecting LiveKit room:', err);
      }
      roomRef.current = null;
    };
  }, [wsUrl, token, autoConnect]);

  // Publish in-room Chat Message via direct WebRTC reliable data channel
  const publishChatMessage = useCallback(async (msg: InRoomChatMessage) => {
    if (!roomRef.current || !roomRef.current.localParticipant) return;
    try {
      const data = new TextEncoder().encode(
        JSON.stringify({
          type: 'CHAT_MESSAGE',
          payload: msg,
        }),
      );
      await roomRef.current.localParticipant.publishData(data, { reliable: true });
    } catch (err) {
      console.warn('LiveKit publishData failed:', err);
    }
  }, []);

  // Publish Host Moderation / Room Control event via direct WebRTC reliable data channel
  const publishControlEvent = useCallback(async (evt: HostControlEvent) => {
    if (!roomRef.current || !roomRef.current.localParticipant) return;
    try {
      const data = new TextEncoder().encode(
        JSON.stringify({
          type: 'HOST_MODERATION',
          payload: evt,
        }),
      );
      await roomRef.current.localParticipant.publishData(data, { reliable: true });
    } catch (err) {
      console.warn('LiveKit publishControlEvent failed:', err);
    }
  }, []);

  // Set Microphone Enabled state directly
  const setMicrophoneEnabled = useCallback(async (enabled: boolean) => {
    if (!roomRef.current || !roomRef.current.localParticipant) return;
    try {
      if (enabled) {
        await roomRef.current.localParticipant.setMicrophoneEnabled(true);
      } else {
        const audioPub = roomRef.current.localParticipant
          .getTrackPublications()
          .find((p) => p.source === Track.Source.Microphone);
        if (audioPub && audioPub.track) {
          try {
            audioPub.track.mediaStreamTrack.stop();
          } catch {}
          try {
            await roomRef.current.localParticipant.unpublishTrack(audioPub.track.mediaStreamTrack, true);
          } catch {}
        } else {
          await roomRef.current.localParticipant.setMicrophoneEnabled(false);
        }
      }
      setIsMicEnabled(enabled);
    } catch (err) {
      console.error('Failed to set mic enabled:', err);
    }
  }, []);

  // Set Camera Enabled state directly
  const setCameraEnabled = useCallback(async (enabled: boolean) => {
    if (!roomRef.current || !roomRef.current.localParticipant) return;
    try {
      if (enabled) {
        await roomRef.current.localParticipant.setCameraEnabled(true);
      } else {
        const videoPub = roomRef.current.localParticipant
          .getTrackPublications()
          .find((p) => p.source === Track.Source.Camera);
        if (videoPub && videoPub.track) {
          try {
            videoPub.track.mediaStreamTrack.stop();
          } catch {}
          try {
            await roomRef.current.localParticipant.unpublishTrack(videoPub.track.mediaStreamTrack, true);
          } catch {}
        } else {
          await roomRef.current.localParticipant.setCameraEnabled(false);
        }
      }
      setIsCameraEnabled(enabled);
    } catch (err) {
      console.error('Failed to set camera enabled:', err);
    }
  }, []);

  // Toggle Microphone
  const toggleMicrophone = useCallback(async () => {
    if (!roomRef.current || !roomRef.current.localParticipant) return;
    try {
      const nextState = !isMicEnabled;
      if (nextState) {
        await roomRef.current.localParticipant.setMicrophoneEnabled(true);
        setIsMicEnabled(true);
        toast.success('Đã bật Micro');
      } else {
        const audioPub = roomRef.current.localParticipant
          .getTrackPublications()
          .find((p) => p.source === Track.Source.Microphone);
        if (audioPub && audioPub.track) {
          try {
            audioPub.track.mediaStreamTrack.stop();
          } catch {}
          try {
            await roomRef.current.localParticipant.unpublishTrack(audioPub.track.mediaStreamTrack, true);
          } catch {}
        } else {
          await roomRef.current.localParticipant.setMicrophoneEnabled(false);
        }
        setIsMicEnabled(false);
        toast.info('Đã tắt Micro');
      }
    } catch (err) {
      console.error('Failed to toggle mic:', err);
      toast.error('Lỗi khi thao tác với Micro.');
    }
  }, [isMicEnabled]);

  // Toggle Camera
  const toggleCamera = useCallback(async () => {
    if (!roomRef.current || !roomRef.current.localParticipant) return;
    try {
      const nextState = !isCameraEnabled;
      if (nextState) {
        await roomRef.current.localParticipant.setCameraEnabled(true);
        setIsCameraEnabled(true);
        toast.success('Đã bật Camera');
      } else {
        const videoPub = roomRef.current.localParticipant
          .getTrackPublications()
          .find((p) => p.source === Track.Source.Camera);
        if (videoPub && videoPub.track) {
          try {
            videoPub.track.mediaStreamTrack.stop();
          } catch {}
          try {
            await roomRef.current.localParticipant.unpublishTrack(videoPub.track.mediaStreamTrack, true);
          } catch {}
        } else {
          await roomRef.current.localParticipant.setCameraEnabled(false);
        }
        setIsCameraEnabled(false);
        toast.info('Đã tắt Camera');
      }
    } catch (err) {
      console.error('Failed to toggle camera:', err);
      toast.error('Lỗi khi thao tác với Camera.');
    }
  }, [isCameraEnabled]);

  // Stop Screen Share directly
  const stopScreenShare = useCallback(async () => {
    if (!roomRef.current) return;
    try {
      await roomRef.current.localParticipant.setScreenShareEnabled(false);
    } catch (err) {
      console.warn('Failed to stop screen share:', err);
    } finally {
      setIsScreenSharing(false);
      setScreenShareTrack((prev) =>
        prev?.participantIdentity === roomRef.current?.localParticipant?.identity ? null : prev,
      );
    }
  }, []);

  // Toggle Screen Share
  const toggleScreenShare = useCallback(async () => {
    if (!roomRef.current) return;
    try {
      const nextState = !isScreenSharing;
      await roomRef.current.localParticipant.setScreenShareEnabled(nextState);
      setIsScreenSharing(nextState);
      if (!nextState) {
        setScreenShareTrack(null);
      }
    } catch (err) {
      console.error('Failed to toggle screen share:', err);
      setIsScreenSharing(false);
    }
  }, [isScreenSharing]);

  // Disconnect & Leave
  const disconnect = useCallback(() => {
    if (roomRef.current) {
      try {
        if (roomRef.current.localParticipant) {
          roomRef.current.localParticipant.getTrackPublications().forEach((pub) => {
            try {
              if (pub.track) {
                pub.track.stop();
              }
            } catch (err) {
              console.warn('Error stopping track on disconnect:', err);
            }
          });
        }
      } catch (err) {
        console.warn('Error cleaning local tracks before disconnect:', err);
      }
      try {
        roomRef.current.disconnect(true);
      } catch (err) {
        console.warn('Error disconnecting room:', err);
      }
      roomRef.current = null;
      setRoom(null);
      setIsConnected(false);
      setIsConnecting(false);
      setLocalParticipant(null);
      setRemoteParticipants([]);
      setScreenShareTrack(null);
    }
  }, []);

  // Switch Audio Input Device
  const switchAudioDevice = useCallback(async (deviceId: string) => {
    if (roomRef.current) {
      try {
        await roomRef.current.switchActiveDevice('audioinput', deviceId);
      } catch (err) {
        console.warn('LiveKit switchActiveDevice audioinput failed:', err);
      }
    }
  }, []);

  // Switch Video Input Device
  const switchVideoDevice = useCallback(async (deviceId: string) => {
    if (roomRef.current) {
      try {
        await roomRef.current.switchActiveDevice('videoinput', deviceId);
      } catch (err) {
        console.warn('LiveKit switchActiveDevice videoinput failed:', err);
      }
    }
  }, []);

  return {
    room,
    connectionState,
    isConnecting,
    isConnected,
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
  };
};

