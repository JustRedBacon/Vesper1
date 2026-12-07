import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type PlayableGameType = "connect4" | "reversi" | "chess" | "tictactoe";

export interface PlayablePlayer {
  id: string;
  name: string;
  color: string;
  seat: 1 | 2;
  lastSeen: number;
}

export interface Connect4State {
  // 6 rows x 7 cols, 0 = empty, 1 = seat 1, 2 = seat 2
  grid: number[][];
  lastMove?: { row: number; col: number };
  winningCells?: [number, number][];
}

export interface ReversiState {
  // 8x8, 0 = empty, 1 = dark (seat 1), 2 = light (seat 2)
  grid: number[][];
  lastMove?: { row: number; col: number };
  lastPassedSeat?: 1 | 2 | null;
  score: { p1: number; p2: number };
}

export type ChessPiece =
  | "wK" | "wQ" | "wR" | "wB" | "wN" | "wP"
  | "bK" | "bQ" | "bR" | "bB" | "bN" | "bP"
  | null;

export interface ChessCastlingRights {
  wK: boolean;
  wQ: boolean;
  bK: boolean;
  bQ: boolean;
}

export interface ChessState {
  // 8x8, row 0 = rank 8 (black back rank), row 7 = rank 1 (white back rank)
  board: ChessPiece[][];
  castling: ChessCastlingRights;
  inCheck: 1 | 2 | null;
  lastMove?: { from: [number, number]; to: [number, number] };
  capturedByWhite: string[];
  capturedByBlack: string[];
}

export interface TicTacToeState {
  cells: number[]; // 9 cells: 0 empty, 1 X (seat 1), 2 O (seat 2)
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
  status: "waiting" | "playing" | "finished";
  turn: 1 | 2;
  winner: 1 | 2 | "draw" | null;
  winReason?: string;
  players: PlayablePlayer[];
  spectatorCount: number;
  spectators: Record<string, number>;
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
  status: "waiting" | "playing" | "finished";
  players: { name: string; seat: 1 | 2; color: string }[];
  playerCount: number;
  maxPlayers: 2;
  spectatorCount: number;
  winner: 1 | 2 | "draw" | null;
  updatedAt: number;
}

export interface PublicPlayableRoom extends Omit<PlayableRoom, "spectators"> {}

export type PlayableEvent =
  | { type: "rooms:list"; rooms: PlayableRoomSummary[] }
  | { type: "room:updated"; room: PublicPlayableRoom }
  | { type: "room:closed"; code: string };

export class PlayableError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const GAME_TITLES: Record<PlayableGameType, string> = {
  connect4: "Connect 4",
  reversi: "Reversi",
  chess: "Chess",
  tictactoe: "Tic-Tac-Toe",
};

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_IDLE_TTL_MS = 45 * 60 * 1000;
const SPECTATOR_TTL_MS = 45 * 1000;
const PLAYER_COLORS = [
  "#86efac",
  "#a78bfa",
  "#60a5fa",
  "#f472b6",
  "#fbbf24",
  "#34d399",
  "#22d3ee",
  "#fb7185",
];

// ============================================================================
// Game Rule Engines (Server-Authoritative)
// ============================================================================

function createConnect4State(): Connect4State {
  return {
    grid: Array.from({ length: 6 }, () => Array(7).fill(0)),
  };
}

