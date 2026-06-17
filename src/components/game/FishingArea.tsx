import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FISHES,
  RARITY_COLORS,
  RARITY_RANK,
  RODS,
  BAITS,
  type Fish,
  type FishLocation,
} from "@/lib/game/data";
import { getRodAssetUrl } from "@/assets/rod-skins";

const ROD_SKINS: Record<string, { url: string; glow: string }> = {
  bamboo: { url: getRodAssetUrl("bamboo"),  glow: "drop-shadow(0 6px 14px rgba(0,0,0,0.45))" },
  carbon: { url: getRodAssetUrl("carbon"), glow: "drop-shadow(0 0 10px rgba(56,189,248,0.35)) drop-shadow(0 6px 14px rgba(0,0,0,0.5))" },
  titan:  { url: getRodAssetUrl("titan"),  glow: "drop-shadow(0 0 16px rgba(59,130,246,0.55)) drop-shadow(0 6px 14px rgba(0,0,0,0.5))" },
  mythic: { url: getRodAssetUrl("mythic"), glow: "drop-shadow(0 0 22px rgba(217,70,239,0.7)) drop-shadow(0 0 8px rgba(250,204,21,0.5))" },
};

// ── Rod tip anchor — where the fishing line should visually attach to each
// rod's tip, in the SAME 0–100 viewBox coordinate space as the line SVG.
// Computed from each rod sprite's actual tip pixel position, projected
// through the rod container's box (bottom-[12%] right-[-4%] h-58% w-55%)
// and its -12deg rotation around the bottom-right origin.
const ROD_TIP: Record<string, { x: number; y: number }> = {
  bamboo: { x: 89.8, y: 31.8 },
  carbon: { x: 90.4, y: 31.6 },
  titan:  { x: 82.7, y: 33.3 },
  mythic: { x: 84.6, y: 32.9 },
};

function getRodTip(rodId: string): { x: number; y: number } {
  return ROD_TIP[rodId] ?? ROD_TIP.bamboo;
}

// ── Bite style profiles ──────────────────────────────────────────────────────
type BiteStyle = "plunge" | "runner" | "tugger" | "combo";

const RARITY_BITE_STYLE: Record<Fish["rarity"], BiteStyle> = {
  Common:    "plunge",   // simple dip
  Uncommon:  "tugger",  // rhythmic repeated tugs with pause
  Rare:      "runner",  // fast lateral dash
  Epic:      "combo",   // runner then plunge
  Legendary: "combo",   // aggressive two-phase
};

// Bite window bonus per rarity (ms)
const RARITY_BITE_WINDOW_BONUS: Record<Fish["rarity"], number> = {
  Common:    350,
  Uncommon:  100,
  Rare:     -100,
  Epic:     -200,
  Legendary:-300,
};

// Per-rarity bite rhythm (how many bite-pulses during window)
const RARITY_BITE_PULSES: Record<Fish["rarity"], number> = {
  Common:    2,
  Uncommon:  3,
  Rare:      4,
  Epic:      5,
  Legendary: 6,
};

// ── Ripple descriptor ────────────────────────────────────────────────────────
interface RippleDesc {
  id: number;
  x: number;
  y: number;
  size: number;
  kind: "water" | "decoy" | "bite" | "bite-heavy" | "splash-ring";
  delay: number;
}

// ── Fish behavior descriptor (underwater movement hint) ──────────────────────
interface FishBehaviorEvent {
  type: "dash" | "pause" | "circle" | "surface";
  x: number;
  y: number;
  ts: number;
}

type Phase = "idle" | "casting" | "waiting" | "pre-bite" | "biting" | "reeling" | "result";

function pickFish(location: FishLocation, rareBoost: number, rarityBias: number): Fish {
  const pool = FISHES.filter((f) => f.location === location);
  const weighted = pool.map((f) => {
    const rankBoost = 1 + RARITY_RANK[f.rarity] * rarityBias * (rareBoost / 2);
    return { f, w: f.weight * rankBoost };
  });
  const total = weighted.reduce((a, b) => a + b.w, 0);
  let r = Math.random() * total;
  for (const { f, w } of weighted) {
    r -= w;
    if (r <= 0) return f;
  }
  return weighted[0].f;
}

// ── Rod class — now uses per-style animations ─────────────────────────────────
function getRodClass(phase: Phase, biteStyle: BiteStyle | null): string {
  if (phase === "casting")  return "animate-rod-cast";
  if (phase === "reeling")  return "animate-rod-reel";
  if (phase === "pre-bite") return "animate-rod-prebite";
  if (phase === "biting") {
    if (biteStyle === "runner") return "animate-rod-bite-runner";
    if (biteStyle === "tugger") return "animate-rod-bite-tugger";
    return "animate-rod-bite"; // plunge + combo default
  }
  // idle, waiting, result → gentle breathing idle animation
  return "animate-rod-idle";
}

