import React, { useState, useEffect, useRef } from 'react';
import { db, testConnection } from './firebase';
import {
  collection,
  doc,
  setDoc,
  getDoc,
  updateDoc,
  onSnapshot,
  deleteDoc,
  serverTimestamp
} from 'firebase/firestore';
import {
  Users,
  Copy,
  Check,
  Plus,
  Play,
  RotateCcw,
  LogOut,
  Edit2,
  Sparkles,
  Trophy,
  Grid,
  ArrowRight,
  MonitorPlay,
  Undo2
} from 'lucide-react';

interface MoveHistoryEntry {
  lineType: 'h' | 'v';
  r: number;
  c: number;
  closedBoxes: Array<{ r: number; c: number }>;
  prevTurn: string;
  prevHostScore: number;
  prevGuestScore: number;
}

interface RoomData {
  roomId: string;
  hostName: string;
  guestName: string;
  gridSize: number; // e.g. 8 or 12 dots
  hostColor: 'blue' | 'pink';
  guestColor: 'blue' | 'pink';
  status: 'waiting' | 'playing' | 'finished';
  currentTurn: string; // name of player whose turn it is
  scores: Record<string, number>;
  lines: Record<string, { player: string; color: string }>;
  boxes: Record<string, { player: string; color: string; initial: string }>;
  winner: string | null;
  hostUndosLeft?: number;
  guestUndosLeft?: number;
  moveHistory?: MoveHistoryEntry[];
  lastUpdated?: any;
}

