import React, { useState, useEffect, useRef, useCallback } from 'react';
import { MessageSquare, Cpu, CheckCircle2, Volume2, VolumeX, Mic, MicOff, Sparkles, X } from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';

export type ZeroActionState = 
  | 'spawn' 
  | 'greeting' 
  | 'listening' 
  | 'loading' 
  | 'processing' 
  | 'speaking' 
  | 'confused' 
  | 'waiting' 
  | 'updating' 
  | 'sleep' 
  | 'doneprocessing' 
  | 'despawning';

interface FloatingAvatarProps {
  currentAssistant: 'zero' | 'hermes' | 'deepai';
  isListening: boolean;
  isThinking: boolean;
  isSpeaking: boolean;
  speechOverride?: string | null;
  avatarCommand?: { type: 'fly_left' | 'fly_right' | 'fly_random' | 'sleep' | 'wake' | 'summon'; seq: number } | null;
  voiceReplyEnabled?: boolean;
  onToggleVoice?: () => void;
  onStopSpeaking?: () => void;
  onToggleVoiceReply?: () => void;
  onOpenChat: () => void;
  onAvatarInteract: (dialogue: string) => void;
  onToggleOverlayOnly?: (overlayOnly: boolean) => void;
  isOverlayOnly?: boolean;
}

// Transparent Image with High-Fidelity Flood-Fill Fallback
const SmartAvatarImage: React.FC<{
  src: string;
  fallbackJpg: string;
  alt: string;
  className?: string;
}> = ({ src, fallbackJpg, alt, className }) => {
  const [resolvedSrc, setResolvedSrc] = useState<string>(src);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
    // If it's a PNG, check if it loads directly
    if (src.endsWith('.png')) {
      const img = new Image();
      img.src = src;
      img.onload = () => {
        setResolvedSrc(src);
      };
      img.onerror = () => {
        // Fallback to JPG and perform canvas flood-fill from exterior corners
        setHasError(true);
        processJpgFallback(fallbackJpg);
      };
    } else {
      processJpgFallback(src);
    }
  }, [src, fallbackJpg]);

  // Exterior Flood-Fill to preserve white armor inside character
  const processJpgFallback = (jpgUrl: string) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = jpgUrl;
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.drawImage(img, 0, 0);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const { data, width, height } = imgData;

      // Queue-based BFS flood-fill from 4 outer corners
      const visited = new Uint8Array(width * height);
      const queue: number[] = [
        0, // top-left
        width - 1, // top-right
        (height - 1) * width, // bottom-left
        (height - 1) * width + (width - 1) // bottom-right
      ];

      for (const idx of queue) {
        visited[idx] = 1;
      }

      while (queue.length > 0) {
        const idx = queue.pop()!;
        const px = (idx % width);
        const py = Math.floor(idx / width);
        const dataOffset = idx * 4;

        const r = data[dataOffset];
        const g = data[dataOffset + 1];
        const b = data[dataOffset + 2];

        // If pixel is near-white background (color distance threshold)
        if (r > 220 && g > 220 && b > 220) {
          data[dataOffset + 3] = 0; // Transparent

          // Check 4 neighbors
          const neighbors = [
            px > 0 ? idx - 1 : -1,
            px < width - 1 ? idx + 1 : -1,
            py > 0 ? idx - width : -1,
            py < height - 1 ? idx + width : -1
          ];

          for (const n of neighbors) {
            if (n >= 0 && visited[n] === 0) {
              visited[n] = 1;
              queue.push(n);
            }
          }
        }
      }

      ctx.putImageData(imgData, 0, 0);
      setResolvedSrc(canvas.toDataURL('image/png'));
    };
  };

  return (
    <img 
      src={resolvedSrc} 
      alt={alt} 
      className={className} 
      referrerPolicy="no-referrer" 
    />
  );
};

