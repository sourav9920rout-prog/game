import React, { useState, useEffect, useRef, useCallback } from 'react';
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { RotateCcw, LogOut, Trophy, Undo2, Bot, User } from 'lucide-react';
import { MoveHistoryEntry, PLAYER_META, PlayerRole, RoomData } from '../types';

interface DotsAndBoxesGameProps {
  roomId: string;
  roomData: RoomData;
  myRole: PlayerRole;
  souravAvatar: string;
  sonaiAvatar: string;
  onLeaveRoom: () => void;
  isDemo?: boolean;
  onUpdateDemoRoom?: (updater: (prev: RoomData) => RoomData) => void;
  onResetDemo?: () => void;
}

function pickBotLine(
  gridSize: number,
  lines: Record<string, PlayerRole>
): string | null {
  const N = gridSize;
  const boxesCount = N - 1;
  const allUnclaimed: string[] = [];

  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N - 1; c++) {
      const key = `h_${r}_${c}`;
      if (!lines[key]) allUnclaimed.push(key);
    }
  }
  for (let r = 0; r < N - 1; r++) {
    for (let c = 0; c < N; c++) {
      const key = `v_${r}_${c}`;
      if (!lines[key]) allUnclaimed.push(key);
    }
  }

  if (allUnclaimed.length === 0) return null;

  const getAdjacentBoxCounts = (lineKey: string): number[] => {
    const [type, rStr, cStr] = lineKey.split('_');
    const r = Number(rStr);
    const c = Number(cStr);
    const adjacent: Array<{ br: number; bc: number }> = [];

    if (type === 'h') {
      if (r > 0) adjacent.push({ br: r - 1, bc: c });
      if (r < boxesCount) adjacent.push({ br: r, bc: c });
    } else {
      if (c > 0) adjacent.push({ br: r, bc: c - 1 });
      if (c < boxesCount) adjacent.push({ br: r, bc: c });
    }

    return adjacent.map(({ br, bc }) => {
      let count = 0;
      if (lines[`h_${br}_${bc}`]) count++;
      if (lines[`h_${br + 1}_${bc}`]) count++;
      if (lines[`v_${br}_${bc}`]) count++;
      if (lines[`v_${br}_${bc + 1}`]) count++;
      return count;
    });
  };

  // 1. Complete any 3-sided box immediately
  const scoringLines = allUnclaimed.filter((k) =>
    getAdjacentBoxCounts(k).some((cnt) => cnt === 3)
  );
  if (scoringLines.length > 0) {
    return scoringLines[Math.floor(Math.random() * scoringLines.length)];
  }

  // 2. Otherwise prefer safe lines that don't leave a 3-sided box
  const safeLines = allUnclaimed.filter((k) =>
    getAdjacentBoxCounts(k).every((cnt) => cnt < 2)
  );
  if (safeLines.length > 0) {
    return safeLines[Math.floor(Math.random() * safeLines.length)];
  }

  // 3. Fallback to any unclaimed line
  return allUnclaimed[Math.floor(Math.random() * allUnclaimed.length)];
}

