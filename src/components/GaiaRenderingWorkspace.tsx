import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  ArrowLeft,
  ShieldCheck,
  Sparkles,
  RefreshCw,
  Check,
  X,
  ArrowUpRight,
  GitBranch,
  Layers,
  Grid,
  Activity,
  Binary,
  Globe,
  Send,
  History,
  FileArchive,
  Copy,
  Download,
} from 'lucide-react';
import {
  DEFAULT_ARX_SEED_HEX,
  DEFAULT_IOKOMPRESS_PAYLOAD,
  NexusIoKompressAudit,
} from '../engine/nexusIoKompress';
import {
  AlgebraicOperator,
  CoprimeMatrixResult,
  DEFAULT_GAIA_PARAMS,
  EvolutionCandidate,
  GaiaParameters,
  HamiltonianState,
  InvariantReport,
  LaneTrace,
  LexiconCodecResult,
  PEER_NODE_URL,
  RaveneyeEvent,
  applyAlgebraicOperator,
  buildCoprimePrimeMatrix,
  computeFourLaneTraces,
  createInitialHamiltonianState,
  evaluateEvolutionCandidate,
  runInvariantVerificationSuite,
  runLexiconCodec,
  sha256Hex,
  stepSymplecticHamiltonian,
} from '../engine/gaiaHamiltonianEngine';

type WorkspaceView =
  | 'fractal-field'
  | 'phase-space'
  | 'coprime-matrix'
  | 'four-lane'
  | 'omni-codec'
  | 'io-kompress'
  | 'peer-bridge';

interface EnergySample {
  step: number;
  energy: number;
  drift: number;
  curvature: number;
}