function applyConnect4Move(
  state: Connect4State,
  seat: 1 | 2,
  payload: Record<string, unknown>,
): { state: Connect4State; winner: 1 | 2 | "draw" | null; winReason?: string } {
  const col = Number(payload.col);
  if (!Number.isInteger(col) || col < 0 || col > 6) {
    throw new PlayableError("Invalid column.");
  }
  const grid = state.grid.map((r) => [...r]);
  let row = -1;
  for (let r = 5; r >= 0; r--) {
    if (grid[r][col] === 0) {
      row = r;
      break;
    }
  }
  if (row === -1) {
    throw new PlayableError("Column is full.");
  }
  grid[row][col] = seat;

  const dirs: [number, number][] = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
  ];
  for (const [dr, dc] of dirs) {
    const cells: [number, number][] = [[row, col]];
    for (const sign of [-1, 1]) {
      let nr = row + dr * sign;
      let nc = col + dc * sign;
      while (nr >= 0 && nr < 6 && nc >= 0 && nc < 7 && grid[nr][nc] === seat) {
        cells.push([nr, nc]);
        nr += dr * sign;
        nc += dc * sign;
      }
    }
    if (cells.length >= 4) {
      return {
        state: { grid, lastMove: { row, col }, winningCells: cells },
        winner: seat,
        winReason: "4 in a row",
      };
    }
  }

  const isDraw = grid[0].every((v) => v !== 0);
  return {
    state: { grid, lastMove: { row, col } },
    winner: isDraw ? "draw" : null,
    winReason: isDraw ? "Board full" : undefined,
  };
}

function createReversiState(): ReversiState {
  const grid = Array.from({ length: 8 }, () => Array(8).fill(0));
  grid[3][3] = 2;
  grid[3][4] = 1;
  grid[4][3] = 1;
  grid[4][4] = 2;
  return { grid, score: { p1: 2, p2: 2 }, lastPassedSeat: null };
}

function getReversiFlips(
  grid: number[][],
  row: number,
  col: number,
  seat: 1 | 2,
): [number, number][] {
  if (row < 0 || row >= 8 || col < 0 || col >= 8 || grid[row][col] !== 0) return [];
  const opp = seat === 1 ? 2 : 1;
  const flips: [number, number][] = [];
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const line: [number, number][] = [];
      let nr = row + dr;
      let nc = col + dc;
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && grid[nr][nc] === opp) {
        line.push([nr, nc]);
        nr += dr;
        nc += dc;
      }
      if (line.length > 0 && nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && grid[nr][nc] === seat) {
        flips.push(...line);
      }
    }
  }
  return flips;
}

function hasAnyReversiMove(grid: number[][], seat: 1 | 2): boolean {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (getReversiFlips(grid, r, c, seat).length > 0) return true;
    }
  }
  return false;
}

function countReversi(grid: number[][]): { p1: number; p2: number } {
  let p1 = 0;
  let p2 = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (grid[r][c] === 1) p1++;
      else if (grid[r][c] === 2) p2++;
    }
  }
  return { p1, p2 };
}

function applyReversiMove(
  state: ReversiState,
  seat: 1 | 2,
  payload: Record<string, unknown>,
): {
  state: ReversiState;
  nextTurn: 1 | 2;
  winner: 1 | 2 | "draw" | null;
  winReason?: string;
} {
  const row = Number(payload.row);
  const col = Number(payload.col);
  if (!Number.isInteger(row) || !Number.isInteger(col)) {
    throw new PlayableError("Invalid coordinates.");
  }
  const flips = getReversiFlips(state.grid, row, col, seat);
  if (flips.length === 0) {
    throw new PlayableError("Illegal Reversi move.");
  }
  const grid = state.grid.map((r) => [...r]);
  grid[row][col] = seat;
  for (const [fr, fc] of flips) {
    grid[fr][fc] = seat;
  }
  const score = countReversi(grid);
  const opp: 1 | 2 = seat === 1 ? 2 : 1;
  const oppHas = hasAnyReversiMove(grid, opp);
  const selfHas = hasAnyReversiMove(grid, seat);

  if (!oppHas && !selfHas) {
    const winner = score.p1 > score.p2 ? 1 : score.p2 > score.p1 ? 2 : "draw";
    return {
      state: { grid, lastMove: { row, col }, lastPassedSeat: null, score },
      nextTurn: opp,
      winner,
      winReason: `${score.p1}–${score.p2}`,
    };
  }
  if (!oppHas) {
    return {
      state: { grid, lastMove: { row, col }, lastPassedSeat: opp, score },
      nextTurn: seat,
      winner: null,
    };
  }
  return {
    state: { grid, lastMove: { row, col }, lastPassedSeat: null, score },
    nextTurn: opp,
    winner: null,
  };
}