// ── Bobber class — distinct per style ─────────────────────────────────────────
function getBobberClass(phase: Phase, biteStyle: BiteStyle | null): string {
  if (phase === "pre-bite")  return "animate-bob-nervous";
  if (phase === "biting") {
    if (biteStyle === "runner")  return "animate-bob-runner";
    if (biteStyle === "tugger")  return "animate-bob-tugger";
    if (biteStyle === "combo")   return "animate-bob-combo";
    return "animate-bob-plunge";
  }
  if (phase === "reeling") return "animate-tug";
  return "animate-bob";
}

// ── Line Y2 position — sync with fish pull ────────────────────────────────────
function getLineY2(phase: Phase, biteStyle: BiteStyle | null): number {
  if (phase === "reeling")  return 48;
  if (phase === "biting") {
    if (biteStyle === "runner") return 60;  // shallower — lateral drag
    if (biteStyle === "tugger") return 63;  // pulsing depth
    if (biteStyle === "combo")  return 64;  // deep combo
    return 65;                               // plunge — deepest
  }
  if (phase === "pre-bite") return 59;
  return 57;
}

// ── Surface wave lines generator ──────────────────────────────────────────────
interface WaveLine {
  id: number;
  top: number;    // % from top of water area
  width: number;  // % width
  left: number;   // %
  dur: number;    // seconds
  dir: "l" | "r";
  delay: number;
}

function genWaveLines(isSea: boolean): WaveLine[] {
  const count = isSea ? 7 : 5;
  return Array.from({ length: count }, (_, i) => ({
    id: i,
    top: 5 + i * (isSea ? 12 : 15) + Math.random() * 4,
    width: 15 + Math.random() * 25,
    left: 10 + Math.random() * 60,
    dur: (isSea ? 5 : 7) + Math.random() * 4,
    dir: i % 2 === 0 ? "l" : "r",
    delay: i * 0.7 + Math.random() * 1.5,
  }));
}

let rippleCounter = 0;

