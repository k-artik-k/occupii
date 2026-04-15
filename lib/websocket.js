import crypto from "node:crypto";
import { EventEmitter } from "node:events";

const SOCKET_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function encodeFrame(opcode, payload = Buffer.alloc(0)) {
  const length = payload.length;

  if (length < 126) {
    const header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = length;
    return Buffer.concat([header, payload]);
  }

  if (length < 65536) {
    const header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
    return Buffer.concat([header, payload]);
  }

  const header = Buffer.alloc(10);
  header[0] = 0x80 | opcode;
  header[1] = 127;
  header.writeBigUInt64BE(BigInt(length), 2);
  return Buffer.concat([header, payload]);
}

function decodeFrame(buffer) {
  if (buffer.length < 2) {
    return null;
  }

  const firstByte = buffer[0];
  const secondByte = buffer[1];
  const opcode = firstByte & 0x0f;
  const masked = Boolean(secondByte & 0x80);
  let payloadLength = secondByte & 0x7f;
  let offset = 2;

  if (payloadLength === 126) {
    if (buffer.length < 4) {
      return null;
    }
    payloadLength = buffer.readUInt16BE(2);
    offset = 4;
  } else if (payloadLength === 127) {
    if (buffer.length < 10) {
      return null;
    }
    const largeLength = buffer.readBigUInt64BE(2);
    if (largeLength > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error("WebSocket frame too large.");
    }
    payloadLength = Number(largeLength);
    offset = 10;
  }

  const maskSize = masked ? 4 : 0;
  const totalLength = offset + maskSize + payloadLength;

  if (buffer.length < totalLength) {
    return null;
  }

  let payload = buffer.subarray(offset + maskSize, totalLength);

  if (masked) {
    const mask = buffer.subarray(offset, offset + 4);
    const unmasked = Buffer.alloc(payloadLength);
    for (let index = 0; index < payloadLength; index += 1) {
      unmasked[index] = payload[index] ^ mask[index % 4];
    }
    payload = unmasked;
  }

  return {
    bytesRead: totalLength,
    opcode,
    payload,
  };
}

export class WebSocketPeer extends EventEmitter {
  constructor(socket, request, head = Buffer.alloc(0)) {
    super();
    this.socket = socket;
    this.request = request;
    this.closed = false;
    this.buffer = Buffer.alloc(0);

    socket.setNoDelay(true);

    socket.on("data", (chunk) => {
      this.#handleData(chunk);
    });

    socket.on("close", () => {
      this.#handleClose();
    });

    socket.on("end", () => {
      this.#handleClose();
    });

    socket.on("error", (error) => {
      this.emit("error", error);
      this.#handleClose();
    });

    if (head.length > 0) {
      this.#handleData(head);
    }
  }

  send(data) {
    const payload = Buffer.from(
      typeof data === "string" ? data : JSON.stringify(data),
      "utf8",
    );
    this.#sendFrame(0x1, payload);
  }

  close(code = 1000, reason = "") {
    if (this.closed) {
      return;
    }

    this.closed = true;
    const reasonBuffer = Buffer.from(reason, "utf8");
    const payload = Buffer.alloc(2 + reasonBuffer.length);
    payload.writeUInt16BE(code, 0);
    reasonBuffer.copy(payload, 2);

    try {
      this.socket.write(encodeFrame(0x8, payload));
    } catch {
      // Ignore transport errors while shutting down.
    }

    try {
      this.socket.end();
    } catch {
      // Ignore transport errors while shutting down.
    }

    this.emit("close");
  }

  #sendFrame(opcode, payload) {
    if (this.closed || this.socket.destroyed) {
      return;
    }
    this.socket.write(encodeFrame(opcode, payload));
  }

  #handleData(chunk) {
    if (this.closed) {
      return;
    }

    this.buffer = Buffer.concat([this.buffer, chunk]);

    while (this.buffer.length > 0) {
      let frame;
      try {
        frame = decodeFrame(this.buffer);
      } catch {
        this.close(1009, "Frame too large.");
        return;
      }

      if (!frame) {
        return;
      }

      this.buffer = this.buffer.subarray(frame.bytesRead);

      if (frame.opcode === 0x8) {
        this.close();
        return;
      }

      if (frame.opcode === 0x9) {
        this.#sendFrame(0x0a, frame.payload);
        continue;
      }

      if (frame.opcode === 0x1) {
        this.emit("message", frame.payload.toString("utf8"));
      }
    }
  }

  #handleClose() {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.emit("close");
  }
}

export function upgradeToWebSocket(request, socket, head) {
  const key = request.headers["sec-websocket-key"];
  if (!key) {
    socket.destroy();
    return null;
  }

  const accept = crypto
    .createHash("sha1")
    .update(`${key}${SOCKET_GUID}`)
    .digest("base64");

  socket.write(
    [
      "HTTP/1.1 101 Switching Protocols",
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Accept: ${accept}`,
      "",
      "",
    ].join("\r\n"),
  );

  return new WebSocketPeer(socket, request, head);
}