function createChessState(): ChessState {
  return {
    board: [
      ["bR", "bN", "bB", "bQ", "bK", "bB", "bN", "bR"],
      ["bP", "bP", "bP", "bP", "bP", "bP", "bP", "bP"],
      [null, null, null, null, null, null, null, null],
      [null, null, null, null, null, null, null, null],
      [null, null, null, null, null, null, null, null],
      [null, null, null, null, null, null, null, null],
      ["wP", "wP", "wP", "wP", "wP", "wP", "wP", "wP"],
      ["wR", "wN", "wB", "wQ", "wK", "wB", "wN", "wR"],
    ],
    castling: { wK: true, wQ: true, bK: true, bQ: true },
    inCheck: null,
    capturedByWhite: [],
    capturedByBlack: [],
  };
}

function pieceColor(p: ChessPiece): "w" | "b" | null {
  if (!p) return null;
  return p[0] === "w" ? "w" : "b";
}

function isSquareAttacked(
  board: ChessPiece[][],
  row: number,
  col: number,
  byColor: "w" | "b",
): boolean {
  // Pawn attacks
  const pawnDir = byColor === "w" ? 1 : -1;
  for (const dc of [-1, 1]) {
    const pr = row + pawnDir;
    const pc = col + dc;
    if (pr >= 0 && pr < 8 && pc >= 0 && pc < 8 && board[pr][pc] === `${byColor}P`) {
      return true;
    }
  }
  // Knight attacks
  const knightSteps = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1],
  ];
  for (const [dr, dc] of knightSteps) {
    const nr = row + dr;
    const nc = col + dc;
    if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && board[nr][nc] === `${byColor}N`) {
      return true;
    }
  }
  // Straight rays (R/Q)
  for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    let nr = row + dr;
    let nc = col + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr][nc];
      if (p) {
        if (p === `${byColor}R` || p === `${byColor}Q`) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }
  // Diagonal rays (B/Q)
  for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    let nr = row + dr;
    let nc = col + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr][nc];
      if (p) {
        if (p === `${byColor}B` || p === `${byColor}Q`) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }
  // King adjacent
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = row + dr;
      const nc = col + dc;
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && board[nr][nc] === `${byColor}K`) {
        return true;
      }
    }
  }
  return false;
}

function isKingInCheck(board: ChessPiece[][], color: "w" | "b"): boolean {
  const target = `${color}K`;
  const opp = color === "w" ? "b" : "w";
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (board[r][c] === target) {
        return isSquareAttacked(board, r, c, opp);
      }
    }
  }
  return false;
}

function getPseudoChessMoves(
  board: ChessPiece[][],
  castling: ChessCastlingRights,
  r: number,
  c: number,
): [number, number][] {
  const piece = board[r][c];
  if (!piece) return [];
  const color = piece[0] as "w" | "b";
  const opp = color === "w" ? "b" : "w";
  const type = piece[1];
  const moves: [number, number][] = [];

  const inBounds = (nr: number, nc: number) => nr >= 0 && nr < 8 && nc >= 0 && nc < 8;

  if (type === "P") {
    const dir = color === "w" ? -1 : 1;
    const startRow = color === "w" ? 6 : 1;
    if (inBounds(r + dir, c) && !board[r + dir][c]) {
      moves.push([r + dir, c]);
      if (r === startRow && !board[r + dir * 2][c]) {
        moves.push([r + dir * 2, c]);
      }
    }
    for (const dc of [-1, 1]) {
      if (inBounds(r + dir, c + dc) && pieceColor(board[r + dir][c + dc]) === opp) {
        moves.push([r + dir, c + dc]);
      }
    }
  } else if (type === "N") {
    for (const [dr, dc] of [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2],
      [1, -2], [1, 2], [2, -1], [2, 1],
    ]) {
      const nr = r + dr;
      const nc = c + dc;
      if (inBounds(nr, nc) && pieceColor(board[nr][nc]) !== color) {
        moves.push([nr, nc]);
      }
    }
  } else if (type === "B" || type === "R" || type === "Q") {
    const dirs: [number, number][] = [];
    if (type === "B" || type === "Q") dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
    if (type === "R" || type === "Q") dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
    for (const [dr, dc] of dirs) {
      let nr = r + dr;
      let nc = c + dc;
      while (inBounds(nr, nc)) {
        const target = board[nr][nc];
        if (!target) {
          moves.push([nr, nc]);
        } else {
          if (pieceColor(target) === opp) moves.push([nr, nc]);
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
  } else if (type === "K") {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (inBounds(nr, nc) && pieceColor(board[nr][nc]) !== color) {
          moves.push([nr, nc]);
        }
      }
    }
    // Castling
    const homeRow = color === "w" ? 7 : 0;
    if (r === homeRow && c === 4 && !isSquareAttacked(board, homeRow, 4, opp)) {
      const canK = color === "w" ? castling.wK : castling.bK;
      const canQ = color === "w" ? castling.wQ : castling.bQ;
      if (
        canK &&
        board[homeRow][5] === null &&
        board[homeRow][6] === null &&
        board[homeRow][7] === `${color}R` &&
        !isSquareAttacked(board, homeRow, 5, opp) &&
        !isSquareAttacked(board, homeRow, 6, opp)
      ) {
        moves.push([homeRow, 6]);
      }
      if (
        canQ &&
        board[homeRow][3] === null &&
        board[homeRow][2] === null &&
        board[homeRow][1] === null &&
        board[homeRow][0] === `${color}R` &&
        !isSquareAttacked(board, homeRow, 3, opp) &&
        !isSquareAttacked(board, homeRow, 2, opp)
      ) {
        moves.push([homeRow, 2]);
      }
    }
  }

  return moves;
}

