export type PlayerRole = 'sourav' | 'sonai';
export type GameType = 'dots' | 'ludo';
export type LudoTheme = 'love' | 'normal';

export interface MoveHistoryEntry {
  lineType: 'h' | 'v';
  r: number;
  c: number;
  closedBoxes: Array<{ r: number; c: number }>;
  prevTurn: PlayerRole;
  prevSouravScore: number;
  prevSonaiScore: number;
}

export interface LudoTokens {
  sourav: [number, number, number, number];
  sonai: [number, number, number, number];
}

export interface LudoMoveInfo {
  id: number;
  role: PlayerRole;
  tokenIndex: number;
  fromStep: number;
  toStep: number;
}

export interface LudoEvent {
  id: number;
  type: 'roll' | 'six' | 'safe' | 'capture' | 'home' | 'tripleSix' | 'noMoves';
  by: PlayerRole;
  dice?: number;
  text: string;
}

export interface RoomData {
  roomId: string;
  gameType?: GameType;
  hostRole: PlayerRole;
  guestRole: PlayerRole | null;
  status: 'waiting' | 'playing' | 'finished';
  currentTurn: PlayerRole;
  winner: PlayerRole | 'tie' | null;
  souravAvatar: string;
  sonaiAvatar: string;
  lastUpdated?: any;

  // Dots & Boxes fields
  gridSize?: number;
  scores?: {
    sourav: number;
    sonai: number;
  };
  lines?: Record<string, PlayerRole>;
  boxes?: Record<string, PlayerRole>;
  souravUndosLeft?: number;
  sonaiUndosLeft?: number;
  moveHistory?: MoveHistoryEntry[];

  // Love Ludo fields
  theme?: LudoTheme;
  tokens?: LudoTokens;
  ludoTokens?: {
    sourav: string;
    sonai: string;
  };
  diceValue?: number | null;
  hasRolled?: boolean;
  consecutiveSixes?: number;
  lastMove?: LudoMoveInfo | null;
  lastEvent?: LudoEvent | null;
}

export const DEFAULT_AVATARS: Record<PlayerRole, string> = {
  sourav: '/assets/aistudio/imagefg_b75d9f21.png',
  sonai: '/assets/aistudio/Image_2fc0907c.png'
};

export const DEFAULT_LUDO_AVATARS: Record<PlayerRole, string> = {
  sourav: '/assets/aistudio/17A1247B-70E3-4E5E-B417-E1E0C6267211_e1b9f678.png',
  sonai: '/assets/aistudio/C939ACC0-7010-41BC-829E-988F975F1F2C_3b4531d3.png'
};

export const PLAYER_META: Record<
  PlayerRole,
  { name: string; color: 'blue' | 'pink'; initial: string }
> = {
  sourav: { name: 'Sourav', color: 'blue', initial: 'S' },
  sonai: { name: 'Sonai', color: 'pink', initial: 'S' }
};

export const STORAGE_KEYS: Record<PlayerRole, string> = {
  sourav: 'dots_avatar_sourav',
  sonai: 'dots_avatar_sonai'
};

export const LEGACY_DOTS_STORAGE_KEYS: Record<PlayerRole, string> = {
  sourav: 'dots_boxes_custom_avatar_sourav',
  sonai: 'dots_boxes_custom_avatar_sonai'
};

export const LUDO_STORAGE_KEYS: Record<PlayerRole, string> = {
  sourav: 'ludo_token_sourav',
  sonai: 'ludo_token_sonai'
};

export const ACTIVE_SESSION_KEY = 'active_session_state';

export type ActiveSessionState =
  | {
      status: 'waiting' | 'playing';
      game: GameType;
      roomCode: string;
      myCharacter: PlayerRole;
    }
  | {
      status: 'demo';
      game: GameType;
      demoSnapshot: RoomData;
    };