export function GaiaRenderingWorkspace({ onBack }: { onBack?: () => void }) {
  const [activeView, setActiveView] = useState<WorkspaceView>('fractal-field');
  const [params, setParams] = useState<GaiaParameters>(DEFAULT_GAIA_PARAMS);
  const [isRunning, setIsRunning] = useState<boolean>(true);
  const [autoEvolve, setAutoEvolve] = useState<boolean>(false);

  // Mathematical state
  const coprimeData: CoprimeMatrixResult = useMemo(
    () => buildCoprimePrimeMatrix(params.primeSeed, params.matrixSize),
    [params.primeSeed, params.matrixSize]
  );

  const stateRef = useRef<HamiltonianState>(
    createInitialHamiltonianState(DEFAULT_GAIA_PARAMS, buildCoprimePrimeMatrix(DEFAULT_GAIA_PARAMS.primeSeed, DEFAULT_GAIA_PARAMS.matrixSize).primes)
  );
  const trailRef = useRef<Array<{ q0: number; p0: number; q1: number; p1: number; curvature: number }>>([]);
  const [hudState, setHudState] = useState<HamiltonianState>(stateRef.current);
  const [energyHistory, setEnergyHistory] = useState<EnergySample[]>([]);
  const [laneTraces, setLaneTraces] = useState<LaneTrace[]>(() =>
    computeFourLaneTraces(stateRef.current, DEFAULT_GAIA_PARAMS, coprimeData.primes)
  );

  // Canvas interaction state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [zoom, setZoom] = useState<number>(1.0);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [crosshair, setCrosshair] = useState<{ x: number; y: number; visible: boolean }>({ x: 0, y: 0, visible: false });
  const isDraggingRef = useRef(false);
  const lastMouseRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // Coprime matrix hovered cell
  const [selectedCell, setSelectedCell] = useState<{ i: number; j: number } | null>({ i: 0, j: 1 });

  // Verification, Evolution & RAVENEYE Ledger
  const [invariantReport, setInvariantReport] = useState<InvariantReport | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);
  const [candidates, setCandidates] = useState<EvolutionCandidate[]>([]);
  const [generation, setGeneration] = useState<number>(1);
  const [checkpointStack, setCheckpointStack] = useState<GaiaParameters[]>([DEFAULT_GAIA_PARAMS]);
  const [raveneyeLog, setRaveneyeLog] = useState<RaveneyeEvent[]>([]);

  // OMNI Lexicon Codec state
  const [codecInput, setCodecInput] = useState<string>('connect the virtual mount to datasource');
  const [codecResult, setCodecResult] = useState<LexiconCodecResult | null>(null);

  // NEXUS I/O-KOMPRESS v1.0 state
  const [ioPayload, setIoPayload] = useState<string>(DEFAULT_IOKOMPRESS_PAYLOAD);
  const [ioLevel, setIoLevel] = useState<number>(1);
  const [ioSeedHex, setIoSeedHex] = useState<string>(DEFAULT_ARX_SEED_HEX);
  const [ioAudit, setIoAudit] = useState<NexusIoKompressAudit | null>(null);
  const [ioLoading, setIoLoading] = useState<boolean>(false);
  const [ioError, setIoError] = useState<string | null>(null);
  const [ioCopied, setIoCopied] = useState<boolean>(false);

  // Peer Node Bridge state
  const [peerUrl, setPeerUrl] = useState<string>(PEER_NODE_URL);
  const [peerUrlDraft, setPeerUrlDraft] = useState<string>(PEER_NODE_URL);
  const [peerIframeKey, setPeerIframeKey] = useState<number>(0);
  const [peerBridgeLogs, setPeerBridgeLogs] = useState<string[]>([
    `Peer endpoint configured: ${PEER_NODE_URL}`,
  ]);
  const peerIframeRef = useRef<HTMLIFrameElement | null>(null);

  const appendLedgerEvent = useCallback(
    async (stage: RaveneyeEvent['stage'], severity: RaveneyeEvent['severity'], summary: string) => {
      const ts = new Date().toLocaleTimeString();
      const digest = await sha256Hex(`${stage}|${severity}|${summary}|${Date.now()}`);
      setRaveneyeLog((prev) => [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          timestamp: ts,
          stage,
          severity,
          summary,
          digest: digest.slice(0, 16),
        },
        ...prev.slice(0, 29),
      ]);
    },
    []
  );

  // Reset Hamiltonian state when core parameters change significantly
  const resetSimulation = useCallback(
    (nextParams: GaiaParameters = params) => {
      const mat = buildCoprimePrimeMatrix(nextParams.primeSeed, nextParams.matrixSize);
      const init = createInitialHamiltonianState(nextParams, mat.primes);
      stateRef.current = init;
      trailRef.current = [{ q0: init.q[0], p0: init.p[0], q1: init.q[1], p1: init.p[1], curvature: 0 }];
      setHudState(init);
      setEnergyHistory([{ step: 0, energy: init.energy, drift: 0, curvature: 0 }]);
      setLaneTraces(computeFourLaneTraces(init, nextParams, mat.primes));
    },
    [params]
  );

  // Initial verification + baseline candidate + codec run
  useEffect(() => {
    let mounted = true;
    (async () => {
      const [report, baseline, codec] = await Promise.all([
        runInvariantVerificationSuite(DEFAULT_GAIA_PARAMS),
        evaluateEvolutionCandidate(DEFAULT_GAIA_PARAMS, 0, false),
        runLexiconCodec('connect the virtual mount to datasource'),
      ]);
      if (!mounted) return;
      setInvariantReport(report);
      setCandidates([baseline]);
      setCodecResult(codec);
      await appendLedgerEvent(
        'RAVENEYE',
        report.allPassed ? 'NOMINAL' : 'ANOMALY',
        `Initial invariant suite: SHA-256 KAT ${report.sha256KatPass ? 'PASS' : 'FAIL'}, ARX-256 ${report.arx256ReversiblePass ? 'PASS' : 'FAIL'}, symplectic drift ${report.symplecticReversalDrift.toExponential(2)}`
      );
    })();
    return () => {
      mounted = false;
    };
  }, [appendLedgerEvent]);

  // Live codec recompute when user edits payload
  useEffect(() => {
    let active = true;
    runLexiconCodec(codecInput).then((res) => {
      if (active) setCodecResult(res);
    });
    return () => {
      active = false;
    };
  }, [codecInput]);

  // Execute NEXUS I/O-KOMPRESS v1.0 pipeline via backend API
  const handleRunIoKompress = useCallback(async () => {
    setIoLoading(true);
    setIoError(null);
    try {
      const response = await fetch('/api/nexus/iokompress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payload: ioPayload,
          compressionLevel: ioLevel,
          seedHex: ioSeedHex,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || `HTTP ${response.status}`);
      }
      setIoAudit(data as NexusIoKompressAudit);
      await appendLedgerEvent(
        'GAIA_VAULT',
        data.status === 'PASS' ? 'NOMINAL' : 'ANOMALY',
        `NEXUS I/O-Kompress ${data.status} · Mode ${data.transport.encoding} (${data.transport.original_bytes}→${data.transport.transferred_bytes} B) · ARX round-trip ${data.reversible_arx.roundtrip_verified ? 'PASS' : 'FAIL'}`
      );
    } catch (err) {
      setIoError(err instanceof Error ? err.message : 'Pipeline request failed.');
    } finally {
      setIoLoading(false);
    }
  }, [ioPayload, ioLevel, ioSeedHex, appendLedgerEvent]);

  // Auto-run I/O-Kompress once when the user opens the tab for the first time
  useEffect(() => {
    if (activeView === 'io-kompress' && !ioAudit && !ioLoading) {
      handleRunIoKompress();
    }
  }, [activeView, ioAudit, ioLoading, handleRunIoKompress]);

  // Run verification handler
  const handleRunVerification = useCallback(async () => {
    setIsVerifying(true);
    try {
      const report = await runInvariantVerificationSuite(params);
      setInvariantReport(report);
      await appendLedgerEvent(
        'RAVENEYE',
        report.allPassed ? 'NOMINAL' : 'ANOMALY',
        `Verified 6 invariants · Symplectic reversal error ${report.symplecticReversalDrift.toExponential(2)} · Prime seed ${params.primeSeed}`
      );
    } finally {
      setIsVerifying(false);
    }
  }, [params, appendLedgerEvent]);

  // Self-evolution step: generate & test candidate in isolation
  const handleEvolutionStep = useCallback(async () => {
    const nextGen = generation;
    setGeneration((g) => g + 1);
    const candidate = await evaluateEvolutionCandidate(params, nextGen, true);
    setCandidates((prev) => [candidate, ...prev.slice(0, 14)]);
    await appendLedgerEvent(
      'ADAM',
      candidate.energyDrift < 0.02 ? 'NOMINAL' : 'ADVISORY',
      `Evaluated ${candidate.id} (fitness ${candidate.fitness.toFixed(1)}, max |ΔH| ${candidate.energyDrift.toExponential(2)}) — awaiting promotion approval`
    );
  }, [generation, params, appendLedgerEvent]);

  // Auto-evolve interval when enabled
  useEffect(() => {
    if (!autoEvolve) return;
    const id = window.setInterval(() => {
      handleEvolutionStep();
    }, 4500);
    return () => window.clearInterval(id);
  }, [autoEvolve, handleEvolutionStep]);

  const handlePromoteCandidate = async (candidate: EvolutionCandidate) => {
    setCheckpointStack((prev) => [params, ...prev.slice(0, 9)]);
    setParams(candidate.params);
    resetSimulation(candidate.params);
    setCandidates((prev) =>
      prev.map((c) =>
        c.id === candidate.id
          ? { ...c, status: 'PROMOTED' }
          : c.status === 'PROMOTED'
          ? { ...c, status: 'CANDIDATE' }
          : c
      )
    );
    await appendLedgerEvent(
      'GAIA_VAULT',
      'NOMINAL',
      `Promoted ${candidate.id} to canonical state (receipt ${candidate.receiptSha256.slice(0, 12)})`
    );
  };

  const handleRejectCandidate = async (candidateId: string) => {
    setCandidates((prev) => prev.map((c) => (c.id === candidateId ? { ...c, status: 'REJECTED' } : c)));
    await appendLedgerEvent('RAVENEYE', 'ADVISORY', `Rejected evolution candidate ${candidateId}`);
  };

  const handleRollback = async () => {
    if (checkpointStack.length === 0) return;
    const [previous, ...rest] = checkpointStack;
    setCheckpointStack(rest);
    setParams(previous);
    resetSimulation(previous);
    await appendLedgerEvent(
      'GAIA_VAULT',
      'ADVISORY',
      `Rolled back canonical parameters to prior checkpoint (primeSeed=${previous.primeSeed}, Δt=${previous.dt})`
    );
  };

  // Main Symplectic Step & High-DPI Canvas Renderer Loop
  useEffect(() => {
    let rafId = 0;
    let frameCount = 0;

    const renderFrame = () => {
      frameCount++;

      // Advance physics if running
      if (isRunning) {
        const stepped = stepSymplecticHamiltonian(stateRef.current, params, coprimeData.primes);
        stateRef.current = stepped;
        trailRef.current.push({
          q0: stepped.q[0],
          p0: stepped.p[0],
          q1: stepped.q[1],
          p1: stepped.p[1],
          curvature: stepped.curvature,
        });
        if (trailRef.current.length > 360) {
          trailRef.current.shift();
        }

        // Throttle React HUD state updates to ~15Hz for crisp readability and low overhead
        if (frameCount % 4 === 0) {
          setHudState(stepped);
          setLaneTraces(computeFourLaneTraces(stepped, params, coprimeData.primes));
          setEnergyHistory((prev) => {
            const next = [
              ...prev,
              {
                step: stepped.step,
                energy: stepped.energy,
                drift: stepped.energyDrift,
                curvature: stepped.curvature,
              },
            ];
            return next.length > 90 ? next.slice(next.length - 90) : next;
          });
        }
      }

      // Draw to canvas when in fractal-field or phase-space mode
      const canvas = canvasRef.current;
      if (canvas && (activeView === 'fractal-field' || activeView === 'phase-space')) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const rect = canvas.getBoundingClientRect();
          const w = Math.max(320, Math.floor(rect.width));
          const h = Math.max(240, Math.floor(rect.height));
          if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
            canvas.width = Math.floor(w * dpr);
            canvas.height = Math.floor(h * dpr);
          }

          ctx.save();
          ctx.scale(dpr, dpr);

          // Deep obsidian lab canvas
          ctx.fillStyle = '#07090E';
          ctx.fillRect(0, 0, w, h);

          // Coordinate grid
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
          ctx.lineWidth = 1;
          const gridStep = Math.max(24, 48 * zoom);
          const cx = w * 0.5 + pan.x;
          const cy = h * 0.5 + pan.y;

          for (let x = cx % gridStep; x < w; x += gridStep) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, h);
            ctx.stroke();
          }
          for (let y = cy % gridStep; y < h; y += gridStep) {
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(w, y);
            ctx.stroke();
          }

          // Primary axes
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
          ctx.beginPath();
          ctx.moveTo(0, cy);
          ctx.lineTo(w, cy);
          ctx.moveTo(cx, 0);
          ctx.lineTo(cx, h);
          ctx.stroke();

          const st = stateRef.current;
          const alg = applyAlgebraicOperator(st.q, st.p, params.operator, params.trigFrequency);

          if (activeView === 'fractal-field') {
            // Recursive Coprime Fractal + Trigonometric Harmonic Lattice
            const scale = Math.min(w, h) * 0.28 * zoom;
            const depth = Math.max(2, Math.min(8, params.fractalDepth));
            const primes = coprimeData.primes;
            const tPhase = st.step * params.dt;

            // 1. Background trigonometric coprime interference contours
            ctx.lineWidth = 1;
            const waveCount = Math.min(6, primes.length);
            for (let k = 0; k < waveCount; k++) {
              const pMod = (primes[k] % 19) + 3;
              ctx.strokeStyle =
                k % 2 === 0 ? 'rgba(6, 182, 212, 0.16)' : 'rgba(245, 158, 11, 0.12)';
              ctx.beginPath();
              for (let s = 0; s <= 180; s++) {
                const u = (s / 180) * Math.PI * 2;
                const r =
                  scale *
                  (0.45 +
                    0.32 * Math.cos(pMod * u * 0.25 + tPhase * params.trigFrequency * 0.4) +
                    0.18 * Math.sin((k + 2) * u + alg.qOut[k % 4]));
                const px = cx + r * Math.cos(u + alg.pOut[k % 4] * 0.15);
                const py = cy + r * Math.sin(u - alg.qOut[(k + 1) % 4] * 0.15);
                if (s === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
              ctx.closePath();
              ctx.stroke();
            }

            // 2. Recursive fractal geometry (Vicsek/Cuboctahedral coprime subdivision)
            const drawRecursiveNode = (
              x: number,
              y: number,
              radius: number,
              level: number,
              angleOffset: number
            ) => {
              if (level <= 0 || radius < 2.2) return;
              const prime = primes[level % primes.length] ?? 1009;
              const sides = 4 + (prime % 3) * 2; // 4, 6, or 8 symmetry driven by prime residue
              const alpha = Math.min(0.88, 0.2 + (depth - level + 1) * 0.11);

              ctx.strokeStyle =
                level % 2 === 0
                  ? `rgba(6, 182, 212, ${alpha})`
                  : `rgba(245, 158, 11, ${alpha * 0.85})`;
              ctx.lineWidth = level === depth ? 1.5 : 0.9;

              ctx.beginPath();
              const vertices: Array<{ vx: number; vy: number }> = [];
              for (let i = 0; i < sides; i++) {
                const theta = angleOffset + (i / sides) * Math.PI * 2;
                const vx = x + Math.cos(theta) * radius;
                const vy = y + Math.sin(theta) * radius;
                vertices.push({ vx, vy });
                if (i === 0) ctx.moveTo(vx, vy);
                else ctx.lineTo(vx, vy);
              }
              ctx.closePath();
              ctx.stroke();

              // Recurse on coprime-selected vertices to keep frame rate crisp while expressing depth
              const stepStride = level > 3 ? 2 : 1;
              for (let i = 0; i < vertices.length; i += stepStride) {
                const { vx, vy } = vertices[i];
                const coprimeFactor = coprimeData.matrix[level % coprimeData.matrix.length]?.[i % coprimeData.matrix.length] === 1 ? 0.44 : 0.34;
                drawRecursiveNode(
                  vx,
                  vy,
                  radius * coprimeFactor,
                  level - 1,
                  angleOffset + alg.qOut[i % 4] * 0.28 + tPhase * 0.12 * params.polarity
                );
              }
            };

            drawRecursiveNode(cx, cy, scale * 0.62, Math.min(depth, 5), tPhase * 0.18 * params.polarity);

            // 3. Overlay Frenet–Serret Hamiltonian trajectory spline
            const trail = trailRef.current;
            if (trail.length > 2) {
              ctx.beginPath();
              for (let i = 0; i < trail.length; i++) {
                const pt = trail[i];
                const tx = cx + pt.q0 * scale * 0.42;
                const ty = cy - pt.q1 * scale * 0.42;
                if (i === 0) ctx.moveTo(tx, ty);
                else ctx.lineTo(tx, ty);
              }
              ctx.strokeStyle = 'rgba(248, 250, 252, 0.78)';
              ctx.lineWidth = 1.6;
              ctx.stroke();

              // Active state cursor & velocity vector
              const last = trail[trail.length - 1];
              const lx = cx + last.q0 * scale * 0.42;
              const ly = cy - last.q1 * scale * 0.42;
              ctx.strokeStyle = '#F59E0B';
              ctx.lineWidth = 1.8;
              ctx.beginPath();
              ctx.moveTo(lx, ly);
              ctx.lineTo(lx + last.p0 * 24, ly - last.p1 * 24);
              ctx.stroke();

              ctx.fillStyle = '#06B6D4';
              ctx.beginPath();
              ctx.arc(lx, ly, 4.5, 0, Math.PI * 2);
              ctx.fill();
            }
          } else if (activeView === 'phase-space') {
            // Dual Symplectic Phase Portrait: (q0, p0) in Cyan and (q1, p1) in Amber
            const scale = Math.min(w, h) * 0.18 * zoom;
            const trail = trailRef.current;

            // Equipotential reference rings
            ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
            ctx.lineWidth = 1;
            for (let r = 1; r <= 4; r++) {
              ctx.beginPath();
              ctx.arc(cx, cy, r * scale * 0.55, 0, Math.PI * 2);
              ctx.stroke();
            }

            if (trail.length > 1) {
              // Orbit (q0, p0)
              ctx.beginPath();
              for (let i = 0; i < trail.length; i++) {
                const x = cx + trail[i].q0 * scale;
                const y = cy - trail[i].p0 * scale;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
              ctx.strokeStyle = '#06B6D4';
              ctx.lineWidth = 2;
              ctx.stroke();

              // Orbit (q1, p1)
              ctx.beginPath();
              for (let i = 0; i < trail.length; i++) {
                const x = cx + trail[i].q1 * scale;
                const y = cy - trail[i].p1 * scale;
                if (i === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
              }
              ctx.strokeStyle = '#F59E0B';
              ctx.lineWidth = 1.6;
              ctx.stroke();

              // Endpoints
              const head = trail[trail.length - 1];
              ctx.fillStyle = '#06B6D4';
              ctx.beginPath();
              ctx.arc(cx + head.q0 * scale, cy - head.p0 * scale, 5, 0, Math.PI * 2);
              ctx.fill();

              ctx.fillStyle = '#F59E0B';
              ctx.beginPath();
              ctx.arc(cx + head.q1 * scale, cy - head.p1 * scale, 4.5, 0, Math.PI * 2);
              ctx.fill();
            }

            // Axis annotations
            ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
            ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.fillText('q (generalized coordinate) →', w - 210, cy - 8);
            ctx.fillText('↑ p (conjugate momentum)', cx + 10, 20);
          }

          ctx.restore();
        }
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [isRunning, activeView, params, coprimeData, zoom, pan]);

  // Peer bridge postMessage transmitter
  const sendStateToPeerNode = async () => {
    const payload = {
      type: 'GAIA_HAMILTONIAN_SYNC',
      source: 'ANIMUS_GAIA_ENGINE',
      timestamp: new Date().toISOString(),
      params,
      state: {
        step: hudState.step,
        energy: hudState.energy,
        energyDrift: hudState.energyDrift,
        curvature: hudState.curvature,
        coprimeDensity: coprimeData.coprimeDensity,
        maxPrime: coprimeData.maxPrime,
      },
    };
    const digest = await sha256Hex(JSON.stringify(payload));
    try {
      peerIframeRef.current?.contentWindow?.postMessage({ ...payload, sha256: digest }, '*');
      setPeerBridgeLogs((prev) => [
        `[${new Date().toLocaleTimeString()}] Dispatched GAIA_HAMILTONIAN_SYNC (step ${hudState.step}, sha256 ${digest.slice(0, 12)})`,
        ...prev.slice(0, 15),
      ]);
      await appendLedgerEvent('ADAM', 'NOMINAL', `Synced Hamiltonian packet to peer node (${digest.slice(0, 12)})`);
    } catch {
      setPeerBridgeLogs((prev) => [
        `[${new Date().toLocaleTimeString()}] Cross-origin postMessage blocked or peer frame not ready.`,
        ...prev.slice(0, 15),
      ]);
    }
  };

  const applyPeerUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = peerUrlDraft.trim();
    if (!trimmed) return;
    const normalized = trimmed.startsWith('http://') || trimmed.startsWith('https://') ? trimmed : `https://${trimmed}`;
    try {
      const parsed = new URL(normalized);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        setPeerUrl(parsed.toString());
        setPeerIframeKey((k) => k + 1);
        setPeerBridgeLogs((prev) => [`[${new Date().toLocaleTimeString()}] Connected target: ${parsed.toString()}`, ...prev.slice(0, 15)]);
      }
    } catch {
      setPeerBridgeLogs((prev) => [`[${new Date().toLocaleTimeString()}] Invalid URL format rejected.`, ...prev.slice(0, 15)]);
    }
  };

  // Compute SVG path for bottom energy conservation chart
  const energySvgPath = useMemo(() => {
    if (energyHistory.length < 2) return { energyPath: '', driftPath: '', minE: 0, maxE: 1, maxDrift: 0.001 };
    const energies = energyHistory.map((d) => d.energy);
    const drifts = energyHistory.map((d) => d.drift);
    const minE = Math.min(...energies);
    const maxE = Math.max(...energies);
    const spanE = Math.max(1e-5, maxE - minE);
    const maxDrift = Math.max(1e-5, ...drifts);

    const width = 460;
    const height = 74;

    const energyPath = energyHistory
      .map((pt, idx) => {
        const x = (idx / (energyHistory.length - 1)) * width;
        const y = height - ((pt.energy - minE) / spanE) * (height - 16) - 8;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');

    const driftPath = energyHistory
      .map((pt, idx) => {
        const x = (idx / (energyHistory.length - 1)) * width;
        const y = height - (pt.drift / maxDrift) * (height - 18) - 6;
        return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');

    return { energyPath, driftPath, minE, maxE, maxDrift };
  }, [energyHistory]);

  const navModes: Array<{ id: WorkspaceView; label: string; icon: React.ReactNode }> = [
    { id: 'fractal-field', label: 'Fractal Field', icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'phase-space', label: 'Phase Space', icon: <Activity className="w-3.5 h-3.5" /> },
    { id: 'coprime-matrix', label: 'Coprime Matrix', icon: <Grid className="w-3.5 h-3.5" /> },
    { id: 'four-lane', label: '4-Lane Kernel', icon: <GitBranch className="w-3.5 h-3.5" /> },
    { id: 'omni-codec', label: 'OMNI Codec & Vault', icon: <Binary className="w-3.5 h-3.5" /> },
    { id: 'io-kompress', label: 'I/O-Kompress', icon: <FileArchive className="w-3.5 h-3.5" /> },
    { id: 'peer-bridge', label: 'Peer Node Bridge', icon: <Globe className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="w-full h-full bg-[#07090E] text-slate-100 flex flex-col overflow-hidden select-none">
      {/* Top Telemetry Ribbon */}
      <div className="h-12 border-b border-slate-800/90 bg-[#0B0E17] px-5 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-4 min-w-0">
          {onBack && (
            <button
              onClick={onBack}
              className="flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>
          )}
          <div className="h-4 w-px bg-slate-800" />
          <h1 className="text-sm font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
            GAIA Hamiltonian Rendering Engine
          </h1>
          <div className="hidden xl:flex items-center gap-2 text-xs font-mono tabular-nums text-slate-400 truncate">
            <span>Step {hudState.step}</span>
            <span aria-hidden="true">·</span>
            <span>H = {hudState.energy.toFixed(5)}</span>
            <span aria-hidden="true">·</span>
            <span className={hudState.energyDrift < 0.01 ? 'text-emerald-400' : 'text-amber-400'}>
              |ΔH| = {hudState.energyDrift.toExponential(2)}
            </span>
            <span aria-hidden="true">·</span>
            <span>Coprime {(coprimeData.coprimeDensity * 100).toFixed(1)}%</span>
          </div>
        </div>

        {/* Interactive Mode Switcher */}
        <div className="flex items-center gap-1 p-1 bg-slate-900/90 border border-slate-800 rounded-lg overflow-x-auto scrollbar-hide">
          {navModes.map((mode) => (
            <button
              key={mode.id}
              onClick={() => setActiveView(mode.id)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeView === mode.id
                  ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              {mode.icon}
              {mode.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Split Console Body */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Left Control & Parameter Column */}
        <aside className="w-80 border-r border-slate-800/90 bg-[#0B0E17] flex flex-col overflow-y-auto shrink-0">
          <div className="p-4 space-y-5 flex-1">
            {/* Simulation Transport */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="font-medium text-slate-200">Symplectic Integrator</span>
                <span className="font-mono tabular-nums">
                  {params.polarity === 1 ? 'Forward (+1)' : 'Reverse (-1)'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <button
                  onClick={() => setIsRunning((r) => !r)}
                  className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-cyan-500 text-slate-950 hover:bg-cyan-400 transition-colors whitespace-nowrap"
                >
                  {isRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {isRunning ? 'Pause' : 'Run'}
                </button>
                <button
                  onClick={() => setParams((p) => ({ ...p, polarity: p.polarity === 1 ? -1 : 1 }))}
                  className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-slate-900 border border-slate-700 text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Invert
                </button>
                <button
                  onClick={() => resetSimulation()}
                  className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-slate-900 border border-slate-700 text-slate-200 hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset
                </button>
              </div>
            </div>

            <div className="h-px bg-slate-800/80" />

            {/* Coprime Matrix & Prime Parameters */}
            <div className="space-y-3">
              <div className="text-xs font-medium text-slate-200">Coprime High-Prime Matrix</div>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs text-slate-400">
                  <span>Prime Start Seed</span>
                  <span className="font-mono tabular-nums text-slate-200">{params.primeSeed}</span>
                </div>
                <input
                  type="range"
                  min={101}
                  max={9973}
                  step={2}
                  value={params.primeSeed}
                  onChange={(e) => setParams((p) => ({ ...p, primeSeed: Number(e.target.value) }))}
                  className="w-full accent-cyan-400"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs text-slate-400">
                  <span>Matrix Dimension (N × N)</span>
                  <span className="font-mono tabular-nums text-slate-200">{params.matrixSize} × {params.matrixSize}</span>
                </div>
                <input
                  type="range"
                  min={6}
                  max={20}
                  step={1}
                  value={params.matrixSize}
                  onChange={(e) => setParams((p) => ({ ...p, matrixSize: Number(e.target.value) }))}
                  className="w-full accent-cyan-400"
                />
              </label>
            </div>

            <div className="h-px bg-slate-800/80" />

            {/* Calculus, Trig & Fractal Parameters */}
            <div className="space-y-3">
              <div className="text-xs font-medium text-slate-200">Calculus, Trig & Fractal Depth</div>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs text-slate-400">
                  <span>Symplectic Step (Δt)</span>
                  <span className="font-mono tabular-nums text-slate-200">{params.dt.toFixed(4)}</span>
                </div>
                <input
                  type="range"
                  min={0.005}
                  max={0.07}
                  step={0.0025}
                  value={params.dt}
                  onChange={(e) => setParams((p) => ({ ...p, dt: Number(e.target.value) }))}
                  className="w-full accent-cyan-400"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs text-slate-400">
                  <span>Potential Coupling</span>
                  <span className="font-mono tabular-nums text-slate-200">{params.coupling.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={1.4}
                  step={0.05}
                  value={params.coupling}
                  onChange={(e) => setParams((p) => ({ ...p, coupling: Number(e.target.value) }))}
                  className="w-full accent-cyan-400"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs text-slate-400">
                  <span>Trig Harmonic Frequency</span>
                  <span className="font-mono tabular-nums text-slate-200">{params.trigFrequency.toFixed(3)} rad</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={3.5}
                  step={0.05}
                  value={params.trigFrequency}
                  onChange={(e) => setParams((p) => ({ ...p, trigFrequency: Number(e.target.value) }))}
                  className="w-full accent-cyan-400"
                />
              </label>

              <label className="block space-y-1">
                <div className="flex justify-between text-xs text-slate-400">
                  <span>Fractal Recursion Depth</span>
                  <span className="font-mono tabular-nums text-slate-200">L{params.fractalDepth}</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={7}
                  step={1}
                  value={params.fractalDepth}
                  onChange={(e) => setParams((p) => ({ ...p, fractalDepth: Number(e.target.value) }))}
                  className="w-full accent-cyan-400"
                />
              </label>
            </div>

            <div className="h-px bg-slate-800/80" />

            {/* Abstract Algebra Operator */}
            <div className="space-y-2">
              <div className="text-xs font-medium text-slate-200">Abstract Algebra Operator</div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'symplectic-J', label: 'Symplectic J' },
                    { id: 'cyclic-mod', label: 'Cyclic Z₄' },
                    { id: 'dihedral-reflect', label: 'Dihedral D₄' },
                    { id: 'harmonic-trig', label: 'Harmonic Trig' },
                  ] as Array<{ id: AlgebraicOperator; label: string }>
                ).map((op) => (
                  <button
                    key={op.id}
                    onClick={() => setParams((p) => ({ ...p, operator: op.id }))}
                    className={`px-2.5 py-2 text-xs font-medium rounded-md border text-left transition-colors whitespace-nowrap ${
                      params.operator === op.id
                        ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                        : 'bg-slate-900/60 border-slate-800 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {op.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="h-px bg-slate-800/80" />

            {/* Self-Evolution & Verification Controls */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-200">Self-Evolution Loop</span>
                <span className="font-mono tabular-nums text-slate-400">Gen {generation}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={handleEvolutionStep}
                  className="px-3 py-2 text-xs font-medium rounded-md bg-slate-900 border border-slate-700 text-slate-100 hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  Generate Candidate
                </button>
                <button
                  onClick={() => setAutoEvolve((a) => !a)}
                  className={`px-3 py-2 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                    autoEvolve
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      : 'bg-slate-900 border-slate-700 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  {autoEvolve ? 'Stop Auto-Evolve' : 'Auto-Evolve'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={handleRunVerification}
                  disabled={isVerifying}
                  className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-slate-900 border border-slate-700 text-emerald-300 hover:bg-slate-800 transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {isVerifying ? 'Checking...' : 'Verify Invariants'}
                </button>
                <button
                  onClick={handleRollback}
                  disabled={checkpointStack.length === 0}
                  className="flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-800 transition-colors whitespace-nowrap disabled:opacity-40"
                >
                  <History className="w-3.5 h-3.5" />
                  Rollback ({checkpointStack.length})
                </button>
              </div>
            </div>
          </div>

          {/* Live Measured Calculus Readouts */}
          <div className="p-4 border-t border-slate-800/90 bg-[#080B12] space-y-2">
            <div className="text-xs font-medium text-slate-400">Frenet–Serret Differential Telemetry</div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs font-mono tabular-nums">
              <div>
                <div className="text-[11px] text-slate-500">Curvature κ</div>
                <div className="text-slate-100">{hudState.curvature.toFixed(4)}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Torsion τ</div>
                <div className="text-slate-100">{hudState.torsion.toFixed(4)}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Speed ‖dq/dt‖</div>
                <div className="text-slate-100">{hudState.dqdt.toFixed(4)}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Max Prime</div>
                <div className="text-cyan-300">{coprimeData.maxPrime}</div>
              </div>
            </div>
          </div>
        </aside>

        {/* Center Viewport & Bottom Measured Telemetry Tray */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          {/* Primary Stage */}
          <div className="flex-1 min-h-0 relative bg-[#07090E] overflow-hidden">
            {/* Views 1 & 2: High-DPI Procedural Canvas */}
            {(activeView === 'fractal-field' || activeView === 'phase-space') && (
              <div className="w-full h-full relative">
                <canvas
                  ref={canvasRef}
                  className="w-full h-full block cursor-crosshair"
                  onWheel={(e) => {
                    e.preventDefault();
                    const factor = e.deltaY < 0 ? 1.1 : 0.9;
                    setZoom((z) => Math.max(0.35, Math.min(4.5, Number((z * factor).toFixed(3)))));
                  }}
                  onMouseDown={(e) => {
                    isDraggingRef.current = true;
                    lastMouseRef.current = { x: e.clientX, y: e.clientY };
                  }}
                  onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const mx = e.clientX - rect.left;
                    const my = e.clientY - rect.top;
                    setCrosshair({
                      x: Number(((mx - rect.width / 2 - pan.x) / (100 * zoom)).toFixed(3)),
                      y: Number((-(my - rect.height / 2 - pan.y) / (100 * zoom)).toFixed(3)),
                      visible: true,
                    });
                    if (isDraggingRef.current) {
                      const dx = e.clientX - lastMouseRef.current.x;
                      const dy = e.clientY - lastMouseRef.current.y;
                      lastMouseRef.current = { x: e.clientX, y: e.clientY };
                      setPan((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
                    }
                  }}
                  onMouseUp={() => {
                    isDraggingRef.current = false;
                  }}
                  onMouseLeave={() => {
                    isDraggingRef.current = false;
                    setCrosshair((c) => ({ ...c, visible: false }));
                  }}
                />

                {/* Canvas Coordinate & Zoom Overlay */}
                <div className="absolute top-3 left-4 flex items-center gap-3 text-xs font-mono tabular-nums text-slate-300 bg-[#0B0E17]/90 border border-slate-800 px-3 py-1.5 rounded-md">
                  <span>{activeView === 'fractal-field' ? 'Coprime Fractal & Trig Manifold' : 'Symplectic Phase Portrait (q, p)'}</span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span>Zoom {zoom.toFixed(2)}×</span>
                  {crosshair.visible && (
                    <>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="text-cyan-300">
                        ({crosshair.x.toFixed(2)}, {crosshair.y.toFixed(2)})
                      </span>
                    </>
                  )}
                </div>

                <div className="absolute top-3 right-4 flex items-center gap-1.5">
                  <button
                    onClick={() => setZoom((z) => Math.min(4.5, Number((z * 1.2).toFixed(2))))}
                    className="px-2.5 py-1.5 text-xs font-mono bg-[#0B0E17]/90 border border-slate-800 text-slate-200 hover:bg-slate-800 rounded-md"
                  >
                    +
                  </button>
                  <button
                    onClick={() => setZoom((z) => Math.max(0.35, Number((z * 0.8).toFixed(2))))}
                    className="px-2.5 py-1.5 text-xs font-mono bg-[#0B0E17]/90 border border-slate-800 text-slate-200 hover:bg-slate-800 rounded-md"
                  >
                    −
                  </button>
                  <button
                    onClick={() => {
                      setZoom(1);
                      setPan({ x: 0, y: 0 });
                    }}
                    className="px-2.5 py-1.5 text-xs font-medium bg-[#0B0E17]/90 border border-slate-800 text-slate-300 hover:bg-slate-800 rounded-md"
                  >
                    Recenter
                  </button>
                </div>
              </div>
            )}

            {/* View 3: High-Integer Coprime Prime Matrix */}
            {activeView === 'coprime-matrix' && (
              <div className="w-full h-full overflow-auto p-6 flex flex-col lg:flex-row gap-6">
                <div className="flex-1 min-w-0 flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-base font-semibold text-slate-100">Coprime High-Integer Prime Lattice</h2>
                      <p className="text-xs text-slate-400">
                        Cell color maps gcd(pᵢ + offset, pⱼ + offset): cyan indicates coprime (gcd = 1), amber indicates shared divisor.
                      </p>
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-400">
                      Mean Prime Gap {coprimeData.meanGap.toFixed(2)} · Log-Trace {coprimeData.determinantProxy.toFixed(3)}
                    </div>
                  </div>

                  <div
                    className="grid gap-1 p-3 bg-[#0B0E17] border border-slate-800 rounded-lg overflow-auto"
                    style={{
                      gridTemplateColumns: `repeat(${coprimeData.primes.length}, minmax(26px, 1fr))`,
                    }}
                  >
                    {coprimeData.matrix.map((row, i) =>
                      row.map((val, j) => {
                        const isDiag = i === j;
                        const isCoprime = !isDiag && val === 1;
                        const isSelected = selectedCell?.i === i && selectedCell?.j === j;
                        return (
                          <button
                            key={`${i}-${j}`}
                            onClick={() => setSelectedCell({ i, j })}
                            onMouseEnter={() => setSelectedCell({ i, j })}
                            className={`aspect-square rounded-sm text-[10px] font-mono tabular-nums flex items-center justify-center transition-colors border ${
                              isSelected ? 'border-white ring-1 ring-white/50' : 'border-transparent'
                            } ${
                              isDiag
                                ? 'bg-slate-800 text-slate-200 font-semibold'
                                : isCoprime
                                ? 'bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/35'
                                : 'bg-amber-500/25 text-amber-200 hover:bg-amber-500/40'
                            }`}
                            title={`p[${i}]=${coprimeData.primes[i]}, p[${j}]=${coprimeData.primes[j]}, val=${val}`}
                          >
                            {isDiag ? 'P' : val}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Cell Inspector */}
                <div className="w-full lg:w-72 shrink-0 bg-[#0B0E17] border border-slate-800 rounded-lg p-4 space-y-4 h-fit">
                  <div className="text-xs font-semibold text-slate-200">Matrix Cell Inspection</div>
                  {selectedCell && (
                    <div className="space-y-3 text-xs font-mono tabular-nums">
                      <div className="flex justify-between py-1 border-b border-slate-800/80">
                        <span className="text-slate-400">Coordinates</span>
                        <span className="text-slate-100">({selectedCell.i}, {selectedCell.j})</span>
                      </div>
                      <div className="flex justify-between py-1 border-b border-slate-800/80">
                        <span className="text-slate-400">Prime pᵢ</span>
                        <span className="text-cyan-300">{coprimeData.primes[selectedCell.i]}</span>
                      </div>
                      <div className="flex justify-between py-1 border-b border-slate-800/80">
                        <span className="text-slate-400">Prime pⱼ</span>
                        <span className="text-cyan-300">{coprimeData.primes[selectedCell.j]}</span>
                      </div>
                      <div className="flex justify-between py-1 border-b border-slate-800/80">
                        <span className="text-slate-400">Evaluated Value</span>
                        <span className="text-slate-100">
                          {coprimeData.matrix[selectedCell.i]?.[selectedCell.j]}
                        </span>
                      </div>
                      <div className="flex justify-between py-1">
                        <span className="text-slate-400">Classification</span>
                        <span
                          className={
                            selectedCell.i === selectedCell.j
                              ? 'text-slate-200'
                              : coprimeData.matrix[selectedCell.i]?.[selectedCell.j] === 1
                              ? 'text-emerald-400'
                              : 'text-amber-400'
                          }
                        >
                          {selectedCell.i === selectedCell.j
                            ? 'Diagonal Prime'
                            : coprimeData.matrix[selectedCell.i]?.[selectedCell.j] === 1
                            ? 'Coprime (gcd = 1)'
                            : 'Shared Divisor'}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-800 space-y-1.5">
                    <div className="text-xs text-slate-400">Active Prime Vector</div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-300 leading-relaxed break-words">
                      {coprimeData.primes.join(', ')}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* View 4: 4-Lane Cuboctahedral Transition Graph (AE.SL6.DUALTRACE.4P) */}
            {activeView === 'four-lane' && (
              <div className="w-full h-full overflow-auto p-6 space-y-6">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-semibold text-slate-100">
                      NEXUS Four-Lane Cuboctahedral Trace Kernel
                    </h2>
                    <p className="text-xs text-slate-400">
                      Dual-polarity (+1 / −1) Automation and Shadow lanes coupled to the Hamiltonian state vector.
                    </p>
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-400">
                    Active Polarity {params.polarity > 0 ? '+1 Forward' : '-1 Reverse'} · Step {hudState.step}
                  </div>
                </div>

                <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                  {/* SVG Cuboctahedral Four-Lane Topology */}
                  <div className="bg-[#0B0E17] border border-slate-800 rounded-lg p-4 flex items-center justify-center min-h-[280px]">
                    <svg viewBox="0 0 460 250" className="w-full max-w-[460px] h-auto">
                      {/* Central Cuboctahedral Kernel Node */}
                      <polygon
                        points="230,78 274,104 274,146 230,172 186,146 186,104"
                        fill="rgba(6, 182, 212, 0.08)"
                        stroke="#06B6D4"
                        strokeWidth="1.5"
                      />
                      <text x="230" y="122" textAnchor="middle" fill="#E2E8F0" fontSize="11" fontFamily="monospace">
                        AE.SL6 HUB
                      </text>
                      <text x="230" y="138" textAnchor="middle" fill="#94A3B8" fontSize="9" fontFamily="monospace">
                        H={hudState.energy.toFixed(3)}
                      </text>

                      {/* 4 Lane Nodes */}
                      {laneTraces.map((lane, idx) => {
                        const coords = [
                          { x: 75, y: 55 },
                          { x: 385, y: 55 },
                          { x: 75, y: 195 },
                          { x: 385, y: 195 },
                        ][idx];
                        const stroke = lane.polarity === 1 ? '#06B6D4' : '#F59E0B';
                        return (
                          <g key={lane.laneId}>
                            <line
                              x1={230}
                              y1={125}
                              x2={coords.x}
                              y2={coords.y}
                              stroke={stroke}
                              strokeOpacity={0.55}
                              strokeWidth="1.5"
                              strokeDasharray={lane.role === 'SHADOW' ? '4 4' : undefined}
                            />
                            <rect
                              x={coords.x - 66}
                              y={coords.y - 24}
                              width="132"
                              height="48"
                              rx="6"
                              fill="#0F172A"
                              stroke={stroke}
                              strokeWidth="1.2"
                            />
                            <text
                              x={coords.x}
                              y={coords.y - 5}
                              textAnchor="middle"
                              fill="#F1F5F9"
                              fontSize="10"
                              fontFamily="monospace"
                            >
                              {lane.ticketId}
                            </text>
                            <text
                              x={coords.x}
                              y={coords.y + 11}
                              textAnchor="middle"
                              fill="#94A3B8"
                              fontSize="9"
                              fontFamily="monospace"
                            >
                              {lane.role} ({lane.polarity > 0 ? '+1' : '-1'}) · φ {lane.phaseShift.toFixed(2)}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>

                  {/* Lane Telemetry Table */}
                  <div className="bg-[#0B0E17] border border-slate-800 rounded-lg overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-900/80 border-b border-slate-800 text-slate-400">
                        <tr>
                          <th className="py-2.5 px-3 font-medium">Lane</th>
                          <th className="py-2.5 px-3 font-medium">Ticket</th>
                          <th className="py-2.5 px-3 font-medium">Energy</th>
                          <th className="py-2.5 px-3 font-medium">Branch Digest</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/80 font-mono tabular-nums">
                        {laneTraces.map((lane) => (
                          <tr key={lane.laneId} className="hover:bg-slate-900/40">
                            <td className="py-2.5 px-3 text-slate-200 font-sans">{lane.name}</td>
                            <td className="py-2.5 px-3 text-cyan-300">{lane.ticketId}</td>
                            <td className="py-2.5 px-3 text-slate-200">{lane.energyContribution.toFixed(4)}</td>
                            <td className="py-2.5 px-3 text-slate-400">0x{lane.branchDigest}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* View 5: OMNI Variable-Length ULEB128 Lexicon Codec, Crypto Proofs & RAVENEYE Vault */}
            {activeView === 'omni-codec' && (
              <div className="w-full h-full overflow-auto p-6 grid grid-cols-1 xl:grid-cols-2 gap-6">
                {/* Lexicon Codec & Cryptographic Verification */}
                <div className="space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-100">OMNI Variable-Length Lexicon Codec (ULEB128)</h2>
                    <p className="text-xs text-slate-400">
                      Preserves canonical logical IDs (0x0101–0x0110) with variable-length wire encoding, literal frames, and WebCrypto SHA-256 verification.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs text-slate-400 block">Virtual Mount Command Payload</label>
                    <textarea
                      value={codecInput}
                      onChange={(e) => setCodecInput(e.target.value)}
                      rows={2}
                      className="w-full bg-[#0B0E17] border border-slate-800 rounded-md px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-500"
                    />
                  </div>

                  {codecResult && (
                    <div className="bg-[#0B0E17] border border-slate-800 rounded-lg p-4 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-slate-300">
                        <span>Raw {codecResult.rawBytes} B</span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span>Wire {codecResult.encodedBytes} B</span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="text-cyan-300">Ratio {codecResult.compressionRatio.toFixed(2)}×</span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className={codecResult.roundTripExact ? 'text-emerald-400' : 'text-rose-400'}>
                          {codecResult.roundTripExact ? '● Exact Byte Reconstruction' : '✖ Mismatch'}
                        </span>
                      </div>

                      <div className="space-y-1">
                        <div className="text-[11px] text-slate-400">ULEB128 Wire Hex</div>
                        <div className="p-2 bg-slate-950 border border-slate-800/80 rounded font-mono text-[11px] text-cyan-300 break-all">
                          {codecResult.wireHex}
                        </div>
                      </div>

                      <div className="space-y-1 font-mono text-[11px]">
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400 shrink-0">SOURCE_SHA256</span>
                          <span className="text-slate-200 truncate">{codecResult.sourceSha256}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400 shrink-0">ENCODED_SHA256</span>
                          <span className="text-slate-200 truncate">{codecResult.encodedSha256}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400 shrink-0">DOUBLE_SHA256</span>
                          <span className="text-amber-300 truncate">{codecResult.doubleSha256}</span>
                        </div>
                      </div>

                      <div className="max-h-36 overflow-auto border-t border-slate-800 pt-2">
                        <table className="w-full text-left font-mono text-[11px]">
                          <thead className="text-slate-500">
                            <tr>
                              <th className="py-1 pr-2">Token</th>
                              <th className="py-1 pr-2">Kind</th>
                              <th className="py-1 pr-2">Logical ID</th>
                              <th className="py-1">Wire Bytes</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/50 text-slate-300">
                            {codecResult.tokens.map((t, idx) => (
                              <tr key={idx}>
                                <td className="py-1 pr-2 text-slate-100">{t.token}</td>
                                <td className="py-1 pr-2">{t.kind}</td>
                                <td className="py-1 pr-2 text-cyan-300">{t.logicalId}</td>
                                <td className="py-1 text-slate-400">{t.ulebHex}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>

                {/* Invariant Suite + RAVENEYE -> ADAM -> GAIA Vault Ledger */}
                <div className="space-y-4">
                  <div>
                    <h2 className="text-base font-semibold text-slate-100">Cryptographic & Reversible Invariants</h2>
                    <p className="text-xs text-slate-400">
                      Independent NIST SHA-256 KAT, Double-SHA-256, ARX-256 reversible state round-trip (non-cryptographic), and symplectic time-reversal proofs.
                    </p>
                  </div>

                  {invariantReport && (
                    <div className="bg-[#0B0E17] border border-slate-800 rounded-lg p-4 grid grid-cols-2 gap-3 text-xs font-mono">
                      {[
                        { label: 'SHA-256 NIST KAT', pass: invariantReport.sha256KatPass },
                        { label: 'Double-SHA-256 KAT', pass: invariantReport.doubleSha256Pass },
                        { label: 'ARX-256 Reversibility', pass: invariantReport.arx256ReversiblePass },
                        { label: 'Symplectic Time-Reversal', pass: invariantReport.symplecticReversalPass },
                        { label: 'Coprime Prime Matrix', pass: invariantReport.coprimeInvariantPass },
                        { label: 'Lexicon Round-Trip', pass: invariantReport.lexiconRoundTripPass },
                      ].map((row) => (
                        <div key={row.label} className="flex items-center justify-between py-1.5 border-b border-slate-800/70">
                          <span className="text-slate-300 font-sans">{row.label}</span>
                          <span className={row.pass ? 'text-emerald-400' : 'text-rose-400'}>
                            {row.pass ? 'PASS' : 'FAIL'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* RAVENEYE -> ADAM -> GAIA VAULT LEDGER */}
                  <div className="bg-[#0B0E17] border border-slate-800 rounded-lg p-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-200">
                        RAVENEYE → ADAM → GAIA Vault Ledger
                      </span>
                      <span className="text-[11px] font-mono text-slate-400">{raveneyeLog.length} entries</span>
                    </div>
                    <div className="max-h-56 overflow-y-auto space-y-1.5 font-mono text-[11px]">
                      {raveneyeLog.map((ev) => (
                        <div key={ev.id} className="py-1.5 border-b border-slate-800/60 flex flex-col gap-0.5">
                          <div className="flex items-center justify-between text-slate-400">
                            <span>
                              {ev.stage} ·{' '}
                              <span
                                className={
                                  ev.severity === 'NOMINAL'
                                    ? 'text-emerald-400'
                                    : ev.severity === 'ADVISORY'
                                    ? 'text-amber-400'
                                    : 'text-rose-400'
                                }
                              >
                                {ev.severity}
                              </span>
                            </span>
                            <span>
                              {ev.timestamp} · {ev.digest}
                            </span>
                          </div>
                          <div className="text-slate-200 font-sans text-xs">{ev.summary}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* View 6: NEXUS I/O-KOMPRESS v1.0 Pipeline & ReversibleARX Audit */}
            {activeView === 'io-kompress' && (
              <div className="w-full h-full overflow-auto p-6 grid grid-cols-1 xl:grid-cols-12 gap-6">
                {/* Left Input & Transport Controls */}
                <div className="xl:col-span-5 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h2 className="text-base font-semibold text-slate-100">NEXUS I/O-Kompress Pipeline</h2>
                      <p className="text-xs text-slate-400">
                        9-byte binary framing (mode + uint64BE length), adaptive zlib deflate, SHA-256 / MD5 verification, and bijective interlaced ReversibleARX round-trip audit.
                      </p>
                    </div>
                    {ioAudit && (
                      <span
                        className={`text-xs font-mono font-semibold whitespace-nowrap ${
                          ioAudit.status === 'PASS' ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {ioAudit.status === 'PASS' ? '● PASS' : '✖ FAIL'}
                      </span>
                    )}
                  </div>

                  <div className="bg-[#0B0E17] border border-slate-800 rounded-lg p-4 space-y-3">
                    <div className="space-y-1.5">
                      <label className="text-xs text-slate-400 block">Stream Payload (UTF-8)</label>
                      <textarea
                        value={ioPayload}
                        onChange={(e) => setIoPayload(e.target.value)}
                        rows={3}
                        className="w-full bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-500"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs text-slate-400">
                        <span>Deflate Level</span>
                        <span className="font-mono tabular-nums text-slate-200">Level {ioLevel}</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={9}
                        step={1}
                        value={ioLevel}
                        onChange={(e) => setIoLevel(Number(e.target.value))}
                        className="w-full accent-cyan-400"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs text-slate-400 block">ReversibleARX 256-bit Seed (Hex)</label>
                      <input
                        type="text"
                        value={ioSeedHex}
                        onChange={(e) => setIoSeedHex(e.target.value)}
                        className="w-full bg-slate-950 border border-slate-800 rounded-md px-3 py-1.5 text-xs font-mono text-cyan-300 focus:outline-none focus:border-cyan-500"
                      />
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        onClick={handleRunIoKompress}
                        disabled={ioLoading}
                        className="flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-cyan-500 text-slate-950 hover:bg-cyan-400 rounded-md transition-colors disabled:opacity-50 whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {ioLoading ? 'Running Pipeline...' : 'Run Pipeline'}
                      </button>
                      <button
                        onClick={() => {
                          setIoPayload(DEFAULT_IOKOMPRESS_PAYLOAD);
                          setIoLevel(1);
                          setIoSeedHex(DEFAULT_ARX_SEED_HEX);
                        }}
                        className="px-3 py-2 text-xs font-medium bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-800 rounded-md whitespace-nowrap"
                      >
                        Reset Defaults
                      </button>
                    </div>

                    {ioError && (
                      <div className="text-xs text-rose-400 font-mono pt-1">Error: {ioError}</div>
                    )}
                  </div>

                  {/* Transport & ReversibleARX Breakdown */}
                  {ioAudit && (
                    <div className="bg-[#0B0E17] border border-slate-800 rounded-lg p-4 space-y-3 text-xs">
                      <div className="font-semibold text-slate-200">Transport Frame & Bijective ARX State</div>
                      <div className="grid grid-cols-2 gap-3 font-mono tabular-nums">
                        <div>
                          <div className="text-[11px] text-slate-500">Transport Mode</div>
                          <div className="text-slate-100">
                            {ioAudit.transport.encoding === 'C' ? 'C (Deflate Compressed)' : 'R (Raw Passthrough)'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">Original → Transferred</div>
                          <div className="text-cyan-300">
                            {ioAudit.transport.original_bytes} B → {ioAudit.transport.transferred_bytes} B
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">Compression Ratio</div>
                          <div className="text-slate-100">{ioAudit.transport.compression_ratio.toFixed(5)}</div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500">Processing Time</div>
                          <div className="text-slate-100">
                            {(ioAudit.performance.processing_seconds * 1000).toFixed(3)} ms
                          </div>
                        </div>
                      </div>

                      <div className="space-y-1.5 pt-2 border-t border-slate-800/80 font-mono text-[11px]">
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400 shrink-0">Frame Header (9B)</span>
                          <span className="text-amber-300 truncate">{ioAudit.transport.frame_header_hex}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400 shrink-0">ARX Initial</span>
                          <span className="text-slate-300 truncate">{ioAudit.reversible_arx.initial_hex}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400 shrink-0">ARX Forward (4 rounds)</span>
                          <span className="text-cyan-300 truncate">{ioAudit.reversible_arx.transformed_hex}</span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400 shrink-0">ARX Backward</span>
                          <span
                            className={
                              ioAudit.reversible_arx.roundtrip_verified
                                ? 'text-emerald-400 truncate'
                                : 'text-rose-400 truncate'
                            }
                          >
                            {ioAudit.reversible_arx.recovered_hex}
                          </span>
                        </div>
                      </div>

                      <div className="text-[11px] text-slate-400 pt-1">
                        ReversibleARX is an experimental reversible state transform (is_cryptographic_hash: false). SHA-256 handles cryptographic digest verification.
                      </div>
                    </div>
                  )}
                </div>

                {/* Right JSON Audit Output & Digest Verification */}
                <div className="xl:col-span-7 flex flex-col gap-4">
                  {ioAudit && (
                    <div className="bg-[#0B0E17] border border-slate-800 rounded-lg p-4 space-y-2 text-xs font-mono">
                      <div className="flex items-center justify-between">
                        <span className="font-sans font-semibold text-slate-200">Cryptographic Verification</span>
                        <span className="text-emerald-400">
                          {ioAudit.cryptography.sha256_verified ? 'SHA-256 Verified' : 'SHA-256 Mismatch'}
                        </span>
                      </div>
                      <div className="space-y-1 text-[11px]">
                        <div className="flex justify-between gap-3">
                          <span className="text-slate-400 shrink-0">SHA-256 ({ioAudit.cryptography.sha256_format.characters} hex)</span>
                          <span className="text-slate-100 break-all text-right">{ioAudit.cryptography.sha256}</span>
                        </div>
                        <div className="flex justify-between gap-3">
                          <span className="text-slate-400 shrink-0">MD5 Legacy ({ioAudit.cryptography.md5_format.characters} hex)</span>
                          <span className="text-slate-400 break-all text-right">{ioAudit.cryptography.md5_legacy}</span>
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="flex-1 bg-[#0B0E17] border border-slate-800 rounded-lg flex flex-col overflow-hidden min-h-[260px]">
                    <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-200">Audit JSON Output (latest.json)</span>
                      {ioAudit && (
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => {
                              navigator.clipboard?.writeText(JSON.stringify(ioAudit, null, 2));
                              setIoCopied(true);
                              setTimeout(() => setIoCopied(false), 1800);
                            }}
                            className="flex items-center gap-1 px-2.5 py-1 text-xs bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-800 rounded"
                          >
                            <Copy className="w-3 h-3" />
                            {ioCopied ? 'Copied' : 'Copy JSON'}
                          </button>
                          <button
                            onClick={() => {
                              const blob = new Blob([JSON.stringify(ioAudit, null, 2) + '\n'], {
                                type: 'application/json',
                              });
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement('a');
                              a.href = url;
                              a.download = 'nexus-iokompress-audit.json';
                              a.click();
                              URL.revokeObjectURL(url);
                            }}
                            className="flex items-center gap-1 px-2.5 py-1 text-xs bg-slate-900 border border-slate-700 text-cyan-300 hover:bg-slate-800 rounded"
                          >
                            <Download className="w-3 h-3" />
                            Download JSON
                          </button>
                        </div>
                      )}
                    </div>
                    <pre className="flex-1 p-4 overflow-auto text-[11px] font-mono text-slate-200 leading-relaxed bg-slate-950/60">
                      {ioAudit
                        ? JSON.stringify(ioAudit, null, 2)
                        : ioLoading
                        ? 'Executing NEXUS I/O-Kompress stream pipeline...'
                        : 'Click Run Pipeline to generate a verified audit receipt.'}
                    </pre>
                  </div>
                </div>
              </div>
            )}

            {/* View 7: Peer Node Bridge (ais-dev-jlczffst5r43ifqwvwqggz-697850819377.us-east1.run.app) */}
            {activeView === 'peer-bridge' && (
              <div className="w-full h-full flex flex-col overflow-hidden">
                <div className="p-3 bg-[#0B0E17] border-b border-slate-800 flex flex-wrap items-center gap-2">
                  <form onSubmit={applyPeerUrl} className="flex-1 min-w-[260px] flex items-center gap-2">
                    <input
                      type="text"
                      value={peerUrlDraft}
                      onChange={(e) => setPeerUrlDraft(e.target.value)}
                      className="flex-1 bg-slate-950 border border-slate-800 rounded-md px-3 py-1.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-cyan-500"
                      placeholder="https://..."
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 text-xs font-medium bg-cyan-500 text-slate-950 hover:bg-cyan-400 rounded-md whitespace-nowrap"
                    >
                      Connect Node
                    </button>
                  </form>

                  <button
                    onClick={sendStateToPeerNode}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 border border-slate-700 text-slate-200 hover:bg-slate-800 rounded-md whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Sync Hamiltonian State
                  </button>

                  <button
                    onClick={() => setPeerIframeKey((k) => k + 1)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 border border-slate-700 text-slate-200 hover:bg-slate-800 rounded-md whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Reload Frame
                  </button>

                  <a
                    href={peerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-slate-900 border border-slate-700 text-cyan-300 hover:bg-slate-800 rounded-md whitespace-nowrap"
                  >
                    Open Direct
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </a>
                </div>

                <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
                  <div className="flex-1 min-h-0 bg-black relative">
                    <iframe
                      key={peerIframeKey}
                      ref={peerIframeRef}
                      src={peerUrl}
                      title="GAIA Peer AI Studio Node"
                      className="w-full h-full border-0"
                      sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                    />
                  </div>
                  <div className="w-full lg:w-72 border-t lg:border-t-0 lg:border-l border-slate-800 bg-[#0B0E17] p-3 flex flex-col gap-2 overflow-y-auto shrink-0">
                    <div className="text-xs font-semibold text-slate-200">Bridge Packet Log</div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      Embedded peer AI Studio node. If authentication is required by Cloud Run IAM in your browser, use Open Direct to sign in first, then click Reload Frame.
                    </p>
                    <div className="space-y-1.5 font-mono text-[11px] text-slate-300 pt-1">
                      {peerBridgeLogs.map((line, i) => (
                        <div key={i} className="py-1 border-b border-slate-800/70 break-words">
                          {line}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Bottom Measured Telemetry & Evolution Approval Tray */}
          <div className="h-44 border-t border-slate-800/90 bg-[#0B0E17] grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-800/90 shrink-0 overflow-hidden">
            {/* Energy Conservation SVG Plot */}
            <div className="lg:col-span-5 p-3 flex flex-col justify-between overflow-hidden">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-200">Symplectic Energy Conservation H(t)</span>
                <span className="font-mono tabular-nums text-[11px] text-slate-400">
                  Max |ΔH| {energySvgPath.maxDrift.toExponential(2)}
                </span>
              </div>
              <svg viewBox="0 0 460 74" className="w-full h-20 overflow-visible">
                <line x1="0" y1="37" x2="460" y2="37" stroke="#1E293B" strokeDasharray="3 3" />
                {energySvgPath.energyPath && (
                  <path d={energySvgPath.energyPath} fill="none" stroke="#06B6D4" strokeWidth="1.6" />
                )}
                {energySvgPath.driftPath && (
                  <path d={energySvgPath.driftPath} fill="none" stroke="#F59E0B" strokeWidth="1.2" strokeOpacity="0.8" />
                )}
              </svg>
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
                <span className="text-cyan-400">— Energy H(t) [{energySvgPath.minE.toFixed(4)}..{energySvgPath.maxE.toFixed(4)}]</span>
                <span className="text-amber-400">— Drift |ΔH|</span>
              </div>
            </div>

            {/* Evolution Candidates & SG-9 Approval Gate */}
            <div className="lg:col-span-7 p-3 flex flex-col overflow-hidden">
              <div className="flex items-center justify-between text-xs mb-2 shrink-0">
                <div className="flex items-center gap-2">
                  <Layers className="w-3.5 h-3.5 text-cyan-400" />
                  <span className="font-medium text-slate-200">Evolution Candidates & Approval Gate</span>
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                  Explicit promotion required before canonical update
                </span>
              </div>

              <div className="flex-1 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-[11px] text-slate-500 border-b border-slate-800">
                    <tr>
                      <th className="py-1 pr-2 font-medium">Gen</th>
                      <th className="py-1 pr-2 font-medium">Fitness</th>
                      <th className="py-1 pr-2 font-medium">Max |ΔH|</th>
                      <th className="py-1 pr-2 font-medium">Receipt</th>
                      <th className="py-1 pr-2 font-medium">Status</th>
                      <th className="py-1 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-mono tabular-nums text-[11px]">
                    {candidates.map((cand) => (
                      <tr key={cand.id} className="hover:bg-slate-900/50">
                        <td className="py-1.5 pr-2 text-slate-200">{cand.id}</td>
                        <td className="py-1.5 pr-2 text-cyan-300">{cand.fitness.toFixed(2)}</td>
                        <td className="py-1.5 pr-2 text-slate-300">{cand.energyDrift.toExponential(1)}</td>
                        <td className="py-1.5 pr-2 text-slate-400">{cand.receiptSha256.slice(0, 10)}</td>
                        <td className="py-1.5 pr-2">
                          <span
                            className={
                              cand.status === 'PROMOTED'
                                ? 'text-emerald-400'
                                : cand.status === 'REJECTED'
                                ? 'text-rose-400'
                                : 'text-amber-300'
                            }
                          >
                            {cand.status}
                          </span>
                        </td>
                        <td className="py-1.5 text-right">
                          {cand.status === 'CANDIDATE' && (
                            <div className="inline-flex items-center gap-1">
                              <button
                                onClick={() => handlePromoteCandidate(cand)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 font-sans text-[11px]"
                                title="Promote to canonical state"
                              >
                                <Check className="w-3 h-3" />
                                Promote
                              </button>
                              <button
                                onClick={() => handleRejectCandidate(cand.id)}
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 font-sans text-[11px]"
                                title="Reject candidate"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
