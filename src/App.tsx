import React, { useState, useEffect, useRef } from 'react';
import { db, testConnection } from './firebase';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  onSnapshot,
  deleteDoc,
  serverTimestamp
} from 'firebase/firestore';
import {
  Camera,
  Copy,
  Check,
  ArrowLeft,
  Grid,
  Heart,
  Sparkles,
  Star,
  Play,
  X
} from 'lucide-react';
import {
  ACTIVE_SESSION_KEY,
  ActiveSessionState,
  DEFAULT_AVATARS,
  DEFAULT_LUDO_AVATARS,
  GameType,
  LEGACY_DOTS_STORAGE_KEYS,
  LUDO_STORAGE_KEYS,
  LudoTheme,
  PLAYER_META,
  PlayerRole,
  RoomData,
  STORAGE_KEYS
} from './types';
import { compressImageToDataUrl, generateRoomCode } from './utils/avatar';
import DotsAndBoxesGame from './components/DotsAndBoxesGame';
import LoveLudoGame from './components/LoveLudoGame';

function getInitialUrlParams(): { roomCode: string; game: GameType } {
  const params = new URLSearchParams(window.location.search);
  const room = params.get('room')?.trim().toUpperCase() || '';
  const gameParam = params.get('game')?.trim().toLowerCase() || '';
  return {
    roomCode: room,
    game: gameParam === 'ludo' ? 'ludo' : 'dots'
  };
}

