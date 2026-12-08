import React, { useState, useEffect } from 'react';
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
  MonitorPlay
} from 'lucide-react';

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

  // Test connection on mount
  useEffect(() => {
    testConnection();
  }, []);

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
      winner: null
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

  // Join Room handler
  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!playerName) {
      setIsEditingName(true);
      return;
    }
    const code = joinCode.trim().toUpperCase();
    if (code.length !== 5) {
      setErrorMessage('Please enter a valid 5-character room code.');
      return;
    }

    try {
      const roomRef = doc(db, 'rooms', code);
      const docSnap = await getDoc(roomRef);

      if (!docSnap.exists()) {
        setErrorMessage('Room not found. Check the code and try again.');
        return;
      }

      const data = docSnap.data() as RoomData;
      if (data.status !== 'waiting') {
        setErrorMessage('This game has already started or finished.');
        return;
      }

      if (data.hostName === playerName) {
        setErrorMessage('You are already the host of this room.');
        setRoomId(code);
        return;
      }

      const guestColor = data.hostColor === 'blue' ? 'pink' : 'blue';
      const updatedScores = { ...data.scores, [playerName]: 0 };

      await updateDoc(roomRef, {
        guestName: playerName,
        status: 'playing',
        scores: updatedScores,
        lastUpdated: serverTimestamp()
      });

      setRoomId(code);
      setErrorMessage('');
    } catch (err: any) {
      console.error('Error joining room:', err);
      setErrorMessage('Failed to join room. Please try again.');
    }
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
    let newBoxesCompleted = 0;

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
            newBoxesCompleted++;
          }
        }
      }
    }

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
        lastUpdated: serverTimestamp()
      });
    } catch (err) {
      console.error('Error updating game state:', err);
    } finally {
      setIsUpdatingMove(false);
    }
  };

  // Handle line click in Demo mode (local state, allows playing both sides)
  const handleDemoLineClick = (lineKey: string) => {
    if (!demoData || demoData.status !== 'playing') return;
    if (demoData.lines[lineKey]) return;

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
    let newBoxesCompleted = 0;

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
            newBoxesCompleted++;
          }
        }
      }
    }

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

    setDemoData({
      ...demoData,
      lines: newLines,
      boxes: newBoxes,
      scores: newScores,
      currentTurn: nextTurn,
      status: newStatus,
      winner: newWinner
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
      winner: null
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

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-indigo-950 to-purple-950 text-white flex flex-col font-sans select-none">
      {/* Header */}
      <header className="border-b border-slate-800 bg-slate-900/60 backdrop-blur-md px-6 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-pink-500 flex items-center justify-center shadow-lg shadow-indigo-500/20 font-black text-xl">
            D
          </div>
          <div>
            <h1 className="font-black text-lg tracking-tight bg-gradient-to-r from-blue-400 to-pink-400 bg-clip-text text-transparent">
              Dots & Boxes Live
            </h1>
            <p className="text-xs text-slate-400">Real-time multiplayer</p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 bg-slate-800/80 border border-slate-700/60 px-3 py-1.5 rounded-full text-sm">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></span>
            <span className="text-slate-300">Playing as:</span>
            <strong className="text-white font-semibold">{playerName}</strong>
            <button
              onClick={() => {
                setTempName(playerName);
                setIsEditingName(true);
              }}
              className="ml-1 text-slate-400 hover:text-white p-1 rounded transition"
              title="Change Name"
            >
              <Edit2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {(roomId || view === 'demo') && (
            <button
              onClick={handleLeaveRoom}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 text-sm font-medium rounded-xl transition"
            >
              <LogOut className="w-4 h-4" />
              <span>Leave Room</span>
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
        <main className="flex-1 flex flex-col items-center justify-center p-4 max-w-5xl mx-auto w-full">
          <div className="w-full flex flex-col items-center space-y-6">
            {/* Demo Header Notice */}
            <div className="bg-purple-500/10 border border-purple-500/30 px-4 py-2 rounded-xl text-purple-300 text-xs font-medium flex items-center gap-2">
              <Sparkles className="w-4 h-4" />
              <span>Demo Mode Active: You can play both Player 1 and Player 2 locally to test mechanics!</span>
            </div>

            {/* Scoreboard & Turn indicator */}
            <div className="w-full max-w-3xl grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
              {/* Player 1 Card */}
              <div
                className={`p-4 rounded-2xl border backdrop-blur-xl flex items-center justify-between transition ${
                  demoData.currentTurn === demoData.hostName && demoData.status === 'playing'
                    ? demoData.hostColor === 'blue'
                      ? 'ring-2 ring-blue-400 shadow-lg shadow-blue-500/20'
                      : 'ring-2 ring-pink-400 shadow-lg shadow-pink-500/20'
                    : ''
                } ${
                  demoData.hostColor === 'blue'
                    ? 'bg-blue-950/40 border-blue-500/40 text-blue-200'
                    : 'bg-pink-950/40 border-pink-500/40 text-pink-200'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`w-4 h-4 rounded-full ${
                      demoData.hostColor === 'blue' ? 'bg-blue-500' : 'bg-pink-500'
                    }`}
                  ></div>
                  <div>
                    <div className="font-bold text-white text-sm truncate max-w-[120px]">
                      {demoData.hostName}
                    </div>
                    <div className="text-xs opacity-75 uppercase font-semibold">Player 1</div>
                  </div>
                </div>
                <div className="text-3xl font-black">
                  {demoData.scores[demoData.hostName] || 0}
                </div>
              </div>

              {/* Status / Turn center card */}
              <div className="text-center bg-slate-900/80 border border-slate-800 p-4 rounded-2xl shadow-xl">
                {demoData.status === 'playing' ? (
                  <div>
                    <div className="text-xs uppercase tracking-wider text-slate-400 mb-1">Current Turn</div>
                    <div
                      className={`text-base font-black ${
                        (demoData.currentTurn === demoData.hostName ? demoData.hostColor : demoData.guestColor) === 'blue'
                          ? 'text-blue-400'
                          : 'text-pink-400'
                      }`}
                    >
                      {demoData.currentTurn}'s Turn
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="text-xs uppercase tracking-wider text-amber-400 font-bold mb-1 flex items-center justify-center gap-1">
                      <Trophy className="w-3.5 h-3.5" />
                      <span>Demo Finished</span>
                    </div>
                    <div className="text-base font-black text-white">
                      {demoData.winner === 'Tie' ? "It's a Tie!" : `${demoData.winner} Wins!`}
                    </div>
                  </div>
                )}
              </div>

              {/* Player 2 Card */}
              <div
                className={`p-4 rounded-2xl border backdrop-blur-xl flex items-center justify-between transition ${
                  demoData.currentTurn === demoData.guestName && demoData.status === 'playing'
                    ? demoData.guestColor === 'blue'
                      ? 'ring-2 ring-blue-400 shadow-lg shadow-blue-500/20'
                      : 'ring-2 ring-pink-400 shadow-lg shadow-pink-500/20'
                    : ''
                } ${
                  demoData.guestColor === 'blue'
                    ? 'bg-blue-950/40 border-blue-500/40 text-blue-200'
                    : 'bg-pink-950/40 border-pink-500/40 text-pink-200'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`w-4 h-4 rounded-full ${
                      demoData.guestColor === 'blue' ? 'bg-blue-500' : 'bg-pink-500'
                    }`}
                  ></div>
                  <div>
                    <div className="font-bold text-white text-sm truncate max-w-[120px]">
                      {demoData.guestName}
                    </div>
                    <div className="text-xs opacity-75 uppercase font-semibold">Player 2</div>
                  </div>
                </div>
                <div className="text-3xl font-black">
                  {demoData.scores[demoData.guestName] || 0}
                </div>
              </div>
            </div>

            {/* Game Board Container */}
            <div className="w-full max-w-xl bg-slate-900/90 border border-slate-800 p-3 sm:p-6 rounded-3xl shadow-2xl backdrop-blur-xl">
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

            {/* Finished / Restart Demo Action */}
            {demoData.status === 'finished' && (
              <div className="flex gap-4">
                <button
                  onClick={handleRestartDemo}
                  className="px-6 py-3 bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 text-white font-bold rounded-xl shadow-lg shadow-purple-600/30 transition flex items-center gap-2"
                >
                  <RotateCcw className="w-5 h-5" />
                  <span>Play Again (Demo)</span>
                </button>
                <button
                  onClick={() => setView('lobby')}
                  className="px-6 py-3 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl transition"
                >
                  Back to Lobby
                </button>
              </div>
            )}
          </div>
        </main>
      )}

      {/* Game View (Live Room) */}
      {view === 'game' && roomData && (
        <main className="flex-1 flex flex-col items-center justify-center p-4 max-w-5xl mx-auto w-full">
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

              <div className="bg-slate-800/80 border border-slate-700 p-4 rounded-2xl flex items-center justify-between">
                <span className="text-2xl font-black tracking-widest text-blue-400">{roomData.roomId}</span>
                <button
                  onClick={copyCode}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-xl text-sm flex items-center gap-2 transition"
                >
                  {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copied ? 'Copied!' : 'Copy'}</span>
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
            <div className="w-full flex flex-col items-center space-y-6">
              {/* Scoreboard & Turn indicator */}
              <div className="w-full max-w-3xl grid grid-cols-1 md:grid-cols-3 gap-4 items-center">
                {/* Host Card */}
                <div
                  className={`p-4 rounded-2xl border backdrop-blur-xl flex items-center justify-between transition ${
                    roomData.currentTurn === roomData.hostName && roomData.status === 'playing'
                      ? roomData.hostColor === 'blue'
                        ? 'ring-2 ring-blue-400 shadow-lg shadow-blue-500/20'
                        : 'ring-2 ring-pink-400 shadow-lg shadow-pink-500/20'
                      : ''
                  } ${
                    roomData.hostColor === 'blue'
                      ? 'bg-blue-950/40 border-blue-500/40 text-blue-200'
                      : 'bg-pink-950/40 border-pink-500/40 text-pink-200'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-4 h-4 rounded-full ${
                        roomData.hostColor === 'blue' ? 'bg-blue-500' : 'bg-pink-500'
                      }`}
                    ></div>
                    <div>
                      <div className="font-bold text-white text-sm truncate max-w-[120px]">
                        {roomData.hostName} {roomData.hostName === playerName && '(You)'}
                      </div>
                      <div className="text-xs opacity-75 uppercase font-semibold">Host</div>
                    </div>
                  </div>
                  <div className="text-3xl font-black">
                    {roomData.scores[roomData.hostName] || 0}
                  </div>
                </div>

                {/* Status / Turn center card */}
                <div className="text-center bg-slate-900/80 border border-slate-800 p-4 rounded-2xl shadow-xl">
                  {roomData.status === 'playing' ? (
                    (() => {
                      const activeTurnColor =
                        roomData.currentTurn === roomData.hostName
                          ? roomData.hostColor
                          : roomData.guestColor;
                      return (
                        <div>
                          <div className="text-xs uppercase tracking-wider text-slate-400 mb-1">Current Turn</div>
                          <div
                            className={`text-base font-black flex items-center justify-center gap-2 ${
                              activeTurnColor === 'blue' ? 'text-blue-400' : 'text-pink-400'
                            }`}
                          >
                            <span>{roomData.currentTurn}</span>
                            {roomData.currentTurn === playerName && (
                              <span
                                className={`text-xs px-2 py-0.5 rounded-full font-semibold ${
                                  activeTurnColor === 'blue'
                                    ? 'bg-blue-500/20 text-blue-300'
                                    : 'bg-pink-500/20 text-pink-300'
                                }`}
                              >
                                Your Turn
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })()
                  ) : (
                    <div>
                      <div className="text-xs uppercase tracking-wider text-amber-400 font-bold mb-1 flex items-center justify-center gap-1">
                        <Trophy className="w-3.5 h-3.5" />
                        <span>Match Finished</span>
                      </div>
                      <div className="text-base font-black text-white">
                        {roomData.winner === 'Tie' ? "It's a Tie!" : `${roomData.winner} Wins!`}
                      </div>
                    </div>
                  )}
                </div>

                {/* Guest Card */}
                <div
                  className={`p-4 rounded-2xl border backdrop-blur-xl flex items-center justify-between transition ${
                    roomData.currentTurn === roomData.guestName && roomData.status === 'playing'
                      ? roomData.guestColor === 'blue'
                        ? 'ring-2 ring-blue-400 shadow-lg shadow-blue-500/20'
                        : 'ring-2 ring-pink-400 shadow-lg shadow-pink-500/20'
                      : ''
                  } ${
                    roomData.guestColor === 'blue'
                      ? 'bg-blue-950/40 border-blue-500/40 text-blue-200'
                      : 'bg-pink-950/40 border-pink-500/40 text-pink-200'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-4 h-4 rounded-full ${
                        roomData.guestColor === 'blue' ? 'bg-blue-500' : 'bg-pink-500'
                      }`}
                    ></div>
                    <div>
                      <div className="font-bold text-white text-sm truncate max-w-[120px]">
                        {roomData.guestName || 'Waiting...'} {roomData.guestName === playerName && '(You)'}
                      </div>
                      <div className="text-xs opacity-75 uppercase font-semibold">Guest</div>
                    </div>
                  </div>
                  <div className="text-3xl font-black">
                    {roomData.guestName ? roomData.scores[roomData.guestName] || 0 : 0}
                  </div>
                </div>
              </div>

              {/* Game Board Container */}
              <div className="w-full max-w-xl bg-slate-900/90 border border-slate-800 p-3 sm:p-6 rounded-3xl shadow-2xl backdrop-blur-xl">
                <DotsAndBoxesBoard
                  gridSize={roomData.gridSize}
                  lines={roomData.lines}
                  boxes={roomData.boxes}
                  onLineClick={handleLineClick}
                  isMyTurn={isMyTurn() && roomData.status === 'playing'}
                  activeColor={getMyColor()}
                />
              </div>

              {/* Finished / Play Again Action */}
              {roomData.status === 'finished' && (
                <div className="flex gap-4">
                  <button
                    onClick={handlePlayAgain}
                    className="px-6 py-3 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold rounded-xl shadow-lg shadow-blue-600/30 transition flex items-center gap-2"
                  >
                    <RotateCcw className="w-5 h-5" />
                    <span>Play Again</span>
                  </button>
                  <button
                    onClick={handleLeaveRoom}
                    className="px-6 py-3 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-xl transition"
                  >
                    Back to Lobby
                  </button>
                </div>
              )}
            </div>
          )}
        </main>
      )}
    </div>
  );
}

// Dots and Boxes Render Component using a single responsive SVG with exact (x, y) coordinates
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

  const hoverColor = activeColor === 'blue' ? '#60a5fa' : '#f472b6';

  return (
    <div className="w-full flex items-center justify-center select-none">
      <svg
        viewBox={`0 0 ${boardSize} ${boardSize}`}
        className="w-full h-auto max-w-[560px] mx-auto block touch-manipulation"
        role="img"
        aria-label={`${N} by ${N} Dots and Boxes board`}
      >
        {/* 1. Boxes layer (bottom) */}
        <g>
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
                : 'rgba(15, 23, 42, 0.25)';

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
                      style={{ pointerEvents: 'none' }}
                    >
                      {box.initial}
                    </text>
                  )}
                </g>
              );
            })
          )}
        </g>

        {/* 2. Lines layer (middle) */}
        <g>
          {/* Horizontal Lines: N rows x (N - 1) cols */}
          {Array.from({ length: N }, (_, r) =>
            Array.from({ length: N - 1 }, (_, c) => {
              const hKey = `h_${r}_${c}`;
              const line = lines[hKey];
              const x1 = padding + c * spacing;
              const y1 = padding + r * spacing;
              const x2 = padding + (c + 1) * spacing;
              const y2 = padding + r * spacing;
              const canClick = !line && isMyTurn;

              const stroke = line
                ? line.color === 'blue'
                  ? '#3b82f6'
                  : '#ec4899'
                : '#334155';

              return (
                <g
                  key={hKey}
                  onClick={() => canClick && onLineClick(hKey)}
                  className={canClick ? 'cursor-pointer group' : 'cursor-default'}
                >
                  {/* Visible track or claimed line */}
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={stroke}
                    strokeWidth={line ? 6 : 3}
                    strokeLinecap="round"
                    strokeOpacity={line ? 1 : isMyTurn ? 0.65 : 0.3}
                  />
                  {/* Hover preview line */}
                  {canClick && (
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={hoverColor}
                      strokeWidth={6}
                      strokeLinecap="round"
                      className="opacity-0 group-hover:opacity-75 transition-opacity duration-150"
                    />
                  )}
                  {/* Wide invisible hit area for effortless mobile tapping */}
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke="transparent"
                    strokeWidth={22}
                    strokeLinecap="round"
                  />
                </g>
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
              const canClick = !line && isMyTurn;

              const stroke = line
                ? line.color === 'blue'
                  ? '#3b82f6'
                  : '#ec4899'
                : '#334155';

              return (
                <g
                  key={vKey}
                  onClick={() => canClick && onLineClick(vKey)}
                  className={canClick ? 'cursor-pointer group' : 'cursor-default'}
                >
                  {/* Visible track or claimed line */}
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={stroke}
                    strokeWidth={line ? 6 : 3}
                    strokeLinecap="round"
                    strokeOpacity={line ? 1 : isMyTurn ? 0.65 : 0.3}
                  />
                  {/* Hover preview line */}
                  {canClick && (
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={hoverColor}
                      strokeWidth={6}
                      strokeLinecap="round"
                      className="opacity-0 group-hover:opacity-75 transition-opacity duration-150"
                    />
                  )}
                  {/* Wide invisible hit area for effortless mobile tapping */}
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke="transparent"
                    strokeWidth={22}
                    strokeLinecap="round"
                  />
                </g>
              );
            })
          )}
        </g>

        {/* 3. Dots layer (top) */}
        <g>
          {Array.from({ length: N }, (_, r) =>
            Array.from({ length: N }, (_, c) => (
              <circle
                key={`dot_${r}_${c}`}
                cx={padding + c * spacing}
                cy={padding + r * spacing}
                r={5.5}
                fill="#e2e8f0"
                stroke="#0f172a"
                strokeWidth={1.5}
                style={{ pointerEvents: 'none' }}
              />
            ))
          )}
        </g>
      </svg>
    </div>
  );
}