export function FishingArea({
  location,
  activeRodId,
  activeBaitId,
  baitCount,
  onCatch,
  onUseBait,
  wallet,
}: {
  location: FishLocation;
  activeRodId: string;
  activeBaitId: string | null;
  baitCount: number;
  onCatch: (fish: Fish) => void;
  onUseBait: () => void;
  wallet: string | null;
}) {
  const [phase, setPhase]           = useState<Phase>("idle");
  const [caughtFish, setCaughtFish] = useState<Fish | null>(null);
  const [missed, setMissed]         = useState<string | null>(null);
  const [precision, setPrecision]   = useState<number | null>(null);
  const [ripples, setRipples]       = useState<RippleDesc[]>([]);
  const [biteStyle, setBiteStyle]   = useState<BiteStyle | null>(null);
  const [fishBehavior, setFishBehavior] = useState<FishBehaviorEvent[]>([]);
  const [catchSplash, setCatchSplash]   = useState(false);
  // Bobber x — stable across renders
  const [bobberX] = useState(() => 46 + (Math.random() - 0.5) * 12);
  // Surface wave lines — stable per mount
  const [waveLines] = useState(() => genWaveLines(location === "sea"));

  const timersRef       = useRef<ReturnType<typeof setTimeout>[]>([]);
  const biteStartRef    = useRef<number>(0);
  const biteWindowRef   = useRef<number>(0);
  const earlyClickRef   = useRef<boolean>(false);
  const pendingFishRef  = useRef<Fish | null>(null);
  const decoyTimerRef   = useRef<ReturnType<typeof setInterval> | null>(null);
  const behaviorTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const rod  = useMemo(() => RODS.find((r) => r.id === activeRodId)!, [activeRodId]);
  const bait = useMemo(() => BAITS.find((b) => b.id === activeBaitId) ?? null, [activeBaitId]);

  useEffect(() => () => {
    timersRef.current.forEach(clearTimeout);
    if (decoyTimerRef.current)   clearInterval(decoyTimerRef.current);
    if (behaviorTimerRef.current) clearInterval(behaviorTimerRef.current);
  }, []);

  // ── Ripple helpers ──────────────────────────────────────────────────────────
  const addRipple = useCallback((
    kind: RippleDesc["kind"],
    x?: number,
    y?: number,
    extraSize?: number
  ) => {
    const id = ++rippleCounter;
    const rx = x ?? (28 + Math.random() * 44);
    const ry = y ?? (15 + Math.random() * 55);
    const baseSize =
      kind === "bite-heavy" ? 34 + Math.random() * 14 :
      kind === "bite"       ? 26 + Math.random() * 12 :
      kind === "decoy"      ? 12 + Math.random() * 10 :
      kind === "splash-ring"? 20 + Math.random() * 10 :
                              16 + Math.random() * 14;
    const size = baseSize + (extraSize ?? 0);
    const ttl =
      kind === "bite-heavy" ? 1100 :
      kind === "bite"       ? 1000 :
      kind === "decoy"      ? 3400 :
      kind === "splash-ring"? 700  :
                              2600;

    setRipples((prev) => [...prev.slice(-22), { id, x: rx, y: ry, size, kind, delay: 0 }]);
    timersRef.current.push(setTimeout(() => {
      setRipples((prev) => prev.filter((r) => r.id !== id));
    }, ttl));
  }, []);

  // Spawn 2-ring concentric ripple at same spot (more realistic water disturbance)
  const addConcentricRipples = useCallback((
    kind: RippleDesc["kind"],
    x: number,
    y: number
  ) => {
    addRipple(kind, x, y);
    timersRef.current.push(setTimeout(() => addRipple("water", x, y), 160));
    timersRef.current.push(setTimeout(() => addRipple("water", x + (Math.random()-0.5)*4, y), 340));
  }, [addRipple]);

  // Decoy ripples — ambient fish movement, clusters near bobber
  const startDecoyRipples = useCallback(() => {
    if (decoyTimerRef.current) clearInterval(decoyTimerRef.current);
    decoyTimerRef.current = setInterval(() => {
      const nearBobber = Math.random() > 0.3;
      const x = nearBobber
        ? bobberX + (Math.random() - 0.5) * 20
        : 12 + Math.random() * 76;
      const y = 12 + Math.random() * 65;
      addRipple("decoy", x, y);
      // Secondary inner ring for this decoy (fish trail feel)
      timersRef.current.push(setTimeout(() => {
        addRipple("decoy", x + (Math.random()-0.5)*6, y + (Math.random()-0.5)*4);
      }, 220 + Math.random() * 150));
    }, 800 + Math.random() * 700);
  }, [addRipple, bobberX]);

  const stopDecoyRipples = useCallback(() => {
    if (decoyTimerRef.current) { clearInterval(decoyTimerRef.current); decoyTimerRef.current = null; }
  }, []);

  // Fish underwater behavior events during waiting phase
  const startFishBehavior = useCallback(() => {
    if (behaviorTimerRef.current) clearInterval(behaviorTimerRef.current);
    behaviorTimerRef.current = setInterval(() => {
      const types: FishBehaviorEvent["type"][] = ["dash", "circle", "pause"];
      const type = types[Math.floor(Math.random() * types.length)];
      const event: FishBehaviorEvent = {
        type,
        x: 15 + Math.random() * 70,
        y: 30 + Math.random() * 55,
        ts: Date.now(),
      };
      setFishBehavior((prev) => [...prev.slice(-5), event]);
    }, 1800 + Math.random() * 1200);
  }, []);

  const stopFishBehavior = useCallback(() => {
    if (behaviorTimerRef.current) { clearInterval(behaviorTimerRef.current); behaviorTimerRef.current = null; }
    setFishBehavior([]);
  }, []);

  // ── Bite ripple sequence — synced to fish style and rarity ─────────────────
  const spawnBiteRipples = useCallback((
    fish: Fish,
    style: BiteStyle,
    windowMs: number
  ) => {
    const pulses = RARITY_BITE_PULSES[fish.rarity];
    const isHeavy = fish.rarity === "Legendary" || fish.rarity === "Epic";
    const interval = windowMs * 0.35 / pulses;

    for (let i = 0; i < pulses; i++) {
      timersRef.current.push(setTimeout(() => {
        const bx = bobberX + (style === "runner" ? (Math.random()-0.5)*18 : (Math.random()-0.5)*8);
        const by = 6 + Math.random() * 14;
        if (isHeavy) {
          addRipple("bite-heavy", bx, by);
          timersRef.current.push(setTimeout(() => addRipple("bite", bx + 3, by + 2), 80));
        } else {
          addRipple("bite", bx, by);
        }
        // Tugger and combo also produce trailing body ripples
        if (style === "tugger" || style === "combo") {
          timersRef.current.push(setTimeout(() => {
            addRipple("decoy", bobberX + (Math.random()-0.5)*14, 20 + Math.random()*20);
          }, 120));
        }
      }, i * interval));
    }
  }, [addRipple, bobberX]);

  // ── Timing constants ────────────────────────────────────────────────────────
  const speedFactor  = rod.speed / 3;
  const baseWaitMs   = 4500 + Math.random() * 6000;
  const waitMs       = baseWaitMs * speedFactor;
  const preBiteMs    = 650 + Math.random() * 350;

  // ── Reset ──────────────────────────────────────────────────────────────────
  const reset = (msg?: string) => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
    stopDecoyRipples();
    stopFishBehavior();
    setCatchSplash(false);
    setPhase("idle");
    setBiteStyle(null);
    pendingFishRef.current = null;
    if (msg) {
      setMissed(msg);
      timersRef.current.push(setTimeout(() => setMissed(null), 1900));
    }
  };

  // ── CAST ────────────────────────────────────────────────────────────────────
  const cast = () => {
    if (phase !== "idle" || !wallet || !bait || baitCount <= 0) return;
    onUseBait();
    setCaughtFish(null);
    setMissed(null);
    setPrecision(null);
    setCatchSplash(false);
    earlyClickRef.current = false;
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];

    setPhase("casting");

    // Cast entry: splash ring + spray particles at landing spot (~750ms)
    timersRef.current.push(setTimeout(() => {
      addRipple("splash-ring", bobberX, 8 + Math.random() * 10);
      // Staggered concentric ripple rings
      timersRef.current.push(setTimeout(() => addConcentricRipples("water", bobberX, 10 + Math.random()*8), 120));
      timersRef.current.push(setTimeout(() => addRipple("water", bobberX + (Math.random()-0.5)*7, 12), 300));
      timersRef.current.push(setTimeout(() => addRipple("water", bobberX + (Math.random()-0.5)*10, 9), 480));
    }, 740));

    timersRef.current.push(setTimeout(() => {
      setPhase("waiting");
      startDecoyRipples();
      startFishBehavior();
    }, 960));

    // Fish selection + pre-bite sequence
    timersRef.current.push(setTimeout(() => {
      const fish = pickFish(location, rod.rareBoost, bait?.rarityBias ?? 0);
      pendingFishRef.current = fish;
      const style = RARITY_BITE_STYLE[fish.rarity];
      setBiteStyle(style);
      stopFishBehavior();

      setPhase("pre-bite");
      // Cluster of approach ripples near bobber — fish approaching
      addConcentricRipples("water", bobberX, 12 + Math.random() * 8);
      timersRef.current.push(setTimeout(() => addRipple("decoy", bobberX + (Math.random()-0.5)*10, 18), 200));

      // Full bite after pre-bite window
      timersRef.current.push(setTimeout(() => {
        stopDecoyRipples();
        const biteWindowMs = Math.max(
          580,
          1100 + (4 - rod.speed) * 450 + RARITY_BITE_WINDOW_BONUS[fish.rarity]
        );
        biteStartRef.current  = performance.now();
        biteWindowRef.current = biteWindowMs;
        setPhase("biting");

        spawnBiteRipples(fish, style, biteWindowMs);

        // Auto-miss
        timersRef.current.push(setTimeout(() => {
          setPhase((p) => {
            if (p === "biting") {
              setMissed("Too slow — fish escaped! 💨");
              timersRef.current.push(setTimeout(() => setMissed(null), 1900));
              setBiteStyle(null);
              pendingFishRef.current = null;
              return "idle";
            }
            return p;
          });
        }, biteWindowMs));
      }, preBiteMs));
    }, 960 + waitMs));
  };

  // ── Early click ─────────────────────────────────────────────────────────────
  const handleEarly = () => {
    if (phase === "waiting" || phase === "casting") {
      earlyClickRef.current = true;
      setMissed("Spooked the fish! Wait for the bite. 🤫");
      timersRef.current.forEach(clearTimeout);
      timersRef.current = [];
      stopDecoyRipples();
      stopFishBehavior();
      timersRef.current.push(setTimeout(() => setMissed(null), 1900));
      setPhase("idle");
      setBiteStyle(null);
    }
  };

  // ── REEL ────────────────────────────────────────────────────────────────────
  const reel = () => {
    if (phase !== "biting") return;
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];

    const elapsed = performance.now() - biteStartRef.current;
    const window  = biteWindowRef.current;
    const t    = Math.max(0, Math.min(1, elapsed / window));
    const prec = 1 - Math.abs(t - 0.5) * 2;
    setPrecision(prec);

    setPhase("reeling");
    // Reel spray — water flying on hook-set
    addConcentricRipples("water", bobberX, 10 + Math.random() * 8);
    addRipple("bite", bobberX, 8);

    const base        = Math.max(0.1, Math.min(0.98, rod.catchRate + (bait?.bonus ?? 0)));
    const precisionMod = 0.35 + prec * 0.9;
    const successRate  = Math.max(0.05, Math.min(0.99, base * precisionMod));
    const success      = Math.random() < successRate;

    const reelMs = 800 + (rod.speed / 2) * 600;
    timersRef.current.push(setTimeout(() => {
      if (success && pendingFishRef.current) {
        const fish = pendingFishRef.current;
        setCaughtFish(fish);
        onCatch(fish);
        setCatchSplash(true);
        setPhase("result");
        timersRef.current.push(setTimeout(() => {
          setPhase("idle");
          setBiteStyle(null);
          setCatchSplash(false);
          pendingFishRef.current = null;
        }, 2900));
      } else {
        reset(prec < 0.25 ? "Bad timing! Line snapped. 🪝" : "Fish got away! 💨");
      }
    }, reelMs));
  };

  // ── Appearance helpers ──────────────────────────────────────────────────────
  const isSea = location === "sea";
  const waterGradient = isSea
    ? "from-ocean-shallow/60 via-ocean-mid to-ocean-deep"
    : "from-lake-shallow/60 via-lake-mid to-lake-deep";

  const lineY2      = getLineY2(phase, biteStyle);
  const showLine    = phase === "waiting" || phase === "pre-bite" || phase === "biting" || phase === "reeling";
  const showBobber  = showLine;
  const bobberClass = getBobberClass(phase, biteStyle);
  const rodClass    = getRodClass(phase, biteStyle);

  // Line tension animation
  const lineTensionAnim =
    phase === "reeling" ? "line-tension-heavy 0.32s ease-in-out infinite" :
    phase === "biting"  ? "line-tension-light 0.5s ease-in-out infinite"  : undefined;

  // Line x2 — runner uses CSS filter for lateral shake, not JS Date.now()
  const lineX2 = bobberX;

  // Bite window color intensity — rarity-based
  const biteBarColor =
    pendingFishRef.current?.rarity === "Legendary" ? "oklch(0.75 0.25 30 / 90%)" :
    pendingFishRef.current?.rarity === "Epic"       ? "oklch(0.72 0.22 280 / 90%)" :
    pendingFishRef.current?.rarity === "Rare"       ? "oklch(0.70 0.20 200 / 90%)" :
    "oklch(0.55 0.15 235 / 85%)";

  return (
    <div className="relative h-[480px] overflow-hidden rounded-3xl border border-border bg-gradient-to-b from-sky-300/30 via-sky-500/20 to-transparent shadow-2xl">

      {/* ── Sky ── */}
      <div className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-orange-300/40 via-pink-300/20 to-sky-400/30">
        <div className="animate-sun absolute right-10 top-8 text-6xl">
          {isSea ? "☀️" : "🌤️"}
        </div>
        <div className="animate-cloud absolute top-6 text-4xl opacity-80" style={{ animationDelay: "-20s" }}>☁️</div>
        <div className="animate-cloud absolute top-16 text-3xl opacity-60" style={{ animationDelay: "-45s" }}>☁️</div>
        {!isSea ? (
          <div className="absolute bottom-0 left-0 right-0 flex justify-around text-7xl opacity-70">
            <span>🏔️</span>
            <span className="text-8xl">🗻</span>
            <span>🌲</span>
          </div>
        ) : (
          <div className="absolute bottom-2 right-1/4 text-5xl opacity-60">🏝️</div>
        )}
      </div>

      {/* ── Fishing Line SVG ── */}
      {showLine && (() => {
        const tip = getRodTip(rod.id);
        return (
        <svg
          className="pointer-events-none absolute inset-0 z-20 h-full w-full"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
        >
          <defs>
            <linearGradient id="lineGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%"   stopColor="rgba(255,255,255,0.95)" />
              <stop offset="100%" stopColor="rgba(255,255,255,0.5)" />
            </linearGradient>
            {/* High-frequency turbulence for aggressive runners */}
            <filter id="lineShake">
              <feTurbulence type="turbulence" baseFrequency="0.75" numOctaves="3" result="noise" seed="5" />
              <feDisplacementMap in="SourceGraphic" in2="noise"
                scale={phase === "biting" && (biteStyle === "runner" || biteStyle === "combo") ? "0.5" : "0"} />
            </filter>
            {/* Subtle tension distortion for tugger */}
            <filter id="linePulse">
              <feTurbulence type="fractalNoise" baseFrequency="0.4" numOctaves="2" result="noise" seed="8" />
              <feDisplacementMap in="SourceGraphic" in2="noise"
                scale={phase === "biting" && biteStyle === "tugger" ? "0.3" : "0"} />
            </filter>
          </defs>
          <line
            x1={tip.x} y1={tip.y}
            x2={lineX2} y2={lineY2}
            stroke={rod.id === "mythic" ? "rgba(250,204,21,0.92)" : "url(#lineGrad)"}
            strokeWidth={
              phase === "reeling" ? "0.35" :
              phase === "biting"  ? "0.28" :
              "0.22"
            }
            strokeLinecap="round"
            strokeDasharray={
              phase === "reeling" ? "1.6 0.8" :
              phase === "biting"  ? "1.1 0.6" : undefined
            }
            style={{
              animation: lineTensionAnim,
              transition: "y2 0.12s cubic-bezier(0.25, 0.46, 0.45, 0.94), stroke-width 0.2s ease",
              filter:
                phase === "biting" && (biteStyle === "runner" || biteStyle === "combo")
                  ? "url(#lineShake)"
                : phase === "biting" && biteStyle === "tugger"
                  ? "url(#linePulse)"
                : undefined,
            }}
          />
          {/* Tip guide ring — anchors the line visually to the rod's eyelet */}
          <circle
            cx={tip.x} cy={tip.y} r="0.9"
            fill="none"
            stroke="rgba(255,255,255,0.85)"
            strokeWidth="0.35"
          />
          <circle
            cx={tip.x} cy={tip.y} r="0.32"
            fill="rgba(255,255,255,0.9)"
          />
        </svg>
        );
      })()}

      {/* ── Rod ── */}
      <div
        key={phase === "casting" ? "cast-anim" : "rod-static"}
        className={`pointer-events-none absolute bottom-[12%] right-[-4%] z-20 h-[58%] w-[55%] origin-bottom-right ${rodClass}`}
      >
        <img
          src={ROD_SKINS[rod.id]?.url}
          alt={rod.name}
          className="h-full w-full select-none object-contain"
          onError={(e) => {
            // Fallback to SVG if image fails to load
            const fallbackUrl = getRodAssetUrl(rod.id);
            if (e.currentTarget.src !== fallbackUrl) {
              e.currentTarget.src = fallbackUrl;
            }
          }}
          style={{
            filter: ROD_SKINS[rod.id]?.glow,
            transform: "rotate(-12deg)",
            transformOrigin: "bottom right",
          }}
        />
      </div>

      {/* ── Cast splash particles ── */}
      {phase === "casting" && (
        <div className="pointer-events-none absolute z-20" style={{ left: `${bobberX}%`, top: "55%" }}>
          {Array.from({ length: 14 }).map((_, i) => {
            const angle = (i / 14) * Math.PI - Math.PI / 2 + (Math.random() - 0.5) * 0.5;
            const dist  = 26 + Math.random() * 40;
            return (
              <span
                key={i}
                className="particle-splash"
                style={{
                  ["--dx" as string]: `${Math.cos(angle) * dist}px`,
                  ["--dy" as string]: `${-Math.abs(Math.sin(angle)) * dist * 0.9}px`,
                  animationDelay: `${0.5 + i * 0.02}s`,
                  width:  `${3 + Math.random() * 5}px`,
                  height: `${3 + Math.random() * 5}px`,
                }}
              />
            );
          })}
          {Array.from({ length: 8 }).map((_, i) => {
            const dx = (Math.random() - 0.5) * 55;
            return (
              <span
                key={`d${i}`}
                className="particle-drop"
                style={{
                  ["--dx" as string]: `${dx}px`,
                  ["--dy" as string]: `${-22 - Math.random() * 22}px`,
                  ["--ddx" as string]: `${dx * 0.35}px`,
                  animationDelay: `${0.54 + i * 0.028}s`,
                }}
              />
            );
          })}
        </div>
      )}

      {/* ── Catch burst + spray ── */}
      {phase === "result" && (
        <div className="pointer-events-none absolute left-1/2 top-1/2 z-30 -translate-x-1/2 -translate-y-1/2">
          {Array.from({ length: 18 }).map((_, i) => {
            const angle = (i / 18) * Math.PI * 2;
            return (
              <span
                key={i}
                className="particle-burst absolute h-1.5 w-1.5 rounded-full bg-gold shadow-[0_0_8px_var(--gold)]"
                style={{
                  transform: `translate(${Math.cos(angle) * 90}px, ${Math.sin(angle) * 90}px)`,
                  animationDelay: `${i * 0.02}s`,
                }}
              />
            );
          })}
        </div>
      )}

      {/* ── Catch spray — water splash on successful catch ── */}
      {catchSplash && (
        <div className="pointer-events-none absolute z-30" style={{ left: `${bobberX}%`, top: "55%" }}>
          {Array.from({ length: 10 }).map((_, i) => {
            const angle = (i / 10) * Math.PI - Math.PI / 2 + (Math.random() - 0.5) * 0.8;
            const dist  = 20 + Math.random() * 35;
            return (
              <span
                key={i}
                className="particle-catch-spray absolute"
                style={{
                  ["--dx" as string]: `${Math.cos(angle) * dist}px`,
                  ["--dy" as string]: `${-Math.abs(Math.sin(angle)) * dist}px`,
                  width:  `${3 + Math.random() * 4}px`,
                  height: `${3 + Math.random() * 4}px`,
                  animationDelay: `${i * 0.025}s`,
                }}
              />
            );
          })}
        </div>
      )}

      {/* ── Water area ── */}
      <div
        className={`water-shimmer absolute inset-x-0 bottom-0 top-[55%] bg-gradient-to-b ${waterGradient} ${isSea ? "animate-ocean-swell" : "animate-lake-surface"}`}
        style={{
          backgroundImage: `linear-gradient(110deg, transparent 40%, oklch(1 0 0 / 8%) 50%, transparent 60%), linear-gradient(to bottom, var(--${isSea ? "ocean-shallow" : "lake-shallow"}), var(--${isSea ? "ocean-deep" : "lake-deep"}))`,
        }}
      >
        {/* Surface wave strip */}
        <div className="absolute inset-x-0 top-0 h-3 animate-water-wave bg-white/20 [mask-image:radial-gradient(ellipse_at_center,black,transparent)]" />

        {/* Horizontal surface wave lines */}
        {waveLines.map((wl) => (
          <div
            key={wl.id}
            className={`wave-line ${wl.dir === "l" ? "wave-line-l" : "wave-line-r"}`}
            style={{
              top: `${wl.top}%`,
              left: `${wl.left}%`,
              width: `${wl.width}%`,
              ["--dur" as string]: `${wl.dur}s`,
              animationDelay: `${wl.delay}s`,
            }}
          />
        ))}

        {/* ── Ripple layer ── */}
        {ripples.map((r) => {
          const cls =
            r.kind === "bite-heavy"  ? "ripple-bite-heavy" :
            r.kind === "bite"        ? "ripple-bite"       :
            r.kind === "decoy"       ? "ripple-decoy"      :
            r.kind === "splash-ring" ? "ripple-splash-ring":
                                       "ripple-water";
          return (
            <span
              key={r.id}
              className={cls}
              style={{
                left:  `calc(${r.x}% - ${r.size / 2}px)`,
                top:   `calc(${r.y}% - ${r.size / 2}px)`,
                width:  `${r.size}px`,
                height: `${r.size}px`,
                animationDelay: `${r.delay}s`,
              }}
            />
          );
        })}

        {/* Fish underwater behavior indicators — subtle shimmer at behavior location */}
        {fishBehavior.slice(-2).map((ev) => (
          <div
            key={ev.ts}
            className="pointer-events-none absolute text-xs opacity-20"
            style={{ left: `${ev.x}%`, top: `${ev.y}%` }}
          >
            {ev.type === "dash"   ? "〰️" :
             ev.type === "circle" ? "🌀" : "·"}
          </div>
        ))}

        {/* ── Bobber ── */}
        {showBobber && (
          <div
            className="absolute top-0"
            style={{ left: `${bobberX}%`, transform: "translateX(-50%)" }}
          >
            <div className="mx-auto h-16 w-px bg-white/60" />
            <div className={`relative -mt-1 text-2xl ${bobberClass}`}>
              🔴
              {/* Bite concentric ripple rings — frequency and count scale with rarity */}
              {(phase === "biting" || phase === "pre-bite") && (() => {
                const rarity = pendingFishRef.current?.rarity ?? "Common";
                const ringCount = rarity === "Legendary" ? 4 : rarity === "Epic" ? 3 : 2;
                const dur = rarity === "Legendary" ? "0.6s" : rarity === "Rare" ? "0.78s" : "0.95s";
                return Array.from({ length: ringCount }).map((_, ri) => (
                  <span
                    key={ri}
                    className={rarity === "Legendary" || rarity === "Epic" ? "ripple-bite-heavy absolute -inset-3" : "ripple-bite absolute -inset-3"}
                    style={{ animationDuration: dur, animationDelay: `${ri * 0.28}s` }}
                  />
                ));
              })()}
              {/* Calm waiting ripple */}
              {phase === "waiting" && (
                <span className="ripple-water absolute -inset-2" style={{ animationDuration: "2.8s" }} />
              )}
            </div>
          </div>
        )}

        {/* Ambient underwater fish silhouettes */}
        <div className="pointer-events-none absolute inset-0 opacity-25">
          <div className="absolute left-10 top-1/2 animate-bob text-2xl">🐟</div>
          <div className="absolute right-16 top-2/3 animate-bob text-xl" style={{ animationDelay: "1.1s" }}>🐠</div>
          <div className="absolute left-1/3 bottom-6 animate-bob text-lg" style={{ animationDelay: "0.6s" }}>🐡</div>
          {isSea && <div className="absolute right-1/3 top-1/3 animate-bob text-sm" style={{ animationDelay: "1.8s" }}>🦈</div>}
        </div>
      </div>

      {/* ── Precision bite window meter ── */}
      {phase === "biting" && (
        <div
          className="animate-bite-window-enter absolute left-1/2 top-[58%] z-30 w-60"
          style={{ transform: "translateX(-50%)" }}
        >
          <div
            className="relative h-4 overflow-hidden rounded-full border border-white/40 bg-black/55 shadow-inner backdrop-blur"
            style={{ boxShadow: `0 0 20px 4px ${biteBarColor}` }}
          >
            {/* Danger zones */}
            <div className="absolute inset-y-0 left-0 w-[26%] bg-red-500/25" />
            <div className="absolute inset-y-0 right-0 w-[26%] bg-red-500/25" />
            {/* Good zone */}
            <div className="absolute inset-y-0 left-[26%] right-[26%] bg-yellow-400/25" />
            {/* Perfect zone — pulsing glow */}
            <div className="animate-perfect-zone absolute inset-y-0 left-[38%] right-[38%] rounded" style={{ background: biteBarColor }} />
            {/* Sweep indicator */}
            <div
              className="absolute inset-y-0 w-2 rounded-sm bg-white shadow-[0_0_12px_4px_rgba(255,255,255,0.95)]"
              style={{ animation: `precision-sweep ${biteWindowRef.current}ms linear forwards` }}
            />
          </div>
          {/* Bite style hint */}
          <p className="mt-1 text-center text-[10px] font-bold uppercase tracking-widest text-white drop-shadow">
            {biteStyle === "runner"  ? "⚡ Fast Runner — quick timing!" :
             biteStyle === "tugger" ? "🔁 Repeated Pull — wait for the peak!" :
             biteStyle === "combo"  ? "🌀 Combo Strike — hit during the plunge!" :
             "Pull in the green zone!"}
          </p>
        </div>
      )}

      {/* Pre-bite hint */}
      {phase === "pre-bite" && (
        <div className="absolute left-1/2 top-[62%] z-30 -translate-x-1/2 animate-pulse rounded-full bg-yellow-400/85 px-4 py-1 text-xs font-bold text-black shadow-lg">
          There's a bite… 🎣
        </div>
      )}

      {/* ── Result card ── */}
      {caughtFish && phase === "result" && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="animate-fish-pop relative rounded-2xl border border-primary/60 bg-card/95 p-8 text-center shadow-2xl">
            <div className="text-7xl">{caughtFish.emoji}</div>
            <div className="absolute -right-2 -top-2 animate-sparkle text-2xl">✨</div>
            <div className="absolute -left-2 top-4 animate-sparkle text-xl" style={{ animationDelay: "0.4s" }}>✨</div>
            <h3 className="mt-3 text-2xl font-bold">{caughtFish.name}</h3>
            <p className={`mt-1 text-sm font-semibold ${RARITY_COLORS[caughtFish.rarity]}`}>
              {caughtFish.rarity}
            </p>
            <p className="mt-3 text-3xl font-black text-gold">+{caughtFish.points} pts</p>
            {precision !== null && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                Precision: {Math.round(precision * 100)}%
                {precision > 0.8 ? " 🎯 Perfect!" : precision > 0.5 ? " 👍 Good" : ""}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Miss toast */}
      {missed && (
        <div className="absolute left-1/2 top-1/3 z-30 -translate-x-1/2 rounded-full bg-destructive/90 px-5 py-1.5 text-sm font-bold text-destructive-foreground shadow-lg">
          {missed}
        </div>
      )}

      {/* ── Bottom HUD ── */}
      <div className="absolute inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3 border-t border-border/50 bg-card/80 p-4 backdrop-blur">
        <div className="text-xs text-muted-foreground">
          <div className="font-semibold text-foreground">{rod.icon} {rod.name}</div>
          <div>
            {bait ? `${bait.icon} ${bait.name.split(" ")[0]} × ${baitCount}` : "No bait"}
          </div>
        </div>

        {phase === "biting" ? (
          <button
            onClick={reel}
            className="animate-tug rounded-full bg-destructive px-8 py-3 text-base font-bold text-destructive-foreground shadow-xl shadow-destructive/40"
          >
            REEL IT IN! 🎣
          </button>
        ) : phase === "pre-bite" ? (
          <button
            onClick={reel}
            className="animate-pulse rounded-full bg-yellow-500 px-8 py-3 text-base font-bold text-black shadow-xl"
          >
            Get ready… 🎣
          </button>
        ) : phase === "waiting" || phase === "casting" ? (
          <button
            onClick={handleEarly}
            className="rounded-full bg-muted px-8 py-3 text-base font-bold text-muted-foreground shadow"
          >
            {phase === "casting" ? "Casting…" : "Wait a minute! (don't tap!)"}
          </button>
        ) : (
          <button
            onClick={cast}
            disabled={phase !== "idle" || !wallet || !bait || baitCount <= 0}
            className="rounded-full bg-gradient-to-r from-primary to-gold px-8 py-3 text-base font-bold text-primary-foreground shadow-xl shadow-primary/30 transition hover:scale-105 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {!wallet
              ? "Connect Wallet"
              : !bait || baitCount <= 0
              ? "No Bait"
              : "Throw the Hook"}
          </button>
        )}

        <div className="text-right text-xs text-muted-foreground">
          <div>Catch rate</div>
          <div className="font-bold text-foreground">
            {Math.round((rod.catchRate + (bait?.bonus ?? 0)) * 100)}%
          </div>
        </div>
      </div>
    </div>
  );
}
