import React, { useMemo, useState } from 'react';
import type {
  ChessCastlingRights,
  ChessPiece,
  ChessState,
  Connect4State,
  ReversiState,
  TicTacToeState,
} from '../types/playable';

// ============================================================================
// Connect 4 Board
// ============================================================================

interface Connect4BoardProps {
  state: Connect4State;
  canMove: boolean;
  mySeat: 1 | 2 | null;
  onMove: (move: { col: number }) => void;
}

export function Connect4Board({
  state,
  canMove,
  mySeat,
  onMove,
}: Connect4BoardProps) {
  const [hoverCol, setHoverCol] = useState<number | null>(null);
  const winSet = useMemo(() => {
    const s = new Set<string>();
    for (const [r, c] of state.winningCells || []) s.add(`${r},${c}`);
    return s;
  }, [state.winningCells]);

  return (
    <div className="w-full max-w-[490px] mx-auto select-none">
      {/* Hover drop preview row */}
      <div className="grid grid-cols-7 gap-2 px-3 pb-2 h-8">
        {Array.from({ length: 7 }).map((_, col) => {
          const isOpen = state.grid[0]?.[col] === 0;
          const show = canMove && isOpen && hoverCol === col;
          return (
            <div key={col} className="flex items-center justify-center">
              {show && (
                <span
                  className={`w-5 h-5 rounded-full transition-transform ${
                    mySeat === 2
                      ? 'bg-amber-300 shadow-[0_0_12px_rgba(252,211,77,0.65)]'
                      : 'bg-rose-400 shadow-[0_0_12px_rgba(251,113,133,0.65)]'
                  }`}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Board frame */}
      <div className="rounded-2xl border border-white/[0.12] bg-[rgb(var(--vesper-surface-rgb)/0.95)] p-3 shadow-2xl">
        <div className="grid grid-cols-7 gap-2">
          {state.grid.map((row, r) =>
            row.map((cell, c) => {
              const isWin = winSet.has(`${r},${c}`);
              const isLast =
                state.lastMove?.row === r && state.lastMove?.col === c;
              const colOpen = state.grid[0]?.[c] === 0;
              const interactive = canMove && colOpen;

              return (
                <button
                  key={`${r}-${c}`}
                  type="button"
                  disabled={!interactive}
                  onMouseEnter={() => setHoverCol(c)}
                  onMouseLeave={() => setHoverCol((prev) => (prev === c ? null : prev))}
                  onClick={() => interactive && onMove({ col: c })}
                  aria-label={`Row ${r + 1}, Column ${c + 1}`}
                  className={`aspect-square rounded-full border transition-all duration-150 flex items-center justify-center ${
                    interactive ? 'cursor-pointer' : 'cursor-default'
                  } ${
                    cell === 0
                      ? hoverCol === c && interactive
                        ? 'bg-white/[0.08] border-white/[0.2]'
                        : 'bg-black/45 border-white/[0.08]'
                      : cell === 1
                        ? 'bg-rose-400 border-rose-200/60 shadow-[inset_0_-3px_6px_rgba(0,0,0,0.3)]'
                        : 'bg-amber-300 border-amber-100/70 shadow-[inset_0_-3px_6px_rgba(0,0,0,0.28)]'
                  } ${
                    isWin
                      ? 'ring-2 ring-white scale-[1.04]'
                      : isLast
                        ? 'ring-2 ring-white/50'
                        : ''
                  }`}
                />
              );
            }),
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// Reversi (Othello) Board
// ============================================================================

function getReversiValidMoves(grid: number[][], seat: 1 | 2): Set<string> {
  const valid = new Set<string>();
  const opp = seat === 1 ? 2 : 1;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (grid[r][c] !== 0) continue;
      let ok = false;
      for (let dr = -1; dr <= 1 && !ok; dr++) {
        for (let dc = -1; dc <= 1 && !ok; dc++) {
          if (dr === 0 && dc === 0) continue;
          let nr = r + dr;
          let nc = c + dc;
          let seenOpp = false;
          while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && grid[nr][nc] === opp) {
            seenOpp = true;
            nr += dr;
            nc += dc;
          }
          if (seenOpp && nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && grid[nr][nc] === seat) {
            ok = true;
          }
        }
      }
      if (ok) valid.add(`${r},${c}`);
    }
  }
  return valid;
}

interface ReversiBoardProps {
  state: ReversiState;
  canMove: boolean;
  turn: 1 | 2;
  onMove: (move: { row: number; col: number }) => void;
}

export function ReversiBoard({
  state,
  canMove,
  turn,
  onMove,
}: ReversiBoardProps) {
  const validMoves = useMemo(
    () => (canMove ? getReversiValidMoves(state.grid, turn) : new Set<string>()),
    [state.grid, canMove, turn],
  );

  return (
    <div className="w-full max-w-[460px] mx-auto select-none">
      <div className="rounded-2xl border border-emerald-400/20 bg-[#0b1f16] p-2.5 shadow-2xl">
        <div className="grid grid-cols-8 gap-1">
          {state.grid.map((row, r) =>
            row.map((cell, c) => {
              const isValid = validMoves.has(`${r},${c}`);
              const isLast =
                state.lastMove?.row === r && state.lastMove?.col === c;
              return (
                <button
                  key={`${r}-${c}`}
                  type="button"
                  disabled={!isValid}
                  onClick={() => isValid && onMove({ row: r, col: c })}
                  aria-label={`Row ${r + 1}, Column ${c + 1}`}
                  className={`aspect-square rounded-md bg-[#113123] border border-emerald-300/12 flex items-center justify-center transition-colors ${
                    isValid
                      ? 'hover:bg-[#194633] cursor-pointer'
                      : 'cursor-default'
                  } ${isLast ? 'ring-1 ring-[var(--vesper-accent)]/70' : ''}`}
                >
                  {cell === 1 && (
                    <span className="w-[78%] h-[78%] rounded-full bg-[#111318] border border-white/20 shadow-[inset_0_2px_4px_rgba(255,255,255,0.16),0_2px_4px_rgba(0,0,0,0.45)]" />
                  )}
                  {cell === 2 && (
                    <span className="w-[78%] h-[78%] rounded-full bg-[#f4f6f4] border border-black/15 shadow-[inset_0_-2px_4px_rgba(0,0,0,0.2),0_2px_4px_rgba(0,0,0,0.35)]" />
                  )}
                  {cell === 0 && isValid && (
                    <span className="w-2.5 h-2.5 rounded-full bg-[var(--vesper-accent)]/55" />
                  )}
                </button>
              );
            }),
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// Chess Board
// ============================================================================

const CHESS_GLYPHS: Record<Exclude<ChessPiece, null>, string> = {
  wK: '♔',
  wQ: '♕',
  wR: '♖',
  wB: '♗',
  wN: '♘',
  wP: '♙',
  bK: '♚',
  bQ: '♛',
  bR: '♜',
  bB: '♝',
  bN: '♞',
  bP: '♟',
};

function pColor(p: ChessPiece): 'w' | 'b' | null {
  return p ? (p[0] as 'w' | 'b') : null;
}

function squareAttacked(
  board: ChessPiece[][],
  row: number,
  col: number,
  by: 'w' | 'b',
): boolean {
  const pawnDir = by === 'w' ? 1 : -1;
  for (const dc of [-1, 1]) {
    const pr = row + pawnDir;
    const pc = col + dc;
    if (pr >= 0 && pr < 8 && pc >= 0 && pc < 8 && board[pr][pc] === `${by}P`) return true;
  }
  for (const [dr, dc] of [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1],
  ]) {
    const nr = row + dr;
    const nc = col + dc;
    if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && board[nr][nc] === `${by}N`) return true;
  }
  for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    let nr = row + dr;
    let nc = col + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr][nc];
      if (p) {
        if (p === `${by}R` || p === `${by}Q`) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }
  for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    let nr = row + dr;
    let nc = col + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr][nc];
      if (p) {
        if (p === `${by}B` || p === `${by}Q`) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const nr = row + dr;
      const nc = col + dc;
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && board[nr][nc] === `${by}K`) return true;
    }
  }
  return false;
}

function kingChecked(board: ChessPiece[][], color: 'w' | 'b'): boolean {
  const opp = color === 'w' ? 'b' : 'w';
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (board[r][c] === `${color}K`) return squareAttacked(board, r, c, opp);
    }
  }
  return false;
}

function computeLegalChessTargets(
  board: ChessPiece[][],
  castling: ChessCastlingRights,
  r: number,
  c: number,
): Set<string> {
  const piece = board[r]?.[c];
  if (!piece) return new Set();
  const color = piece[0] as 'w' | 'b';
  const opp = color === 'w' ? 'b' : 'w';
  const type = piece[1];
  const pseudo: [number, number][] = [];
  const inB = (nr: number, nc: number) => nr >= 0 && nr < 8 && nc >= 0 && nc < 8;

  if (type === 'P') {
    const dir = color === 'w' ? -1 : 1;
    const startRow = color === 'w' ? 6 : 1;
    if (inB(r + dir, c) && !board[r + dir][c]) {
      pseudo.push([r + dir, c]);
      if (r === startRow && !board[r + dir * 2][c]) pseudo.push([r + dir * 2, c]);
    }
    for (const dc of [-1, 1]) {
      if (inB(r + dir, c + dc) && pColor(board[r + dir][c + dc]) === opp) {
        pseudo.push([r + dir, c + dc]);
      }
    }
  } else if (type === 'N') {
    for (const [dr, dc] of [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2],
      [1, -2], [1, 2], [2, -1], [2, 1],
    ]) {
      if (inB(r + dr, c + dc) && pColor(board[r + dr][c + dc]) !== color) {
        pseudo.push([r + dr, c + dc]);
      }
    }
  } else if (type === 'B' || type === 'R' || type === 'Q') {
    const dirs: [number, number][] = [];
    if (type === 'B' || type === 'Q') dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
    if (type === 'R' || type === 'Q') dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
    for (const [dr, dc] of dirs) {
      let nr = r + dr;
      let nc = c + dc;
      while (inB(nr, nc)) {
        const t = board[nr][nc];
        if (!t) pseudo.push([nr, nc]);
        else {
          if (pColor(t) === opp) pseudo.push([nr, nc]);
          break;
        }
        nr += dr;
        nc += dc;
      }
    }
  } else if (type === 'K') {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        if (inB(r + dr, c + dc) && pColor(board[r + dr][c + dc]) !== color) {
          pseudo.push([r + dr, c + dc]);
        }
      }
    }
    const homeRow = color === 'w' ? 7 : 0;
    if (r === homeRow && c === 4 && !squareAttacked(board, homeRow, 4, opp)) {
      const canK = color === 'w' ? castling.wK : castling.bK;
      const canQ = color === 'w' ? castling.wQ : castling.bQ;
      if (
        canK &&
        !board[homeRow][5] &&
        !board[homeRow][6] &&
        board[homeRow][7] === `${color}R` &&
        !squareAttacked(board, homeRow, 5, opp) &&
        !squareAttacked(board, homeRow, 6, opp)
      ) {
        pseudo.push([homeRow, 6]);
      }
      if (
        canQ &&
        !board[homeRow][3] &&
        !board[homeRow][2] &&
        !board[homeRow][1] &&
        board[homeRow][0] === `${color}R` &&
        !squareAttacked(board, homeRow, 3, opp) &&
        !squareAttacked(board, homeRow, 2, opp)
      ) {
        pseudo.push([homeRow, 2]);
      }
    }
  }

  const legal = new Set<string>();
  for (const [nr, nc] of pseudo) {
    const next = board.map((row) => [...row]);
    next[nr][nc] = piece;
    next[r][c] = null;
    if (type === 'K' && Math.abs(nc - c) === 2) {
      const rf = nc === 6 ? 7 : 0;
      const rt = nc === 6 ? 5 : 3;
      next[nr][rt] = next[nr][rf];
      next[nr][rf] = null;
    }
    if (!kingChecked(next, color)) legal.add(`${nr},${nc}`);
  }
  return legal;
}