function getLegalChessMoves(
  board: ChessPiece[][],
  castling: ChessCastlingRights,
  r: number,
  c: number,
): [number, number][] {
  const piece = board[r][c];
  if (!piece) return [];
  const color = piece[0] as "w" | "b";
  return getPseudoChessMoves(board, castling, r, c).filter(([nr, nc]) => {
    const next = board.map((row) => [...row]);
    next[nr][nc] = piece;
    next[r][c] = null;
    if (piece[1] === "K" && Math.abs(nc - c) === 2) {
      const rookFrom = nc === 6 ? 7 : 0;
      const rookTo = nc === 6 ? 5 : 3;
      next[nr][rookTo] = next[nr][rookFrom];
      next[nr][rookFrom] = null;
    }
    return !isKingInCheck(next, color);
  });
}

function hasAnyLegalChessMove(
  board: ChessPiece[][],
  castling: ChessCastlingRights,
  color: "w" | "b",
): boolean {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (pieceColor(board[r][c]) === color) {
        if (getLegalChessMoves(board, castling, r, c).length > 0) return true;
      }
    }
  }
  return false;
}

function applyChessMove(
  state: ChessState,
  seat: 1 | 2,
  payload: Record<string, unknown>,
): { state: ChessState; winner: 1 | 2 | "draw" | null; winReason?: string } {
  const from = payload.from as [number, number] | undefined;
  const to = payload.to as [number, number] | undefined;
  if (
    !Array.isArray(from) ||
    !Array.isArray(to) ||
    from.length !== 2 ||
    to.length !== 2
  ) {
    throw new PlayableError("Invalid chess move.");
  }
  const [fr, fc] = from.map(Number);
  const [tr, tc] = to.map(Number);
  if (
    ![fr, fc, tr, tc].every((n) => Number.isInteger(n) && n >= 0 && n < 8)
  ) {
    throw new PlayableError("Move out of bounds.");
  }

  const color: "w" | "b" = seat === 1 ? "w" : "b";
  const opp: "w" | "b" = seat === 1 ? "b" : "w";
  const piece = state.board[fr][fc];
  if (!piece || pieceColor(piece) !== color) {
    throw new PlayableError("Select your own piece.");
  }

  const legal = getLegalChessMoves(state.board, state.castling, fr, fc);
  if (!legal.some(([lr, lc]) => lr === tr && lc === tc)) {
    throw new PlayableError("Illegal chess move.");
  }

  const board = state.board.map((row) => [...row]);
  const captured = board[tr][tc];
  const capturedByWhite = [...state.capturedByWhite];
  const capturedByBlack = [...state.capturedByBlack];
  if (captured) {
    if (color === "w") capturedByWhite.push(captured);
    else capturedByBlack.push(captured);
  }

  let movedPiece: ChessPiece = piece;
  // Auto-queen promotion
  if (piece === "wP" && tr === 0) movedPiece = "wQ";
  if (piece === "bP" && tr === 7) movedPiece = "bQ";

  board[tr][tc] = movedPiece;
  board[fr][fc] = null;

  // Castling rook move
  if (piece[1] === "K" && Math.abs(tc - fc) === 2) {
    const rookFrom = tc === 6 ? 7 : 0;
    const rookTo = tc === 6 ? 5 : 3;
    board[tr][rookTo] = board[tr][rookFrom];
    board[tr][rookFrom] = null;
  }

  const castling = { ...state.castling };
  if (piece === "wK") {
    castling.wK = false;
    castling.wQ = false;
  }
  if (piece === "bK") {
    castling.bK = false;
    castling.bQ = false;
  }
  if ((fr === 7 && fc === 0) || (tr === 7 && tc === 0)) castling.wQ = false;
  if ((fr === 7 && fc === 7) || (tr === 7 && tc === 7)) castling.wK = false;
  if ((fr === 0 && fc === 0) || (tr === 0 && tc === 0)) castling.bQ = false;
  if ((fr === 0 && fc === 7) || (tr === 0 && tc === 7)) castling.bK = false;

  const oppInCheck = isKingInCheck(board, opp);
  const oppHasMoves = hasAnyLegalChessMove(board, castling, opp);

  let winner: 1 | 2 | "draw" | null = null;
  let winReason: string | undefined;
  if (!oppHasMoves) {
    if (oppInCheck) {
      winner = seat;
      winReason = "Checkmate";
    } else {
      winner = "draw";
      winReason = "Stalemate";
    }
  }

  return {
    state: {
      board,
      castling,
      inCheck: oppInCheck ? (opp === "w" ? 1 : 2) : null,
      lastMove: { from: [fr, fc], to: [tr, tc] },
      capturedByWhite,
      capturedByBlack,
    },
    winner,
    winReason,
  };
}