export default function App() {
  // Player name state with localStorage persistence
  const [playerName, setPlayerName] = useState<string>(() => {
    return localStorage.getItem('dots_boxes_player_name') || '';
  });
  const [isEditingName, setIsEditingName] = useState<boolean>(!playerName);
  const [tempName, setTempName] = useState<string>(playerName);

  // App navigation state: 'lobby' | 'create' | 'join' | 'game' | 'demo'
  const [view, setView] = useState<'lobby' | 'create' | 'join' | 'game' | 'demo'>('lobby');

  // Create room options
  const [gridSize, setGridSize] = useState<number>(8); // 8 or 12 dots
  const [hostColor, setHostColor] = useState<'blue' | 'pink'>('blue');

  // Join room options
  const [joinCode, setJoinCode] = useState<string>('');

  // Active room state (Firestore)
  const [roomId, setRoomId] = useState<string | null>(null);
  const [roomData, setRoomData] = useState<RoomData | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string>('');

  // Demo mode local state
  const [demoData, setDemoData] = useState<RoomData | null>(null);
  const [isUpdatingMove, setIsUpdatingMove] = useState<boolean>(false);

  // Invite link ?room= state
  const [pendingInviteRoom, setPendingInviteRoom] = useState<string>(() => {
    const param = new URLSearchParams(window.location.search).get('room');
    return param ? param.trim().toUpperCase() : '';
  });
  const autoJoinAttemptedRef = useRef<boolean>(false);

  // Test connection on mount
  useEffect(() => {
    testConnection();
  }, []);

  // Auto-join if ?room= is present and player name is already saved
  useEffect(() => {
    if (pendingInviteRoom && playerName && !isEditingName && !autoJoinAttemptedRef.current) {
      autoJoinAttemptedRef.current = true;
      setJoinCode(pendingInviteRoom);
      setView('join');
      void joinRoomByCode(pendingInviteRoom, playerName);
    }
  }, [pendingInviteRoom, playerName, isEditingName]);

  // Sync room data when roomId is set
  useEffect(() => {
    if (!roomId) return;
    const roomRef = doc(db, 'rooms', roomId);
    const unsubscribe = onSnapshot(
      roomRef,
      (docSnap) => {
        if (docSnap.exists()) {
          setRoomData(docSnap.data() as RoomData);
          setView('game');
        } else {
          setErrorMessage('Room was deleted or does not exist.');
          setView('lobby');
          setRoomId(null);
        }
      },
      (error) => {
        console.error('Firestore snapshot error:', error);
        setErrorMessage('Connection error. Please try again.');
      }
    );
    return () => unsubscribe();
  }, [roomId]);

  // Handle saving player name
  const handleSaveName = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = tempName.trim();
    if (!trimmed) return;
    setPlayerName(trimmed);
    localStorage.setItem('dots_boxes_player_name', trimmed);
    setIsEditingName(false);

    if (pendingInviteRoom && !autoJoinAttemptedRef.current) {
      autoJoinAttemptedRef.current = true;
      setJoinCode(pendingInviteRoom);
      setView('join');
      void joinRoomByCode(pendingInviteRoom, trimmed);
    }
  };

  // Generate random 5-character code
  const generateRoomCode = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 5; i++) {
      code += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return code;
  };

  // Start Demo Mode
  const handleStartDemo = () => {
    const p1 = playerName || 'Player 1';
    const p2 = p1 === 'Player 1' ? 'Player 2' : 'Friend (Player 2)';
    const initialDemo: RoomData = {
      roomId: 'DEMO1',
      hostName: p1,
      guestName: p2,
      gridSize: 8,
      hostColor: 'blue',
      guestColor: 'pink',
      status: 'playing',
      currentTurn: p1,
      scores: { [p1]: 0, [p2]: 0 },
      lines: {},
      boxes: {},
      winner: null,
      hostUndosLeft: 10,
      guestUndosLeft: 10,
      moveHistory: []
    };
    setDemoData(initialDemo);
    setView('demo');
  };

  // Create Room handler
  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!playerName) {
      setIsEditingName(true);
      return;
    }
    const newCode = generateRoomCode();
    const guestColor = hostColor === 'blue' ? 'pink' : 'blue';

    const initialRoom: RoomData = {
      roomId: newCode,
      hostName: playerName,
      guestName: '',
      gridSize: gridSize,
      hostColor: hostColor,
      guestColor: guestColor,
      status: 'waiting',
      currentTurn: playerName,
      scores: { [playerName]: 0 },
      lines: {},
      boxes: {},
      winner: null,
      hostUndosLeft: 10,
      guestUndosLeft: 10,
      moveHistory: [],
      lastUpdated: serverTimestamp()
    };

    try {
      await setDoc(doc(db, 'rooms', newCode), initialRoom);
      setRoomId(newCode);
      setErrorMessage('');
    } catch (err: any) {
      console.error('Error creating room:', err);
      setErrorMessage('Failed to create room. Please check connection.');
    }
  };

  // Shared Join Room helper (used by form submit and ?room= auto-join)
  const joinRoomByCode = async (rawCode: string, activeName: string) => {
    const code = rawCode.trim().toUpperCase();
    if (code.length !== 5) {
      setErrorMessage('Please enter a valid 5-character room code.');
      setPendingInviteRoom('');
      return;
    }

    try {
      const roomRef = doc(db, 'rooms', code);
      const docSnap = await getDoc(roomRef);

      if (!docSnap.exists()) {
        setErrorMessage('Room not found. Check the code and try again.');
        setPendingInviteRoom('');
        return;
      }

      const data = docSnap.data() as RoomData;
      if (data.status !== 'waiting') {
        setErrorMessage('This game has already started or finished.');
        setPendingInviteRoom('');
        return;
      }

      if (data.hostName === activeName) {
        setErrorMessage('You are already the host of this room.');
        setRoomId(code);
        setPendingInviteRoom('');
        if (window.location.search.includes('room=')) {
          window.history.replaceState({}, '', window.location.pathname);
        }
        return;
      }

      const updatedScores = { ...data.scores, [activeName]: 0 };

      await updateDoc(roomRef, {
        guestName: activeName,
        status: 'playing',
        scores: updatedScores,
        lastUpdated: serverTimestamp()
      });

      setRoomId(code);
      setErrorMessage('');
      setPendingInviteRoom('');
      if (window.location.search.includes('room=')) {
        window.history.replaceState({}, '', window.location.pathname);
      }
    } catch (err: any) {
      console.error('Error joining room:', err);
      setErrorMessage('Failed to join room. Please try again.');
      setPendingInviteRoom('');
    }
  };

  // Join Room handler
  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!playerName) {
      setIsEditingName(true);
      return;
    }
    await joinRoomByCode(joinCode, playerName);
  };

  // Share on WhatsApp
  const handleShareWhatsApp = () => {
    if (!roomData) return;
    const roomCode = roomData.roomId;
    const inviteUrl = `https://game-pi-steel-48.vercel.app/?room=${roomCode}`;
    window.open(
      `https://api.whatsapp.com/send?text=${encodeURIComponent(
        `Let's play Dots & Boxes! Room Code: ${roomCode}\n${inviteUrl}`
      )}`,
      '_blank'
    );
  };

  // Copy room code
  const copyCode = () => {
    if (!roomId) return;
    navigator.clipboard.writeText(roomId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Determine player's color in current room
  const getMyColor = () => {
    if (!roomData || !playerName) return 'blue';
    if (roomData.hostName === playerName) return roomData.hostColor;
    if (roomData.guestName === playerName) return roomData.guestColor;
    return 'blue';
  };

  // Check if it's my turn
  const isMyTurn = () => {
    if (!roomData) return false;
    if (roomData.status !== 'playing') return false;
    return roomData.currentTurn === playerName;
  };

  // Handle line click / tap in live room
  const handleLineClick = async (lineKey: string) => {
    if (!roomData || !roomId || isUpdatingMove) return;
    if (roomData.status !== 'playing') return;
    if (!isMyTurn()) return;
    if (roomData.lines[lineKey]) return; // already drawn

    const prevTurn = roomData.currentTurn;
    const prevHostScore = roomData.scores[roomData.hostName] || 0;
    const prevGuestScore = roomData.scores[roomData.guestName] || 0;
    const [lineType, rStr, cStr] = lineKey.split('_');
    const lineR = Number(rStr);
    const lineC = Number(cStr);

    const myColor = getMyColor();
    const newLines = {
      ...roomData.lines,
      [lineKey]: { player: playerName, color: myColor }
    };

    // Check ALL (N - 1) x (N - 1) boxes for newly completed squares
    const n = roomData.gridSize;
    const boxesCount = n - 1;
    const newBoxes = { ...roomData.boxes };
    const newScores = { ...roomData.scores };
    const closedBoxes: Array<{ r: number; c: number }> = [];

    for (let r = 0; r < boxesCount; r++) {
      for (let c = 0; c < boxesCount; c++) {
        const boxKey = `${r}_${c}`;
        if (!newBoxes[boxKey]) {
          const top = `h_${r}_${c}`;
          const bottom = `h_${r + 1}_${c}`;
          const left = `v_${r}_${c}`;
          const right = `v_${r}_${c + 1}`;

          if (newLines[top] && newLines[bottom] && newLines[left] && newLines[right]) {
            newBoxes[boxKey] = {
              player: playerName,
              color: myColor,
              initial: playerName.trim().charAt(0).toUpperCase() || 'P'
            };
            closedBoxes.push({ r, c });
          }
        }
      }
    }

    const newBoxesCompleted = closedBoxes.length;
    if (newBoxesCompleted > 0) {
      newScores[playerName] = (newScores[playerName] || 0) + newBoxesCompleted;
    }

    // Game Over Check: count all owned boxes
    const totalBoxes = boxesCount * boxesCount;
    const ownedBoxes = Object.keys(newBoxes).length;
    let newStatus: 'waiting' | 'playing' | 'finished' = roomData.status;
    let newWinner: string | null = null;

    if (ownedBoxes === totalBoxes) {
      newStatus = 'finished';
      const hostScore = newScores[roomData.hostName] || 0;
      const guestScore = newScores[roomData.guestName] || 0;
      if (hostScore > guestScore) {
        newWinner = roomData.hostName;
      } else if (guestScore > hostScore) {
        newWinner = roomData.guestName;
      } else {
        newWinner = 'Tie';
      }
    }

    // Turn Switching: keep turn on same player if game not over and newBoxesCompleted > 0
    const opponentName =
      roomData.hostName === playerName ? roomData.guestName : roomData.hostName;
    const nextTurn =
      newStatus !== 'finished' && newBoxesCompleted > 0 ? playerName : opponentName;

    const nextMoveHistory: MoveHistoryEntry[] = [
      ...(roomData.moveHistory || []),
      {
        lineType: lineType as 'h' | 'v',
        r: lineR,
        c: lineC,
        closedBoxes,
        prevTurn,
        prevHostScore,
        prevGuestScore
      }
    ];

    setIsUpdatingMove(true);
    try {
      const roomRef = doc(db, 'rooms', roomId);
      await updateDoc(roomRef, {
        lines: newLines,
        boxes: newBoxes,
        scores: newScores,
        currentTurn: nextTurn,
        status: newStatus,
        winner: newWinner,
        moveHistory: nextMoveHistory,
        lastUpdated: serverTimestamp()
      });
    } catch (err) {
      console.error('Error updating game state:', err);
    } finally {
      setIsUpdatingMove(false);
    }
  };

  // Undo / Back Turn handler (live room)
  const handleUndo = async () => {
    if (!roomData || !roomId || isUpdatingMove) return;
    if (roomData.status !== 'playing') return;
    if (!isMyTurn()) return;

    const history = roomData.moveHistory || [];
    if (history.length === 0) return;

    const isHost = roomData.hostName === playerName;
    const hostUndosLeft = roomData.hostUndosLeft ?? 10;
    const guestUndosLeft = roomData.guestUndosLeft ?? 10;
    const myUndosLeft = isHost ? hostUndosLeft : guestUndosLeft;
    if (myUndosLeft <= 0) return;

    const lastMove = history[history.length - 1];
    const nextMoveHistory = history.slice(0, -1);

    const newLines = { ...roomData.lines };
    delete newLines[`${lastMove.lineType}_${lastMove.r}_${lastMove.c}`];

    const newBoxes = { ...roomData.boxes };
    for (const box of lastMove.closedBoxes) {
      delete newBoxes[`${box.r}_${box.c}`];
    }

    const restoredScores: Record<string, number> = {
      ...roomData.scores,
      [roomData.hostName]: lastMove.prevHostScore
    };
    if (roomData.guestName) {
      restoredScores[roomData.guestName] = lastMove.prevGuestScore;
    }

    setIsUpdatingMove(true);
    try {
      const roomRef = doc(db, 'rooms', roomId);
      await updateDoc(roomRef, {
        moveHistory: nextMoveHistory,
        lines: newLines,
        boxes: newBoxes,
        currentTurn: lastMove.prevTurn,
        scores: restoredScores,
        hostUndosLeft: isHost ? hostUndosLeft - 1 : hostUndosLeft,
        guestUndosLeft: isHost ? guestUndosLeft : guestUndosLeft - 1,
        lastUpdated: serverTimestamp()
      });
    } catch (err) {
      console.error('Error undoing move:', err);
    } finally {
      setIsUpdatingMove(false);
    }
  };

  // Handle line click in Demo mode (local state, allows playing both sides)
  const handleDemoLineClick = (lineKey: string) => {
    if (!demoData || demoData.status !== 'playing') return;
    if (demoData.lines[lineKey]) return;

    const prevTurn = demoData.currentTurn;
    const prevHostScore = demoData.scores[demoData.hostName] || 0;
    const prevGuestScore = demoData.scores[demoData.guestName] || 0;
    const [lineType, rStr, cStr] = lineKey.split('_');
    const lineR = Number(rStr);
    const lineC = Number(cStr);

    const currentTurnPlayer = demoData.currentTurn;
    const isHostTurn = currentTurnPlayer === demoData.hostName;
    const currentColor = isHostTurn ? demoData.hostColor : demoData.guestColor;

    const newLines = {
      ...demoData.lines,
      [lineKey]: { player: currentTurnPlayer, color: currentColor }
    };

    // Check ALL (N - 1) x (N - 1) boxes for newly completed squares
    const n = demoData.gridSize;
    const boxesCount = n - 1;
    const newBoxes = { ...demoData.boxes };
    const newScores = { ...demoData.scores };
    const closedBoxes: Array<{ r: number; c: number }> = [];

    for (let r = 0; r < boxesCount; r++) {
      for (let c = 0; c < boxesCount; c++) {
        const boxKey = `${r}_${c}`;
        if (!newBoxes[boxKey]) {
          const top = `h_${r}_${c}`;
          const bottom = `h_${r + 1}_${c}`;
          const left = `v_${r}_${c}`;
          const right = `v_${r}_${c + 1}`;

          if (newLines[top] && newLines[bottom] && newLines[left] && newLines[right]) {
            newBoxes[boxKey] = {
              player: currentTurnPlayer,
              color: currentColor,
              initial: currentTurnPlayer.trim().charAt(0).toUpperCase() || 'P'
            };
            closedBoxes.push({ r, c });
          }
        }
      }
    }

    const newBoxesCompleted = closedBoxes.length;
    if (newBoxesCompleted > 0) {
      newScores[currentTurnPlayer] = (newScores[currentTurnPlayer] || 0) + newBoxesCompleted;
    }

    // Game Over Check: count all owned boxes
    const totalBoxes = boxesCount * boxesCount;
    const ownedBoxes = Object.keys(newBoxes).length;
    let newStatus: 'waiting' | 'playing' | 'finished' = demoData.status;
    let newWinner: string | null = null;

    if (ownedBoxes === totalBoxes) {
      newStatus = 'finished';
      const hostScore = newScores[demoData.hostName] || 0;
      const guestScore = newScores[demoData.guestName] || 0;
      if (hostScore > guestScore) {
        newWinner = demoData.hostName;
      } else if (guestScore > hostScore) {
        newWinner = demoData.guestName;
      } else {
        newWinner = 'Tie';
      }
    }

    // Turn Switching: keep turn on same player if game not over and newBoxesCompleted > 0
    const opponentName = isHostTurn ? demoData.guestName : demoData.hostName;
    const nextTurn =
      newStatus !== 'finished' && newBoxesCompleted > 0 ? currentTurnPlayer : opponentName;

    const nextMoveHistory: MoveHistoryEntry[] = [
      ...(demoData.moveHistory || []),
      {
        lineType: lineType as 'h' | 'v',
        r: lineR,
        c: lineC,
        closedBoxes,
        prevTurn,
        prevHostScore,
        prevGuestScore
      }
    ];

    setDemoData({
      ...demoData,
      lines: newLines,
      boxes: newBoxes,
      scores: newScores,
      currentTurn: nextTurn,
      status: newStatus,
      winner: newWinner,
      moveHistory: nextMoveHistory
    });
  };

  // Undo / Back Turn handler (Demo mode)
  const handleDemoUndo = () => {
    if (!demoData || demoData.status !== 'playing') return;
    const history = demoData.moveHistory || [];
    if (history.length === 0) return;

    const isHostTurn = demoData.currentTurn === demoData.hostName;
    const hostUndosLeft = demoData.hostUndosLeft ?? 10;
    const guestUndosLeft = demoData.guestUndosLeft ?? 10;
    const currentUndosLeft = isHostTurn ? hostUndosLeft : guestUndosLeft;
    if (currentUndosLeft <= 0) return;

    const lastMove = history[history.length - 1];
    const nextMoveHistory = history.slice(0, -1);

    const newLines = { ...demoData.lines };
    delete newLines[`${lastMove.lineType}_${lastMove.r}_${lastMove.c}`];

    const newBoxes = { ...demoData.boxes };
    for (const box of lastMove.closedBoxes) {
      delete newBoxes[`${box.r}_${box.c}`];
    }

    setDemoData({
      ...demoData,
      lines: newLines,
      boxes: newBoxes,
      scores: {
        [demoData.hostName]: lastMove.prevHostScore,
        [demoData.guestName]: lastMove.prevGuestScore
      },
      currentTurn: lastMove.prevTurn,
      hostUndosLeft: isHostTurn ? hostUndosLeft - 1 : hostUndosLeft,
      guestUndosLeft: isHostTurn ? guestUndosLeft : guestUndosLeft - 1,
      moveHistory: nextMoveHistory
    });
  };

  // Play Again handler (live room)
  const handlePlayAgain = async () => {
    if (!roomId || !roomData) return;
    const roomRef = doc(db, 'rooms', roomId);
    const resetScores: Record<string, number> = {};
    resetScores[roomData.hostName] = 0;
    if (roomData.guestName) resetScores[roomData.guestName] = 0;

    try {
      await updateDoc(roomRef, {
        status: 'playing',
        currentTurn: roomData.hostName,
        scores: resetScores,
        lines: {},
        boxes: {},
        winner: null,
        hostUndosLeft: 10,
        guestUndosLeft: 10,
        moveHistory: [],
        lastUpdated: serverTimestamp()
      });
    } catch (err) {
      console.error('Error restarting game:', err);
    }
  };

  // Restart Demo Mode
  const handleRestartDemo = () => {
    if (!demoData) return;
    const resetScores: Record<string, number> = {};
    resetScores[demoData.hostName] = 0;
    resetScores[demoData.guestName] = 0;
    setDemoData({
      ...demoData,
      status: 'playing',
      currentTurn: demoData.hostName,
      scores: resetScores,
      lines: {},
      boxes: {},
      winner: null,
      hostUndosLeft: 10,
      guestUndosLeft: 10,
      moveHistory: []
    });
  };

  // Leave Room / Back to Lobby
  const handleLeaveRoom = async () => {
    if (roomId && roomData && roomData.status === 'waiting') {
      try {
        await deleteDoc(doc(db, 'rooms', roomId));
      } catch (e) {
        // ignore
      }
    }
    setRoomId(null);
    setRoomData(null);
    setDemoData(null);
    setView('lobby');
  };

  // If player name is not set, show name prompt modal
  if (!playerName || isEditingName) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-900 via-indigo-950 to-purple-950 text-white flex items-center justify-center p-4">
        <div className="bg-slate-900/90 border border-slate-700/60 p-8 rounded-2xl shadow-2xl max-w-md w-full backdrop-blur-xl">
          <div className="flex items-center justify-center mb-6 text-pink-500">
            <div className="p-3 bg-pink-500/10 rounded-full border border-pink-500/20">
              <Sparkles className="w-8 h-8" />
            </div>
          </div>
          <h1 className="text-2xl font-black text-center mb-2 tracking-tight">Dots & Boxes Live</h1>
          <p className="text-slate-400 text-center text-sm mb-6">
            Enter your player name to start playing real-time multiplayer matches with friends.
          </p>

          <form onSubmit={handleSaveName} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                Your Player Name
              </label>
              <input
                type="text"
                maxLength={20}
                value={tempName}
                onChange={(e) => setTempName(e.target.value)}
                placeholder="e.g. Sourav"
                className="w-full px-4 py-3 bg-slate-800 border border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-pink-500 text-white font-medium placeholder-slate-500"
                autoFocus
                required
              />
            </div>
            <button
              type="submit"
              className="w-full py-3 bg-gradient-to-r from-pink-600 to-rose-600 hover:from-pink-500 hover:to-rose-500 text-white font-bold rounded-xl shadow-lg shadow-pink-600/30 transition transform active:scale-95 flex items-center justify-center gap-2"
            >
              <span>Continue to Lobby</span>
              <ArrowRight className="w-5 h-5" />
            </button>
          </form>
        </div>
      </div>
    );
  }

  const isActiveBoardView =
    view === 'demo' ||
    (view === 'game' &&
      roomData !== null &&
      (roomData.status === 'playing' || roomData.status === 'finished'));

  return (
    <div
      className={`${
        isActiveBoardView ? 'h-[100dvh] overflow-hidden' : 'min-h-[100dvh]'
      } bg-gradient-to-br from-slate-900 via-indigo-950 to-purple-950 text-white flex flex-col font-sans select-none`}
    >
      {/* Header */}
      <header
        className={`shrink-0 border-b border-slate-800/80 bg-slate-900/70 backdrop-blur-md flex items-center justify-between ${
          isActiveBoardView ? 'px-3 py-1.5' : 'px-4 sm:px-6 py-3.5'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div
            className={`${
              isActiveBoardView ? 'w-7 h-7 rounded-lg text-sm' : 'w-9 h-9 rounded-xl text-lg'
            } bg-gradient-to-br from-blue-500 to-pink-500 flex items-center justify-center shadow-lg shadow-indigo-500/20 font-black shrink-0`}
          >
            D
          </div>
          <div className="min-w-0">
            <h1
              className={`font-black tracking-tight bg-gradient-to-r from-blue-400 to-pink-400 bg-clip-text text-transparent truncate ${
                isActiveBoardView ? 'text-sm' : 'text-base sm:text-lg'
              }`}
            >
              Dots & Boxes Live
            </h1>
            {!isActiveBoardView && (
              <p className="text-[11px] text-slate-400 leading-tight">Real-time multiplayer</p>
            )}
          </div>
          {view === 'demo' && (
            <span className="ml-1 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded bg-slate-800 border border-slate-700 text-slate-300 shrink-0">
              Demo
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!isActiveBoardView && (
            <div className="flex items-center gap-1.5 bg-slate-800/80 border border-slate-700/60 px-2.5 py-1 rounded-full text-xs sm:text-sm">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              <span className="text-slate-300 hidden sm:inline">Playing as:</span>
              <strong className="text-white font-semibold max-w-[100px] sm:max-w-[140px] truncate">
                {playerName}
              </strong>
              <button
                onClick={() => {
                  setTempName(playerName);
                  setIsEditingName(true);
                }}
                className="text-slate-400 hover:text-white p-0.5 rounded transition"
                title="Change Name"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {isActiveBoardView && (
            <>
              {(() => {
                const isDemo = view === 'demo' && demoData !== null;
                const activeGame = isDemo ? demoData : roomData;
                if (!activeGame) return null;

                const myUndosLeft = isDemo
                  ? activeGame.currentTurn === activeGame.hostName
                    ? activeGame.hostUndosLeft ?? 10
                    : activeGame.guestUndosLeft ?? 10
                  : activeGame.hostName === playerName
                  ? activeGame.hostUndosLeft ?? 10
                  : activeGame.guestUndosLeft ?? 10;

                const canUndo = isDemo
                  ? activeGame.status === 'playing' &&
                    (activeGame.moveHistory?.length || 0) > 0 &&
                    myUndosLeft > 0
                  : isMyTurn() &&
                    (activeGame.moveHistory?.length || 0) > 0 &&
                    myUndosLeft > 0 &&
                    !isUpdatingMove;

                return (
                  <button
                    onClick={isDemo ? handleDemoUndo : handleUndo}
                    disabled={!canUndo}
                    className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-semibold transition ${
                      canUndo
                        ? 'bg-slate-800 hover:bg-slate-700 border-slate-600 text-white cursor-pointer'
                        : 'bg-slate-900/60 border-slate-800 text-slate-500 cursor-not-allowed opacity-60'
                    }`}
                    title="Undo last move"
                  >
                    <Undo2 className="w-3 h-3" />
                    <span>Undo ({myUndosLeft})</span>
                  </button>
                );
              })()}
              <div className="flex items-center gap-1 bg-slate-800/80 border border-slate-700/60 px-2 py-0.5 rounded-full text-[11px]">
                <strong className="text-slate-200 font-semibold max-w-[70px] sm:max-w-[120px] truncate">
                  {playerName}
                </strong>
                <button
                  onClick={() => {
                    setTempName(playerName);
                    setIsEditingName(true);
                  }}
                  className="text-slate-400 hover:text-white p-0.5 rounded transition"
                  title="Change Name"
                >
                  <Edit2 className="w-3 h-3" />
                </button>
              </div>
            </>
          )}

          {(roomId || view === 'demo') && (
            <button
              onClick={handleLeaveRoom}
              className={`flex items-center gap-1 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 font-medium rounded-lg transition ${
                isActiveBoardView ? 'px-2 py-1 text-[11px]' : 'px-3 py-1.5 text-sm rounded-xl'
              }`}
            >
              <LogOut className={isActiveBoardView ? 'w-3.5 h-3.5' : 'w-4 h-4'} />
              <span className={isActiveBoardView ? 'hidden sm:inline' : ''}>Leave Room</span>
            </button>
          )}
        </div>
      </header>

      {/* Error banner */}
      {errorMessage && (
        <div className="max-w-xl mx-auto mt-4 px-4 py-3 bg-rose-500/10 border border-rose-500/30 text-rose-300 text-sm rounded-xl flex items-center justify-between">
          <span>{errorMessage}</span>
          <button onClick={() => setErrorMessage('')} className="text-rose-400 hover:text-rose-200 font-bold ml-4">×</button>
        </div>
      )}

      {/* Main Content View: Lobby */}
      {view === 'lobby' && (
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-slate-900/80 border border-slate-800 p-8 rounded-3xl shadow-2xl backdrop-blur-xl space-y-6">
            <div className="text-center space-y-2">
              <h2 className="text-3xl font-black tracking-tight">Ready to Play?</h2>
              <p className="text-slate-400 text-sm">
                Create a live multiplayer room, join with a code, or test out the game instantly in Demo Mode.
              </p>
            </div>

            <div className="space-y-4 pt-2">
              <button
                onClick={() => setView('create')}
                className="w-full py-4 px-6 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold rounded-2xl shadow-lg shadow-blue-600/30 transition transform active:scale-95 flex items-center justify-between group"
              >
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-blue-500/20 rounded-xl">
                    <Plus className="w-6 h-6 text-blue-300" />
                  </div>
                  <div className="text-left">
                    <div className="text-lg">Create Room</div>
                    <div className="text-xs text-blue-200 font-normal">Host a live match & share code</div>
                  </div>
                </div>
                <ArrowRight className="w-5 h-5 text-blue-200 group-hover:translate-x-1 transition" />
              </button>

              <button
                onClick={() => setView('join')}
                className="w-full py-4 px-6 bg-slate-800 hover:bg-slate-750 border border-slate-700 hover:border-slate-600 text-white font-bold rounded-2xl transition transform active:scale-95 flex items-center justify-between group"
              >
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-pink-500/20 rounded-xl">
                    <Users className="w-6 h-6 text-pink-400" />
                  </div>
                  <div className="text-left">
                    <div className="text-lg">Join Room</div>
                    <div className="text-xs text-slate-400 font-normal">Enter a 5-character room code</div>
                  </div>
                </div>
                <ArrowRight className="w-5 h-5 text-slate-400 group-hover:translate-x-1 transition" />
              </button>

              <button
                onClick={handleStartDemo}
                className="w-full py-4 px-6 bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 text-white font-bold rounded-2xl shadow-lg shadow-purple-600/30 transition transform active:scale-95 flex items-center justify-between group"
              >
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-purple-500/20 rounded-xl">
                    <MonitorPlay className="w-6 h-6 text-purple-300" />
                  </div>
                  <div className="text-left">
                    <div className="text-lg">Play Demo Version</div>
                    <div className="text-xs text-purple-200 font-normal">Test gameplay locally right now</div>
                  </div>
                </div>
                <ArrowRight className="w-5 h-5 text-purple-200 group-hover:translate-x-1 transition" />
              </button>
            </div>
          </div>
        </main>
      )}

      {/* Create Room View */}
      {view === 'create' && (
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-slate-900/80 border border-slate-800 p-8 rounded-3xl shadow-2xl backdrop-blur-xl space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-2xl font-black tracking-tight">Create Game Room</h2>
              <button
                onClick={() => setView('lobby')}
                className="text-slate-400 hover:text-white text-sm font-medium"
              >
                Back
              </button>
            </div>

            <form onSubmit={handleCreateRoom} className="space-y-6">
              {/* Grid size selection */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">
                  Grid Size (Dots)
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setGridSize(8)}
                    className={`py-3 px-4 rounded-xl border text-sm font-bold transition flex items-center justify-center gap-2 ${
                      gridSize === 8
                        ? 'bg-blue-600/20 border-blue-500 text-blue-300 shadow-lg shadow-blue-500/10'
                        : 'bg-slate-800 border-slate-700 text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    <Grid className="w-4 h-4" />
                    <span>8 × 8 Dots</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGridSize(12)}
                    className={`py-3 px-4 rounded-xl border text-sm font-bold transition flex items-center justify-center gap-2 ${
                      gridSize === 12
                        ? 'bg-blue-600/20 border-blue-500 text-blue-300 shadow-lg shadow-blue-500/10'
                        : 'bg-slate-800 border-slate-700 text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    <Grid className="w-4 h-4" />
                    <span>12 × 12 Dots</span>
                  </button>
                </div>
              </div>

              {/* Color selection */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">
                  Your Color (Blue & Pink Only)
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setHostColor('blue')}
                    className={`py-3 px-4 rounded-xl border text-sm font-bold transition flex items-center justify-center gap-2 ${
                      hostColor === 'blue'
                        ? 'bg-blue-600/30 border-blue-500 text-blue-300 shadow-lg shadow-blue-500/20'
                        : 'bg-slate-800 border-slate-700 text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    <span className="w-4 h-4 rounded-full bg-blue-500 inline-block shadow"></span>
                    <span>Blue</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHostColor('pink')}
                    className={`py-3 px-4 rounded-xl border text-sm font-bold transition flex items-center justify-center gap-2 ${
                      hostColor === 'pink'
                        ? 'bg-pink-600/30 border-pink-500 text-pink-300 shadow-lg shadow-pink-500/20'
                        : 'bg-slate-800 border-slate-700 text-slate-400 hover:border-slate-600'
                    }`}
                  >
                    <span className="w-4 h-4 rounded-full bg-pink-500 inline-block shadow"></span>
                    <span>Pink</span>
                  </button>
                </div>
                <p className="text-xs text-slate-500">Guest will automatically be assigned the remaining color.</p>
              </div>

              <button
                type="submit"
                className="w-full py-4 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold rounded-2xl shadow-lg shadow-blue-600/30 transition transform active:scale-95 flex items-center justify-center gap-2"
              >
                <Play className="w-5 h-5 fill-current" />
                <span>Create Room</span>
              </button>
            </form>
          </div>
        </main>
      )}

      {/* Join Room View */}
      {view === 'join' && (
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-slate-900/80 border border-slate-800 p-8 rounded-3xl shadow-2xl backdrop-blur-xl space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-2xl font-black tracking-tight">Join Game Room</h2>
              <button
                onClick={() => setView('lobby')}
                className="text-slate-400 hover:text-white text-sm font-medium"
              >
                Back
              </button>
            </div>

            <form onSubmit={handleJoinRoom} className="space-y-6">
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider">
                  5-Character Room Code
                </label>
                <input
                  type="text"
                  maxLength={5}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="e.g. A3X9K"
                  className="w-full px-4 py-4 bg-slate-800 border border-slate-700 rounded-2xl text-center text-2xl font-black tracking-widest focus:outline-none focus:ring-2 focus:ring-pink-500 text-white placeholder-slate-600 uppercase"
                  autoFocus
                  required
                />
              </div>

              <button
                type="submit"
                className="w-full py-4 bg-gradient-to-r from-pink-600 to-rose-600 hover:from-pink-500 hover:to-rose-500 text-white font-bold rounded-2xl shadow-lg shadow-pink-600/30 transition transform active:scale-95 flex items-center justify-center gap-2"
              >
                <Users className="w-5 h-5" />
                <span>Join Match</span>
              </button>
            </form>
          </div>
        </main>
      )}

      {/* Demo Mode View */}
      {view === 'demo' && demoData && (
        <main className="flex-1 min-h-0 flex flex-col w-full overflow-hidden">
          {/* Ultra-Compact Top Pill Tabs Row */}
          <div className="shrink-0 w-full max-w-4xl mx-auto px-2 pt-1.5 pb-1 grid grid-cols-3 gap-1.5 items-center">
            {/* Player 1 Pill */}
            <div
              className={`px-2.5 py-1 rounded-full border flex items-center justify-between gap-1.5 min-w-0 transition ${
                demoData.currentTurn === demoData.hostName && demoData.status === 'playing'
                  ? demoData.hostColor === 'blue'
                    ? 'ring-2 ring-blue-400 shadow-sm shadow-blue-500/30'
                    : 'ring-2 ring-pink-400 shadow-sm shadow-pink-500/30'
                  : 'opacity-80'
              } ${
                demoData.hostColor === 'blue'
                  ? 'bg-blue-950/60 border-blue-500/50 text-blue-200'
                  : 'bg-pink-950/60 border-pink-500/50 text-pink-200'
              }`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    demoData.hostColor === 'blue' ? 'bg-blue-500' : 'bg-pink-500'
                  }`}
                />
                <span className="text-[11px] sm:text-xs font-bold text-white truncate">
                  {demoData.hostName}
                </span>
              </div>
              <span
                className={`text-xs sm:text-sm font-black shrink-0 ${
                  demoData.hostColor === 'blue' ? 'text-blue-300' : 'text-pink-300'
                }`}
              >
                {demoData.scores[demoData.hostName] || 0}
              </span>
            </div>

            {/* Center Turn / Winner Pill */}
            <div className="px-2 py-1 rounded-full bg-slate-900/90 border border-slate-700/70 flex items-center justify-center min-w-0">
              {demoData.status === 'playing' ? (
                <span
                  className={`text-[11px] sm:text-xs font-extrabold truncate ${
                    (demoData.currentTurn === demoData.hostName
                      ? demoData.hostColor
                      : demoData.guestColor) === 'blue'
                      ? 'text-blue-400'
                      : 'text-pink-400'
                  }`}
                >
                  {demoData.currentTurn}&apos;s Turn
                </span>
              ) : (
                <span className="text-[11px] sm:text-xs font-black text-amber-300 flex items-center gap-1 truncate">
                  <Trophy className="w-3 h-3 shrink-0" />
                  <span className="truncate">
                    {demoData.winner === 'Tie' ? 'Tie!' : `${demoData.winner} Wins!`}
                  </span>
                </span>
              )}
            </div>

            {/* Player 2 Pill */}
            <div
              className={`px-2.5 py-1 rounded-full border flex items-center justify-between gap-1.5 min-w-0 transition ${
                demoData.currentTurn === demoData.guestName && demoData.status === 'playing'
                  ? demoData.guestColor === 'blue'
                    ? 'ring-2 ring-blue-400 shadow-sm shadow-blue-500/30'
                    : 'ring-2 ring-pink-400 shadow-sm shadow-pink-500/30'
                  : 'opacity-80'
              } ${
                demoData.guestColor === 'blue'
                  ? 'bg-blue-950/60 border-blue-500/50 text-blue-200'
                  : 'bg-pink-950/60 border-pink-500/50 text-pink-200'
              }`}
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    demoData.guestColor === 'blue' ? 'bg-blue-500' : 'bg-pink-500'
                  }`}
                />
                <span className="text-[11px] sm:text-xs font-bold text-white truncate">
                  {demoData.guestName}
                </span>
              </div>
              <span
                className={`text-xs sm:text-sm font-black shrink-0 ${
                  demoData.guestColor === 'blue' ? 'text-blue-300' : 'text-pink-300'
                }`}
              >
                {demoData.scores[demoData.guestName] || 0}
              </span>
            </div>
          </div>

          {/* Full-Screen Expanding Board Container */}
          <div className="flex-1 min-h-0 w-full flex items-center justify-center p-1 sm:p-2">
            <DotsAndBoxesBoard
              gridSize={demoData.gridSize}
              lines={demoData.lines}
              boxes={demoData.boxes}
              onLineClick={handleDemoLineClick}
              isMyTurn={demoData.status === 'playing'}
              activeColor={
                demoData.currentTurn === demoData.hostName
                  ? demoData.hostColor
                  : demoData.guestColor
              }
            />
          </div>

          {/* Compact Finished / Play Again Bar */}
          {demoData.status === 'finished' && (
            <div className="shrink-0 w-full bg-slate-900/90 border-t border-slate-800 px-3 py-2 flex flex-wrap items-center justify-center gap-3 backdrop-blur-md">
              <div className="text-xs sm:text-sm font-bold flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-400" />
                <span>
                  {demoData.winner === 'Tie' ? "It's a Tie!" : `${demoData.winner} Wins!`}
                </span>
                <span className="text-slate-400 font-medium">
                  ({demoData.scores[demoData.hostName] || 0} - {demoData.scores[demoData.guestName] || 0})
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={handleRestartDemo}
                  className="px-3.5 py-1.5 bg-gradient-to-r from-blue-600 to-pink-600 hover:from-blue-500 hover:to-pink-500 text-white text-xs sm:text-sm font-bold rounded-full shadow-lg transition flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Play Again</span>
                </button>
                <button
                  onClick={() => setView('lobby')}
                  className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-white text-xs sm:text-sm font-bold rounded-full transition"
                >
                  Lobby
                </button>
              </div>
            </div>
          )}
        </main>
      )}

      {/* Game View (Live Room) */}
      {view === 'game' && roomData && (
        <main
          className={`flex-1 min-h-0 flex flex-col w-full ${
            roomData.status === 'waiting'
              ? 'items-center justify-center p-4 max-w-5xl mx-auto'
              : 'overflow-hidden'
          }`}
        >
          {/* Waiting for guest state */}
          {roomData.status === 'waiting' && (
            <div className="bg-slate-900/90 border border-slate-800 p-8 rounded-3xl shadow-2xl text-center max-w-md w-full space-y-6 backdrop-blur-xl">
              <div className="w-16 h-16 bg-blue-500/10 border border-blue-500/30 rounded-full flex items-center justify-center mx-auto text-blue-400 animate-pulse">
                <Users className="w-8 h-8" />
              </div>
              <div className="space-y-2">
                <h2 className="text-2xl font-black tracking-tight">Waiting for Player 2...</h2>
                <p className="text-slate-400 text-sm">
                  Share this room code with your opponent so they can join the match.
                </p>
              </div>

              <div className="bg-slate-800/80 border border-slate-700 p-4 rounded-2xl space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-2xl font-black tracking-widest text-blue-400">
                    {roomData.roomId}
                  </span>
                  <button
                    onClick={copyCode}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-sm flex items-center gap-2 transition"
                  >
                    {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    <span>{copied ? 'Copied!' : 'Copy'}</span>
                  </button>
                </div>

                <button
                  onClick={handleShareWhatsApp}
                  className="w-full py-2.5 px-4 bg-[#25D366] hover:bg-[#20bd5a] text-slate-950 font-bold rounded-xl text-sm flex items-center justify-center gap-2 transition shadow-lg shadow-[#25D366]/20"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="w-4 h-4 fill-current shrink-0"
                    aria-hidden="true"
                  >
                    <path d="M12.031 2c-5.516 0-9.969 4.453-9.969 9.969 0 1.766.469 3.484 1.344 5l-1.406 5.156 5.281-1.375c1.469.797 3.109 1.219 4.75 1.219 5.516 0 9.969-4.453 9.969-9.969S17.547 2 12.031 2zm5.813 14.125c-.25.703-1.438 1.344-2 1.422-.531.078-1.188.109-1.922-.125-.453-.141-1.031-.328-1.766-.656-3.094-1.344-5.109-4.469-5.266-4.672-.156-.203-1.266-1.688-1.266-3.219s.797-2.281 1.078-2.594c.281-.313.609-.391.813-.391.203 0 .406.016.578.016.188.016.438-.078.688.531.25.609.859 2.094.938 2.25.078.156.125.344.031.547-.109.203-.156.328-.313.5-.156.172-.328.391-.469.531-.156.156-.313.328-.141.641.172.313.781 1.297 1.672 2.094 1.156 1.031 2.125 1.344 2.438 1.5.313.156.484.125.672-.078.188-.203.766-.891.969-1.203.203-.313.406-.266.688-.156.281.109 1.797.844 2.109 1 .313.156.516.234.594.359.078.125.078.734-.172 1.438z" />
                  </svg>
                  <span>Share on WhatsApp</span>
                </button>
              </div>

              <button
                onClick={handleLeaveRoom}
                className="text-slate-400 hover:text-white text-sm font-medium transition"
              >
                Cancel & Return to Lobby
              </button>
            </div>
          )}

          {/* Playing / Finished game state */}
          {(roomData.status === 'playing' || roomData.status === 'finished') && (
            <div className="flex-1 min-h-0 w-full flex flex-col overflow-hidden">
              {/* Ultra-Compact Top Pill Tabs Row */}
              <div className="shrink-0 w-full max-w-4xl mx-auto px-2 pt-1.5 pb-1 grid grid-cols-3 gap-1.5 items-center">
                {/* Host Pill */}
                <div
                  className={`px-2.5 py-1 rounded-full border flex items-center justify-between gap-1.5 min-w-0 transition ${
                    roomData.currentTurn === roomData.hostName && roomData.status === 'playing'
                      ? roomData.hostColor === 'blue'
                        ? 'ring-2 ring-blue-400 shadow-sm shadow-blue-500/30'
                        : 'ring-2 ring-pink-400 shadow-sm shadow-pink-500/30'
                      : 'opacity-80'
                  } ${
                    roomData.hostColor === 'blue'
                      ? 'bg-blue-950/60 border-blue-500/50 text-blue-200'
                      : 'bg-pink-950/60 border-pink-500/50 text-pink-200'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        roomData.hostColor === 'blue' ? 'bg-blue-500' : 'bg-pink-500'
                      }`}
                    />
                    <span className="text-[11px] sm:text-xs font-bold text-white truncate">
                      {roomData.hostName}
                    </span>
                  </div>
                  <span
                    className={`text-xs sm:text-sm font-black shrink-0 ${
                      roomData.hostColor === 'blue' ? 'text-blue-300' : 'text-pink-300'
                    }`}
                  >
                    {roomData.scores[roomData.hostName] || 0}
                  </span>
                </div>

                {/* Center Turn / Winner Pill */}
                <div className="px-2 py-1 rounded-full bg-slate-900/90 border border-slate-700/70 flex items-center justify-center min-w-0">
                  {roomData.status === 'playing' ? (
                    (() => {
                      const activeTurnColor =
                        roomData.currentTurn === roomData.hostName
                          ? roomData.hostColor
                          : roomData.guestColor;
                      const mine = roomData.currentTurn === playerName;
                      return (
                        <span
                          className={`text-[11px] sm:text-xs font-extrabold truncate ${
                            activeTurnColor === 'blue' ? 'text-blue-400' : 'text-pink-400'
                          }`}
                        >
                          {mine ? 'Your Turn' : `${roomData.currentTurn}'s Turn`}
                        </span>
                      );
                    })()
                  ) : (
                    <span className="text-[11px] sm:text-xs font-black text-amber-300 flex items-center gap-1 truncate">
                      <Trophy className="w-3 h-3 shrink-0" />
                      <span className="truncate">
                        {roomData.winner === 'Tie' ? 'Tie!' : `${roomData.winner} Wins!`}
                      </span>
                    </span>
                  )}
                </div>

                {/* Guest Pill */}
                <div
                  className={`px-2.5 py-1 rounded-full border flex items-center justify-between gap-1.5 min-w-0 transition ${
                    roomData.currentTurn === roomData.guestName && roomData.status === 'playing'
                      ? roomData.guestColor === 'blue'
                        ? 'ring-2 ring-blue-400 shadow-sm shadow-blue-500/30'
                        : 'ring-2 ring-pink-400 shadow-sm shadow-pink-500/30'
                      : 'opacity-80'
                  } ${
                    roomData.guestColor === 'blue'
                      ? 'bg-blue-950/60 border-blue-500/50 text-blue-200'
                      : 'bg-pink-950/60 border-pink-500/50 text-pink-200'
                  }`}
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        roomData.guestColor === 'blue' ? 'bg-blue-500' : 'bg-pink-500'
                      }`}
                    />
                    <span className="text-[11px] sm:text-xs font-bold text-white truncate">
                      {roomData.guestName || 'Waiting...'}
                    </span>
                  </div>
                  <span
                    className={`text-xs sm:text-sm font-black shrink-0 ${
                      roomData.guestColor === 'blue' ? 'text-blue-300' : 'text-pink-300'
                    }`}
                  >
                    {roomData.guestName ? roomData.scores[roomData.guestName] || 0 : 0}
                  </span>
                </div>
              </div>

              {/* Full-Screen Expanding Board Container */}
              <div className="flex-1 min-h-0 w-full flex items-center justify-center p-1 sm:p-2">
                <DotsAndBoxesBoard
                  gridSize={roomData.gridSize}
                  lines={roomData.lines}
                  boxes={roomData.boxes}
                  onLineClick={handleLineClick}
                  isMyTurn={isMyTurn() && roomData.status === 'playing'}
                  activeColor={getMyColor()}
                />
              </div>

              {/* Compact Finished / Play Again Bar */}
              {roomData.status === 'finished' && (
                <div className="shrink-0 w-full bg-slate-900/90 border-t border-slate-800 px-3 py-2 flex flex-wrap items-center justify-center gap-3 backdrop-blur-md">
                  <div className="text-xs sm:text-sm font-bold flex items-center gap-2">
                    <Trophy className="w-4 h-4 text-amber-400" />
                    <span>
                      {roomData.winner === 'Tie' ? "It's a Tie!" : `${roomData.winner} Wins!`}
                    </span>
                    <span className="text-slate-400 font-medium">
                      ({roomData.scores[roomData.hostName] || 0} - {roomData.scores[roomData.guestName] || 0})
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handlePlayAgain}
                      className="px-3.5 py-1.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white text-xs sm:text-sm font-bold rounded-full shadow-lg transition flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Play Again</span>
                    </button>
                    <button
                      onClick={handleLeaveRoom}
                      className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-white text-xs sm:text-sm font-bold rounded-full transition"
                    >
                      Lobby
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </main>
      )}
    </div>
  );
}

// Dots and Boxes Render Component: Single responsive SVG with Dot-to-Dot Drag & Tap-then-Tap connection
interface BoardProps {
  gridSize: number; // N = 8 or 12 dots
  lines: Record<string, { player: string; color: string }>;
  boxes: Record<string, { player: string; color: string; initial: string }>;
  onLineClick: (lineKey: string) => void;
  isMyTurn: boolean;
  activeColor: 'blue' | 'pink';
}

function DotsAndBoxesBoard({
  gridSize,
  lines,
  boxes,
  onLineClick,
  isMyTurn,
  activeColor
}: BoardProps) {
  const N = gridSize;
  const boxesCount = N - 1;
  const spacing = 48;
  const padding = 24;
  const boardSize = padding * 2 + (N - 1) * spacing;

  const svgRef = useRef<SVGSVGElement | null>(null);
  const [selectedDot, setSelectedDot] = useState<{ r: number; c: number } | null>(null);
  const [dragPoint, setDragPoint] = useState<{ x: number; y: number } | null>(null);

  const dragOriginRef = useRef<{
    r: number;
    c: number;
    startX: number;
    startY: number;
    wasAlreadySelected: boolean;
    moved: boolean;
  } | null>(null);

  const activeHex = activeColor === 'blue' ? '#3b82f6' : '#ec4899';
  const activePreviewHex = activeColor === 'blue' ? '#60a5fa' : '#f472b6';
  const activeGlowRgba =
    activeColor === 'blue' ? 'rgba(59, 130, 246, 0.25)' : 'rgba(236, 72, 153, 0.25)';

  // Clear selection/drag whenever turn changes or grid resets
  useEffect(() => {
    if (!isMyTurn) {
      setSelectedDot(null);
      setDragPoint(null);
      dragOriginRef.current = null;
    }
  }, [isMyTurn, gridSize]);

  // Compute exact SVG viewBox (x, y) coordinates from client pointer coordinates
  const getSvgCoords = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const svg = svgRef.current;
    if (!svg) return null;

    const ctm = svg.getScreenCTM();
    if (ctm) {
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const transformed = pt.matrixTransform(ctm.inverse());
      return { x: transformed.x, y: transformed.y };
    }

    const rect = svg.getBoundingClientRect();
    const scale = Math.min(rect.width / boardSize, rect.height / boardSize);
    const offsetX = (rect.width - boardSize * scale) / 2;
    const offsetY = (rect.height - boardSize * scale) / 2;
    return {
      x: (clientX - rect.left - offsetX) / scale,
      y: (clientY - rect.top - offsetY) / scale
    };
  };

  // Compute line key between two orthogonal adjacent dots
  const getLineKeyBetween = (r1: number, c1: number, r2: number, c2: number): string | null => {
    if (Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1) return null;
    if (r1 === r2) {
      return `h_${r1}_${Math.min(c1, c2)}`;
    }
    return `v_${Math.min(r1, r2)}_${c1}`;
  };

  // Get all valid adjacent dots whose connecting line is still unclaimed
  const getAvailableNeighbors = (r: number, c: number) => {
    const candidates = [
      { r: r - 1, c },
      { r: r + 1, c },
      { r, c: c - 1 },
      { r, c: c + 1 }
    ];
    return candidates.filter((n) => {
      if (n.r < 0 || n.r >= N || n.c < 0 || n.c >= N) return false;
      const key = getLineKeyBetween(r, c, n.r, n.c);
      return key !== null && !lines[key];
    });
  };

  const commitConnection = (r1: number, c1: number, r2: number, c2: number) => {
    const key = getLineKeyBetween(r1, c1, r2, c2);
    if (!key || lines[key]) return false;
    onLineClick(key);
    return true;
  };

  const handleDotPointerDown = (
    r: number,
    c: number,
    e: React.PointerEvent<SVGCircleElement>
  ) => {
    if (!isMyTurn) return;
    e.preventDefault();
    e.stopPropagation();

    // Tap-then-Tap: if a dot is already selected and this dot is a valid unclaimed neighbor, connect!
    if (selectedDot) {
      const key = getLineKeyBetween(selectedDot.r, selectedDot.c, r, c);
      if (key && !lines[key]) {
        commitConnection(selectedDot.r, selectedDot.c, r, c);
        setSelectedDot(null);
        setDragPoint(null);
        dragOriginRef.current = null;
        return;
      }
    }

    // Only allow selecting dots that have at least one unclaimed edge
    const available = getAvailableNeighbors(r, c);
    if (available.length === 0) {
      setSelectedDot(null);
      setDragPoint(null);
      dragOriginRef.current = null;
      return;
    }

    const dotX = padding + c * spacing;
    const dotY = padding + r * spacing;
    const coords = getSvgCoords(e.clientX, e.clientY) || { x: dotX, y: dotY };
    const wasAlreadySelected = selectedDot?.r === r && selectedDot?.c === c;

    dragOriginRef.current = {
      r,
      c,
      startX: coords.x,
      startY: coords.y,
      wasAlreadySelected,
      moved: false
    };
    setSelectedDot({ r, c });
    setDragPoint(null);

    try {
      svgRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if synthetic event doesn't support pointer capture
    }
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const origin = dragOriginRef.current;
    if (!origin || !isMyTurn) return;

    const coords = getSvgCoords(e.clientX, e.clientY);
    if (!coords) return;

    if (!origin.moved && Math.hypot(coords.x - origin.startX, coords.y - origin.startY) > 6) {
      origin.moved = true;
    }

    if (origin.moved) {
      setDragPoint(coords);

      // Snap immediately as soon as pointer enters snap radius of a valid adjacent dot
      const neighbors = getAvailableNeighbors(origin.r, origin.c);
      const snapRadius = 20;
      let closest: { r: number; c: number; dist: number } | null = null;

      for (const n of neighbors) {
        const nx = padding + n.c * spacing;
        const ny = padding + n.r * spacing;
        const dist = Math.hypot(coords.x - nx, coords.y - ny);
        if (dist <= snapRadius && (!closest || dist < closest.dist)) {
          closest = { r: n.r, c: n.c, dist };
        }
      }

      if (closest) {
        commitConnection(origin.r, origin.c, closest.r, closest.c);
        dragOriginRef.current = null;
        setDragPoint(null);
        setSelectedDot(null);
        try {
          svgRef.current?.releasePointerCapture(e.pointerId);
        } catch {
          // Ignore
        }
      }
    }
  };

  const handleSvgPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const origin = dragOriginRef.current;
    if (!origin) return;

    dragOriginRef.current = null;
    try {
      svgRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }

    if (origin.moved) {
      const coords = getSvgCoords(e.clientX, e.clientY);
      if (coords) {
        const neighbors = getAvailableNeighbors(origin.r, origin.c);
        const snapRadius = 22;
        let closest: { r: number; c: number; dist: number } | null = null;

        for (const n of neighbors) {
          const nx = padding + n.c * spacing;
          const ny = padding + n.r * spacing;
          const dist = Math.hypot(coords.x - nx, coords.y - ny);
          if (dist <= snapRadius && (!closest || dist < closest.dist)) {
            closest = { r: n.r, c: n.c, dist };
          }
        }

        if (closest) {
          commitConnection(origin.r, origin.c, closest.r, closest.c);
        }
      }
      setDragPoint(null);
      setSelectedDot(null);
    } else {
      // Tap-then-Tap: released without dragging
      setDragPoint(null);
      if (origin.wasAlreadySelected) {
        // Tapping the selected dot again cancels selection
        setSelectedDot(null);
      } else {
        setSelectedDot({ r: origin.r, c: origin.c });
      }
    }
  };

  const handleSvgPointerCancel = () => {
    dragOriginRef.current = null;
    setDragPoint(null);
  };

  const handleSvgBackgroundPointerDown = () => {
    if (selectedDot && !dragOriginRef.current) {
      setSelectedDot(null);
      setDragPoint(null);
    }
  };

  const availableNeighborsSet = new Set<string>();
  if (selectedDot && isMyTurn) {
    for (const n of getAvailableNeighbors(selectedDot.r, selectedDot.c)) {
      availableNeighborsSet.add(`${n.r}_${n.c}`);
    }
  }

  return (
    <div className="w-full h-full flex items-center justify-center select-none">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${boardSize} ${boardSize}`}
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-full block select-none"
        style={{ touchAction: 'none' }}
        onPointerDown={handleSvgBackgroundPointerDown}
        onPointerMove={handleSvgPointerMove}
        onPointerUp={handleSvgPointerUp}
        onPointerCancel={handleSvgPointerCancel}
        role="img"
        aria-label={`${N} by ${N} Dots and Boxes board`}
      >
        {/* 1. Boxes layer (bottom) */}
        <g style={{ pointerEvents: 'none' }}>
          {Array.from({ length: boxesCount }, (_, r) =>
            Array.from({ length: boxesCount }, (_, c) => {
              const boxKey = `${r}_${c}`;
              const box = boxes[boxKey];
              const x = padding + c * spacing;
              const y = padding + r * spacing;

              const fill = box
                ? box.color === 'blue'
                  ? 'rgba(59, 130, 246, 0.28)'
                  : 'rgba(236, 72, 153, 0.28)'
                : 'rgba(15, 23, 42, 0.22)';

              const textColor = box
                ? box.color === 'blue'
                  ? '#93c5fd'
                  : '#f9a8d4'
                : 'transparent';

              return (
                <g key={`box_${boxKey}`}>
                  <rect
                    x={x}
                    y={y}
                    width={spacing}
                    height={spacing}
                    fill={fill}
                    rx={4}
                  />
                  {box && (
                    <text
                      x={x + spacing / 2}
                      y={y + spacing / 2}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill={textColor}
                      fontSize={20}
                      fontWeight={800}
                    >
                      {box.initial}
                    </text>
                  )}
                </g>
              );
            })
          )}
        </g>

        {/* 2. Lines layer (middle - purely visual, no click/tap listeners) */}
        <g style={{ pointerEvents: 'none' }}>
          {/* Horizontal Lines: N rows x (N - 1) cols */}
          {Array.from({ length: N }, (_, r) =>
            Array.from({ length: N - 1 }, (_, c) => {
              const hKey = `h_${r}_${c}`;
              const line = lines[hKey];
              const x1 = padding + c * spacing;
              const y1 = padding + r * spacing;
              const x2 = padding + (c + 1) * spacing;
              const y2 = padding + r * spacing;

              const stroke = line
                ? line.color === 'blue'
                  ? '#3b82f6'
                  : '#ec4899'
                : '#334155';

              return (
                <line
                  key={hKey}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={stroke}
                  strokeWidth={line ? 6 : 2.5}
                  strokeLinecap="round"
                  strokeOpacity={line ? 1 : 0.35}
                />
              );
            })
          )}

          {/* Vertical Lines: (N - 1) rows x N cols */}
          {Array.from({ length: N - 1 }, (_, r) =>
            Array.from({ length: N }, (_, c) => {
              const vKey = `v_${r}_${c}`;
              const line = lines[vKey];
              const x1 = padding + c * spacing;
              const y1 = padding + r * spacing;
              const x2 = padding + c * spacing;
              const y2 = padding + (r + 1) * spacing;

              const stroke = line
                ? line.color === 'blue'
                  ? '#3b82f6'
                  : '#ec4899'
                : '#334155';

              return (
                <line
                  key={vKey}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={stroke}
                  strokeWidth={line ? 6 : 2.5}
                  strokeLinecap="round"
                  strokeOpacity={line ? 1 : 0.35}
                />
              );
            })
          )}

          {/* Live rubber-band preview line when dragging from selectedDot */}
          {selectedDot && dragPoint && isMyTurn && (
            <line
              x1={padding + selectedDot.c * spacing}
              y1={padding + selectedDot.r * spacing}
              x2={dragPoint.x}
              y2={dragPoint.y}
              stroke={activePreviewHex}
              strokeWidth={5}
              strokeLinecap="round"
              strokeDasharray="6 5"
              strokeOpacity={0.9}
            />
          )}
        </g>

        {/* 3. Dots layer (top) */}
        <g>
          {Array.from({ length: N }, (_, r) =>
            Array.from({ length: N }, (_, c) => {
              const cx = padding + c * spacing;
              const cy = padding + r * spacing;
              const isSelected = selectedDot?.r === r && selectedDot?.c === c;
              const isValidNeighbor = availableNeighborsSet.has(`${r}_${c}`);
              const hasMoves = isMyTurn && getAvailableNeighbors(r, c).length > 0;
              const canInteract = isMyTurn && (hasMoves || isValidNeighbor);

              return (
                <g key={`dot_group_${r}_${c}`}>
                  {/* Selected dot glowing halo & ring */}
                  {isSelected && (
                    <>
                      <circle
                        cx={cx}
                        cy={cy}
                        r={15}
                        fill={activeGlowRgba}
                        style={{ pointerEvents: 'none' }}
                      />
                      <circle
                        cx={cx}
                        cy={cy}
                        r={11.5}
                        fill="none"
                        stroke={activeHex}
                        strokeWidth={2.5}
                        style={{ pointerEvents: 'none' }}
                      />
                    </>
                  )}

                  {/* Valid adjacent dot target ring for Tap-then-Tap / Drag */}
                  {isValidNeighbor && !isSelected && (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={11}
                      fill={activeGlowRgba}
                      stroke={activePreviewHex}
                      strokeWidth={1.75}
                      strokeDasharray="3 3"
                      style={{ pointerEvents: 'none' }}
                    />
                  )}

                  {/* Visible dot */}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={isSelected ? 7.5 : isValidNeighbor ? 6.5 : 5.5}
                    fill={
                      isSelected
                        ? activePreviewHex
                        : isValidNeighbor
                        ? '#f8fafc'
                        : '#e2e8f0'
                    }
                    stroke="#0f172a"
                    strokeWidth={1.5}
                    style={{ pointerEvents: 'none' }}
                  />

                  {/* Generous invisible touch hit-circle centered over dot */}
                  <circle
                    cx={cx}
                    cy={cy}
                    r={18}
                    fill="transparent"
                    onPointerDown={(e) => handleDotPointerDown(r, c, e)}
                    className={canInteract ? 'cursor-pointer' : 'cursor-default'}
                  />
                </g>
              );
            })
          )}
        </g>
      </svg>
    </div>
  );
}