interface ChessBoardProps {
  state: ChessState;
  canMove: boolean;
  mySeat: 1 | 2 | null;
  onMove: (move: { from: [number, number]; to: [number, number] }) => void;
}

export function ChessBoard({
  state,
  canMove,
  mySeat,
  onMove,
}: ChessBoardProps) {
  const [selected, setSelected] = useState<[number, number] | null>(null);
  const flipped = mySeat === 2;
  const myColor = mySeat === 2 ? 'b' : 'w';

  const legalTargets = useMemo(() => {
    if (!canMove || !selected) return new Set<string>();
    const [sr, sc] = selected;
    if (pColor(state.board[sr]?.[sc]) !== myColor) return new Set<string>();
    return computeLegalChessTargets(state.board, state.castling, sr, sc);
  }, [canMove, selected, state.board, state.castling, myColor]);

  const handleSquareClick = (r: number, c: number) => {
    if (!canMove) return;
    const key = `${r},${c}`;
    if (selected && legalTargets.has(key)) {
      onMove({ from: selected, to: [r, c] });
      setSelected(null);
      return;
    }
    const piece = state.board[r]?.[c];
    if (piece && pColor(piece) === myColor) {
      if (selected && selected[0] === r && selected[1] === c) {
        setSelected(null);
      } else {
        setSelected([r, c]);
      }
    } else {
      setSelected(null);
    }
  };

  const rows = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const cols = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <div className="w-full max-w-[480px] mx-auto select-none">
      {/* Captured pieces strip (opponent) */}
      <div className="min-h-[22px] flex items-center gap-0.5 text-sm text-white/75 mb-1.5 px-1">
        {(flipped ? state.capturedByWhite : state.capturedByBlack).map((p, i) => (
          <span key={i}>{CHESS_GLYPHS[p as Exclude<ChessPiece, null>] || ''}</span>
        ))}
      </div>

      <div className="rounded-2xl overflow-hidden border border-white/[0.14] shadow-2xl">
        <div className="grid grid-cols-8">
          {rows.map((r) =>
            cols.map((c) => {
              const isLight = (r + c) % 2 === 0;
              const piece = state.board[r][c];
              const isSelected = selected?.[0] === r && selected?.[1] === c;
              const isTarget = legalTargets.has(`${r},${c}`);
              const isLast =
                (state.lastMove?.from[0] === r && state.lastMove?.from[1] === c) ||
                (state.lastMove?.to[0] === r && state.lastMove?.to[1] === c);
              const isCheckedKing =
                (state.inCheck === 1 && piece === 'wK') ||
                (state.inCheck === 2 && piece === 'bK');

              return (
                <button
                  key={`${r}-${c}`}
                  type="button"
                  onClick={() => handleSquareClick(r, c)}
                  aria-label={`Square ${String.fromCharCode(97 + c)}${8 - r}`}
                  className={`relative aspect-square flex items-center justify-center text-[28px] sm:text-[34px] leading-none transition-colors ${
                    canMove ? 'cursor-pointer' : 'cursor-default'
                  } ${
                    isCheckedKing
                      ? 'bg-rose-500/70'
                      : isSelected
                        ? 'bg-[rgb(var(--vesper-glow-rgb)/0.45)]'
                        : isLast
                          ? isLight
                            ? 'bg-[#3f594b]'
                            : 'bg-[#2a3f34]'
                          : isLight
                            ? 'bg-[#2b3730]'
                            : 'bg-[#161f1a]'
                  }`}
                >
                  {isTarget && !piece && (
                    <span className="w-3 h-3 rounded-full bg-[var(--vesper-accent)]/65 pointer-events-none" />
                  )}
                  {isTarget && piece && (
                    <span className="absolute inset-1 rounded-full border-2 border-[var(--vesper-accent)]/80 pointer-events-none" />
                  )}
                  {piece && (
                    <span
                      className={
                        piece[0] === 'w'
                          ? 'text-[#f8fafc] drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]'
                          : 'text-[#0c0e12] drop-shadow-[0_0_2px_rgba(255,255,255,0.55)]'
                      }
                    >
                      {CHESS_GLYPHS[piece]}
                    </span>
                  )}
                </button>
              );
            }),
          )}
        </div>
      </div>

      {/* Captured pieces strip (self) */}
      <div className="min-h-[22px] flex items-center gap-0.5 text-sm text-white/75 mt-1.5 px-1">
        {(flipped ? state.capturedByBlack : state.capturedByWhite).map((p, i) => (
          <span key={i}>{CHESS_GLYPHS[p as Exclude<ChessPiece, null>] || ''}</span>
        ))}
      </div>
    </div>
  );
}