function createTicTacToeState(): TicTacToeState {
  return { cells: Array(9).fill(0) };
}

function applyTicTacToeMove(
  state: TicTacToeState,
  seat: 1 | 2,
  payload: Record<string, unknown>,
): { state: TicTacToeState; winner: 1 | 2 | "draw" | null; winReason?: string } {
  const index = Number(payload.index);
  if (!Number.isInteger(index) || index < 0 || index > 8) {
    throw new PlayableError("Invalid cell.");
  }
  if (state.cells[index] !== 0) {
    throw new PlayableError("Cell already occupied.");
  }
  const cells = [...state.cells];
  cells[index] = seat;
  const lines = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6],
  ];
  for (const line of lines) {
    const [a, b, c] = line;
    if (cells[a] === seat && cells[b] === seat && cells[c] === seat) {
      return {
        state: { cells, winningLine: line },
        winner: seat,
        winReason: "3 in a row",
      };
    }
  }
  const isDraw = cells.every((c) => c !== 0);
  return {
    state: { cells },
    winner: isDraw ? "draw" : null,
    winReason: isDraw ? "Draw" : undefined,
  };
}

function createInitialState(gameType: PlayableGameType): PlayableBoardState {
  switch (gameType) {
    case "connect4":
      return createConnect4State();
    case "reversi":
      return createReversiState();
    case "chess":
      return createChessState();
    case "tictactoe":
      return createTicTacToeState();
  }
}

// ============================================================================
// Persistent Store (disk-backed in .vesper-data or /tmp on Vercel)
// ============================================================================

const DATA_FILE = process.env.VERCEL
  ? "/tmp/vesper-playables.json"
  : path.resolve(process.cwd(), ".vesper-data", "playables.json");

type Listener = (event: PlayableEvent) => void;

class PlayablesStore {
  private rooms = new Map<string, PlayableRoom>();
  private listeners = new Set<Listener>();

