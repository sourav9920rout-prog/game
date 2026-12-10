import React, { useState, useEffect, useRef, useCallback } from 'react';
import { doc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { LogOut, RotateCcw, Trophy, Heart, Sparkles, Bot, User } from 'lucide-react';
import {
  LudoEvent,
  LudoMoveInfo,
  LudoTheme,
  LudoTokens,
  PLAYER_META,
  PlayerRole,
  RoomData
} from '../types';

interface LoveLudoGameProps {
  roomId: string;
  roomData: RoomData;
  myRole: PlayerRole;
  souravTokenImg: string;
  sonaiTokenImg: string;
  onLeaveRoom: () => void;
  isDemo?: boolean;
  onUpdateDemoRoom?: (updater: (prev: RoomData) => RoomData) => void;
  onResetDemo?: () => void;
}

const CELL = 40;
const BOARD_PX = 600; // 15 * 40

// Canonical 52-tile clockwise outer track on 15x15 Ludo grid (r: 0..14, c: 0..14)
const OUTER_TRACK: ReadonlyArray<{ r: number; c: number }> = [
  { r: 13, c: 6 }, // 0: Sourav Start (Blue, Safe)
  { r: 12, c: 6 }, // 1
  { r: 11, c: 6 }, // 2
  { r: 10, c: 6 }, // 3
  { r: 9, c: 6 },  // 4
  { r: 8, c: 5 },  // 5
  { r: 8, c: 4 },  // 6
  { r: 8, c: 3 },  // 7
  { r: 8, c: 2 },  // 8: Safe
  { r: 8, c: 1 },  // 9
  { r: 8, c: 0 },  // 10
  { r: 7, c: 0 },  // 11
  { r: 6, c: 0 },  // 12
  { r: 6, c: 1 },  // 13: Safe
  { r: 6, c: 2 },  // 14
  { r: 6, c: 3 },  // 15
  { r: 6, c: 4 },  // 16
  { r: 6, c: 5 },  // 17
  { r: 5, c: 6 },  // 18
  { r: 4, c: 6 },  // 19
  { r: 3, c: 6 },  // 20
  { r: 2, c: 6 },  // 21: Safe
  { r: 1, c: 6 },  // 22
  { r: 0, c: 6 },  // 23
  { r: 0, c: 7 },  // 24
  { r: 0, c: 8 },  // 25
  { r: 1, c: 8 },  // 26: Sonai Start (Pink, Safe)
  { r: 2, c: 8 },  // 27
  { r: 3, c: 8 },  // 28
  { r: 4, c: 8 },  // 29
  { r: 5, c: 8 },  // 30
  { r: 6, c: 9 },  // 31
  { r: 6, c: 10 }, // 32
  { r: 6, c: 11 }, // 33
  { r: 6, c: 12 }, // 34: Safe
  { r: 6, c: 13 }, // 35
  { r: 6, c: 14 }, // 36
  { r: 7, c: 14 }, // 37
  { r: 8, c: 14 }, // 38
  { r: 8, c: 13 }, // 39: Safe
  { r: 8, c: 12 }, // 40
  { r: 8, c: 11 }, // 41
  { r: 8, c: 10 }, // 42
  { r: 8, c: 9 },  // 43
  { r: 9, c: 8 },  // 44
  { r: 10, c: 8 }, // 45
  { r: 11, c: 8 }, // 46
  { r: 12, c: 8 }, // 47: Safe
  { r: 13, c: 8 }, // 48
  { r: 14, c: 8 }, // 49
  { r: 14, c: 7 }, // 50
  { r: 14, c: 6 }  // 51
];

const START_INDEX: Record<PlayerRole, number> = {
  sourav: 0,
  sonai: 26
};

// 8 traditional safe tiles on the 52-tile track
const SAFE_TRACK_INDICES = new Set<number>([0, 8, 13, 21, 26, 34, 39, 47]);

// Home stretch cells (steps 51..55)
const HOME_STRETCH: Record<PlayerRole, ReadonlyArray<{ r: number; c: number }>> = {
  sourav: [
    { r: 13, c: 7 },
    { r: 12, c: 7 },
    { r: 11, c: 7 },
    { r: 10, c: 7 },
    { r: 9, c: 7 }
  ],
  sonai: [
    { r: 1, c: 7 },
    { r: 2, c: 7 },
    { r: 3, c: 7 },
    { r: 4, c: 7 },
    { r: 5, c: 7 }
  ]
};

// Home yard coordinates for tokens in state -1
const HOME_YARD_SLOTS: Record<PlayerRole, ReadonlyArray<{ x: number; y: number }>> = {
  sourav: [
    { x: 82, y: 442 },
    { x: 158, y: 442 },
    { x: 82, y: 518 },
    { x: 158, y: 518 }
  ],
  sonai: [
    { x: 442, y: 82 },
    { x: 518, y: 82 },
    { x: 442, y: 158 },
    { x: 518, y: 158 }
  ]
};

// Center finish coordinates for tokens in state 56
const CENTER_FINISH_SLOTS: Record<PlayerRole, ReadonlyArray<{ x: number; y: number }>> = {
  sourav: [
    { x: 268, y: 336 },
    { x: 289, y: 336 },
    { x: 311, y: 336 },
    { x: 332, y: 336 }
  ],
  sonai: [
    { x: 268, y: 264 },
    { x: 289, y: 264 },
    { x: 311, y: 264 },
    { x: 332, y: 264 }
  ]
};

const DEFAULT_TOKENS: LudoTokens = {
  sourav: [-1, -1, -1, -1],
  sonai: [-1, -1, -1, -1]
};

function cellCenter(r: number, c: number): { x: number; y: number } {
  return {
    x: c * CELL + CELL / 2,
    y: r * CELL + CELL / 2
  };
}

function getBasePosition(
  role: PlayerRole,
  tokenIndex: number,
  step: number
): { x: number; y: number } {
  if (step < 0) {
    return HOME_YARD_SLOTS[role][tokenIndex];
  }
  if (step >= 56) {
    return CENTER_FINISH_SLOTS[role][tokenIndex];
  }
  if (step <= 50) {
    const idx = (START_INDEX[role] + step) % 52;
    const cell = OUTER_TRACK[idx];
    return cellCenter(cell.r, cell.c);
  }
  const homeCell = HOME_STRETCH[role][step - 51];
  return cellCenter(homeCell.r, homeCell.c);
}

function getTileOccupancyKey(role: PlayerRole, step: number): string | null {
  if (step < 0 || step >= 56) return null;
  if (step <= 50) {
    return `track_${(START_INDEX[role] + step) % 52}`;
  }
  return `home_${role}_${step}`;
}

function isTokenMovable(step: number, roll: number | null | undefined): boolean {
  if (!roll) return false;
  if (step === -1) return roll === 6;
  if (step >= 0 && step < 56) return step + roll <= 56;
  return false;
}

// Strict 5-tier priority Auto-Bot move selection for Sonai:
// (1) Finish a token into center home
// (2) Capture Sourav's token
// (3) Bring a token out of home yard on a 6
// (4) Land on a Heart safe tile
// (5) Advance the token closest to the finish line
function pickBestBotToken(tokens: LudoTokens, roll: number): number | null {
  const legalIndices = [0, 1, 2, 3].filter((i) =>
    isTokenMovable(tokens.sonai[i], roll)
  );
  if (legalIndices.length === 0) return null;

  let bestIdx = legalIndices[0];
  let bestScore = -Infinity;

  for (const idx of legalIndices) {
    const cur = tokens.sonai[idx];
    const next = cur === -1 ? 0 : cur + roll;

    let priorityTier = 1; // Tier 1: advance closest token
    if (next === 56) {
      priorityTier = 5; // (1) Finish into center home
    } else if (
      cur >= 0 &&
      next <= 50 &&
      !SAFE_TRACK_INDICES.has((START_INDEX.sonai + next) % 52) &&
      tokens.sourav.some(
        (oppStep) =>
          oppStep >= 0 &&
          oppStep <= 50 &&
          (START_INDEX.sourav + oppStep) % 52 ===
            (START_INDEX.sonai + next) % 52
      )
    ) {
      priorityTier = 4; // (2) Capture Sourav's token
    } else if (cur === -1 && roll === 6) {
      priorityTier = 3; // (3) Bring token out of home yard on 6
    } else if (
      cur >= 0 &&
      next <= 50 &&
      SAFE_TRACK_INDICES.has((START_INDEX.sonai + next) % 52)
    ) {
      priorityTier = 2; // (4) Land on Heart safe tile
    }

    const score = priorityTier * 10000 + Math.max(0, cur);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  }

  return bestIdx;
}

function playTone(
  freq: number,
  durationMs: number,
  type: OscillatorType = 'sine',
  volume = 0.06
) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, ctx.currentTime);
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(
      0.001,
      ctx.currentTime + durationMs / 1000
    );
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, durationMs + 60);
  } catch {
    // Ignore audio context restriction errors
  }
}