// ============================================================================
// Tic-Tac-Toe Board
// ============================================================================

interface TicTacToeBoardProps {
  state: TicTacToeState;
  canMove: boolean;
  onMove: (move: { index: number }) => void;
}

export function TicTacToeBoard({
  state,
  canMove,
  onMove,
}: TicTacToeBoardProps) {
  const winSet = new Set(state.winningLine || []);
  return (
    <div className="w-full max-w-[330px] mx-auto select-none">
      <div className="grid grid-cols-3 gap-2.5 p-3 rounded-2xl border border-white/[0.12] bg-[rgb(var(--vesper-surface-rgb)/0.92)] shadow-2xl">
        {state.cells.map((cell, idx) => {
          const isWin = winSet.has(idx);
          const interactive = canMove && cell === 0;
          return (
            <button
              key={idx}
              type="button"
              disabled={!interactive}
              onClick={() => interactive && onMove({ index: idx })}
              aria-label={`Cell ${idx + 1}`}
              className={`aspect-square rounded-xl border text-4xl font-display font-bold flex items-center justify-center transition-all ${
                interactive
                  ? 'bg-white/[0.04] border-white/[0.1] hover:bg-white/[0.09] hover:border-white/[0.22] cursor-pointer'
                  : 'bg-white/[0.03] border-white/[0.08] cursor-default'
              } ${isWin ? 'ring-2 ring-[var(--vesper-accent)] bg-[rgb(var(--vesper-glow-rgb)/0.16)]' : ''}`}
            >
              {cell === 1 && <span className="text-[var(--vesper-accent)]">X</span>}
              {cell === 2 && <span className="text-sky-300">O</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