  constructor() {
    this.loadFromDisk();
  }

  private loadFromDisk() {
    try {
      if (!fs.existsSync(DATA_FILE)) return;
      const raw = fs.readFileSync(DATA_FILE, "utf8");
      const parsed = JSON.parse(raw) as PlayableRoom[];
      if (!Array.isArray(parsed)) return;
      const now = Date.now();
      for (const room of parsed) {
        if (room && typeof room.code === "string" && now - room.updatedAt < ROOM_IDLE_TTL_MS) {
          this.rooms.set(room.code.toUpperCase(), room);
        }
      }
    } catch {
      // Ignore corrupt/ephemeral cache
    }
  }

  private saveToDisk() {
    try {
      const dir = path.dirname(DATA_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(
        DATA_FILE,
        JSON.stringify(Array.from(this.rooms.values())),
        "utf8",
      );
    } catch {
      // Ignore read-only disk errors
    }
  }

  private prune() {
    const now = Date.now();
    let changed = false;
    for (const [code, room] of this.rooms.entries()) {
      if (now - room.updatedAt > ROOM_IDLE_TTL_MS || room.players.length === 0) {
        this.rooms.delete(code);
        changed = true;
        continue;
      }
      let specCount = 0;
      for (const [sid, ts] of Object.entries(room.spectators)) {
        if (now - ts > SPECTATOR_TTL_MS) {
          delete room.spectators[sid];
        } else {
          specCount++;
        }
      }
      room.spectatorCount = specCount;
    }
    if (changed) this.saveToDisk();
  }

  private generateCode(): string {
    for (let attempt = 0; attempt < 25; attempt++) {
      const bytes = crypto.randomBytes(5);
      let code = "";
      for (let i = 0; i < 5; i++) {
        code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
      }
      if (!this.rooms.has(code)) return code;
    }
    return crypto.randomBytes(3).toString("hex").toUpperCase().slice(0, 5);
  }

  private sanitizeName(raw: string): string {
    const clean = raw.replace(/[\r\n\t]+/g, " ").trim().slice(0, 24);
    return clean || "Player";
  }

  private sanitizeCode(raw: string): string {
    return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  }

  private toPublic(room: PlayableRoom): PublicPlayableRoom {
    const { spectators: _omit, ...rest } = room;
    return {
      ...rest,
      spectatorCount: Object.keys(room.spectators).length,
    };
  }

  private toSummary(room: PlayableRoom): PlayableRoomSummary {
    return {
      code: room.code,
      gameType: room.gameType,
      title: room.title,
      status: room.status,
      players: room.players.map((p) => ({
        name: p.name,
        seat: p.seat,
        color: p.color,
      })),
      playerCount: room.players.length,
      maxPlayers: 2,
      spectatorCount: Object.keys(room.spectators).length,
      winner: room.winner,
      updatedAt: room.updatedAt,
    };
  }

  private emit(event: PlayableEvent) {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Ignore subscriber error
      }
    }
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  listPublicRooms(): PlayableRoomSummary[] {
    this.prune();
    return Array.from(this.rooms.values())
      .filter((r) => !r.isPrivate)
      .sort((a, b) => {
        // Open waiting rooms first, then active matches, newest updated first
        if (a.status === "waiting" && b.status !== "waiting") return -1;
        if (b.status === "waiting" && a.status !== "waiting") return 1;
        return b.updatedAt - a.updatedAt;
      })
      .map((r) => this.toSummary(r));
  }

  getRoom(rawCode: string, viewerId?: string): PublicPlayableRoom {
    this.prune();
    const code = this.sanitizeCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) throw new PlayableError("Room not found.", 404);