// Weighted Dice Engine:
// - Normal Theme: completely fair 1/6 for both players
// - Love Theme (~90% Sonai win rate):
//   * Sonai gets ~80% combined weight on beneficial numbers (finish home, capture Sourav, Heart safe tile, or 6)
//   * Sourav gets a subtle handicap on 6s & exact capture numbers while keeping all 1-6 rolls valid
function rollLudoDice(
  role: PlayerRole,
  theme: LudoTheme,
  tokens: LudoTokens,
  consecutiveSixes: number
): number {
  if (theme === 'normal') {
    return Math.floor(Math.random() * 6) + 1;
  }

  if (role === 'sonai') {
    const beneficialPriority = [0, 0, 0, 0, 0, 0];

    for (let d = 1; d <= 6; d++) {
      let score = 0;

      for (const step of tokens.sonai) {
        if (!isTokenMovable(step, d)) continue;
        const next = step === -1 ? 0 : step + d;

        if (next === 56) {
          score = Math.max(score, 3.2); // (b) center finish
        } else if (
          step >= 0 &&
          next <= 50 &&
          !SAFE_TRACK_INDICES.has((START_INDEX.sonai + next) % 52) &&
          tokens.sourav.some(
            (opp) =>
              opp >= 0 &&
              opp <= 50 &&
              (START_INDEX.sourav + opp) % 52 ===
                (START_INDEX.sonai + next) % 52
          )
        ) {
          score = Math.max(score, 2.8); // (a) capture Sourav
        } else if (
          step >= 0 &&
          next <= 50 &&
          SAFE_TRACK_INDICES.has((START_INDEX.sonai + next) % 52)
        ) {
          score = Math.max(score, 1.9); // (c) Heart safe tile
        }
      }

      // (d) rolling 6 when she has yard tokens or wants a bonus turn (avoiding 3rd 6 forfeit)
      if (d === 6 && consecutiveSixes < 2) {
        const canUseSix = tokens.sonai.some((s) => isTokenMovable(s, 6));
        if (canUseSix) {
          score = Math.max(score, 2.5);
        }
      }

      beneficialPriority[d - 1] = score;
    }

    const beneficialIndices: number[] = [];
    const regularIndices: number[] = [];
    for (let i = 0; i < 6; i++) {
      if (beneficialPriority[i] > 0) beneficialIndices.push(i);
      else regularIndices.push(i);
    }

    const finalWeights = [0, 0, 0, 0, 0, 0];
    if (beneficialIndices.length === 0) {
      for (let i = 0; i < 6; i++) finalWeights[i] = 1;
    } else if (regularIndices.length === 0) {
      for (const idx of beneficialIndices) {
        finalWeights[idx] = beneficialPriority[idx];
      }
    } else {
      // Split 80% total probability across beneficial numbers, 20% across non-beneficial
      const sumBen = beneficialIndices.reduce(
        (acc, idx) => acc + beneficialPriority[idx],
        0
      );
      for (const idx of beneficialIndices) {
        finalWeights[idx] = 0.8 * (beneficialPriority[idx] / sumBen);
      }
      const perReg = 0.2 / regularIndices.length;
      for (const idx of regularIndices) {
        finalWeights[idx] = perReg;
      }
    }

    // Never favor a 3rd consecutive 6 that would forfeit Sonai's turn
    if (consecutiveSixes >= 2) {
      finalWeights[5] = Math.min(finalWeights[5], 0.02);
    }

    const total = finalWeights.reduce((acc, w) => acc + w, 0);
    let pick = Math.random() * total;
    for (let i = 0; i < 6; i++) {
      pick -= finalWeights[i];
      if (pick <= 0) return i + 1;
    }
    return 6;
  }

  // Subtle handicap for Sourav in Love Theme
  const souravWeights = [1.0, 1.0, 1.0, 1.0, 1.0, 0.42];
  for (let d = 1; d <= 6; d++) {
    const wouldCaptureSonai = tokens.sourav.some((step) => {
      if (step < 0 || step >= 51) return false;
      const next = step + d;
      if (next > 50) return false;
      const trackIdx = (START_INDEX.sourav + next) % 52;
      if (SAFE_TRACK_INDICES.has(trackIdx)) return false;
      return tokens.sonai.some(
        (opp) =>
          opp >= 0 &&
          opp <= 50 &&
          (START_INDEX.sonai + opp) % 52 === trackIdx
      );
    });
    if (wouldCaptureSonai) {
      souravWeights[d - 1] *= 0.3;
    }
  }

  const total = souravWeights.reduce((acc, w) => acc + w, 0);
  let pick = Math.random() * total;
  for (let i = 0; i < 6; i++) {
    pick -= souravWeights[i];
    if (pick <= 0) return i + 1;
  }
  return 1;
}

interface FloatingHeart {
  id: number;
  leftPct: number;
  delayMs: number;
  sizePx: number;
}