function loadSavedSession(): ActiveSessionState | null {
  try {
    const raw = localStorage.getItem(ACTIVE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveSessionState;
    if (!parsed || typeof parsed !== 'object' || !parsed.status) return null;
    if (parsed.status === 'demo') {
      return parsed.demoSnapshot ? parsed : null;
    }
    if (
      (parsed.status === 'waiting' || parsed.status === 'playing') &&
      parsed.roomCode &&
      parsed.myCharacter
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function saveActiveSession(session: ActiveSessionState): void {
  try {
    localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Fallback if inline data URLs exceed localStorage quota in demo mode
    if (session.status === 'demo') {
      try {
        const slimSnapshot: RoomData = {
          ...session.demoSnapshot,
          souravAvatar: '',
          sonaiAvatar: '',
          ludoTokens: undefined
        };
        localStorage.setItem(
          ACTIVE_SESSION_KEY,
          JSON.stringify({ ...session, demoSnapshot: slimSnapshot })
        );
      } catch {
        // Ignore storage quota failure
      }
    }
  }
}

function clearActiveSession(): void {
  try {
    localStorage.removeItem(ACTIVE_SESSION_KEY);
  } catch {
    // Ignore
  }
}

interface BootstrapState {
  inviteRoomCode: string;
  selectedGame: GameType;
  view: 'home' | 'selector' | 'game' | 'demo';
  roomId: string | null;
  myRole: PlayerRole | null;
  demoRoom: RoomData | null;
}

function computeBootstrapState(): BootstrapState {
  const urlParams = getInitialUrlParams();
  if (urlParams.roomCode) {
    // Prioritize joining a newly opened ?room= invite link
    clearActiveSession();
    return {
      inviteRoomCode: urlParams.roomCode,
      selectedGame: urlParams.game,
      view: 'selector',
      roomId: urlParams.roomCode,
      myRole: null,
      demoRoom: null
    };
  }

  const saved = loadSavedSession();
  if (saved?.status === 'demo') {
    return {
      inviteRoomCode: '',
      selectedGame: saved.game,
      view: 'demo',
      roomId: null,
      myRole: null,
      demoRoom: saved.demoSnapshot
    };
  }

  if (saved && (saved.status === 'waiting' || saved.status === 'playing')) {
    return {
      inviteRoomCode: '',
      selectedGame: saved.game,
      view: saved.status === 'playing' ? 'game' : 'selector',
      roomId: saved.roomCode,
      myRole: saved.myCharacter,
      demoRoom: null
    };
  }

  return {
    inviteRoomCode: '',
    selectedGame: 'dots',
    view: 'home',
    roomId: null,
    myRole: null,
    demoRoom: null
  };
}

export default function App() {
  const bootstrapRef = useRef<BootstrapState | null>(null);
  if (!bootstrapRef.current) {
    bootstrapRef.current = computeBootstrapState();
  }
  const boot = bootstrapRef.current;

  const [inviteRoomCode, setInviteRoomCode] = useState<string>(boot.inviteRoomCode);
  const [selectedGame, setSelectedGame] = useState<GameType>(boot.selectedGame);
  const [view, setView] = useState<'home' | 'selector' | 'game' | 'demo'>(boot.view);
  const [demoRoom, setDemoRoom] = useState<RoomData | null>(boot.demoRoom);

  // Saved custom Dots & Boxes face avatars in localStorage
  const [customAvatars, setCustomAvatars] = useState<{
    sourav: string | null;
    sonai: string | null;
  }>(() => ({
    sourav:
      localStorage.getItem(STORAGE_KEYS.sourav) ||
      localStorage.getItem(LEGACY_DOTS_STORAGE_KEYS.sourav),
    sonai:
      localStorage.getItem(STORAGE_KEYS.sonai) ||
      localStorage.getItem(LEGACY_DOTS_STORAGE_KEYS.sonai)
  }));

  // Saved custom Love Ludo token images in localStorage (independent from Dots & Boxes)
  const [customLudoTokens, setCustomLudoTokens] = useState<{
    sourav: string | null;
    sonai: string | null;
  }>(() => ({
    sourav: localStorage.getItem(LUDO_STORAGE_KEYS.sourav),
    sonai: localStorage.getItem(LUDO_STORAGE_KEYS.sonai)
  }));

  // Host setup toggles
  const [gridSize, setGridSize] = useState<number>(8);
  const [ludoTheme, setLudoTheme] = useState<LudoTheme>('love');

  // Active role & room state
  const [myRole, setMyRole] = useState<PlayerRole | null>(boot.myRole);
  const [roomId, setRoomId] = useState<string | null>(boot.roomId);
  const [roomData, setRoomData] = useState<RoomData | null>(null);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [isSubmittingRoom, setIsSubmittingRoom] = useState<boolean>(false);

  const souravInputRef = useRef<HTMLInputElement | null>(null);
  const sonaiInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    testConnection();
  }, []);

  // Persist Demo Mode snapshot after every move/update
  useEffect(() => {
    if (view === 'demo' && demoRoom) {
      saveActiveSession({
        status: 'demo',
        game: demoRoom.gameType || selectedGame,
        demoSnapshot: demoRoom
      });
    }
  }, [view, demoRoom, selectedGame]);

  // Real-time Firestore listener whenever roomId is set
  useEffect(() => {
    if (!roomId) return;
    const roomRef = doc(db, 'rooms', roomId);
    const unsubscribe = onSnapshot(
      roomRef,
      (docSnap) => {
        if (!docSnap.exists()) {
          clearActiveSession();
          setErrorMessage('Room was closed or does not exist.');
          setRoomData(null);
          setRoomId(null);
          setMyRole(null);
          setInviteRoomCode('');
          if (window.location.search.includes('room=')) {
            window.history.replaceState({}, '', window.location.pathname);
          }
          setView('home');
          return;
        }

        const data = docSnap.data() as RoomData;
        setRoomData(data);

        const resolvedGame: GameType = data.gameType === 'ludo' ? 'ludo' : 'dots';
        setSelectedGame(resolvedGame);

        // If game started or finished and we have a role, switch to game view and persist 'playing' session
        if ((data.status === 'playing' || data.status === 'finished') && myRole) {
          saveActiveSession({
            status: 'playing',
            game: resolvedGame,
            roomCode: data.roomId || roomId,
            myCharacter: myRole
          });
          setView('game');
        } else if (data.status !== 'waiting' && !myRole) {
          setErrorMessage('This match has already started.');
        }
      },
      (error) => {
        console.error('Firestore snapshot error:', error);
        setErrorMessage('Connection error. Please try again.');
      }
    );
    return () => unsubscribe();
  }, [roomId, myRole]);

  // Silent background-to-foreground resume: sync latest Firestore room data without resetting UI
  useEffect(() => {
    const handleVisibilityChange = async () => {
      if (document.visibilityState !== 'visible') return;
      if (!roomId || view === 'demo') return;

      try {
        const snap = await getDoc(doc(db, 'rooms', roomId));
        if (!snap.exists()) {
          clearActiveSession();
          setErrorMessage('Room was closed or does not exist.');
          setRoomData(null);
          setRoomId(null);
          setMyRole(null);
          setInviteRoomCode('');
          setView('home');
          return;
        }

        const freshData = snap.data() as RoomData;
        setRoomData(freshData);
        const resolvedGame: GameType = freshData.gameType === 'ludo' ? 'ludo' : 'dots';
        if ((freshData.status === 'playing' || freshData.status === 'finished') && myRole) {
          saveActiveSession({
            status: 'playing',
            game: resolvedGame,
            roomCode: freshData.roomId || roomId,
            myCharacter: myRole
          });
          setView('game');
        }
      } catch {
        // Silent background resume failure; onSnapshot remains active
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [roomId, myRole, view]);

  // Dots & Boxes face avatar lookup
  const getDisplayAvatar = (role: PlayerRole): string => {
    if (roomData) {
      return role === 'sourav'
        ? roomData.souravAvatar || customAvatars.sourav || DEFAULT_AVATARS.sourav
        : roomData.sonaiAvatar || customAvatars.sonai || DEFAULT_AVATARS.sonai;
    }
    return customAvatars[role] || DEFAULT_AVATARS[role];
  };

  // Love Ludo dedicated token image lookup (falls back to chibi defaults, then Dots avatar)
  const getLudoTokenAvatar = (role: PlayerRole): string => {
    if (roomData?.ludoTokens?.[role]) {
      return roomData.ludoTokens[role];
    }
    return (
      customLudoTokens[role] ||
      DEFAULT_LUDO_AVATARS[role] ||
      customAvatars[role] ||
      DEFAULT_AVATARS[role]
    );
  };

  const handleAvatarUpload = async (
    role: PlayerRole,
    e: React.ChangeEvent<HTMLInputElement>,
    targetGame: GameType
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const compressedDataUrl = await compressImageToDataUrl(file);

      if (targetGame === 'ludo') {
        localStorage.setItem(LUDO_STORAGE_KEYS[role], compressedDataUrl);
        setCustomLudoTokens((prev) => ({ ...prev, [role]: compressedDataUrl }));

        if (roomId && roomData) {
          await updateDoc(doc(db, 'rooms', roomId), {
            [`ludoTokens.${role}`]: compressedDataUrl,
            lastUpdated: serverTimestamp()
          });
        }
      } else {
        localStorage.setItem(STORAGE_KEYS[role], compressedDataUrl);
        setCustomAvatars((prev) => ({ ...prev, [role]: compressedDataUrl }));

        if (roomId && roomData) {
          const field = role === 'sourav' ? 'souravAvatar' : 'sonaiAvatar';
          await updateDoc(doc(db, 'rooms', roomId), {
            [field]: compressedDataUrl,
            lastUpdated: serverTimestamp()
          });
        }
      }
    } catch (err) {
      console.error('Failed to process image:', err);
      setErrorMessage('Could not process that image. Please try another photo.');
    }
  };

  // Host taps their character card (Sourav or Sonai)
  const handleHostSelectCharacter = async (role: PlayerRole) => {
    if (isSubmittingRoom || inviteRoomCode) return;
    setIsSubmittingRoom(true);
    setErrorMessage('');

    const newCode = generateRoomCode();
    const baseRoom = {
      roomId: newCode,
      gameType: selectedGame,
      hostRole: role,
      guestRole: null,
      status: 'waiting' as const,
      currentTurn: role,
      winner: null,
      souravAvatar: customAvatars.sourav || DEFAULT_AVATARS.sourav,
      sonaiAvatar: customAvatars.sonai || DEFAULT_AVATARS.sonai,
      lastUpdated: serverTimestamp()
    };

    const initialRoom: RoomData =
      selectedGame === 'ludo'
        ? {
            ...baseRoom,
            theme: ludoTheme,
            tokens: {
              sourav: [-1, -1, -1, -1],
              sonai: [-1, -1, -1, -1]
            },
            ludoTokens: {
              sourav: getLudoTokenAvatar('sourav'),
              sonai: getLudoTokenAvatar('sonai')
            },
            diceValue: null,
            hasRolled: false,
            consecutiveSixes: 0,
            lastMove: null,
            lastEvent: null
          }
        : {
            ...baseRoom,
            gridSize,
            scores: { sourav: 0, sonai: 0 },
            lines: {},
            boxes: {},
            souravUndosLeft: 10,
            sonaiUndosLeft: 10,
            moveHistory: []
          };

    try {
      await setDoc(doc(db, 'rooms', newCode), initialRoom);
      saveActiveSession({
        status: 'waiting',
        game: selectedGame,
        roomCode: newCode,
        myCharacter: role
      });
      setMyRole(role);
      setRoomId(newCode);
      setRoomData(initialRoom);
    } catch (err) {
      console.error('Error creating room:', err);
      setErrorMessage('Failed to create room. Please check your connection.');
    } finally {
      setIsSubmittingRoom(false);
    }
  };

  // Guest taps the remaining character card on invite link screen
  const handleGuestSelectCharacter = async (role: PlayerRole) => {
    if (!roomId || !roomData || isSubmittingRoom) return;
    if (roomData.status !== 'waiting' || roomData.hostRole === role) return;

    setIsSubmittingRoom(true);
    setErrorMessage('');

    try {
      const updates: Record<string, any> = {
        guestRole: role,
        status: 'playing',
        lastUpdated: serverTimestamp()
      };

      if (roomData.gameType === 'ludo') {
        const guestToken = customLudoTokens[role] || DEFAULT_LUDO_AVATARS[role];
        if (guestToken) {
          updates[`ludoTokens.${role}`] = guestToken;
        }
      } else {
        const customGuestAvatar = customAvatars[role];
        if (customGuestAvatar) {
          updates[role === 'sourav' ? 'souravAvatar' : 'sonaiAvatar'] =
            customGuestAvatar;
        }
      }

      setMyRole(role);
      await updateDoc(doc(db, 'rooms', roomId), updates);

      saveActiveSession({
        status: 'playing',
        game: roomData.gameType === 'ludo' ? 'ludo' : 'dots',
        roomCode: roomId,
        myCharacter: role
      });

      setInviteRoomCode('');
      if (window.location.search.includes('room=')) {
        window.history.replaceState({}, '', window.location.pathname);
      }
      setView('game');
    } catch (err) {
      console.error('Error joining room:', err);
      setMyRole(null);
      setErrorMessage('Failed to join room. Please try again.');
    } finally {
      setIsSubmittingRoom(false);
    }
  };

  const getInviteUrl = (data: RoomData): string => {
    const base = `${window.location.origin}${window.location.pathname}?room=${data.roomId}`;
    return data.gameType === 'ludo' ? `${base}&game=ludo` : base;
  };

  // Share invite link on WhatsApp
  const handleShareWhatsApp = () => {
    if (!roomData || !myRole) return;
    const partnerRole: PlayerRole = myRole === 'sourav' ? 'sonai' : 'sourav';
    const partnerName = PLAYER_META[partnerRole].name;
    const inviteUrl = getInviteUrl(roomData);
    const gameLabel = roomData.gameType === 'ludo' ? 'Love Ludo' : 'Dots & Boxes';
    window.open(
      `https://api.whatsapp.com/send?text=${encodeURIComponent(
        `Hey ${partnerName}, join my ${gameLabel} game!\n${inviteUrl}`
      )}`,
      '_blank'
    );
  };

  // Copy full invite link
  const handleCopyInviteLink = () => {
    if (!roomData) return;
    const inviteUrl = getInviteUrl(roomData);
    navigator.clipboard.writeText(inviteUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  // Cancel waiting modal or leave active match
  const handleLeaveRoom = async () => {
    clearActiveSession();
    if (roomId && roomData && roomData.status === 'waiting' && myRole === roomData.hostRole) {
      try {
        await deleteDoc(doc(db, 'rooms', roomId));
      } catch {
        // Ignore cleanup errors
      }
    }
    setRoomId(null);
    setRoomData(null);
    setMyRole(null);
    setInviteRoomCode('');
    if (window.location.search.includes('room=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    setView('selector');
  };

  // Build fresh local single-device Demo Mode room
  const buildDemoRoom = (
    game: GameType,
    grid: number,
    theme: LudoTheme
  ): RoomData => {
    const baseDemo = {
      roomId: 'DEMO',
      gameType: game,
      hostRole: 'sourav' as PlayerRole,
      guestRole: 'sonai' as PlayerRole,
      status: 'playing' as const,
      currentTurn: 'sourav' as PlayerRole,
      winner: null,
      souravAvatar: customAvatars.sourav || DEFAULT_AVATARS.sourav,
      sonaiAvatar: customAvatars.sonai || DEFAULT_AVATARS.sonai
    };

    if (game === 'ludo') {
      return {
        ...baseDemo,
        theme,
        tokens: {
          sourav: [-1, -1, -1, -1],
          sonai: [-1, -1, -1, -1]
        },
        ludoTokens: {
          sourav:
            customLudoTokens.sourav ||
            DEFAULT_LUDO_AVATARS.sourav ||
            customAvatars.sourav ||
            DEFAULT_AVATARS.sourav,
          sonai:
            customLudoTokens.sonai ||
            DEFAULT_LUDO_AVATARS.sonai ||
            customAvatars.sonai ||
            DEFAULT_AVATARS.sonai
        },
        diceValue: null,
        hasRolled: false,
        consecutiveSixes: 0,
        lastMove: null,
        lastEvent: null
      };
    }

    return {
      ...baseDemo,
      gridSize: grid,
      scores: { sourav: 0, sonai: 0 },
      lines: {},
      boxes: {},
      souravUndosLeft: 10,
      sonaiUndosLeft: 10,
      moveHistory: []
    };
  };

  const handleStartDemo = () => {
    setErrorMessage('');
    setDemoRoom(buildDemoRoom(selectedGame, gridSize, ludoTheme));
    setView('demo');
  };

  // 1. "Play Game" Home Screen
  if (view === 'home') {
    return (
      <div className="min-h-[100dvh] bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-950 text-white flex flex-col items-center justify-center p-5 select-none">
        <div className="max-w-md w-full space-y-6">
          <div className="text-center space-y-2">
            <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-500 to-pink-500 shadow-xl shadow-indigo-500/25 mb-2">
              <Sparkles className="w-7 h-7 text-white" />
            </div>
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight bg-gradient-to-r from-blue-400 via-purple-300 to-pink-400 bg-clip-text text-transparent">
              Play Game
            </h1>
            <p className="text-slate-400 text-sm">
              Choose a game to play together in real time
            </p>
          </div>

          {errorMessage && (
            <div className="px-4 py-2.5 bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs sm:text-sm rounded-xl flex items-center justify-between">
              <span>{errorMessage}</span>
              <button
                type="button"
                onClick={() => setErrorMessage('')}
                className="text-rose-400 hover:text-white font-bold ml-3"
              >
                ×
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4">
            {/* Card 1: Dots & Boxes */}
            <button
              type="button"
              onClick={() => {
                clearActiveSession();
                setErrorMessage('');
                setSelectedGame('dots');
                setView('selector');
              }}
              className="group text-left p-5 rounded-3xl bg-slate-900/90 border border-slate-800 hover:border-blue-500/60 shadow-2xl backdrop-blur-xl transition-all active:scale-[0.98] flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-500/20 to-pink-500/20 border border-blue-500/30 flex items-center justify-center shrink-0">
                  <Grid className="w-7 h-7 text-blue-400" />
                </div>
                <div>
                  <h2 className="text-xl font-black text-white">Dots &amp; Boxes</h2>
                  <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                    Sourav vs Sonai · Connect dots &amp; capture squares
                  </p>
                </div>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-blue-600/20 text-blue-300 text-xs font-bold border border-blue-500/30 group-hover:bg-blue-600 group-hover:text-white transition whitespace-nowrap shrink-0">
                Play
              </div>
            </button>

            {/* Card 2: Love Ludo */}
            <button
              type="button"
              onClick={() => {
                clearActiveSession();
                setErrorMessage('');
                setSelectedGame('ludo');
                setView('selector');
              }}
              className="group text-left p-5 rounded-3xl bg-slate-900/90 border border-slate-800 hover:border-pink-500/60 shadow-2xl backdrop-blur-xl transition-all active:scale-[0.98] flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-rose-500/25 to-pink-500/20 border border-pink-500/35 flex items-center justify-center shrink-0">
                  <Heart className="w-7 h-7 text-pink-400 fill-pink-500/30" />
                </div>
                <div>
                  <h2 className="text-xl font-black text-white">Love Ludo</h2>
                  <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
                    Sourav vs Sonai · Romantic &amp; classic board edition
                  </p>
                </div>
              </div>
              <div className="px-3 py-1.5 rounded-xl bg-pink-600/20 text-pink-300 text-xs font-bold border border-pink-500/35 group-hover:bg-pink-600 group-hover:text-white transition whitespace-nowrap shrink-0">
                Play
              </div>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 2 & 3. "Who is online?" Selector & Invite Modal (Host & Guest Flows)
  if (view === 'selector') {
    const isGuestFlow = Boolean(inviteRoomCode);
    const activeGame: GameType = roomData?.gameType || selectedGame;
    const isLudo = activeGame === 'ludo';
    const waitingHostRole = isGuestFlow && roomData ? roomData.hostRole : null;
    const isResumingWaiting = Boolean(!isGuestFlow && roomId && myRole && !roomData);
    const isWaitingPopupOpen = Boolean(!isGuestFlow && roomData && roomData.status === 'waiting' && myRole);
    const partnerRole: PlayerRole | null = myRole
      ? myRole === 'sourav'
        ? 'sonai'
        : 'sourav'
      : null;

    return (
      <div className="min-h-[100dvh] bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-950 text-white flex flex-col items-center justify-center p-4 sm:p-6 select-none">
        {/* Hidden file inputs for face/token uploads */}
        <input
          ref={souravInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => handleAvatarUpload('sourav', e, activeGame)}
        />
        <input
          ref={sonaiInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => handleAvatarUpload('sonai', e, activeGame)}
        />

        <div className="max-w-lg w-full space-y-5">
          {/* Top navigation bar */}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => {
                clearActiveSession();
                setInviteRoomCode('');
                setRoomId(null);
                setRoomData(null);
                setMyRole(null);
                setErrorMessage('');
                if (window.location.search.includes('room=')) {
                  window.history.replaceState({}, '', window.location.pathname);
                }
                setView('home');
              }}
              className="flex items-center gap-1.5 text-slate-400 hover:text-white text-sm font-semibold transition"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Play Game</span>
            </button>
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
              {isLudo && <Heart className="w-3.5 h-3.5 text-pink-400 fill-pink-500/40" />}
              <span>{isLudo ? 'Love Ludo' : 'Dots & Boxes'}</span>
            </span>
          </div>

          {/* Heading */}
          <div className="text-center space-y-1">
            <h1 className="text-2xl sm:text-3xl font-black tracking-tight">Who is online?</h1>
            <p className="text-slate-400 text-xs sm:text-sm">
              {isGuestFlow
                ? roomData
                  ? `${PLAYER_META[roomData.hostRole].name} invited you to ${
                      isLudo
                        ? `Love Ludo (${roomData.theme === 'normal' ? 'Normal Theme' : 'Love Theme'})`
                        : `room ${roomData.roomId}`
                    }`
                  : `Connecting to room ${inviteRoomCode}...`
                : isResumingWaiting
                ? `Restoring room ${roomId}...`
                : 'Tap your face to start a room and invite your partner'}
            </p>
          </div>

          {/* Error banner */}
          {errorMessage && (
            <div className="px-4 py-2.5 bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs sm:text-sm rounded-xl flex items-center justify-between">
              <span>{errorMessage}</span>
              <button
                type="button"
                onClick={() => setErrorMessage('')}
                className="text-rose-400 hover:text-white font-bold ml-3"
              >
                ×
              </button>
            </div>
          )}

          {/* Host Configuration Toggle: Grid Size (Dots & Boxes) or Theme Toggle (Love Ludo) */}
          {!isGuestFlow && (
            <div className="flex items-center justify-center gap-2">
              {isLudo ? (
                <div className="inline-flex bg-slate-900/90 border border-slate-800 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setLudoTheme('love')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                      ludoTheme === 'love'
                        ? 'bg-gradient-to-r from-rose-600 to-pink-600 text-white shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Heart className="w-3.5 h-3.5 fill-current" />
                    <span>Love Theme</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLudoTheme('normal')}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                      ludoTheme === 'normal'
                        ? 'bg-blue-600 text-white shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Star className="w-3.5 h-3.5" />
                    <span>Normal Theme</span>
                  </button>
                </div>
              ) : (
                <div className="inline-flex bg-slate-900/90 border border-slate-800 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setGridSize(8)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                      gridSize === 8
                        ? 'bg-blue-600 text-white shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Grid className="w-3.5 h-3.5" />
                    <span>8 × 8 Dots</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGridSize(12)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap ${
                      gridSize === 12
                        ? 'bg-pink-600 text-white shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <Grid className="w-3.5 h-3.5" />
                    <span>12 × 12 Dots</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Side-by-Side Tappable Character Cards: Sourav (Blue) & Sonai (Pink) */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4">
            {(['sourav', 'sonai'] as PlayerRole[]).map((role) => {
              const isBlue = role === 'sourav';
              const meta = PLAYER_META[role];
              const avatarSrc = isLudo
                ? getLudoTokenAvatar(role)
                : getDisplayAvatar(role);

              const isHostWaitingCard = isGuestFlow && waitingHostRole === role;
              const isGuestJoinTarget =
                isGuestFlow &&
                roomData?.status === 'waiting' &&
                waitingHostRole !== null &&
                waitingHostRole !== role;
              const cardDisabled =
                isSubmittingRoom ||
                isResumingWaiting ||
                (isGuestFlow && (!roomData || roomData.status !== 'waiting' || isHostWaitingCard));

              return (
                <div
                  key={role}
                  onClick={() => {
                    if (cardDisabled) return;
                    if (isGuestFlow) {
                      void handleGuestSelectCharacter(role);
                    } else {
                      void handleHostSelectCharacter(role);
                    }
                  }}
                  role="button"
                  tabIndex={cardDisabled ? -1 : 0}
                  onKeyDown={(e) => {
                    if (cardDisabled) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (isGuestFlow) {
                        void handleGuestSelectCharacter(role);
                      } else {
                        void handleHostSelectCharacter(role);
                      }
                    }
                  }}
                  className={`relative rounded-3xl p-4 sm:p-5 border backdrop-blur-xl flex flex-col items-center text-center gap-3 transition-all ${
                    isBlue
                      ? 'bg-blue-950/40 border-blue-500/40'
                      : 'bg-pink-950/40 border-pink-500/40'
                  } ${
                    cardDisabled
                      ? isHostWaitingCard
                        ? 'opacity-75 cursor-default'
                        : 'opacity-50 cursor-not-allowed'
                      : isBlue
                      ? 'hover:border-blue-400 hover:bg-blue-950/60 cursor-pointer active:scale-[0.97] shadow-xl shadow-blue-950/40'
                      : 'hover:border-pink-400 hover:bg-pink-950/60 cursor-pointer active:scale-[0.97] shadow-xl shadow-pink-950/40'
                  } ${
                    isGuestJoinTarget
                      ? isBlue
                        ? 'ring-2 ring-blue-400 shadow-lg shadow-blue-500/25'
                        : 'ring-2 ring-pink-400 shadow-lg shadow-pink-500/25'
                      : ''
                  }`}
                >
                  {isHostWaitingCard && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide ${
                        isBlue
                          ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                          : 'bg-pink-500/20 text-pink-300 border border-pink-500/40'
                      }`}
                    >
                      Online &amp; Waiting
                    </span>
                  )}

                  {isGuestJoinTarget && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wide animate-pulse ${
                        isBlue ? 'bg-blue-500 text-white' : 'bg-pink-500 text-white'
                      }`}
                    >
                      Tap to join as {meta.name}
                    </span>
                  )}

                  <div
                    className={`w-24 h-24 sm:w-28 sm:h-28 rounded-full p-1 border-2 overflow-hidden shadow-lg ${
                      isLudo ? 'bg-white' : 'bg-slate-900'
                    } ${isBlue ? 'border-blue-400' : 'border-pink-400'}`}
                  >
                    <img
                      src={avatarSrc}
                      alt={meta.name}
                      className={`w-full h-full rounded-full ${
                        isLudo ? 'object-contain' : 'object-cover'
                      }`}
                    />
                  </div>

                  <div>
                    <h2
                      className={`text-lg sm:text-xl font-black ${
                        isBlue ? 'text-blue-300' : 'text-pink-300'
                      }`}
                    >
                      {meta.name}
                    </h2>
                    <span
                      className={`text-[11px] font-bold uppercase tracking-wider ${
                        isBlue ? 'text-blue-400/80' : 'text-pink-400/80'
                      }`}
                    >
                      {isBlue ? 'Blue' : 'Pink'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (role === 'sourav') {
                        souravInputRef.current?.click();
                      } else {
                        sonaiInputRef.current?.click();
                      }
                    }}
                    className="mt-1 px-3 py-1.5 rounded-full bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-semibold flex items-center gap-1.5 transition"
                  >
                    <Camera className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {isLudo ? `${meta.name}'s Ludo Token` : 'Upload Face'}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>

          {/* Secondary Single-Device Demo Mode Button (Host Selector Only) */}
          {!isGuestFlow && (
            <div className="pt-1 flex justify-center">
              <button
                type="button"
                disabled={isResumingWaiting || isSubmittingRoom}
                onClick={handleStartDemo}
                className="w-full py-3 px-4 rounded-2xl bg-slate-900/80 hover:bg-slate-800/90 border border-slate-700/80 hover:border-slate-500 text-slate-200 font-bold text-sm flex items-center justify-center gap-2 transition active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Play className="w-4 h-4 text-amber-300 fill-amber-300/30 shrink-0" />
                <span>Test Demo (Solo)</span>
              </button>
            </div>
          )}
        </div>

        {/* Host Invite Modal Popup */}
        {isWaitingPopupOpen && roomData && partnerRole && (
          <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4">
            <div className="bg-slate-900 border border-slate-700/80 rounded-3xl p-6 sm:p-7 max-w-sm w-full shadow-2xl space-y-5 relative text-center">
              <button
                type="button"
                onClick={handleLeaveRoom}
                className="absolute top-4 right-4 p-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
                title="Cancel Room"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex flex-col items-center gap-3 pt-1">
                <div
                  className={`w-16 h-16 rounded-full p-0.5 border-2 overflow-hidden ${
                    isLudo ? 'bg-white' : 'bg-slate-800'
                  } ${partnerRole === 'sourav' ? 'border-blue-400' : 'border-pink-400'}`}
                >
                  <img
                    src={
                      isLudo
                        ? getLudoTokenAvatar(partnerRole)
                        : getDisplayAvatar(partnerRole)
                    }
                    alt={PLAYER_META[partnerRole].name}
                    className={`w-full h-full rounded-full ${
                      isLudo ? 'object-contain' : 'object-cover'
                    }`}
                  />
                </div>
                <div>
                  <h2 className="text-xl font-black tracking-tight">
                    Invite {PLAYER_META[partnerRole].name}
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Room <strong className="text-white tracking-widest">{roomData.roomId}</strong> ·{' '}
                    {roomData.gameType === 'ludo'
                      ? roomData.theme === 'normal'
                        ? 'Love Ludo (Normal)'
                        : 'Love Ludo (Love Theme)'
                      : `${roomData.gridSize || 8}×${roomData.gridSize || 8} Grid`}
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={handleShareWhatsApp}
                  className="w-full py-3 px-4 bg-[#25D366] hover:bg-[#20bd5a] text-slate-950 font-bold rounded-2xl text-sm flex items-center justify-center gap-2 transition shadow-lg shadow-[#25D366]/20"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="w-5 h-5 fill-current shrink-0"
                    aria-hidden="true"
                  >
                    <path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.766.469 3.484 1.344 5l-1.406 5.156 5.281-1.375c1.469.797 3.109 1.219 4.75 1.219 5.516 0 9.969-4.453 9.969-9.969S17.547 2 12.031 2zm5.813 14.125c-.25.703-1.438 1.344-2 1.422-.531.078-1.188.109-1.922-.125-.453-.141-1.031-.328-1.766-.656-3.094-1.344-5.109-4.469-5.266-4.672-.156-.203-1.266-1.688-1.266-3.219s.797-2.281 1.078-2.594c.281-.313.609-.391.813-.391.203 0 .406.016.578.016.188.016.438-.078.688.531.25.609.859 2.094.938 2.25.078.156.125.344.031.547-.109.203-.156.328-.313.5-.156.172-.328.391-.469.531-.156.156-.313.328-.141.641.172.313.781 1.297 1.672 2.094 1.156 1.031 2.125 1.344 2.438 1.5.313.156.484.125.672-.078.188-.203.766-.891.969-1.203.203-.313.406-.266.688-.156.281.109 1.797.844 2.109 1 .313.156.516.234.594.359.078.125.078.734-.172 1.438z" />
                  </svg>
                  <span>Share on WhatsApp</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyInviteLink}
                  className="w-full py-2.5 px-4 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white font-semibold rounded-2xl text-sm flex items-center justify-center gap-2 transition"
                >
                  {copiedLink ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Copy className="w-4 h-4 text-slate-400" />
                  )}
                  <span>{copiedLink ? 'Link Copied!' : 'Copy Link'}</span>
                </button>
              </div>

              <div className="flex items-center justify-center gap-2 text-xs text-slate-400 pt-1">
                <span
                  className={`w-2 h-2 rounded-full animate-ping ${
                    partnerRole === 'sourav' ? 'bg-blue-400' : 'bg-pink-400'
                  }`}
                />
                <span>Waiting for {PLAYER_META[partnerRole].name} to join...</span>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // 4. Single-Device Demo Mode View (Dots & Boxes or Love Ludo)
  if (view === 'demo' && demoRoom) {
    const demoSouravAvatar =
      demoRoom.souravAvatar || customAvatars.sourav || DEFAULT_AVATARS.sourav;
    const demoSonaiAvatar =
      demoRoom.sonaiAvatar || customAvatars.sonai || DEFAULT_AVATARS.sonai;
    const demoSouravLudoToken =
      demoRoom.ludoTokens?.sourav ||
      customLudoTokens.sourav ||
      DEFAULT_LUDO_AVATARS.sourav ||
      demoSouravAvatar;
    const demoSonaiLudoToken =
      demoRoom.ludoTokens?.sonai ||
      customLudoTokens.sonai ||
      DEFAULT_LUDO_AVATARS.sonai ||
      demoSonaiAvatar;

    const handleResetDemo = () => {
      setDemoRoom(
        buildDemoRoom(
          demoRoom.gameType || 'dots',
          demoRoom.gridSize || 8,
          demoRoom.theme || 'love'
        )
      );
    };

    const handleExitDemo = () => {
      clearActiveSession();
      setDemoRoom(null);
      setView('home');
    };

    if (demoRoom.gameType === 'ludo') {
      return (
        <LoveLudoGame
          roomId="DEMO"
          roomData={demoRoom}
          myRole="sourav"
          souravTokenImg={demoSouravLudoToken}
          sonaiTokenImg={demoSonaiLudoToken}
          onLeaveRoom={handleExitDemo}
          isDemo={true}
          onUpdateDemoRoom={(updater) =>
            setDemoRoom((prev) => (prev ? updater(prev) : prev))
          }
          onResetDemo={handleResetDemo}
        />
      );
    }

    return (
      <DotsAndBoxesGame
        roomId="DEMO"
        roomData={demoRoom}
        myRole="sourav"
        souravAvatar={demoSouravAvatar}
        sonaiAvatar={demoSonaiAvatar}
        onLeaveRoom={handleExitDemo}
        isDemo={true}
        onUpdateDemoRoom={(updater) =>
          setDemoRoom((prev) => (prev ? updater(prev) : prev))
        }
        onResetDemo={handleResetDemo}
      />
    );
  }

  // 5. Active Multiplayer Game View (Dots & Boxes or Love Ludo)
  if (!roomData && roomId && myRole) {
    return (
      <div className="min-h-[100dvh] bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-950 text-white flex flex-col items-center justify-center p-5 select-none">
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 max-w-xs w-full text-center space-y-4 shadow-2xl">
          <div className="w-8 h-8 rounded-full border-2 border-blue-400 border-t-transparent animate-spin mx-auto" />
          <div className="space-y-1">
            <h2 className="text-base font-bold">Resuming Match</h2>
            <p className="text-xs text-slate-400">
              Reconnecting to room {roomId}...
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              clearActiveSession();
              setRoomId(null);
              setRoomData(null);
              setMyRole(null);
              setView('home');
            }}
            className="w-full py-2 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 transition"
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  if (!roomData || !myRole || !roomId) {
    return null;
  }

  const souravAvatar = getDisplayAvatar('sourav');
  const sonaiAvatar = getDisplayAvatar('sonai');

  if (roomData.gameType === 'ludo') {
    return (
      <LoveLudoGame
        roomId={roomId}
        roomData={roomData}
        myRole={myRole}
        souravTokenImg={getLudoTokenAvatar('sourav')}
        sonaiTokenImg={getLudoTokenAvatar('sonai')}
        onLeaveRoom={handleLeaveRoom}
      />
    );
  }

  return (
    <DotsAndBoxesGame
      roomId={roomId}
      roomData={roomData}
      myRole={myRole}
      souravAvatar={souravAvatar}
      sonaiAvatar={sonaiAvatar}
      onLeaveRoom={handleLeaveRoom}
    />
  );
}