    if (viewerId) {
      const now = Date.now();
      const player = room.players.find((p) => p.id === viewerId);
      if (player) {
        player.lastSeen = now;
      } else {
        room.spectators[viewerId] = now;
        room.spectatorCount = Object.keys(room.spectators).length;
      }
    }
    return this.toPublic(room);
  }

  createRoom(params: {
    gameType: PlayableGameType;
    playerId: string;
    playerName: string;
    playerColor?: string;
    isPrivate?: boolean;
  }): PublicPlayableRoom {
    this.prune();
    const { gameType, playerId } = params;
    if (!(gameType in GAME_TITLES)) {
      throw new PlayableError("Unsupported game type.");
    }
    if (!playerId || playerId.length > 80) {
      throw new PlayableError("Invalid player ID.");
    }
    const now = Date.now();
    const code = this.generateCode();
    const color =
      params.playerColor && /^#[0-9a-fA-F]{6}$/.test(params.playerColor)
        ? params.playerColor
        : PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)];

    const room: PlayableRoom = {
      code,
      gameType,
      title: GAME_TITLES[gameType],
      isPrivate: Boolean(params.isPrivate),
      status: "waiting",
      turn: 1,
      winner: null,
      players: [
        {
          id: playerId,
          name: this.sanitizeName(params.playerName),
          color,
          seat: 1,
          lastSeen: now,
        },
      ],
      spectatorCount: 0,
      spectators: {},
      state: createInitialState(gameType),
      moveCount: 0,
      rematchVotes: [],
      createdAt: now,
      updatedAt: now,
    };

    this.rooms.set(code, room);
    this.saveToDisk();
    const pub = this.toPublic(room);
    this.emit({ type: "room:updated", room: pub });
    this.emit({ type: "rooms:list", rooms: this.listPublicRooms() });
    return pub;
  }

  joinRoom(params: {
    code: string;
    playerId: string;
    playerName: string;
    playerColor?: string;
    watchOnly?: boolean;
  }): { room: PublicPlayableRoom; role: "player" | "spectator"; seat: 1 | 2 | null } {
    this.prune();
    const code = this.sanitizeCode(params.code);
    const room = this.rooms.get(code);
    if (!room) throw new PlayableError("No live room found for that code.", 404);

    const now = Date.now();
    const existing = room.players.find((p) => p.id === params.playerId);
    if (existing) {
      existing.lastSeen = now;
      existing.name = this.sanitizeName(params.playerName);
      this.saveToDisk();
      return { room: this.toPublic(room), role: "player", seat: existing.seat };
    }

    if (!params.watchOnly && room.players.length < 2) {
      const takenSeat = room.players[0]?.seat;
      const seat: 1 | 2 = takenSeat === 1 ? 2 : 1;
      const color =
        params.playerColor && /^#[0-9a-fA-F]{6}$/.test(params.playerColor)
          ? params.playerColor
          : PLAYER_COLORS[(seat + 2) % PLAYER_COLORS.length];
      room.players.push({
        id: params.playerId,
        name: this.sanitizeName(params.playerName),
        color,
        seat,
        lastSeen: now,
      });
      room.players.sort((a, b) => a.seat - b.seat);
      delete room.spectators[params.playerId];
      room.spectatorCount = Object.keys(room.spectators).length;
      if (room.status === "waiting" && room.players.length === 2) {
        room.status = "playing";
      }
      room.updatedAt = now;
      this.saveToDisk();
      const pub = this.toPublic(room);
      this.emit({ type: "room:updated", room: pub });
      this.emit({ type: "rooms:list", rooms: this.listPublicRooms() });
      return { room: pub, role: "player", seat };
    }

    room.spectators[params.playerId] = now;
    room.spectatorCount = Object.keys(room.spectators).length;
    const pub = this.toPublic(room);
    this.emit({ type: "room:updated", room: pub });
    return { room: pub, role: "spectator", seat: null };
  }

  makeMove(
    rawCode: string,
    playerId: string,
    payload: Record<string, unknown>,
  ): PublicPlayableRoom {
    this.prune();
    const code = this.sanitizeCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) throw new PlayableError("Room not found.", 404);
    if (room.status === "waiting") {
      throw new PlayableError("Waiting for an opponent to join.");
    }
    if (room.status === "finished") {
      throw new PlayableError("Game has already finished.");
    }

    const player = room.players.find((p) => p.id === playerId);
    if (!player) throw new PlayableError("Spectators cannot make moves.", 403);
    if (player.seat !== room.turn) {
      throw new PlayableError("It is not your turn.");
    }

    const now = Date.now();
    player.lastSeen = now;

    if (room.gameType === "connect4") {
      const res = applyConnect4Move(room.state as Connect4State, player.seat, payload);
      room.state = res.state;
      room.winner = res.winner;
      room.winReason = res.winReason;
      room.turn = room.turn === 1 ? 2 : 1;
    } else if (room.gameType === "reversi") {
      const res = applyReversiMove(room.state as ReversiState, player.seat, payload);
      room.state = res.state;
      room.winner = res.winner;
      room.winReason = res.winReason;
      room.turn = res.nextTurn;
    } else if (room.gameType === "chess") {
      const res = applyChessMove(room.state as ChessState, player.seat, payload);
      room.state = res.state;
      room.winner = res.winner;
      room.winReason = res.winReason;
      room.turn = room.turn === 1 ? 2 : 1;
    } else if (room.gameType === "tictactoe") {
      const res = applyTicTacToeMove(room.state as TicTacToeState, player.seat, payload);
      room.state = res.state;
      room.winner = res.winner;
      room.winReason = res.winReason;
      room.turn = room.turn === 1 ? 2 : 1;
    }

    room.moveCount += 1;
    if (room.winner !== null) {
      room.status = "finished";
    }
    room.updatedAt = now;
    this.saveToDisk();

    const pub = this.toPublic(room);
    this.emit({ type: "room:updated", room: pub });
    if (room.status === "finished") {
      this.emit({ type: "rooms:list", rooms: this.listPublicRooms() });
    }
    return pub;
  }

  requestRematch(rawCode: string, playerId: string): PublicPlayableRoom {
    const code = this.sanitizeCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) throw new PlayableError("Room not found.", 404);
    const player = room.players.find((p) => p.id === playerId);
    if (!player) throw new PlayableError("Only players can request a rematch.", 403);
    if (room.status !== "finished") {
      throw new PlayableError("Match is still in progress.");
    }

    if (!room.rematchVotes.includes(player.seat)) {
      room.rematchVotes.push(player.seat);
    }

    if (room.rematchVotes.length >= 2 || room.players.length < 2) {
      // Swap seats so the second player goes first on rematch
      if (room.players.length === 2) {
        for (const p of room.players) {
          p.seat = p.seat === 1 ? 2 : 1;
        }
        room.players.sort((a, b) => a.seat - b.seat);
      }
      room.state = createInitialState(room.gameType);
      room.status = room.players.length === 2 ? "playing" : "waiting";
      room.turn = 1;
      room.winner = null;
      room.winReason = undefined;
      room.moveCount = 0;
      room.rematchVotes = [];
    }

    room.updatedAt = Date.now();
    this.saveToDisk();
    const pub = this.toPublic(room);
    this.emit({ type: "room:updated", room: pub });
    this.emit({ type: "rooms:list", rooms: this.listPublicRooms() });
    return pub;
  }

  leaveRoom(rawCode: string, playerId: string): void {
    const code = this.sanitizeCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) return;

    if (room.spectators[playerId]) {
      delete room.spectators[playerId];
      room.spectatorCount = Object.keys(room.spectators).length;
      this.emit({ type: "room:updated", room: this.toPublic(room) });
      return;
    }

    const idx = room.players.findIndex((p) => p.id === playerId);
    if (idx === -1) return;

    const leaving = room.players[idx];
    room.players.splice(idx, 1);

    if (room.players.length === 0) {
      this.rooms.delete(code);
      this.saveToDisk();
      this.emit({ type: "room:closed", code });
      this.emit({ type: "rooms:list", rooms: this.listPublicRooms() });
      return;
    }

    if (room.status === "playing") {
      const remaining = room.players[0];
      room.status = "finished";
      room.winner = remaining.seat;
      room.winReason = `${leaving.name} left`;
    } else {
      room.status = "waiting";
    }
    room.updatedAt = Date.now();
    this.saveToDisk();
    this.emit({ type: "room:updated", room: this.toPublic(room) });
    this.emit({ type: "rooms:list", rooms: this.listPublicRooms() });
  }
}

export const playablesStore = new PlayablesStore();