export default function LoveLudoGame({
  roomId,
  roomData,
  myRole,
  souravTokenImg,
  sonaiTokenImg,
  onLeaveRoom,
  isDemo = false,
  onUpdateDemoRoom,
  onResetDemo
}: LoveLudoGameProps) {
  const theme: LudoTheme = roomData.theme === 'normal' ? 'normal' : 'love';
  const isLove = theme === 'love';
  const serverTokens: LudoTokens = roomData.tokens || DEFAULT_TOKENS;

  const [displayTokens, setDisplayTokens] = useState<LudoTokens>(serverTokens);
  const [isRolling, setIsRolling] = useState<boolean>(false);
  const [rollingFace, setRollingFace] = useState<number>(6);
  const [isAnimating, setIsAnimating] = useState<boolean>(false);
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [floatingHearts, setFloatingHearts] = useState<FloatingHeart[]>([]);
  const [sonaiBotMode, setSonaiBotMode] = useState<'manual' | 'bot'>('manual');

  // Strict synchronous lock + moveId tracking to eliminate double-animations & double-clicks
  const actionLockRef = useRef<boolean>(false);
  const isAnimatingRef = useRef<boolean>(false);
  const lastAnimatedMoveIdRef = useRef<number | null>(
    roomData.lastMove?.id ?? null
  );
  const lastEventIdRef = useRef<number | null>(roomData.lastEvent?.id ?? null);
  const animationEpochRef = useRef<number>(0);

  // Refs for cleanup of all intervals/timeouts on unmount or reset
  const rollIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const rollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heartTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  const clearRollTimers = useCallback(() => {
    if (rollIntervalRef.current) {
      clearInterval(rollIntervalRef.current);
      rollIntervalRef.current = null;
    }
    if (rollTimeoutRef.current) {
      clearTimeout(rollTimeoutRef.current);
      rollTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      animationEpochRef.current += 1;
      clearRollTimers();
      heartTimersRef.current.forEach((t) => clearTimeout(t));
      heartTimersRef.current = [];
    };
  }, [clearRollTimers]);

  const effectiveControlRole: PlayerRole = isDemo
    ? sonaiBotMode === 'manual'
      ? roomData.currentTurn
      : 'sourav'
    : myRole;

  const isMyTurn =
    roomData.status === 'playing' &&
    roomData.currentTurn === effectiveControlRole;
  const hasRolled = Boolean(roomData.hasRolled);
  const diceValue = roomData.diceValue ?? null;
  const consecutiveSixes = roomData.consecutiveSixes ?? 0;

  const triggerHeartBurst = useCallback((count: number) => {
    const base = Date.now() + Math.floor(Math.random() * 1000);
    const items: FloatingHeart[] = Array.from({ length: count }, (_, i) => ({
      id: base + i,
      leftPct: 14 + ((i * 73) % 72),
      delayMs: i * 85,
      sizePx: 18 + (i % 3) * 6
    }));
    setFloatingHearts((prev) => [...prev.slice(-14), ...items]);
    const t = setTimeout(() => {
      const ids = new Set(items.map((h) => h.id));
      setFloatingHearts((prev) => prev.filter((h) => !ids.has(h.id)));
    }, 1900);
    heartTimersRef.current.push(t);
  }, []);

  // Watch incoming events for floating hearts & audio feedback (once per event ID)
  useEffect(() => {
    const ev = roomData.lastEvent;
    if (!ev || ev.id === lastEventIdRef.current) return;
    lastEventIdRef.current = ev.id;

    if (
      isLove &&
      (ev.type === 'six' ||
        ev.type === 'safe' ||
        ev.type === 'capture' ||
        ev.type === 'home')
    ) {
      triggerHeartBurst(ev.type === 'capture' || ev.type === 'home' ? 10 : 7);
    }

    if (ev.type === 'capture') {
      playTone(587, 130, 'triangle', 0.08);
      setTimeout(() => playTone(880, 180, 'triangle', 0.08), 90);
    } else if (ev.type === 'home') {
      playTone(523, 120, 'sine', 0.08);
      setTimeout(() => playTone(659, 120, 'sine', 0.08), 90);
      setTimeout(() => playTone(784, 220, 'sine', 0.09), 180);
    } else if (ev.type === 'six' || ev.type === 'safe') {
      playTone(660, 140, 'sine', 0.06);
    }
  }, [roomData.lastEvent, isLove, triggerHeartBurst]);

  // Animate REMOTE player's move strictly once per unique moveId
  useEffect(() => {
    const move = roomData.lastMove ?? null;

    if (!move) {
      // Fresh match or Reset pressed: snap displayTokens cleanly
      lastAnimatedMoveIdRef.current = null;
      if (!isAnimatingRef.current) {
        setDisplayTokens(serverTokens);
      }
      return;
    }

    // If this moveId was already animated locally (or previously animated), do NOT replay!
    if (move.id === lastAnimatedMoveIdRef.current) {
      if (!isAnimatingRef.current) {
        setDisplayTokens(serverTokens);
      }
      return;
    }

    // Claim moveId synchronously before async steps so StrictMode/re-renders never double-animate
    lastAnimatedMoveIdRef.current = move.id;
    const myEpoch = ++animationEpochRef.current;
    isAnimatingRef.current = true;
    setIsAnimating(true);

    let cancelled = false;
    const stepsToWalk =
      move.fromStep === -1
        ? [0]
        : Array.from(
            { length: Math.max(0, move.toStep - move.fromStep) },
            (_, k) => move.fromStep + k + 1
          );

    const runRemoteSteps = async () => {
      for (let i = 0; i < stepsToWalk.length; i++) {
        if (cancelled || animationEpochRef.current !== myEpoch) return;
        const stepVal = stepsToWalk[i];
        setDisplayTokens((curr) => ({
          ...curr,
          [move.role]: curr[move.role].map((v, idx) =>
            idx === move.tokenIndex ? stepVal : v
          ) as [number, number, number, number]
        }));
        playTone(420 + i * 28, 70, 'sine', 0.035);
        await new Promise((res) => setTimeout(res, 130));
      }
      if (!cancelled && animationEpochRef.current === myEpoch) {
        setDisplayTokens(serverTokens);
      }
      isAnimatingRef.current = false;
      setIsAnimating(false);
    };

    void runRemoteSteps();

    return () => {
      cancelled = true;
      isAnimatingRef.current = false;
      setIsAnimating(false);
    };
  }, [roomData.lastMove, serverTokens]);

  // Automatically pass turn after 1.1s when there are no legal moves or on 3rd consecutive 6
  useEffect(() => {
    if (roomData.status !== 'playing') return;
    if (!hasRolled) return;

    const actingRole = roomData.currentTurn;
    if (!isDemo && actingRole !== myRole) return;

    const evType = roomData.lastEvent?.type;
    const hasLegalMove = serverTokens[actingRole].some((s) =>
      isTokenMovable(s, diceValue)
    );
    const shouldAutoPass =
      evType === 'tripleSix' || evType === 'noMoves' || !hasLegalMove;

    if (!shouldAutoPass) return;

    const timer = setTimeout(async () => {
      const otherRole: PlayerRole = actingRole === 'sourav' ? 'sonai' : 'sourav';

      if (isDemo && onUpdateDemoRoom) {
        onUpdateDemoRoom((prev) => ({
          ...prev,
          currentTurn: otherRole,
          hasRolled: false,
          diceValue: null,
          consecutiveSixes: 0
        }));
        return;
      }

      try {
        await updateDoc(doc(db, 'rooms', roomId), {
          currentTurn: otherRole,
          hasRolled: false,
          diceValue: null,
          consecutiveSixes: 0,
          lastUpdated: serverTimestamp()
        });
      } catch (err) {
        console.error('Error auto-passing turn:', err);
      }
    }, 1100);

    return () => clearTimeout(timer);
  }, [
    isDemo,
    onUpdateDemoRoom,
    roomId,
    roomData.status,
    roomData.currentTurn,
    roomData.lastEvent?.type,
    hasRolled,
    diceValue,
    myRole,
    serverTokens
  ]);

  const performRoll = useCallback(
    async (actingRole: PlayerRole, forcedValue?: number) => {
      if (actionLockRef.current || isBusy || isAnimating || isRolling) return;
      if (
        roomData.status !== 'playing' ||
        roomData.currentTurn !== actingRole ||
        hasRolled
      ) {
        return;
      }

      actionLockRef.current = true;
      setIsBusy(true);
      setIsRolling(true);
      const myEpoch = animationEpochRef.current;

      playTone(310, 80, 'triangle', 0.05);
      clearRollTimers();

      rollIntervalRef.current = setInterval(() => {
        setRollingFace(Math.floor(Math.random() * 6) + 1);
      }, 70);

      await new Promise<void>((resolve) => {
        rollTimeoutRef.current = setTimeout(() => {
          rollTimeoutRef.current = null;
          resolve();
        }, forcedValue ? 240 : 400);
      });

      clearRollTimers();

      // Abort cleanly if demo was reset or unmounted mid-roll
      if (animationEpochRef.current !== myEpoch) {
        setIsRolling(false);
        setIsBusy(false);
        actionLockRef.current = false;
        return;
      }

      const roll =
        forcedValue ??
        rollLudoDice(actingRole, theme, serverTokens, consecutiveSixes);
      setRollingFace(roll);
      setIsRolling(false);
      playTone(roll === 6 ? 620 : 460, 110, 'sine', 0.06);

      const playerName = PLAYER_META[actingRole].name;

      if (roll === 6 && consecutiveSixes >= 2) {
        const event: LudoEvent = {
          id: Date.now() + Math.random(),
          type: 'tripleSix',
          by: actingRole,
          dice: 6,
          text: 'Three 6s! Turn passed'
        };

        if (isDemo && onUpdateDemoRoom) {
          onUpdateDemoRoom((prev) => ({
            ...prev,
            diceValue: 6,
            hasRolled: true,
            consecutiveSixes: 3,
            lastEvent: event
          }));
          setIsBusy(false);
          actionLockRef.current = false;
          return;
        }

        try {
          await updateDoc(doc(db, 'rooms', roomId), {
            diceValue: 6,
            hasRolled: true,
            consecutiveSixes: 3,
            lastEvent: event,
            lastUpdated: serverTimestamp()
          });
        } catch (err) {
          console.error('Error committing triple 6:', err);
        } finally {
          setIsBusy(false);
          actionLockRef.current = false;
        }
        return;
      }

      const movableExists = serverTokens[actingRole].some((s) =>
        isTokenMovable(s, roll)
      );

      if (!movableExists) {
        const event: LudoEvent = {
          id: Date.now() + Math.random(),
          type: 'noMoves',
          by: actingRole,
          dice: roll,
          text: 'No moves'
        };

        if (isDemo && onUpdateDemoRoom) {
          onUpdateDemoRoom((prev) => ({
            ...prev,
            diceValue: roll,
            hasRolled: true,
            consecutiveSixes: 0,
            lastEvent: event
          }));
          setIsBusy(false);
          actionLockRef.current = false;
          return;
        }

        try {
          await updateDoc(doc(db, 'rooms', roomId), {
            diceValue: roll,
            hasRolled: true,
            consecutiveSixes: 0,
            lastEvent: event,
            lastUpdated: serverTimestamp()
          });
        } catch (err) {
          console.error('Error committing no-moves roll:', err);
        } finally {
          setIsBusy(false);
          actionLockRef.current = false;
        }
        return;
      }

      const nextSixCount = roll === 6 ? consecutiveSixes + 1 : 0;
      const event: LudoEvent =
        roll === 6
          ? {
              id: Date.now() + Math.random(),
              type: 'six',
              by: actingRole,
              dice: 6,
              text: `${playerName} rolled a 6!`
            }
          : {
              id: Date.now() + Math.random(),
              type: 'roll',
              by: actingRole,
              dice: roll,
              text: `${playerName} rolled ${roll}`
            };

      if (isDemo && onUpdateDemoRoom) {
        onUpdateDemoRoom((prev) => ({
          ...prev,
          diceValue: roll,
          hasRolled: true,
          consecutiveSixes: nextSixCount,
          lastEvent: event
        }));
        setIsBusy(false);
        actionLockRef.current = false;
        return;
      }

      try {
        await updateDoc(doc(db, 'rooms', roomId), {
          diceValue: roll,
          hasRolled: true,
          consecutiveSixes: nextSixCount,
          lastEvent: event,
          lastUpdated: serverTimestamp()
        });
      } catch (err) {
        console.error('Error committing dice roll:', err);
      } finally {
        setIsBusy(false);
        actionLockRef.current = false;
      }
    },
    [
      isBusy,
      isAnimating,
      isRolling,
      roomData.status,
      roomData.currentTurn,
      hasRolled,
      clearRollTimers,
      theme,
      serverTokens,
      consecutiveSixes,
      isDemo,
      onUpdateDemoRoom,
      roomId
    ]
  );

  const performTokenMove = useCallback(
    async (actingRole: PlayerRole, tokenIndex: number) => {
      if (actionLockRef.current || isBusy || isAnimating || isRolling) return;
      if (roomData.status !== 'playing' || roomData.currentTurn !== actingRole)
        return;
      if (!hasRolled || !diceValue) return;
      if (roomData.lastEvent?.type === 'tripleSix') return;

      const currentStep = serverTokens[actingRole][tokenIndex];
      if (!isTokenMovable(currentStep, diceValue)) return;

      // Synchronous lock + pre-registered moveId prevent double-triggers & double-animations
      actionLockRef.current = true;
      setIsBusy(true);
      isAnimatingRef.current = true;
      setIsAnimating(true);

      const moveId = Date.now() + Math.random();
      lastAnimatedMoveIdRef.current = moveId;
      const myEpoch = ++animationEpochRef.current;

      const targetStep = currentStep === -1 ? 0 : currentStep + diceValue;
      const stepsPath =
        currentStep === -1
          ? [0]
          : Array.from(
              { length: targetStep - currentStep },
              (_, i) => currentStep + i + 1
            );

      for (let i = 0; i < stepsPath.length; i++) {
        if (animationEpochRef.current !== myEpoch) {
          isAnimatingRef.current = false;
          setIsAnimating(false);
          setIsBusy(false);
          actionLockRef.current = false;
          return;
        }
        const nextStepVal = stepsPath[i];
        setDisplayTokens((prev) => ({
          ...prev,
          [actingRole]: prev[actingRole].map((s, idx) =>
            idx === tokenIndex ? nextStepVal : s
          ) as [number, number, number, number]
        }));
        playTone(430 + i * 32, 75, 'sine', 0.045);
        await new Promise((res) => setTimeout(res, 135));
      }

      if (animationEpochRef.current !== myEpoch) {
        isAnimatingRef.current = false;
        setIsAnimating(false);
        setIsBusy(false);
        actionLockRef.current = false;
        return;
      }

      const otherRole: PlayerRole = actingRole === 'sourav' ? 'sonai' : 'sourav';
      const nextSourav = [...serverTokens.sourav] as [
        number,
        number,
        number,
        number
      ];
      const nextSonai = [...serverTokens.sonai] as [
        number,
        number,
        number,
        number
      ];
      const nextTokens: LudoTokens = {
        sourav: nextSourav,
        sonai: nextSonai
      };

      nextTokens[actingRole][tokenIndex] = targetStep;

      let capturedCount = 0;
      let landedOnSafe = false;

      if (targetStep >= 0 && targetStep <= 50) {
        const trackIdx = (START_INDEX[actingRole] + targetStep) % 52;
        if (SAFE_TRACK_INDICES.has(trackIdx)) {
          landedOnSafe = true;
        } else {
          for (let j = 0; j < 4; j++) {
            const oppStep = nextTokens[otherRole][j];
            if (oppStep >= 0 && oppStep <= 50) {
              const oppTrackIdx = (START_INDEX[otherRole] + oppStep) % 52;
              if (oppTrackIdx === trackIdx) {
                nextTokens[otherRole][j] = -1;
                capturedCount++;
              }
            }
          }
        }
      }

      const reachedHome = targetStep === 56;
      const allFinished = nextTokens[actingRole].every((s) => s === 56);
      const earnedBonusRoll =
        !allFinished &&
        (diceValue === 6 || capturedCount > 0 || reachedHome);

      let nextStatus: 'waiting' | 'playing' | 'finished' = roomData.status;
      let nextWinner: PlayerRole | 'tie' | null = null;
      if (allFinished) {
        nextStatus = 'finished';
        nextWinner = actingRole;
        playTone(523, 140, 'triangle', 0.08);
        setTimeout(() => playTone(659, 140, 'triangle', 0.08), 110);
        setTimeout(() => playTone(784, 140, 'triangle', 0.08), 220);
        setTimeout(() => playTone(1046, 260, 'triangle', 0.09), 340);
      }

      const playerName = PLAYER_META[actingRole].name;
      let nextEvent: LudoEvent | null = null;
      if (capturedCount > 0) {
        nextEvent = {
          id: Date.now() + Math.random(),
          type: 'capture',
          by: actingRole,
          text: `${playerName} captured! Bonus roll`
        };
      } else if (reachedHome) {
        nextEvent = {
          id: Date.now() + Math.random(),
          type: 'home',
          by: actingRole,
          text: `${playerName} reached home!`
        };
      } else if (landedOnSafe) {
        nextEvent = {
          id: Date.now() + Math.random(),
          type: 'safe',
          by: actingRole,
          text: isLove ? 'Safe heart tile!' : 'Safe star tile!'
        };
      } else if (diceValue === 6) {
        nextEvent = {
          id: Date.now() + Math.random(),
          type: 'six',
          by: actingRole,
          text: `${playerName} gets a bonus roll!`
        };
      }

      const moveRecord: LudoMoveInfo = {
        id: moveId,
        role: actingRole,
        tokenIndex,
        fromStep: currentStep,
        toStep: targetStep
      };

      setDisplayTokens(nextTokens);

      if (isDemo && onUpdateDemoRoom) {
        onUpdateDemoRoom((prev) => ({
          ...prev,
          tokens: nextTokens,
          currentTurn: earnedBonusRoll ? actingRole : otherRole,
          hasRolled: false,
          diceValue: null,
          consecutiveSixes:
            earnedBonusRoll && diceValue === 6 ? consecutiveSixes : 0,
          status: nextStatus,
          winner: nextWinner,
          lastMove: moveRecord,
          lastEvent: nextEvent
        }));
        isAnimatingRef.current = false;
        setIsAnimating(false);
        setIsBusy(false);
        actionLockRef.current = false;
        return;
      }

      try {
        await updateDoc(doc(db, 'rooms', roomId), {
          tokens: nextTokens,
          currentTurn: earnedBonusRoll ? actingRole : otherRole,
          hasRolled: false,
          diceValue: null,
          consecutiveSixes:
            earnedBonusRoll && diceValue === 6 ? consecutiveSixes : 0,
          status: nextStatus,
          winner: nextWinner,
          lastMove: moveRecord,
          lastEvent: nextEvent,
          lastUpdated: serverTimestamp()
        });
      } catch (err) {
        console.error('Error committing token move:', err);
      } finally {
        isAnimatingRef.current = false;
        setIsAnimating(false);
        setIsBusy(false);
        actionLockRef.current = false;
      }
    },
    [
      isBusy,
      isAnimating,
      isRolling,
      roomData.status,
      roomData.currentTurn,
      roomData.lastEvent?.type,
      hasRolled,
      diceValue,
      serverTokens,
      isLove,
      consecutiveSixes,
      isDemo,
      onUpdateDemoRoom,
      roomId
    ]
  );

  // Sonai Auto-Bot in Demo Mode: strict cleanup ensures only 1 timer runs at a time
  useEffect(() => {
    if (!isDemo || sonaiBotMode !== 'bot') return;
    if (roomData.status !== 'playing' || roomData.currentTurn !== 'sonai') return;
    if (isRolling || isAnimating || isBusy) return;

    if (!hasRolled) {
      const timer = setTimeout(() => {
        void performRoll('sonai');
      }, 480);
      return () => clearTimeout(timer);
    }

    if (
      hasRolled &&
      diceValue &&
      roomData.lastEvent?.type !== 'tripleSix' &&
      roomData.lastEvent?.type !== 'noMoves'
    ) {
      const bestIdx = pickBestBotToken(serverTokens, diceValue);
      if (bestIdx !== null) {
        const timer = setTimeout(() => {
          void performTokenMove('sonai', bestIdx);
        }, 520);
        return () => clearTimeout(timer);
      }
    }
  }, [
    isDemo,
    sonaiBotMode,
    roomData.status,
    roomData.currentTurn,
    roomData.lastEvent?.type,
    hasRolled,
    diceValue,
    isRolling,
    isAnimating,
    isBusy,
    serverTokens,
    performRoll,
    performTokenMove
  ]);

  const handleRollDice = () => {
    if (actionLockRef.current || isBusy || isAnimating || isRolling || !isMyTurn)
      return;
    void performRoll(effectiveControlRole);
  };

  const handleTestSix = () => {
    if (
      !isDemo ||
      actionLockRef.current ||
      isBusy ||
      isAnimating ||
      isRolling ||
      !isMyTurn
    ) {
      return;
    }
    void performRoll(effectiveControlRole, 6);
  };

  const handleTokenTap = (role: PlayerRole, tokenIndex: number) => {
    if (
      actionLockRef.current ||
      isBusy ||
      isAnimating ||
      isRolling ||
      role !== effectiveControlRole
    ) {
      return;
    }
    void performTokenMove(effectiveControlRole, tokenIndex);
  };

  const handleDemoResetClick = () => {
    if (!isDemo || !onResetDemo) return;
    animationEpochRef.current += 1;
    clearRollTimers();
    isAnimatingRef.current = false;
    lastAnimatedMoveIdRef.current = null;
    lastEventIdRef.current = null;
    actionLockRef.current = false;
    setIsRolling(false);
    setIsAnimating(false);
    setIsBusy(false);
    setFloatingHearts([]);
    setDisplayTokens(DEFAULT_TOKENS);
    onResetDemo();
  };

  const handlePlayAgain = async () => {
    if (actionLockRef.current || isBusy) return;
    if (isDemo) {
      handleDemoResetClick();
      return;
    }

    actionLockRef.current = true;
    setIsBusy(true);
    try {
      await updateDoc(doc(db, 'rooms', roomId), {
        status: 'playing',
        currentTurn: roomData.hostRole,
        tokens: DEFAULT_TOKENS,
        diceValue: null,
        hasRolled: false,
        consecutiveSixes: 0,
        winner: null,
        lastMove: null,
        lastEvent: null,
        lastUpdated: serverTimestamp()
      });
    } catch (err) {
      console.error('Error restarting Love Ludo:', err);
    } finally {
      setIsBusy(false);
      actionLockRef.current = false;
    }
  };

  const souravFinished = serverTokens.sourav.filter((s) => s === 56).length;
  const sonaiFinished = serverTokens.sonai.filter((s) => s === 56).length;

  const occupancyGroups = new Map<
    string,
    Array<{ role: PlayerRole; idx: number }>
  >();
  (['sourav', 'sonai'] as PlayerRole[]).forEach((role) => {
    displayTokens[role].forEach((step, idx) => {
      const key = getTileOccupancyKey(role, step);
      if (!key) return;
      const list = occupancyGroups.get(key) || [];
      list.push({ role, idx });
      occupancyGroups.set(key, list);
    });
  });

  interface RenderToken {
    role: PlayerRole;
    idx: number;
    step: number;
    x: number;
    y: number;
    radius: number;
    movable: boolean;
  }

  const renderTokens: RenderToken[] = [];
  (['sourav', 'sonai'] as PlayerRole[]).forEach((role) => {
    displayTokens[role].forEach((step, idx) => {
      const base = getBasePosition(role, idx, step);
      const movable =
        isMyTurn &&
        hasRolled &&
        !isRolling &&
        !isAnimating &&
        !isBusy &&
        roomData.lastEvent?.type !== 'tripleSix' &&
        role === effectiveControlRole &&
        isTokenMovable(serverTokens[role][idx], diceValue);

      let dx = 0;
      let dy = 0;
      let radius = 15.5;

      const key = getTileOccupancyKey(role, step);
      if (key) {
        const group = occupancyGroups.get(key) || [];
        if (group.length === 2) {
          const posIdx = group.findIndex(
            (g) => g.role === role && g.idx === idx
          );
          radius = 12;
          dx = posIdx === 0 ? -7.5 : 7.5;
          dy = posIdx === 0 ? -5 : 5;
        } else if (group.length === 3) {
          const posIdx = group.findIndex(
            (g) => g.role === role && g.idx === idx
          );
          radius = 10.5;
          const offsets = [
            { x: -8, y: -6 },
            { x: 8, y: -6 },
            { x: 0, y: 8 }
          ];
          dx = offsets[posIdx]?.x ?? 0;
          dy = offsets[posIdx]?.y ?? 0;
        } else if (group.length >= 4) {
          const posIdx = group.findIndex(
            (g) => g.role === role && g.idx === idx
          );
          radius = 9.5;
          const offsets = [
            { x: -8, y: -8 },
            { x: 8, y: -8 },
            { x: -8, y: 8 },
            { x: 8, y: 8 }
          ];
          const chosen = offsets[posIdx % 4];
          dx = chosen.x + (posIdx >= 4 ? 3 : 0);
          dy = chosen.y + (posIdx >= 4 ? 3 : 0);
        }
      } else if (step >= 56) {
        radius = 11.5;
      }

      renderTokens.push({
        role,
        idx,
        step,
        x: base.x + dx,
        y: base.y + dy,
        radius,
        movable
      });
    });
  });

  renderTokens.sort((a, b) => Number(a.movable) - Number(b.movable));

  const currentTurnColor = PLAYER_META[roomData.currentTurn].color;
  const activeDiceDisplay = isRolling ? rollingFace : diceValue ?? 6;
  const canRoll =
    isMyTurn && !hasRolled && !isRolling && !isAnimating && !isBusy;

  let actionPrompt = '';
  if (roomData.status === 'finished') {
    actionPrompt =
      roomData.winner && roomData.winner !== 'tie'
        ? `${PLAYER_META[roomData.winner].name} wins!`
        : 'Match finished!';
  } else if (roomData.lastEvent?.type === 'noMoves') {
    actionPrompt = `${PLAYER_META[roomData.lastEvent.by].name}: No moves`;
  } else if (roomData.lastEvent?.type === 'tripleSix') {
    actionPrompt = 'Three 6s! Turn passed';
  } else if (isRolling) {
    actionPrompt = 'Rolling...';
  } else if (isAnimating) {
    actionPrompt = 'Moving...';
  } else if (isMyTurn) {
    actionPrompt = hasRolled
      ? `Tap a ${PLAYER_META[effectiveControlRole].name} token`
      : `${PLAYER_META[effectiveControlRole].name}: Roll dice`;
  } else {
    actionPrompt = hasRolled
      ? `${PLAYER_META[roomData.currentTurn].name} choosing...`
      : `Waiting for ${PLAYER_META[roomData.currentTurn].name}`;
  }

  const turnHeaderLabel =
    roomData.status === 'playing'
      ? isDemo
        ? `${PLAYER_META[roomData.currentTurn].name}'s Turn`
        : roomData.currentTurn === myRole
        ? 'Your Turn'
        : `${PLAYER_META[roomData.currentTurn].name}'s Turn`
      : roomData.winner && roomData.winner !== 'tie'
      ? `${PLAYER_META[roomData.winner].name} Wins!`
      : 'Done';

  const palette = isLove
    ? {
        shellBg: 'bg-gradient-to-br from-[#2a0a18] via-[#1c0c24] to-[#11152c]',
        headerBg: 'bg-[#2a0f1e]/85 border-pink-400/25',
        boardFrame: '#fda4af',
        trackLight: '#fff8f9',
        trackTint: '#ffeef2',
        trackStroke: '#f9cad6',
        souravYard: '#1d4ed8',
        souravYardSoft: '#dbeafe',
        sonaiYard: '#e11d48',
        sonaiYardSoft: '#ffe4e6',
        unusedCorner: '#fff1f4',
        unusedCornerInner: '#ffe4ea',
        safeIconColor: '#e11d48',
        centerBg: '#fff5f7'
      }
    : {
        shellBg: 'bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-950',
        headerBg: 'bg-slate-900/75 border-slate-800/80',
        boardFrame: '#cbd5e1',
        trackLight: '#ffffff',
        trackTint: '#f8fafc',
        trackStroke: '#cbd5e1',
        souravYard: '#2563eb',
        souravYardSoft: '#dbeafe',
        sonaiYard: '#ec4899',
        sonaiYardSoft: '#fce7f3',
        unusedCorner: '#f1f5f9',
        unusedCornerInner: '#e2e8f0',
        safeIconColor: '#475569',
        centerBg: '#ffffff'
      };

  return (
    <div
      className={`h-[100dvh] overflow-hidden ${palette.shellBg} text-white flex flex-col select-none relative`}
    >
      {/* Floating Hearts Effect in Love Theme */}
      {isLove && floatingHearts.length > 0 && (
        <div className="pointer-events-none fixed inset-0 z-40 overflow-hidden">
          {floatingHearts.map((heart) => (
            <div
              key={heart.id}
              className="absolute bottom-24 animate-float-heart"
              style={{
                left: `${heart.leftPct}%`,
                animationDelay: `${heart.delayMs}ms`
              }}
            >
              <Heart
                style={{ width: heart.sizePx, height: heart.sizePx }}
                className="text-rose-400 fill-rose-500 drop-shadow-[0_2px_8px_rgba(244,63,94,0.65)]"
              />
            </div>
          ))}
        </div>
      )}

      {/* Ultra-Compact Top Header */}
      <header
        className={`shrink-0 w-full max-w-5xl mx-auto px-2 py-1.5 flex items-center justify-between gap-1 sm:gap-1.5 border-b backdrop-blur-md overflow-x-auto ${palette.headerBg}`}
      >
        {/* Sourav Mini Ludo Token + Finished Count */}
        <div
          className={`flex items-center gap-1 pl-1 pr-2 py-0.5 rounded-full border transition shrink-0 ${
            roomData.currentTurn === 'sourav' && roomData.status === 'playing'
              ? 'bg-blue-950/75 border-blue-400 ring-2 ring-blue-400/60 shadow-sm shadow-blue-500/30'
              : 'bg-blue-950/40 border-blue-500/40 opacity-85'
          }`}
        >
          <img
            src={souravTokenImg}
            alt="Sourav"
            className="w-6 h-6 rounded-full object-contain bg-white border border-blue-400 shrink-0"
          />
          <span className="text-[11px] font-bold text-blue-200 hidden md:inline">
            Sourav
          </span>
          <span className="text-xs sm:text-sm font-black text-blue-300 tabular-nums">
            {souravFinished}/4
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
              <span>
                {sonaiBotMode === 'bot' ? 'Sonai: Auto-Bot' : 'Sonai: Manual'}
              </span>
            </button>
          </div>
        )}

        {/* Active Turn / Status Center Indicator */}
        <div className="px-2 py-1 rounded-full bg-slate-950/75 border border-white/15 flex items-center justify-center gap-1 min-w-0 shrink-0">
          {roomData.status === 'playing' ? (
            <>
              {isLove && (
                <Heart className="w-3 h-3 text-rose-400 fill-rose-500 shrink-0" />
              )}
              <span
                className={`text-[10px] sm:text-xs font-extrabold whitespace-nowrap ${
                  currentTurnColor === 'blue'
                    ? 'text-blue-300'
                    : 'text-pink-300'
                }`}
              >
                {turnHeaderLabel}
              </span>
            </>
          ) : (
            <span className="text-[10px] sm:text-xs font-black text-amber-300 flex items-center gap-1 whitespace-nowrap">
              <Trophy className="w-3 h-3 shrink-0" />
              <span>{turnHeaderLabel}</span>
            </span>
          )}
        </div>

        {/* Sonai Mini Ludo Token + Finished Count */}
        <div
          className={`flex items-center gap-1 pl-1 pr-2 py-0.5 rounded-full border transition shrink-0 ${
            roomData.currentTurn === 'sonai' && roomData.status === 'playing'
              ? 'bg-pink-950/75 border-pink-400 ring-2 ring-pink-400/60 shadow-sm shadow-pink-500/30'
              : 'bg-pink-950/40 border-pink-500/40 opacity-85'
          }`}
        >
          <img
            src={sonaiTokenImg}
            alt="Sonai"
            className="w-6 h-6 rounded-full object-contain bg-white border border-pink-400 shrink-0"
          />
          <span className="text-[11px] font-bold text-pink-200 hidden md:inline">
            Sonai
          </span>
          <span className="text-xs sm:text-sm font-black text-pink-300 tabular-nums">
            {sonaiFinished}/4
          </span>
        </div>

        {/* Reset & Exit Controls */}
        <div className="flex items-center gap-1 shrink-0">
          {isDemo && onResetDemo && (
            <button
              type="button"
              onClick={handleDemoResetClick}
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
            className={`flex items-center gap-1 rounded-full bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-rose-300 transition shrink-0 ${
              isDemo ? 'px-2 py-1 text-[10px] sm:text-[11px] font-bold' : 'p-1.5'
            }`}
            title={isDemo ? 'Exit Demo' : 'Leave Match'}
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            {isDemo && <span className="hidden sm:inline">Exit</span>}
          </button>
        </div>
      </header>

      {/* Responsive 15x15 Ludo Board */}
      <main className="flex-1 min-h-0 w-full flex items-center justify-center p-1.5 sm:p-2">
        <div className="w-full h-full flex items-center justify-center">
          <svg
            viewBox={`0 0 ${BOARD_PX} ${BOARD_PX}`}
            preserveAspectRatio="xMidYMid meet"
            className="w-full h-full max-w-full max-h-full block drop-shadow-[0_14px_34px_rgba(0,0,0,0.45)]"
            role="img"
            aria-label="15 by 15 Love Ludo Board"
          >
            <defs>
              {(['sourav', 'sonai'] as PlayerRole[]).map((role) =>
                [0, 1, 2, 3].map((idx) => (
                  <clipPath
                    key={`ludo_clip_${role}_${idx}`}
                    id={`ludo_clip_${role}_${idx}`}
                  >
                    <circle cx={0} cy={0} r={13.5} />
                  </clipPath>
                ))
              )}

              <radialGradient id="loveHeartGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#fb7185" stopOpacity="0.55" />
                <stop offset="65%" stopColor="#f43f5e" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#f43f5e" stopOpacity="0" />
              </radialGradient>

              <linearGradient
                id="loveHeartFill"
                x1="0%"
                y1="0%"
                x2="100%"
                y2="100%"
              >
                <stop offset="0%" stopColor="#fb7185" />
                <stop offset="50%" stopColor="#e11d48" />
                <stop offset="100%" stopColor="#be123c" />
              </linearGradient>
            </defs>

            <rect
              x={0}
              y={0}
              width={BOARD_PX}
              height={BOARD_PX}
              rx={22}
              fill={palette.trackLight}
              stroke={palette.boardFrame}
              strokeWidth={4}
            />

            {/* 1. Decorative Unused Corners */}
            <g>
              <rect
                x={2}
                y={2}
                width={238}
                height={238}
                rx={18}
                fill={palette.unusedCorner}
                stroke={palette.trackStroke}
                strokeWidth={1.5}
              />
              <rect
                x={32}
                y={32}
                width={176}
                height={176}
                rx={24}
                fill={palette.unusedCornerInner}
                stroke={palette.trackStroke}
                strokeWidth={1.2}
              />
              {isLove ? (
                <path
                  d="M120 146 C120 146 86 123 86 101 C86 89 96 81 107 81 C114 81 118 85 120 89 C122 85 126 81 133 81 C144 81 154 89 154 101 C154 123 120 146 120 146 Z"
                  fill="#fda4af"
                  fillOpacity={0.45}
                />
              ) : (
                <circle
                  cx={120}
                  cy={120}
                  r={34}
                  fill="#cbd5e1"
                  fillOpacity={0.45}
                />
              )}

              <rect
                x={360}
                y={360}
                width={238}
                height={238}
                rx={18}
                fill={palette.unusedCorner}
                stroke={palette.trackStroke}
                strokeWidth={1.5}
              />
              <rect
                x={392}
                y={392}
                width={176}
                height={176}
                rx={24}
                fill={palette.unusedCornerInner}
                stroke={palette.trackStroke}
                strokeWidth={1.2}
              />
              {isLove ? (
                <path
                  d="M480 506 C480 506 446 483 446 461 C446 449 456 441 467 441 C474 441 478 445 480 449 C482 445 486 441 493 441 C504 441 514 449 514 461 C514 483 480 506 480 506 Z"
                  fill="#93c5fd"
                  fillOpacity={0.45}
                />
              ) : (
                <circle
                  cx={480}
                  cy={480}
                  r={34}
                  fill="#cbd5e1"
                  fillOpacity={0.45}
                />
              )}
            </g>

            {/* 2. Sourav (Blue) Bottom-Left Home Yard */}
            <g>
              <rect
                x={2}
                y={360}
                width={238}
                height={238}
                rx={18}
                fill={palette.souravYard}
                stroke="#1e40af"
                strokeWidth={2}
              />
              <rect
                x={34}
                y={392}
                width={172}
                height={172}
                rx={24}
                fill={palette.trackLight}
                stroke="#93c5fd"
                strokeWidth={2.5}
              />
              {HOME_YARD_SLOTS.sourav.map((slot, i) => (
                <circle
                  key={`sourav_slot_${i}`}
                  cx={slot.x}
                  cy={slot.y}
                  r={22}
                  fill={palette.souravYardSoft}
                  stroke="#3b82f6"
                  strokeWidth={2}
                />
              ))}
            </g>

            {/* 3. Sonai (Pink) Top-Right Home Yard */}
            <g>
              <rect
                x={360}
                y={2}
                width={238}
                height={238}
                rx={18}
                fill={palette.sonaiYard}
                stroke="#9f1239"
                strokeWidth={2}
              />
              <rect
                x={394}
                y={34}
                width={172}
                height={172}
                rx={24}
                fill={palette.trackLight}
                stroke="#f9a8d4"
                strokeWidth={2.5}
              />
              {HOME_YARD_SLOTS.sonai.map((slot, i) => (
                <circle
                  key={`sonai_slot_${i}`}
                  cx={slot.x}
                  cy={slot.y}
                  r={22}
                  fill={palette.sonaiYardSoft}
                  stroke="#ec4899"
                  strokeWidth={2}
                />
              ))}
            </g>

            {/* 4. Unused Horizontal Home Arms */}
            <g>
              {[1, 2, 3, 4, 5].map((c) => (
                <rect
                  key={`arm_l_${c}`}
                  x={c * CELL}
                  y={7 * CELL}
                  width={CELL}
                  height={CELL}
                  fill={palette.trackTint}
                  stroke={palette.trackStroke}
                  strokeWidth={1.2}
                />
              ))}
              {[9, 10, 11, 12, 13].map((c) => (
                <rect
                  key={`arm_r_${c}`}
                  x={c * CELL}
                  y={7 * CELL}
                  width={CELL}
                  height={CELL}
                  fill={palette.trackTint}
                  stroke={palette.trackStroke}
                  strokeWidth={1.2}
                />
              ))}
            </g>

            {/* 5. Active Home Stretch Columns */}
            <g>
              {HOME_STRETCH.sourav.map((cell, i) => (
                <rect
                  key={`hs_sourav_${i}`}
                  x={cell.c * CELL}
                  y={cell.r * CELL}
                  width={CELL}
                  height={CELL}
                  fill={isLove ? '#bfdbfe' : '#93c5fd'}
                  stroke={isLove ? '#60a5fa' : '#3b82f6'}
                  strokeWidth={1.4}
                />
              ))}
              {HOME_STRETCH.sonai.map((cell, i) => (
                <rect
                  key={`hs_sonai_${i}`}
                  x={cell.c * CELL}
                  y={cell.r * CELL}
                  width={CELL}
                  height={CELL}
                  fill={isLove ? '#fbcfe8' : '#f9a8d4'}
                  stroke={isLove ? '#f472b6' : '#ec4899'}
                  strokeWidth={1.4}
                />
              ))}
            </g>

            {/* 6. Outer 52-Tile Track */}
            <g>
              {OUTER_TRACK.map((cell, idx) => {
                const isSouravStart = idx === 0;
                const isSonaiStart = idx === 26;
                const isSafe = SAFE_TRACK_INDICES.has(idx);
                const x = cell.c * CELL;
                const y = cell.r * CELL;
                const cx = x + CELL / 2;
                const cy = y + CELL / 2;

                let fill = idx % 2 === 0 ? palette.trackLight : palette.trackTint;
                if (isSouravStart) fill = palette.souravYard;
                else if (isSonaiStart) fill = palette.sonaiYard;
                else if (isSafe && isLove) fill = '#fff0f3';

                const iconStroke =
                  isSouravStart || isSonaiStart
                    ? '#ffffff'
                    : palette.safeIconColor;

                return (
                  <g key={`track_${idx}`}>
                    <rect
                      x={x}
                      y={y}
                      width={CELL}
                      height={CELL}
                      fill={fill}
                      stroke={palette.trackStroke}
                      strokeWidth={1.2}
                    />
                    {isSafe &&
                      (isLove ? (
                        <g
                          transform={`translate(${cx}, ${cy})`}
                          style={{ pointerEvents: 'none' }}
                        >
                          {!isSouravStart && !isSonaiStart && (
                            <circle
                              cx={0}
                              cy={0}
                              r={13}
                              fill="#fda4af"
                              fillOpacity={0.28}
                            />
                          )}
                          <path
                            d="M0 7.5 C0 7.5 -9.5 1.2 -9.5 -4.2 C-9.5 -7.5 -6.8 -9.6 -3.9 -9.6 C-1.9 -9.6 -0.6 -8.4 0 -7 C0.6 -8.4 1.9 -9.6 3.9 -9.6 C6.8 -9.6 9.5 -7.5 9.5 -4.2 C9.5 1.2 0 7.5 0 7.5 Z"
                            fill={
                              isSouravStart || isSonaiStart
                                ? '#ffffff'
                                : palette.safeIconColor
                            }
                          />
                        </g>
                      ) : (
                        <path
                          d="M0 -10 L2.9 -3.6 L9.8 -2.8 L4.7 1.9 L6.1 8.8 L0 5.3 L-6.1 8.8 L-4.7 1.9 L-9.8 -2.8 L-2.9 -3.6 Z"
                          transform={`translate(${cx}, ${cy})`}
                          fill={
                            isSouravStart || isSonaiStart ? '#ffffff' : 'none'
                          }
                          stroke={iconStroke}
                          strokeWidth={1.8}
                          strokeLinejoin="round"
                        />
                      ))}
                  </g>
                );
              })}
            </g>

            {/* 7. Center 3x3 Finish Goal */}
            <g>
              <rect
                x={240}
                y={240}
                width={120}
                height={120}
                fill={palette.centerBg}
                stroke={palette.trackStroke}
                strokeWidth={1.5}
              />
              <polygon
                points="240,240 360,240 300,300"
                fill={isLove ? '#f43f5e' : '#ec4899'}
                fillOpacity={isLove ? 0.85 : 0.9}
                stroke="#ffffff"
                strokeWidth={1.5}
              />
              <polygon
                points="240,360 360,360 300,300"
                fill="#2563eb"
                fillOpacity={isLove ? 0.85 : 0.9}
                stroke="#ffffff"
                strokeWidth={1.5}
              />
              <polygon
                points="240,240 240,360 300,300"
                fill={isLove ? '#ffe4e6' : '#e2e8f0'}
                stroke="#ffffff"
                strokeWidth={1.5}
              />
              <polygon
                points="360,240 360,360 300,300"
                fill={isLove ? '#dbeafe' : '#cbd5e1'}
                stroke="#ffffff"
                strokeWidth={1.5}
              />

              {isLove ? (
                <g transform="translate(300, 300)">
                  <circle cx={0} cy={0} r={34} fill="url(#loveHeartGlow)" />
                  <circle
                    cx={0}
                    cy={0}
                    r={22}
                    fill="#fff1f2"
                    stroke="#fda4af"
                    strokeWidth={2}
                  />
                  <path
                    d="M0 11 C0 11 -13.5 1.8 -13.5 -6 C-13.5 -10.8 -9.7 -14 -5.4 -14 C-2.6 -14 -0.9 -12.3 0 -10.2 C0.9 -12.3 2.6 -14 5.4 -14 C9.7 -14 13.5 -10.8 13.5 -6 C13.5 1.8 0 11 0 11 Z"
                    fill="url(#loveHeartFill)"
                  />
                </g>
              ) : (
                <g transform="translate(300, 300)">
                  <circle
                    cx={0}
                    cy={0}
                    r={20}
                    fill="#ffffff"
                    stroke="#94a3b8"
                    strokeWidth={2}
                  />
                  <path
                    d="M-9 6 L-11 -4 L-4 1 L0 -7 L4 1 L11 -4 L9 6 Z"
                    fill="#f59e0b"
                    stroke="#b45309"
                    strokeWidth={1.2}
                    strokeLinejoin="round"
                  />
                </g>
              )}
            </g>

            {/* 8. Player Tokens Layer (Dedicated Ludo Token Images) */}
            <g>
              {renderTokens.map((t) => {
                const isSourav = t.role === 'sourav';
                const ringColor = isSourav ? '#2563eb' : '#ec4899';
                const ringLight = isSourav ? '#93c5fd' : '#f9a8d4';
                const tokenImgUrl = isSourav ? souravTokenImg : sonaiTokenImg;
                const scaleFactor = t.radius / 14;

                return (
                  <g
                    key={`token_${t.role}_${t.idx}`}
                    style={{
                      transform: `translate(${t.x}px, ${t.y}px)`,
                      transition: 'transform 130ms cubic-bezier(0.22, 1, 0.36, 1)',
                      cursor: t.movable ? 'pointer' : 'default'
                    }}
                    onClick={() => {
                      if (t.movable) {
                        handleTokenTap(t.role, t.idx);
                      }
                    }}
                  >
                    {t.movable && (
                      <g className="animate-token-pulse">
                        <circle
                          cx={0}
                          cy={0}
                          r={t.radius + 6}
                          fill={
                            isSourav
                              ? 'rgba(59,130,246,0.28)'
                              : 'rgba(236,72,153,0.3)'
                          }
                          stroke={isSourav ? '#60a5fa' : '#f472b6'}
                          strokeWidth={2.5}
                        />
                      </g>
                    )}

                    <circle
                      cx={0}
                      cy={2}
                      r={t.radius + 1}
                      fill="rgba(15, 23, 42, 0.35)"
                    />
                    <circle
                      cx={0}
                      cy={0}
                      r={t.radius + 1.5}
                      fill="#ffffff"
                      stroke={ringColor}
                      strokeWidth={3}
                    />

                    {tokenImgUrl ? (
                      <g transform={`scale(${scaleFactor})`}>
                        <image
                          href={tokenImgUrl}
                          x={-13.5}
                          y={-13.5}
                          width={27}
                          height={27}
                          preserveAspectRatio="xMidYMid meet"
                          clipPath={`url(#ludo_clip_${t.role}_${t.idx})`}
                        />
                      </g>
                    ) : (
                      <text
                        x={0}
                        y={0}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill={ringColor}
                        fontSize={14}
                        fontWeight={900}
                      >
                        {PLAYER_META[t.role].initial}
                      </text>
                    )}

                    <circle
                      cx={0}
                      cy={0}
                      r={t.radius}
                      fill="none"
                      stroke={ringLight}
                      strokeWidth={1}
                      strokeOpacity={0.7}
                    />

                    <circle cx={0} cy={0} r={22} fill="transparent" />
                  </g>
                );
              })}
            </g>
          </svg>
        </div>
      </main>

      {/* Bottom Dice Dock or Winner Banner */}
      {roomData.status === 'finished' ? (
        <div className="shrink-0 w-full bg-slate-900/95 border-t border-white/10 px-3 py-2.5 flex flex-wrap items-center justify-center gap-3 backdrop-blur-md">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-bold">
            {roomData.winner && roomData.winner !== 'tie' ? (
              <img
                src={
                  roomData.winner === 'sourav' ? souravTokenImg : sonaiTokenImg
                }
                alt={PLAYER_META[roomData.winner].name}
                className={`w-8 h-8 rounded-full object-contain bg-white border-2 ${
                  roomData.winner === 'sourav'
                    ? 'border-blue-400'
                    : 'border-pink-400'
                }`}
              />
            ) : (
              <Trophy className="w-5 h-5 text-amber-400" />
            )}
            <span>
              {roomData.winner && roomData.winner !== 'tie'
                ? `${PLAYER_META[roomData.winner].name} Wins Love Ludo!`
                : 'Match Finished!'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handlePlayAgain}
              disabled={isBusy}
              className="px-4 py-1.5 bg-gradient-to-r from-blue-600 to-pink-600 hover:from-blue-500 hover:to-pink-500 text-white text-xs sm:text-sm font-bold rounded-full shadow-lg transition flex items-center gap-1.5 disabled:opacity-60"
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
      ) : (
        <footer
          className={`shrink-0 w-full max-w-5xl mx-auto px-3 py-2 border-t backdrop-blur-md flex items-center justify-center gap-3 sm:gap-4 ${palette.headerBg}`}
        >
          {/* Active Player Mini Ludo Token */}
          <div className="flex items-center gap-2 min-w-0">
            <img
              src={
                roomData.currentTurn === 'sourav'
                  ? souravTokenImg
                  : sonaiTokenImg
              }
              alt={PLAYER_META[roomData.currentTurn].name}
              className={`w-8 h-8 rounded-full object-contain bg-white border-2 shrink-0 ${
                currentTurnColor === 'blue'
                  ? 'border-blue-400'
                  : 'border-pink-400'
              }`}
            />
            <div className="min-w-0 text-left">
              <div className="text-xs sm:text-sm font-bold text-white truncate flex items-center gap-1">
                <span>{actionPrompt}</span>
                {roomData.lastEvent?.type === 'six' && isLove && (
                  <Sparkles className="w-3.5 h-3.5 text-rose-300 shrink-0" />
                )}
              </div>
              <div className="text-[11px] text-slate-300/80 truncate">
                {isLove ? 'Love Theme · Hearts Safe' : 'Normal Theme · Classic'}
              </div>
            </div>
          </div>

          {/* Interactive Tactile Dice Button */}
          <button
            type="button"
            onClick={handleRollDice}
            disabled={!canRoll}
            aria-label={
              canRoll ? 'Roll Dice' : `Dice showing ${activeDiceDisplay}`
            }
            className={`relative w-14 h-14 rounded-2xl flex items-center justify-center transition shrink-0 shadow-xl ${
              isRolling ? 'animate-dice-tumble' : ''
            } ${
              canRoll
                ? currentTurnColor === 'blue'
                  ? 'bg-gradient-to-br from-blue-500 to-blue-700 ring-2 ring-blue-300 hover:scale-105 active:scale-95 cursor-pointer shadow-blue-500/35'
                  : 'bg-gradient-to-br from-pink-500 to-rose-600 ring-2 ring-pink-300 hover:scale-105 active:scale-95 cursor-pointer shadow-pink-500/35'
                : 'bg-slate-800/90 border border-slate-700 opacity-85 cursor-default'
            }`}
          >
            <DiceFace
              value={activeDiceDisplay}
              isActive={canRoll || hasRolled}
            />
          </button>

          {/* Demo Mode Only: Quick "Test 6" Button */}
          {isDemo && (
            <button
              type="button"
              onClick={handleTestSix}
              disabled={!canRoll}
              className={`px-3 py-2 rounded-xl border text-xs font-extrabold transition whitespace-nowrap shrink-0 ${
                canRoll
                  ? 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-400/50 text-amber-200 cursor-pointer active:scale-95'
                  : 'bg-slate-900/60 border-slate-700 text-slate-500 cursor-not-allowed opacity-60'
              }`}
              title="Force a roll of 6 in Demo Mode"
            >
              Test 6
            </button>
          )}
        </footer>
      )}
    </div>
  );
}

function DiceFace({ value, isActive }: { value: number; isActive: boolean }) {
  const pipMap: Record<number, Array<[number, number]>> = {
    1: [[20, 20]],
    2: [
      [11, 11],
      [29, 29]
    ],
    3: [
      [11, 11],
      [20, 20],
      [29, 29]
    ],
    4: [
      [11, 11],
      [29, 11],
      [11, 29],
      [29, 29]
    ],
    5: [
      [11, 11],
      [29, 11],
      [20, 20],
      [11, 29],
      [29, 29]
    ],
    6: [
      [11, 10],
      [29, 10],
      [11, 20],
      [29, 20],
      [11, 30],
      [29, 30]
    ]
  };

  const pips = pipMap[value] || pipMap[6];

  return (
    <svg viewBox="0 0 40 40" className="w-10 h-10">
      <rect
        x={2}
        y={2}
        width={36}
        height={36}
        rx={9}
        fill={isActive ? '#ffffff' : '#e2e8f0'}
      />
      {pips.map(([cx, cy], idx) => (
        <circle key={idx} cx={cx} cy={cy} r={3.4} fill="#0f172a" />
      ))}
    </svg>
  );
}
