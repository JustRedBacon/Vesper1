export type PlayableGameType = 'connect4' | 'reversi' | 'chess' | 'tictactoe';

export interface PlayablePlayer {
  id: string;
  name: string;
  color: string;
  seat: 1 | 2;
  lastSeen: number;
}

export interface Connect4State {
  grid: number[][];
  lastMove?: { row: number; col: number };
  winningCells?: [number, number][];
}

export interface ReversiState {
  grid: number[][];
  lastMove?: { row: number; col: number };
  lastPassedSeat?: 1 | 2 | null;
  score: { p1: number; p2: number };
}

export type ChessPiece =
  | 'wK' | 'wQ' | 'wR' | 'wB' | 'wN' | 'wP'
  | 'bK' | 'bQ' | 'bR' | 'bB' | 'bN' | 'bP'
  | null;

export interface ChessCastlingRights {
  wK: boolean;
  wQ: boolean;
  bK: boolean;
  bQ: boolean;
}

export interface ChessState {
  board: ChessPiece[][];
  castling: ChessCastlingRights;
  inCheck: 1 | 2 | null;
  lastMove?: { from: [number, number]; to: [number, number] };
  capturedByWhite: string[];
  capturedByBlack: string[];
}

export interface TicTacToeState {
  cells: number[];
  winningLine?: number[];
}

export type PlayableBoardState =
  | Connect4State
  | ReversiState
  | ChessState
  | TicTacToeState;

export interface PlayableRoom {
  code: string;
  gameType: PlayableGameType;
  title: string;
  isPrivate: boolean;
  status: 'waiting' | 'playing' | 'finished';
  turn: 1 | 2;
  winner: 1 | 2 | 'draw' | null;
  winReason?: string;
  players: PlayablePlayer[];
  spectatorCount: number;
  state: PlayableBoardState;
  moveCount: number;
  rematchVotes: number[];
  createdAt: number;
  updatedAt: number;
}

export interface PlayableRoomSummary {
  code: string;
  gameType: PlayableGameType;
  title: string;
  status: 'waiting' | 'playing' | 'finished';
  players: { name: string; seat: 1 | 2; color: string }[];
  playerCount: number;
  maxPlayers: 2;
  spectatorCount: number;
  winner: 1 | 2 | 'draw' | null;
  updatedAt: number;
}