export default function DotsAndBoxesGame({
  roomId,
  roomData,
  myRole,
  souravAvatar,
  sonaiAvatar,
  onLeaveRoom,
  isDemo = false,
  onUpdateDemoRoom,
  onResetDemo
}: DotsAndBoxesGameProps) {
  const [isUpdatingMove, setIsUpdatingMove] = useState<boolean>(false);
  const [sonaiBotMode, setSonaiBotMode] = useState<'manual' | 'bot'>('manual');
  const actionLockRef = useRef<boolean>(false);

  const gridSize = roomData.gridSize || 8;
  const lines = roomData.lines || {};
  const boxes = roomData.boxes || {};
  const scores = roomData.scores || { sourav: 0, sonai: 0 };

  // In Demo Mode: if Sonai is Manual, user controls whichever player's turn it currently is;
  // if Sonai is Auto-Bot, user controls Sourav and bot plays Sonai.
  const effectiveControlRole: PlayerRole = isDemo
    ? sonaiBotMode === 'manual'
      ? roomData.currentTurn
      : 'sourav'
    : myRole;

  const isMyTurn =
    roomData.status === 'playing' && roomData.currentTurn === effectiveControlRole;

  const commitLineMove = useCallback(
    async (lineKey: string, actingRole: PlayerRole) => {
      if (actionLockRef.current || isUpdatingMove) return;
      if (roomData.status !== 'playing') return;
      if (roomData.currentTurn !== actingRole) return;
      if (lines[lineKey]) return;

      actionLockRef.current = true;
      const prevTurn = roomData.currentTurn;
      const prevSouravScore = scores.sourav || 0;
      const prevSonaiScore = scores.sonai || 0;
      const [lineType, rStr, cStr] = lineKey.split('_');
      const lineR = Number(rStr);
      const lineC = Number(cStr);

      const newLines: Record<string, PlayerRole> = {
        ...lines,
        [lineKey]: actingRole
      };

      const N = gridSize;
      const boxesCount = N - 1;
      const newBoxes: Record<string, PlayerRole> = { ...boxes };
      const newScores = {
        sourav: prevSouravScore,
        sonai: prevSonaiScore
      };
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
              newBoxes[boxKey] = actingRole;
              closedBoxes.push({ r, c });
            }
          }
        }
      }

      const newBoxesCompleted = closedBoxes.length;
      if (newBoxesCompleted > 0) {
        newScores[actingRole] = (newScores[actingRole] || 0) + newBoxesCompleted;
      }

      const totalBoxes = boxesCount * boxesCount;
      const ownedBoxes = Object.keys(newBoxes).length;
      let newStatus: 'waiting' | 'playing' | 'finished' = roomData.status;
      let newWinner: PlayerRole | 'tie' | null = null;

      if (ownedBoxes === totalBoxes) {
        newStatus = 'finished';
        if (newScores.sourav > newScores.sonai) {
          newWinner = 'sourav';
        } else if (newScores.sonai > newScores.sourav) {
          newWinner = 'sonai';
        } else {
          newWinner = 'tie';
        }
      }

      const otherRole: PlayerRole = actingRole === 'sourav' ? 'sonai' : 'sourav';
      const nextTurn: PlayerRole =
        newStatus !== 'finished' && newBoxesCompleted > 0 ? actingRole : otherRole;

      const nextMoveHistory: MoveHistoryEntry[] = [
        ...(roomData.moveHistory || []),
        {
          lineType: lineType as 'h' | 'v',
          r: lineR,
          c: lineC,
          closedBoxes,
          prevTurn,
          prevSouravScore,
          prevSonaiScore
        }
      ];

      if (isDemo && onUpdateDemoRoom) {
        onUpdateDemoRoom((prev) => ({
          ...prev,
          lines: newLines,
          boxes: newBoxes,
          scores: newScores,
          currentTurn: nextTurn,
          status: newStatus,
          winner: newWinner,
          moveHistory: nextMoveHistory
        }));
        setTimeout(() => {
          actionLockRef.current = false;
        }, 40);
        return;
      }

      setIsUpdatingMove(true);
      try {
        await updateDoc(doc(db, 'rooms', roomId), {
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
        console.error('Error updating move:', err);
      } finally {
        setIsUpdatingMove(false);
        actionLockRef.current = false;
      }
    },
    [
      isUpdatingMove,
      roomData,
      lines,
      scores,
      gridSize,
      boxes,
      isDemo,
      onUpdateDemoRoom,
      roomId
    ]
  );

  const handleLineCreate = (lineKey: string) => {
    void commitLineMove(lineKey, effectiveControlRole);
  };

  // Sonai Auto-Bot in Demo Mode
  useEffect(() => {
    if (!isDemo || sonaiBotMode !== 'bot') return;
    if (roomData.status !== 'playing' || roomData.currentTurn !== 'sonai') return;

    const timer = setTimeout(() => {
      const botMove = pickBotLine(gridSize, lines);
      if (botMove) {
        void commitLineMove(botMove, 'sonai');
      }
    }, 420);

    return () => clearTimeout(timer);
  }, [isDemo, sonaiBotMode, roomData.status, roomData.currentTurn, gridSize, lines, commitLineMove]);

  const handleUndo = async () => {
    if (actionLockRef.current || isUpdatingMove) return;
    if (roomData.status !== 'playing') return;
    if (roomData.currentTurn !== effectiveControlRole) return;

    const history = roomData.moveHistory || [];
    if (history.length === 0) return;

    const souravUndos = roomData.souravUndosLeft ?? 10;
    const sonaiUndos = roomData.sonaiUndosLeft ?? 10;
    const activeUndosLeft =
      effectiveControlRole === 'sourav' ? souravUndos : sonaiUndos;
    if (activeUndosLeft <= 0) return;

    actionLockRef.current = true;
    const lastMove = history[history.length - 1];
    const nextMoveHistory = history.slice(0, -1);

    const newLines = { ...lines };
    delete newLines[`${lastMove.lineType}_${lastMove.r}_${lastMove.c}`];

    const newBoxes = { ...boxes };
    for (const b of lastMove.closedBoxes) {
      delete newBoxes[`${b.r}_${b.c}`];
    }

    const nextSouravUndos =
      effectiveControlRole === 'sourav' ? souravUndos - 1 : souravUndos;
    const nextSonaiUndos =
      effectiveControlRole === 'sonai' ? sonaiUndos - 1 : sonaiUndos;

    if (isDemo && onUpdateDemoRoom) {
      onUpdateDemoRoom((prev) => ({
        ...prev,
        moveHistory: nextMoveHistory,
        lines: newLines,
        boxes: newBoxes,
        currentTurn: lastMove.prevTurn,
        scores: {
          sourav: lastMove.prevSouravScore,
          sonai: lastMove.prevSonaiScore
        },
        souravUndosLeft: nextSouravUndos,
        sonaiUndosLeft: nextSonaiUndos
      }));
      setTimeout(() => {
        actionLockRef.current = false;
      }, 60);
      return;
    }

    setIsUpdatingMove(true);
    try {
      await updateDoc(doc(db, 'rooms', roomId), {
        moveHistory: nextMoveHistory,
        lines: newLines,
        boxes: newBoxes,
        currentTurn: lastMove.prevTurn,
        scores: {
          sourav: lastMove.prevSouravScore,
          sonai: lastMove.prevSonaiScore
        },
        souravUndosLeft: nextSouravUndos,
        sonaiUndosLeft: nextSonaiUndos,
        lastUpdated: serverTimestamp()
      });
    } catch (err) {
      console.error('Error undoing move:', err);
    } finally {
      setIsUpdatingMove(false);
      actionLockRef.current = false;
    }
  };

  const handlePlayAgain = async () => {
    if (actionLockRef.current || isUpdatingMove) return;
    if (isDemo && onResetDemo) {
      onResetDemo();
      return;
    }

    actionLockRef.current = true;
    setIsUpdatingMove(true);
    try {
      await updateDoc(doc(db, 'rooms', roomId), {
        status: 'playing',
        currentTurn: roomData.hostRole,
        scores: { sourav: 0, sonai: 0 },
        lines: {},
        boxes: {},
        winner: null,
        souravUndosLeft: 10,
        sonaiUndosLeft: 10,
        moveHistory: [],
        lastUpdated: serverTimestamp()
      });
    } catch (err) {
      console.error('Error restarting game:', err);
    } finally {
      setIsUpdatingMove(false);
      actionLockRef.current = false;
    }
  };

  const souravUndos = roomData.souravUndosLeft ?? 10;
  const sonaiUndos = roomData.sonaiUndosLeft ?? 10;
  const activeUndosLeft =
    effectiveControlRole === 'sourav' ? souravUndos : sonaiUndos;
  const canUndo =
    roomData.status === 'playing' &&
    roomData.currentTurn === effectiveControlRole &&
    (roomData.moveHistory?.length || 0) > 0 &&
    activeUndosLeft > 0 &&
    !isUpdatingMove;

  const activeColor = PLAYER_META[effectiveControlRole].color;
  const currentTurnColor = PLAYER_META[roomData.currentTurn].color;

  const turnText =
    roomData.status === 'playing'
      ? isDemo
        ? `${PLAYER_META[roomData.currentTurn].name}'s Turn`
        : roomData.currentTurn === myRole
        ? 'Your Turn'
        : `${PLAYER_META[roomData.currentTurn].name}'s Turn`
      : roomData.winner === 'tie'
      ? 'Tie!'
      : roomData.winner
      ? `${PLAYER_META[roomData.winner].name} Wins!`
      : 'Done';

  return (
    <div className="h-[100dvh] overflow-hidden bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-950 text-white flex flex-col select-none">
      {/* Ultra-Compact Single-Row Top Header */}
      <header className="shrink-0 w-full max-w-5xl mx-auto px-2 py-1.5 flex items-center justify-between gap-1 sm:gap-1.5 border-b border-slate-800/70 bg-slate-900/60 backdrop-blur-md overflow-x-auto">
        {/* Sourav Mini Face + Blue Score */}
        <div
          className={`flex items-center gap-1 pl-1 pr-2 py-0.5 rounded-full border transition shrink-0 ${
            roomData.currentTurn === 'sourav' && roomData.status === 'playing'
              ? 'bg-blue-950/70 border-blue-400 ring-2 ring-blue-400/60 shadow-sm shadow-blue-500/30'
              : 'bg-blue-950/40 border-blue-500/40 opacity-85'
          }`}
        >
          <img
            src={souravAvatar}
            alt="Sourav"
            className="w-6 h-6 rounded-full object-cover border border-blue-400 shrink-0"
          />
          <span className="text-[11px] font-bold text-blue-200 hidden md:inline">Sourav</span>
          <span className="text-xs sm:text-sm font-black text-blue-300 tabular-nums">
            {scores.sourav || 0}
          </span>
        </div>

        {/* Demo Mode Indicator + Sonai Manual/Bot Toggle */}
        {isDemo && (
          <div className="flex items-center gap-1 shrink-0">
            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/30 text-amber-300 text-[9px] sm:text-[10px] font-extrabold tracking-wide whitespace-nowrap">
              DEMO MODE
            </span>
            <button
              type="button"
              onClick={() =>
                setSonaiBotMode((prev) => (prev === 'manual' ? 'bot' : 'manual'))
              }
              className={`flex items-center gap-1 px-2 py-1 rounded-full border text-[10px] sm:text-[11px] font-bold transition whitespace-nowrap shrink-0 ${
                sonaiBotMode === 'bot'
                  ? 'bg-pink-600/30 border-pink-400/60 text-pink-200'
                  : 'bg-slate-800/90 border-slate-600 text-slate-200 hover:bg-slate-700'
              }`}
              title="Toggle Sonai control mode"
            >
              {sonaiBotMode === 'bot' ? (
                <Bot className="w-3 h-3 text-pink-300 shrink-0" />
              ) : (
                <User className="w-3 h-3 text-pink-300 shrink-0" />
              )}
              <span>{sonaiBotMode === 'bot' ? 'Sonai: Auto-Bot' : 'Sonai: Manual'}</span>
            </button>
          </div>
        )}

        {/* Current Turn Display */}
        <div className="px-2 py-1 rounded-full bg-slate-900/90 border border-slate-700/70 flex items-center justify-center min-w-0 shrink-0">
          {roomData.status === 'playing' ? (
            <span
              className={`text-[10px] sm:text-xs font-extrabold whitespace-nowrap ${
                currentTurnColor === 'blue' ? 'text-blue-400' : 'text-pink-400'
              }`}
            >
              {turnText}
            </span>
          ) : (
            <span className="text-[10px] sm:text-xs font-black text-amber-300 flex items-center gap-1 whitespace-nowrap">
              <Trophy className="w-3 h-3 shrink-0" />
              <span>{turnText}</span>
            </span>
          )}
        </div>

        {/* Compact Undo Button */}
        <button
          type="button"
          onClick={handleUndo}
          disabled={!canUndo}
          className={`flex items-center gap-1 px-2 py-1 rounded-full border text-[10px] sm:text-[11px] font-bold transition whitespace-nowrap shrink-0 ${
            canUndo
              ? 'bg-slate-800 hover:bg-slate-700 border-slate-600 text-white cursor-pointer'
              : 'bg-slate-900/60 border-slate-800 text-slate-500 cursor-not-allowed opacity-60'
          }`}
          title="Undo last move"
        >
          <Undo2 className="w-3 h-3 shrink-0" />
          <span className="tabular-nums">Undo ({activeUndosLeft})</span>
        </button>

        {/* Sonai Mini Face + Pink Score */}
        <div
          className={`flex items-center gap-1 pl-1 pr-2 py-0.5 rounded-full border transition shrink-0 ${
            roomData.currentTurn === 'sonai' && roomData.status === 'playing'
              ? 'bg-pink-950/70 border-pink-400 ring-2 ring-pink-400/60 shadow-sm shadow-pink-500/30'
              : 'bg-pink-950/40 border-pink-500/40 opacity-85'
          }`}
        >
          <img
            src={sonaiAvatar}
            alt="Sonai"
            className="w-6 h-6 rounded-full object-cover border border-pink-400 shrink-0"
          />
          <span className="text-[11px] font-bold text-pink-200 hidden md:inline">Sonai</span>
          <span className="text-xs sm:text-sm font-black text-pink-300 tabular-nums">
            {scores.sonai || 0}
          </span>
        </div>

        {/* Reset & Exit Controls */}
        <div className="flex items-center gap-1 shrink-0">
          {isDemo && onResetDemo && (
            <button
              type="button"
              onClick={onResetDemo}
              className="flex items-center gap-1 px-2 py-1 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-[10px] sm:text-[11px] font-bold transition whitespace-nowrap shrink-0"
              title="Reset Demo"
            >
              <RotateCcw className="w-3 h-3 shrink-0" />
              <span className="hidden sm:inline">Reset</span>
            </button>
          )}

          <button
            type="button"
            onClick={onLeaveRoom}
            className={`flex items-center gap-1 rounded-full bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-400 transition shrink-0 ${
              isDemo ? 'px-2 py-1 text-[10px] sm:text-[11px] font-bold' : 'p-1.5'
            }`}
            title={isDemo ? 'Exit Demo' : 'Leave Match'}
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            {isDemo && <span className="hidden sm:inline">Exit</span>}
          </button>
        </div>
      </header>

      {/* Full-Screen Coordinate-Based SVG Board */}
      <main className="flex-1 min-h-0 w-full flex items-center justify-center p-1 sm:p-2">
        <DotsAndBoxesBoard
          gridSize={gridSize}
          lines={lines}
          boxes={boxes}
          avatars={{ sourav: souravAvatar, sonai: sonaiAvatar }}
          onLineCreate={handleLineCreate}
          isMyTurn={isMyTurn}
          activeColor={activeColor}
        />
      </main>

      {/* Winner Screen / Bottom Bar when all squares are filled */}
      {roomData.status === 'finished' && (
        <div className="shrink-0 w-full bg-slate-900/95 border-t border-slate-800 px-3 py-2.5 flex flex-wrap items-center justify-center gap-3 backdrop-blur-md">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-bold">
            {roomData.winner && roomData.winner !== 'tie' ? (
              <img
                src={roomData.winner === 'sourav' ? souravAvatar : sonaiAvatar}
                alt={PLAYER_META[roomData.winner].name}
                className={`w-7 h-7 rounded-full object-cover border-2 ${
                  roomData.winner === 'sourav' ? 'border-blue-400' : 'border-pink-400'
                }`}
              />
            ) : (
              <Trophy className="w-5 h-5 text-amber-400" />
            )}
            <span>
              {roomData.winner === 'tie'
                ? "It's a Tie!"
                : roomData.winner
                ? `${PLAYER_META[roomData.winner].name} Wins!`
                : 'Match Finished!'}
            </span>
            <span className="text-slate-400 font-medium tabular-nums">
              (Sourav {scores.sourav || 0} – {scores.sonai || 0} Sonai)
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePlayAgain}
              className="px-4 py-1.5 bg-gradient-to-r from-blue-600 to-pink-600 hover:from-blue-500 hover:to-pink-500 text-white text-xs sm:text-sm font-bold rounded-full shadow-lg transition flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Play Again</span>
            </button>
            <button
              type="button"
              onClick={onLeaveRoom}
              className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-white text-xs sm:text-sm font-bold rounded-full transition"
            >
              Exit
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

interface BoardProps {
  gridSize: number;
  lines: Record<string, PlayerRole>;
  boxes: Record<string, PlayerRole>;
  avatars: Record<PlayerRole, string>;
  onLineCreate: (lineKey: string) => void;
  isMyTurn: boolean;
  activeColor: 'blue' | 'pink';
}

function DotsAndBoxesBoard({
  gridSize,
  lines,
  boxes,
  avatars,
  onLineCreate,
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

  useEffect(() => {
    if (!isMyTurn) {
      setSelectedDot(null);
      setDragPoint(null);
      dragOriginRef.current = null;
    }
  }, [isMyTurn, gridSize]);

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

  const getLineKeyBetween = (r1: number, c1: number, r2: number, c2: number): string | null => {
    if (Math.abs(r1 - r2) + Math.abs(c1 - c2) !== 1) return null;
    if (r1 === r2) {
      return `h_${r1}_${Math.min(c1, c2)}`;
    }
    return `v_${Math.min(r1, r2)}_${c1}`;
  };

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
    onLineCreate(key);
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
      // Ignore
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
      setDragPoint(null);
      if (origin.wasAlreadySelected) {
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
        <defs>
          {Array.from({ length: boxesCount }, (_, r) =>
            Array.from({ length: boxesCount }, (_, c) => {
              const cx = padding + c * spacing + spacing / 2;
              const cy = padding + r * spacing + spacing / 2;
              return (
                <clipPath key={`clip_box_${r}_${c}`} id={`clip_box_${r}_${c}`}>
                  <circle cx={cx} cy={cy} r={(spacing - 10) / 2} />
                </clipPath>
              );
            })
          )}
        </defs>

        {/* 1. Boxes layer (bottom) */}
        <g style={{ pointerEvents: 'none' }}>
          {Array.from({ length: boxesCount }, (_, r) =>
            Array.from({ length: boxesCount }, (_, c) => {
              const boxKey = `${r}_${c}`;
              const owner = boxes[boxKey];
              const x = padding + c * spacing;
              const y = padding + r * spacing;

              const fill = owner
                ? owner === 'sourav'
                  ? 'rgba(59, 130, 246, 0.30)'
                  : 'rgba(236, 72, 153, 0.30)'
                : 'rgba(15, 23, 42, 0.22)';

              const avatarUrl = owner ? avatars[owner] : '';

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
                  {owner &&
                    (avatarUrl ? (
                      <image
                        href={avatarUrl}
                        x={x + 5}
                        y={y + 5}
                        width={spacing - 10}
                        height={spacing - 10}
                        preserveAspectRatio="xMidYMid slice"
                        clipPath={`url(#clip_box_${r}_${c})`}
                      />
                    ) : (
                      <text
                        x={x + spacing / 2}
                        y={y + spacing / 2}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill={owner === 'sourav' ? '#93c5fd' : '#f9a8d4'}
                        fontSize={20}
                        fontWeight={800}
                      >
                        {PLAYER_META[owner].initial}
                      </text>
                    ))}
                </g>
              );
            })
          )}
        </g>

        {/* 2. Lines layer (middle - purely visual, NO click/tap listeners) */}
        <g style={{ pointerEvents: 'none' }}>
          {Array.from({ length: N }, (_, r) =>
            Array.from({ length: N - 1 }, (_, c) => {
              const hKey = `h_${r}_${c}`;
              const owner = lines[hKey];
              const x1 = padding + c * spacing;
              const y1 = padding + r * spacing;
              const x2 = padding + (c + 1) * spacing;
              const y2 = padding + r * spacing;

              const stroke = owner
                ? owner === 'sourav'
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
                  strokeWidth={owner ? 6 : 2.5}
                  strokeLinecap="round"
                  strokeOpacity={owner ? 1 : 0.35}
                />
              );
            })
          )}

          {Array.from({ length: N - 1 }, (_, r) =>
            Array.from({ length: N }, (_, c) => {
              const vKey = `v_${r}_${c}`;
              const owner = lines[vKey];
              const x1 = padding + c * spacing;
              const y1 = padding + r * spacing;
              const x2 = padding + c * spacing;
              const y2 = padding + (r + 1) * spacing;

              const stroke = owner
                ? owner === 'sourav'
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
                  strokeWidth={owner ? 6 : 2.5}
                  strokeLinecap="round"
                  strokeOpacity={owner ? 1 : 0.35}
                />
              );
            })
          )}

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
