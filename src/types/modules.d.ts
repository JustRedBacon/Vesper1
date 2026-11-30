declare module "@mercuryworkshop/wisp-js/server" {
  import type { IncomingMessage } from "node:http";
  import type { Duplex } from "node:stream";

  export const server: {
    routeRequest: (
      req: IncomingMessage,
      socket: Duplex,
      head: Buffer,
      connOptions?: Record<string, unknown>,
    ) => void;
    options: {
      hostname_blacklist: (string | RegExp)[] | null;
      hostname_whitelist: (string | RegExp)[] | null;
      port_blacklist: number[] | null;
      port_whitelist: number[] | null;
      allow_direct_ip: boolean;
      allow_private_ips: boolean;
      allow_loopback_ips: boolean;
      wisp_version: number;
      [key: string]: unknown;
    };
  };
}

declare module "@mercuryworkshop/proxy-transports" {
  export type RawHeaders = [string, string][];
  export interface TransferrableResponse {
    body: ReadableStream<Uint8Array> | ArrayBuffer | Blob | string;
    headers: RawHeaders;
    status: number;
    statusText: string;
  }
  export interface ProxyTransport {
    ready: boolean;
    init(): Promise<void>;
    request(
      remote: URL,
      method: string,
      body: BodyInit | null,
      headers: RawHeaders,
      signal: AbortSignal | undefined,
    ): Promise<TransferrableResponse>;
  }
}
