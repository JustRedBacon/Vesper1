import type { Express, Request, Response } from "express";
import { chatStore } from "./_chatStore.ts";
import {
  PlayableError,
  playablesStore,
  type PlayableGameType,
} from "./_playablesStore.ts";

function resolveIdentity(req: Request): {
  playerId: string;
  playerName: string;
  playerColor?: string;
} {
  const auth = req.headers.authorization || "";
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (match) {
    const profile = chatStore.verifyToken(match[1].trim());
    if (profile) {
      return {
        playerId: profile.uid,
        playerName: profile.displayName || profile.username,
        playerColor: profile.avatarColor,
      };
    }
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const rawId =
    typeof body.playerId === "string"
      ? body.playerId.trim()
      : typeof req.query.viewerId === "string"
        ? req.query.viewerId.trim()
        : "";
  const rawName = typeof body.playerName === "string" ? body.playerName.trim() : "";

  return {
    playerId: rawId.slice(0, 64),
    playerName: rawName.slice(0, 24) || "Guest",
  };
}

function handleErr(res: Response, err: unknown) {
  if (err instanceof PlayableError) {
    return res.status(err.status).json({ error: err.message });
  }
  const msg = err instanceof Error ? err.message : "Playables request failed.";
  return res.status(500).json({ error: msg });
}

export function registerPlayableRoutes(app: Express) {
  app.get("/api/playables/rooms", (_req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    return res.json({ rooms: playablesStore.listPublicRooms() });
  });

  app.post("/api/playables/rooms", (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const id = resolveIdentity(req);
      if (!id.playerId) {
        return res.status(400).json({ error: "Missing player identity." });
      }
      const gameType = String(body.gameType || "") as PlayableGameType;
      const room = playablesStore.createRoom({
        gameType,
        playerId: id.playerId,
        playerName: id.playerName,
        playerColor: id.playerColor,
        isPrivate: Boolean(body.isPrivate),
      });
      return res.status(201).json({ room, role: "player", seat: 1 });
    } catch (err) {
      return handleErr(res, err);
    }
  });

  app.get("/api/playables/rooms/:code", (req: Request, res: Response) => {
    try {
      res.setHeader("Cache-Control", "no-store");
      const viewerId =
        typeof req.query.viewerId === "string" ? req.query.viewerId.trim().slice(0, 64) : undefined;
      const room = playablesStore.getRoom(req.params.code || "", viewerId);
      return res.json({ room });
    } catch (err) {
      return handleErr(res, err);
    }
  });

  app.post("/api/playables/rooms/:code/join", (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const id = resolveIdentity(req);
      if (!id.playerId) {
        return res.status(400).json({ error: "Missing player identity." });
      }
      const result = playablesStore.joinRoom({
        code: req.params.code || "",
        playerId: id.playerId,
        playerName: id.playerName,
        playerColor: id.playerColor,
        watchOnly: Boolean(body.watchOnly),
      });
      return res.json(result);
    } catch (err) {
      return handleErr(res, err);
    }
  });

  app.post("/api/playables/rooms/:code/move", (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const id = resolveIdentity(req);
      if (!id.playerId) {
        return res.status(400).json({ error: "Missing player identity." });
      }
      const movePayload =
        body.move && typeof body.move === "object"
          ? (body.move as Record<string, unknown>)
          : body;
      const room = playablesStore.makeMove(req.params.code || "", id.playerId, movePayload);
      return res.json({ room });
    } catch (err) {
      return handleErr(res, err);
    }
  });

  app.post("/api/playables/rooms/:code/rematch", (req: Request, res: Response) => {
    try {
      const id = resolveIdentity(req);
      if (!id.playerId) {
        return res.status(400).json({ error: "Missing player identity." });
      }
      const room = playablesStore.requestRematch(req.params.code || "", id.playerId);
      return res.json({ room });
    } catch (err) {
      return handleErr(res, err);
    }
  });

  app.post("/api/playables/rooms/:code/leave", (req: Request, res: Response) => {
    try {
      const id = resolveIdentity(req);
      if (id.playerId) {
        playablesStore.leaveRoom(req.params.code || "", id.playerId);
      }
      return res.json({ ok: true });
    } catch (err) {
      return handleErr(res, err);
    }
  });
}
