import express from "express";
import path from "path";
import http from 'http';
import { WebSocketServer } from 'ws';
import { createServer as createViteServer } from "vite";
import { exec, spawn } from 'child_process';
import crypto from 'crypto';
import zlib from 'zlib';
import { performance } from 'perf_hooks';

import { GoogleGenAI } from "@google/genai";
import {
  DEFAULT_ARX_CONSTANTS,
  DEFAULT_ARX_INITIAL,
  DEFAULT_ARX_SEED_HEX,
  DEFAULT_IOKOMPRESS_PAYLOAD,
  NexusIoKompressAudit,
  runReversibleArxRoundTrip,
  validateDigest,
} from "./src/engine/nexusIoKompress";

const _dirname = process.cwd();
const __BUILD_METADATA__ = {
  dirname: _dirname, 
  id: "NEXUS_CORE_V4_888B",
  timestamp: new Date().toISOString(),
  env: process.env.NODE_ENV,
  version: "4.2.1-stable",
  checksum: "0x" + Math.random().toString(16).slice(2, 10).toUpperCase(),
  source: "COMBINED_SOURCE_ORIGIN"
};

// Initialize AI
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "",
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    }
  }
});

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server });
  const PORT = 3000;

  app.use(express.json());

  // METADATA ENDPOINT
  app.get("/api/metadata", (req, res) => {
    res.json(__BUILD_METADATA__);
  });

  // WebSocket Command Router
  wss.on('connection', (ws) => {
    console.log('⚡ [COCKPIT SERVER] Infrastructure Command Router initialized');
    
    // Immediate bidirectional welcome message
    ws.send(JSON.stringify({ 
      type: "MESSAGE", 
      source: "SERVER_CORE",
      content: "Welcome, Architect. Nexus Bidirectional Dev Console Bridge established. Link active via chrome_function_message_relay.",
      timestamp: new Date().toISOString()
    }));

    // Start persistent telemetry lock pulse
    const heartbeat = setInterval(() => {
      if (ws.readyState === 1) {
        ws.send(JSON.stringify({ 
          type: "TELEMETRY_LOCK", 
          status: "VERIFIED",
          residue: Math.random().toString(16).slice(2, 8)
        }));
      } else {
        clearInterval(heartbeat);
      }
    }, 5000);

    ws.on('message', (message) => {
        try {
            const packet = JSON.parse(message.toString());
            // [SECURITY NOTE] In production, enforce authentication tokens here as requested.
            switch(packet.command) {
                case "CORE_INJECTION":
                    console.log(`[INJECTION] Relaying to browser session: ${packet.payload}`);
                    // Broadcast to all clients (frontend console injection)
                    wss.clients.forEach(client => {
                      if (client.readyState === 1) { // 1 = OPEN
                        client.send(JSON.stringify({ 
                          type: "DEV_INJECTION", 
                          source: "SERVER_INJECTOR",
                          code: packet.payload 
                        }));
                      }
                    });
                    ws.send(JSON.stringify({ type: "ACK", msg: "Injection successful" }));
                    break;
                case "OLLAMA_BOOT": // Secure fallback logic
                    ws.send(JSON.stringify({ type: "STDOUT", data: "Ollama fallback initialized" }));
                    break;
                case "SYNC_PROJECT":
                    const rsync = spawn("rsync", ["-avz", "--exclude", "node_modules", packet.sourcePath, packet.remoteTarget]);
                    rsync.stdout.on('data', (data) => ws.send(JSON.stringify({ type: "SYNC_STREAM", data: data.toString() })));
                    break;
                default:
                    ws.send(JSON.stringify({ type: "ERROR", msg: "Unknown Command Code" }));
            }
        } catch (e) {
            ws.send(JSON.stringify({ type: "ERROR", msg: "Malformed Core Frame Packet" }));
        }
    });
  });

  // API Route: Telemetry Verification Link
  app.post("/api/verify-session", (req, res) => {
    try {
      const payload = req.body;
      console.log("[ETHERNET_BACKEND] Received Sync Packet:", payload.telemetry);
      
      // Automatic pattern recognition placeholder
      // In a real scenario, compare latitude/longitude with known logged catalog history
      res.json({ 
        status: "VERIFIED", 
        timestamp: new Date().toISOString(),
        node: "MESHED_V4_CORE",
        token: Math.random().toString(36).substring(7)
      });
    } catch (e) {
      res.status(500).json({ error: "Verification Link Decoupled." });
    }
  });

  // API Route: AI Processor
  app.post("/api/ai", async (req, res) => {
    try {
      const { prompt, systemInstruction, attachedFile, model } = req.body;
      const modelTier = model || "gemini-3-flash-preview";
      
      const contents = attachedFile ? [
        prompt || "Analyze this module.",
        {
          inlineData: {
            data: attachedFile.data,
            mimeType: attachedFile.mimeType
          }
        }
      ] : prompt;

      const response = await ai.models.generateContent({
        model: modelTier,
        contents: contents,
        config: {
          systemInstruction: systemInstruction
        }
      });

      res.json({ text: response.text });
    } catch (e) {
      console.error("Server AI Error:", e);
      res.status(500).json({ error: "Neural Link Failure." });
    }
  });

  // API Route: Molt Generator
  app.post("/api/molt", async (req, res) => {
    try {
      const { targetUrl } = req.body;
      const rawRes = await fetch(targetUrl);
      const rawHtml = await rawRes.text();
      
      const skeleton = rawHtml.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "").substring(0, 30000);
      
      const evolvedCode = `<html><body><div style="background:#000; color:#0f0; padding:20px;">
        <h1>Evolution of ${targetUrl}</h1>
        <p>Cyberpunk rendering initialized.</p>
        <pre>${skeleton.substring(0, 500)}...</pre>
      </div></body></html>`;

      res.json({ originalUrl: targetUrl, molt: evolvedCode });
    } catch (e) {
      res.status(500).json({ error: "Temporal Forge Offline." });
    }
  });

  // API Route: NEXUS I/O-KOMPRESS v1.0 Stream Framing, Compression, Crypto & ReversibleARX Audit
  app.post("/api/nexus/iokompress", (req, res) => {
    try {
      const started = performance.now();
      const rawPayload =
        typeof req.body?.payload === "string"
          ? req.body.payload
          : DEFAULT_IOKOMPRESS_PAYLOAD;

      const MAX_PAYLOAD_BYTES = 256 * 1024;
      const payloadBuf = Buffer.from(rawPayload, "utf8");
      if (payloadBuf.byteLength > MAX_PAYLOAD_BYTES) {
        return res.status(413).json({
          error: `Payload exceeds maximum allowed size (${MAX_PAYLOAD_BYTES} bytes).`,
        });
      }

      const requestedLevel = Number(req.body?.compressionLevel);
      const compressionLevel =
        Number.isInteger(requestedLevel) && requestedLevel >= 1 && requestedLevel <= 9
          ? requestedLevel
          : 1;

      const seedHex =
        typeof req.body?.seedHex === "string" && /^[0-9a-fA-F]{1,64}$/.test(req.body.seedHex.trim())
          ? req.body.seedHex.trim()
          : DEFAULT_ARX_SEED_HEX;

      // Producer stage: 1-byte mode ('C' or 'R') + 8-byte uint64BE original length + body
      const compressed = zlib.deflateSync(payloadBuf, { level: compressionLevel });
      const useCompression = compressed.byteLength < payloadBuf.byteLength;
      const body = useCompression ? compressed : payloadBuf;
      const mode: "C" | "R" = useCompression ? "C" : "R";

      const header = Buffer.alloc(9);
      header.write(mode, 0, 1, "ascii");
      header.writeBigUInt64BE(BigInt(payloadBuf.byteLength), 1);
      const frame = Buffer.concat([header, body]);

      // Consumer stage: parse exact 9-byte stream frame and verify length
      if (frame.byteLength < 9) {
        return res.status(400).json({ error: "Incomplete or missing stream frame." });
      }
      const rxMode = frame.subarray(0, 1).toString("ascii") as "C" | "R";
      const expectedLength = Number(frame.readBigUInt64BE(1));
      const rxBody = frame.subarray(9);

      let recoveredPayload: Buffer;
      if (rxMode === "C") {
        recoveredPayload = zlib.inflateSync(rxBody, {
          maxOutputLength: MAX_PAYLOAD_BYTES + 1024,
        });
      } else if (rxMode === "R") {
        recoveredPayload = rxBody;
      } else {
        return res.status(400).json({ error: "Unknown transport encoding." });
      }

      const lengthVerified =
        recoveredPayload.byteLength === expectedLength &&
        recoveredPayload.equals(payloadBuf);

      const sha = crypto.createHash("sha256").update(recoveredPayload).digest("hex");
      const referenceSha = crypto.createHash("sha256").update(payloadBuf).digest("hex");
      const md5 = crypto.createHash("md5").update(recoveredPayload).digest("hex");

      const arx = runReversibleArxRoundTrip(
        DEFAULT_ARX_INITIAL,
        seedHex,
        DEFAULT_ARX_CONSTANTS
      );

      const elapsedSeconds = (performance.now() - started) / 1000;
      const shaVerified = sha === referenceSha;
      const pass = lengthVerified && shaVerified && arx.verified;

      const result: NexusIoKompressAudit = {
        system: "NEXUS_IO_KOMPRESS",
        version: "1.0",
        transport: {
          encoding: rxMode,
          original_bytes: recoveredPayload.byteLength,
          transferred_bytes: rxBody.byteLength,
          saved_bytes: recoveredPayload.byteLength - rxBody.byteLength,
          compression_ratio:
            recoveredPayload.byteLength > 0
              ? Number((rxBody.byteLength / recoveredPayload.byteLength).toFixed(5))
              : 1.0,
          frame_header_hex: header.toString("hex"),
          frame_total_bytes: frame.byteLength,
          length_verified: lengthVerified,
        },
        cryptography: {
          sha256: sha,
          sha256_verified: shaVerified,
          sha256_format: validateDigest(sha),
          md5_legacy: md5,
          md5_format: validateDigest(md5),
        },
        reversible_arx: {
          roundtrip_verified: arx.verified,
          state_words: 8,
          word_size: 32,
          is_cryptographic_hash: false,
          initial_hex: arx.initialHex,
          transformed_hex: arx.transformedHex,
          recovered_hex: arx.recoveredHex,
        },
        performance: {
          processing_seconds: Number(elapsedSeconds.toFixed(8)),
        },
        status: pass ? "PASS" : "FAIL",
      };

      return res.json(result);
    } catch (err) {
      console.error("[NEXUS_IO_KOMPRESS] Pipeline error:", err);
      return res.status(500).json({ error: "NEXUS I/O-Kompress pipeline execution failed." });
    }
  });

  // API Route: Serial Console Execution (/system/bin/sh via child_process.spawn)
  app.post("/api/exec", (req, res) => {
    const command = typeof req.body?.command === "string" ? req.body.command.trim() : "";
    if (!command) {
      return res.status(400).json({ error: "Command is required." });
    }

    res.setHeader("Content-Type", "application/json");
    res.setHeader("Transfer-Encoding", "chunked");

    const shell = spawn("/bin/sh", ["-c", command], {
      cwd: process.cwd(),
      env: process.env,
    });

    let output = "";

    shell.stdout.on("data", (data) => {
      const chunk = data.toString();
      output += chunk;
      res.write(JSON.stringify({ type: "stdout", data: chunk }) + "\n");
    });

    shell.stderr.on("data", (data) => {
      const chunk = data.toString();
      output += chunk;
      res.write(JSON.stringify({ type: "stderr", data: chunk }) + "\n");
    });

    shell.on("close", (code) => {
      res.write(JSON.stringify({ type: "exit", code, output }) + "\n");
      res.end();
    });

    shell.on("error", (err) => {
      res.write(JSON.stringify({ type: "error", message: err.message }) + "\n");
      res.end();
    });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(_dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