export const FloatingAvatar: React.FC<FloatingAvatarProps> = ({ 
  currentAssistant, 
  isListening, 
  isThinking,
  isSpeaking,
  speechOverride,
  avatarCommand,
  voiceReplyEnabled = true,
  onToggleVoice,
  onStopSpeaking,
  onToggleVoiceReply,
  onOpenChat,
  onAvatarInteract,
  onToggleOverlayOnly,
  isOverlayOnly = false
}) => {
  // Motion & Waypoint Physics
  const [pos, setPos] = useState({ x: window.innerWidth - 220, y: window.innerHeight - 260 });
  const [targetPos, setTargetPos] = useState({ x: window.innerWidth - 220, y: window.innerHeight - 260 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [facingLeft, setFacingLeft] = useState(false);
  const [bankingAngle, setBankingAngle] = useState(0);

  // State Machine & Dialogue
  const [actionState, setActionState] = useState<ZeroActionState>('spawn');
  const [speechBubble, setSpeechBubble] = useState<string | null>("ZERO Online! Siap melayang di layarmu.");
  const [showMenu, setShowMenu] = useState(false);
  const [isHovered, setIsHovered] = useState(false);

  // Double-Buffer Crossfade Layer
  const [currentDisplaySrc, setCurrentDisplaySrc] = useState<string>('/assets/aistudio/zero-spawn_5d285087.png');
  const [previousDisplaySrc, setPreviousDisplaySrc] = useState<string | null>(null);
  const [isCrossfading, setIsCrossfading] = useState(false);

  // 3D Perspective Rotation
  const [rotation, setRotation] = useState({ x: 0, y: 0 });
  const avatarRef = useRef<HTMLDivElement>(null);
  const wasThinkingRef = useRef(isThinking);

  // Asset Maps (PNG prioritized with JPG fallback)
  const avatarPngMap: Record<ZeroActionState, string> = {
    spawn: '/assets/aistudio/zero-spawn_5d285087.png',
    greeting: '/assets/aistudio/zero-greeting_ef4c8ccc.png',
    listening: '/assets/aistudio/zero-listening_ac105d3a.png',
    loading: '/assets/aistudio/zero-loading_dfc13b68.png',
    processing: '/assets/aistudio/zero-processing_201831ad.png',
    speaking: '/assets/aistudio/zero-speaking_answering_acb865a5.png',
    confused: '/assets/aistudio/zero-not_understanding_223bc32b.png',
    waiting: '/assets/aistudio/zero-waitingrespon_0cf97f9c.png',
    updating: '/assets/aistudio/zero-update_maintening_bcb3093d.png',
    sleep: '/assets/aistudio/zero-sleep_798a2352.png',
    doneprocessing: '/assets/aistudio/zero-greeting_ef4c8ccc.png',
    despawning: '/assets/aistudio/zero-spawn_5d285087.png'
  };

  const avatarJpgMap: Record<ZeroActionState, string> = {
    spawn: '/assets/aistudio/zero-spawn_5d285087.jpg',
    greeting: '/assets/aistudio/zero-greeting_ef4c8ccc.jpg',
    listening: '/assets/aistudio/zero-listening_ac105d3a.jpg',
    loading: '/assets/aistudio/zero-loading_dfc13b68.jpg',
    processing: '/assets/aistudio/zero-processing_201831ad.jpg',
    speaking: '/assets/aistudio/zero-speaking_answering_acb865a5.jpg',
    confused: '/assets/aistudio/zero-not_understanding_223bc32b.jpg',
    waiting: '/assets/aistudio/zero-waitingrespon_0cf97f9c.jpg',
    updating: '/assets/aistudio/zero-update_maintening_bcb3093d.jpg',
    sleep: '/assets/aistudio/zero-sleep_798a2352.jpg',
    doneprocessing: '/assets/aistudio/zero-greeting_ef4c8ccc.jpg',
    despawning: '/assets/aistudio/zero-spawn_5d285087.jpg'
  };

  // Safe Tauri Selective Click-Through Controller
  const setTauriClickThrough = useCallback(async (ignoreCursor: boolean) => {
    try {
      if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
        const win = getCurrentWindow();
        await win.setIgnoreCursorEvents(ignoreCursor);
      }
    } catch {
      // In web browser dev mode, ignore safely
    }
  }, []);

  // Update Crossfade Layer when State changes
  const switchStateWithCrossfade = useCallback((newState: ZeroActionState) => {
    const nextPng = avatarPngMap[newState];
    if (nextPng === currentDisplaySrc) {
      setActionState(newState);
      return;
    }

    setPreviousDisplaySrc(currentDisplaySrc);
    setCurrentDisplaySrc(nextPng);
    setActionState(newState);
    setIsCrossfading(true);

    setTimeout(() => {
      setPreviousDisplaySrc(null);
      setIsCrossfading(false);
    }, 260);
  }, [currentDisplaySrc, avatarPngMap]);

  // Automatic Lifecycle Transitions (spawn -> greeting)
  useEffect(() => {
    const spawnTimer = setTimeout(() => {
      switchStateWithCrossfade('greeting');
    }, 1500);
    return () => clearTimeout(spawnTimer);
  }, []);

  // React to Prop State changes (listening, thinking, speaking, doneprocessing)
  useEffect(() => {
    const prevThinking = wasThinkingRef.current;
    wasThinkingRef.current = isThinking;

    if (isListening) {
      switchStateWithCrossfade('listening');
      setSpeechBubble("Mendengarkan instruksi suara Anda...");
    } else if (isThinking) {
      switchStateWithCrossfade('processing');
      setSpeechBubble("ZERO sedang mengklasifikasi & memproses tugas...");
    } else if (isSpeaking) {
      switchStateWithCrossfade('speaking');
      setSpeechBubble(speechOverride || "Berbicara dengan suara...");
    } else if (prevThinking && !isThinking) {
      // Transition from thinking to doneprocessing for 1.8 seconds
      switchStateWithCrossfade('doneprocessing');
      setSpeechBubble(speechOverride || "Tugas selesai dieksekusi!");
      const doneTimer = setTimeout(() => {
        switchStateWithCrossfade('waiting');
      }, 1800);
      return () => clearTimeout(doneTimer);
    }
  }, [isListening, isThinking, isSpeaking, speechOverride, switchStateWithCrossfade]);

  // Execute Spatial Voice Commands from User Speech
  useEffect(() => {
    if (!avatarCommand) return;
    const margin = 100;
    if (avatarCommand.type === 'fly_left') {
      setTargetPos(prev => ({ x: margin, y: prev.y }));
      setSpeechBubble("Meluncur ke sisi kiri layar!");
    } else if (avatarCommand.type === 'fly_right') {
      setTargetPos(prev => ({ x: Math.max(margin, window.innerWidth - 260), y: prev.y }));
      setSpeechBubble("Meluncur ke sisi kanan layar!");
    } else if (avatarCommand.type === 'fly_random') {
      setTargetPos({
        x: margin + Math.random() * (window.innerWidth - margin * 2),
        y: margin + Math.random() * (window.innerHeight - margin * 2)
      });
      setSpeechBubble("Terbang ke koordinat baru!");
    } else if (avatarCommand.type === 'sleep') {
      switchStateWithCrossfade('sleep');
      setSpeechBubble("Zzz... ZERO masuk mode tidur.");
    } else if (avatarCommand.type === 'wake') {
      switchStateWithCrossfade('greeting');
      setSpeechBubble("ZERO bangun dan siap menerima perintah!");
    } else if (avatarCommand.type === 'summon') {
      setTargetPos({
        x: Math.max(margin, window.innerWidth / 2 - 88),
        y: Math.max(margin, window.innerHeight / 2 - 88)
      });
      switchStateWithCrossfade('greeting');
      setSpeechBubble("ZERO hadir di desktop Anda!");
    }
  }, [avatarCommand, switchStateWithCrossfade]);

  // Listen for Tauri zero://summon-avatar event
  useEffect(() => {
    let unlisten: (() => void) | null = null;
    if (typeof window !== 'undefined' && (window as any).__TAURI_INTERNALS__) {
      import('@tauri-apps/api/event').then(({ listen }) => {
        listen('zero://summon-avatar', () => {
          const margin = 100;
          setTargetPos({
            x: Math.max(margin, window.innerWidth / 2 - 88),
            y: Math.max(margin, window.innerHeight / 2 - 88)
          });
          switchStateWithCrossfade('greeting');
          setSpeechBubble("ZERO hadir dipanggil ke layar Anda!");
        }).then(u => { unlisten = u; });
      }).catch(() => {});
    }
    return () => {
      if (unlisten) unlisten();
    };
  }, [switchStateWithCrossfade]);

  // Idle Sleep Timer (45s of user inactivity)
  useEffect(() => {
    let idleTimeout: any;

    const resetIdleTimer = () => {
      if (actionState === 'sleep') {
        switchStateWithCrossfade('greeting');
        setSpeechBubble("ZERO kembali terjaga!");
      }
      clearTimeout(idleTimeout);
      idleTimeout = setTimeout(() => {
        if (!isListening && !isThinking && !isSpeaking && actionState !== 'despawning') {
          switchStateWithCrossfade('sleep');
          setSpeechBubble("Zzz... ZERO standby mode...");
        }
      }, 45000);
    };

    window.addEventListener('mousemove', resetIdleTimer);
    window.addEventListener('keydown', resetIdleTimer);
    resetIdleTimer();

    return () => {
      clearTimeout(idleTimeout);
      window.removeEventListener('mousemove', resetIdleTimer);
      window.removeEventListener('keydown', resetIdleTimer);
    };
  }, [actionState, isListening, isThinking, isSpeaking, switchStateWithCrossfade]);

  // Waypoint Autonomous Flight Target Generator
  useEffect(() => {
    const waypointInterval = setInterval(() => {
      if (!isDragging && actionState !== 'sleep' && actionState !== 'despawning') {
        const margin = 120;
        const randomX = margin + Math.random() * (window.innerWidth - margin * 2);
        const randomY = margin + Math.random() * (window.innerHeight - margin * 2);
        setTargetPos({ x: randomX, y: randomY });
      }
    }, 7000);

    return () => clearInterval(waypointInterval);
  }, [isDragging, actionState]);

  // Smooth Lerp Physics & Banking Movement Loop
  useEffect(() => {
    let animationFrameId: number;
    let lastUpdate = 0;

    const updatePhysics = (timestamp: number) => {
      animationFrameId = requestAnimationFrame(updatePhysics);
      if (timestamp - lastUpdate < 1000 / 30) return;
      lastUpdate = timestamp;

      if (!isDragging && actionState !== 'despawning') {
        setPos(current => {
          const dx = targetPos.x - current.x;
          const dy = targetPos.y - current.y;

          if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
            setFacingLeft(currentFacing => currentFacing === (dx < 0) ? currentFacing : dx < 0);
            // Banking tilt calculation (-15deg to +15deg)
            const targetBank = Math.max(-15, Math.min(15, dx * 0.08));
            setBankingAngle(prev => {
              const next = prev + (targetBank - prev) * 0.1;
              return Math.abs(next - prev) < 0.1 ? prev : next;
            });
            return {
              x: current.x + dx * 0.04,
              y: current.y + dy * 0.04
            };
          } else {
            setBankingAngle(prev => Math.abs(prev) < 0.1 ? 0 : prev * 0.9);
            return current;
          }
        });
      }
    };

    animationFrameId = requestAnimationFrame(updatePhysics);
    return () => cancelAnimationFrame(animationFrameId);
  }, [isDragging, targetPos, actionState]);

  // Click-Through Hover Handling
  const handleMouseEnter = () => {
    setIsHovered(true);
    if (isOverlayOnly) {
      setTauriClickThrough(false);
    }
  };

  const handleMouseLeave = () => {
    setIsHovered(false);
    if (isOverlayOnly && !isDragging) {
      setTauriClickThrough(true);
    }
  };

  // Drag-and-Drop Interaction
  const handleMouseDown = (e: React.MouseEvent) => {
    setIsDragging(true);
    if (isOverlayOnly) {
      setTauriClickThrough(false);
    }
    setDragOffset({
      x: e.clientX - pos.x,
      y: e.clientY - pos.y
    });
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (isDragging) {
      const newX = e.clientX - dragOffset.x;
      const newY = e.clientY - dragOffset.y;
      setPos({ x: newX, y: newY });
      setTargetPos({ x: newX, y: newY });
    }

    if (avatarRef.current) {
      const rect = avatarRef.current.getBoundingClientRect();
      const x = e.clientX - rect.left - rect.width / 2;
      const y = e.clientY - rect.top - rect.height / 2;
      setRotation({
        x: (-y / 15),
        y: (x / 15)
      });
    }
  };

  const handleMouseUp = () => {
    setIsDragging(false);
    if (isOverlayOnly && !isHovered) {
      setTauriClickThrough(true);
    }
  };

  const handleAvatarClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const cycleActions: ZeroActionState[] = ['greeting', 'loading', 'confused', 'processing', 'speaking', 'waiting', 'updating'];
    const randomAction = cycleActions[Math.floor(Math.random() * cycleActions.length)];
    switchStateWithCrossfade(randomAction);

    const dialogues: Partial<Record<ZeroActionState, string>> = {
      greeting: "ZERO siap meluncur! Semua akses laptop aman terkendali.",
      loading: "Memuat modul penerbangan berkecepatan tinggi...",
      confused: "Hmm? Mau buka aplikasi apa Bos?",
      processing: "Menganalisis sistem menggunakan AI Gemini...",
      speaking: "Aku mendengarkanmu dengan sangat jelas!",
      waiting: "Patroli desktop Windows aktif.",
      updating: "Memperbarui protokol keamanan Tauri overlay..."
    };

    const text = dialogues[randomAction] || "ZERO siap!";
    setSpeechBubble(text);
    onAvatarInteract(text);
    setShowMenu(prev => !prev);
  };

  const triggerDespawn = () => {
    switchStateWithCrossfade('despawning');
    setSpeechBubble("Sampai jumpa Bos!");
    setShowMenu(false);
    setTimeout(() => {
      // Re-spawn after 4 seconds for preview convenience
      setTimeout(() => {
        switchStateWithCrossfade('spawn');
      }, 4000);
    }, 600);
  };

  return (
    <div
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      style={{ 
        left: `${pos.x}px`, 
        top: `${pos.y}px`
      }}
      className={`fixed z-50 select-none animate-zero-float ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
    >
      {/* Speech Bubble Popup */}
      {speechBubble && actionState !== 'despawning' && (
        <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-72 p-3.5 rounded-2xl bg-slate-900/95 border border-cyan-400/60 shadow-[0_0_30px_rgba(6,182,212,0.4)] text-xs text-white font-mono text-center pointer-events-auto backdrop-blur-md animate-fade-in">
          <div className="relative">
            <span className="text-cyan-400 font-bold block mb-1">ZERO // {actionState.toUpperCase()}</span>
            {speechBubble}
            <button 
              onClick={(e) => {
                e.stopPropagation();
                setSpeechBubble(null);
              }} 
              className="absolute -top-2 -right-2 text-slate-400 hover:text-white text-[10px] bg-slate-800 px-1.5 py-0.5 rounded-full"
            >
              ✕
            </button>
          </div>
          <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-2 h-2 bg-slate-900 border-r border-b border-cyan-400/60 rotate-45"></div>
        </div>
      )}

      {/* Living Robot Flying Container */}
      <div 
        ref={avatarRef}
        onMouseDown={handleMouseDown}
        onClick={handleAvatarClick}
        style={{
          transform: `perspective(800px) rotateX(${rotation.x}deg) rotateY(${rotation.y}deg) rotateZ(${bankingAngle}deg) scaleX(${facingLeft ? -1 : 1})`,
          transformStyle: 'preserve-3d'
        }}
        className={`relative w-44 h-44 flex items-center justify-center transition-transform duration-150 ease-out group ${
          actionState === 'spawn' ? 'animate-zero-spawn' : 
          actionState === 'despawning' ? 'animate-zero-despawn' : ''
        }`}
      >
        {/* Soft Jet Engine / Thruster Glow */}
        <div className="absolute -bottom-3 w-20 h-5 bg-cyan-400/40 blur-lg rounded-full animate-pulse pointer-events-none"></div>

        {/* Dynamic Holographic Rings & State Auras */}
        {actionState === 'listening' && (
          <div className="absolute inset-0 rounded-full border-2 border-cyan-400 animate-ping opacity-75 pointer-events-none"></div>
        )}

        {(actionState === 'speaking' || isSpeaking) && (
          <>
            <div className="absolute inset-0 rounded-full border-2 border-emerald-400/70 animate-ping pointer-events-none" style={{ animationDuration: '1.2s' }}></div>
            <div className="absolute -bottom-6 flex items-center gap-1 bg-slate-900/90 border border-emerald-400/50 px-2.5 py-0.5 rounded-full text-[10px] font-mono text-emerald-300 shadow-lg pointer-events-none">
              <Volume2 className="w-3 h-3 animate-pulse" /> SPEAKING
            </div>
          </>
        )}

        {actionState === 'processing' && (
          <div className="absolute inset-1 rounded-full border border-purple-500/50 animate-spin pointer-events-none" style={{ animationDuration: '4s' }}></div>
        )}

        {actionState === 'doneprocessing' && (
          <div className="absolute -top-4 bg-emerald-500/90 text-slate-950 font-bold text-[10px] px-2.5 py-0.5 rounded-full flex items-center gap-1 shadow-lg animate-bounce z-20 pointer-events-none">
            <CheckCircle2 className="w-3 h-3 text-slate-950" /> COMPLETED
          </div>
        )}

        {actionState === 'sleep' && (
          <div className="absolute -top-6 -right-2 text-cyan-300 font-mono text-xs font-bold animate-bounce pointer-events-none">
            Zzz...
          </div>
        )}

        {/* Ambient Orbiting Circuit Rings */}
        <div className="absolute inset-2 rounded-full border border-cyan-500/30 animate-spin pointer-events-none" style={{ animationDuration: '14s' }}></div>
        <div className="absolute inset-6 rounded-full border border-blue-400/20 animate-spin pointer-events-none" style={{ animationDuration: '8s', animationDirection: 'reverse' }}></div>

        {/* Double-Buffer Layer Crossfade Container */}
        <div className="relative w-full h-full flex items-center justify-center">
          {/* Previous Image Layer (Fades Out) */}
          {previousDisplaySrc && (
            <div className={`absolute inset-0 transition-opacity duration-250 ease-in-out ${isCrossfading ? 'opacity-0' : 'opacity-100'}`}>
              <SmartAvatarImage 
                src={previousDisplaySrc} 
                fallbackJpg={avatarJpgMap[actionState]}
                alt="ZERO Previous" 
                className="w-full h-full object-contain pointer-events-none filter drop-shadow-[0_20px_30px_rgba(6,182,212,0.6)] scale-125"
              />
            </div>
          )}

          {/* Current Image Layer (Fades In) */}
          <div className={`w-full h-full transition-opacity duration-250 ease-in-out ${isCrossfading ? 'opacity-100' : 'opacity-100'}`}>
            <SmartAvatarImage 
              src={currentDisplaySrc} 
              fallbackJpg={avatarJpgMap[actionState]}
              alt={`ZERO - ${actionState}`} 
              className="w-full h-full object-contain pointer-events-none filter drop-shadow-[0_20px_30px_rgba(6,182,212,0.6)] scale-125"
            />
          </div>
        </div>

        {/* Quick Actions Menu when clicked */}
        {showMenu && (
          <div 
            style={{ transform: `scaleX(${facingLeft ? -1 : 1})` }}
            className="absolute left-44 top-0 bg-slate-900/95 border border-cyan-500/50 rounded-2xl p-2.5 shadow-[0_0_25px_rgba(6,182,212,0.3)] flex flex-col gap-2 w-56 z-50 pointer-events-auto backdrop-blur-md"
          >
            <div className="text-[10px] font-mono text-cyan-400 px-2 py-1 border-b border-slate-800 flex items-center justify-between">
              <span>ZERO ASSISTANT ACTION</span>
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            </div>

            <button 
              onClick={(e) => {
                e.stopPropagation();
                onOpenChat();
                setShowMenu(false);
              }}
              className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800 rounded-xl transition-colors text-left"
            >
              <MessageSquare className="w-3.5 h-3.5 text-cyan-400" /> Buka Command Center
            </button>

            {onToggleVoice && (
              <button 
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleVoice();
                  setShowMenu(false);
                }}
                className={`flex items-center gap-2 px-2.5 py-1.5 text-xs rounded-xl transition-colors text-left ${
                  isListening ? 'bg-red-500/20 text-red-300' : 'text-emerald-300 hover:bg-slate-800'
                }`}
              >
                {isListening ? <MicOff className="w-3.5 h-3.5 text-red-400" /> : <Mic className="w-3.5 h-3.5 text-emerald-400" />}
                {isListening ? 'Stop Mendengarkan' : 'Bicara dengan ZERO (Mic)'}
              </button>
            )}

            {isSpeaking && onStopSpeaking && (
              <button 
                onClick={(e) => {
                  e.stopPropagation();
                  onStopSpeaking();
                  setShowMenu(false);
                }}
                className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-amber-300 hover:bg-slate-800 rounded-xl transition-colors text-left"
              >
                <VolumeX className="w-3.5 h-3.5 text-amber-400" /> Hentikan Suara ZERO
              </button>
            )}

            {onToggleVoiceReply && (
              <button 
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleVoiceReply();
                }}
                className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800 rounded-xl transition-colors text-left"
              >
                {voiceReplyEnabled ? <Volume2 className="w-3.5 h-3.5 text-cyan-400" /> : <VolumeX className="w-3.5 h-3.5 text-slate-500" />}
                Balasan Suara: {voiceReplyEnabled ? 'AKTIF' : 'BISU'}
              </button>
            )}

            {onToggleOverlayOnly && (
              <button 
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleOverlayOnly(!isOverlayOnly);
                  setShowMenu(false);
                }}
                className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-cyan-300 hover:bg-slate-800 rounded-xl transition-colors text-left"
              >
                <Sparkles className="w-3.5 h-3.5 text-cyan-400" /> {isOverlayOnly ? 'Tampilkan Workspace' : 'Mode Overlay Transparan'}
              </button>
            )}

            <button 
              onClick={(e) => {
                e.stopPropagation();
                const margin = 100;
                setTargetPos({
                  x: margin + Math.random() * (window.innerWidth - margin * 2),
                  y: margin + Math.random() * (window.innerHeight - margin * 2)
                });
                setSpeechBubble("Melesat ke koordinat baru!");
                setShowMenu(false);
              }}
              className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800 rounded-xl transition-colors text-left"
            >
              <Cpu className="w-3.5 h-3.5 text-purple-400" /> Pindahkan Tujuan Terbang
            </button>

            <button 
              onClick={(e) => {
                e.stopPropagation();
                triggerDespawn();
              }}
              className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-950/40 rounded-xl transition-colors text-left"
            >
              <X className="w-3.5 h-3.5 text-rose-400" /> Sembunyikan ZERO (Despawn)
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
