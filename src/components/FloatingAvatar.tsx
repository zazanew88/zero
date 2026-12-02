import React, { useState, useEffect, useRef } from 'react';
import { MessageSquare, Smile, Cpu } from 'lucide-react';

interface TransparentAvatarImageProps {
  src: string;
  alt: string;
  className?: string;
}

const TransparentAvatarImage: React.FC<TransparentAvatarImageProps> = ({ src, alt, className }) => {
  const [transparentSrc, setTransparentSrc] = useState<string>(src);

  useEffect(() => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = src;
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width * 2;
      canvas.height = img.height * 2;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = imgData.data;
      
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        if (r > 240 && g > 240 && b > 240) {
          data[i + 3] = 0;
        }
      }
      ctx.putImageData(imgData, 0, 0);
      setTransparentSrc(canvas.toDataURL('image/png'));
    };
  }, [src]);

  return <img src={transparentSrc} alt={alt} className={className} referrerPolicy="no-referrer" />;
};

interface FloatingAvatarProps {
  currentAssistant: 'zero' | 'hermes' | 'deepai';
  isListening: boolean;
  isThinking: boolean;
  isSpeaking: boolean;
  onOpenChat: () => void;
  onAvatarInteract: (dialogue: string) => void;
}

export const FloatingAvatar: React.FC<FloatingAvatarProps> = ({ 
  currentAssistant, 
  isListening, 
  isThinking,
  isSpeaking,
  onOpenChat,
  onAvatarInteract 
}) => {
  // Smooth Anime Floating Physics & Waypoint Target
  const [pos, setPos] = useState({ x: window.innerWidth - 220, y: window.innerHeight - 260 });
  const [targetPos, setTargetPos] = useState({ x: window.innerWidth - 220, y: window.innerHeight - 260 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [facingLeft, setFacingLeft] = useState(false);
  const [bobOffset, setBobOffset] = useState(0);

  const [actionState, setActionState] = useState<'spawn' | 'greeting' | 'listening' | 'sleep' | 'loading' | 'confused' | 'processing' | 'speaking' | 'waiting' | 'updating'>('spawn');
  const [speechBubble, setSpeechBubble] = useState<string | null>("Halo Bos! ZERO siap terbang bebas menemanimu!");
  const [showMenu, setShowMenu] = useState(false);

  // 3D Tilt rotation
  const [rotation, setRotation] = useState({ x: 0, y: 0 });
  const avatarRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef(0);

  // Image assets mapping
  const avatarImages = {
    spawn: '/assets/aistudio/zero-spawn_5d285087.jpg',
    greeting: '/assets/aistudio/zero-greeting_ef4c8ccc.jpg',
    listening: '/assets/aistudio/zero-listening_ac105d3a.jpg',
    sleep: '/assets/aistudio/zero-sleep_798a2352.jpg',
    loading: '/assets/aistudio/zero-loading_dfc13b68.jpg',
    confused: '/assets/aistudio/zero-not_understanding_223bc32b.jpg',
    processing: '/assets/aistudio/zero-processing_201831ad.jpg',
    speaking: '/assets/aistudio/zero-speaking_answering_acb865a5.jpg',
    waiting: '/assets/aistudio/zero-waitingrespon_0cf97f9c.jpg',
    updating: '/assets/aistudio/zero-update_maintening_bcb3093d.jpg'
  };

  // Sync action state with props
  useEffect(() => {
    if (isListening) {
      setActionState('listening');
      setSpeechBubble("Mendengarkan perintah suara Anda...");
    } else if (isThinking) {
      setActionState('processing');
      setSpeechBubble("ZERO sedang memproses logika...");
    } else if (isSpeaking) {
      setActionState('speaking');
      setSpeechBubble("Menjawab pertanyaan Anda...");
    }
  }, [isListening, isThinking, isSpeaking]);

  // Pick new random waypoint targets periodically for natural anime floating
  useEffect(() => {
    const waypointInterval = setInterval(() => {
      if (!isDragging) {
        const margin = 120;
        const randomX = margin + Math.random() * (window.innerWidth - margin * 2);
        const randomY = margin + Math.random() * (window.innerHeight - margin * 2);
        setTargetPos({ x: randomX, y: randomY });
      }
    }, 7000);

    return () => clearInterval(waypointInterval);
  }, [isDragging]);

  // Smooth Interpolation (Lerp) & Sine Wave Breathing Animation Frame Loop
  useEffect(() => {
    let animationFrameId: number;

    const updatePhysics = () => {
      timeRef.current += 0.04;
      // Sine wave vertical bobbing for natural floating weight
      const sineBob = Math.sin(timeRef.current * 1.5) * 10;
      setBobOffset(sineBob);

      if (!isDragging) {
        setPos(current => {
          // Smooth lerp towards targetPos
          const dx = targetPos.x - current.x;
          const dy = targetPos.y - current.y;
          
          if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
            setFacingLeft(dx < 0);
          }

          return {
            x: current.x + dx * 0.04,
            y: current.y + dy * 0.04
          };
        });
      }

      animationFrameId = requestAnimationFrame(updatePhysics);
    };

    animationFrameId = requestAnimationFrame(updatePhysics);
    return () => cancelAnimationFrame(animationFrameId);
  }, [isDragging, targetPos]);

  const handleMouseDown = (e: React.MouseEvent) => {
    setIsDragging(true);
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
  };

  const handleMouseLeave = () => {
    setRotation({ x: 0, y: 0 });
  };

  const handleAvatarClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    const actions: Array<keyof typeof avatarImages> = ['greeting', 'loading', 'confused', 'processing', 'speaking', 'waiting', 'updating'];
    const randomAction = actions[Math.floor(Math.random() * actions.length)];
    setActionState(randomAction);

    const dialogues: Record<string, string> = {
      spawn: "ZERO melayang bebas! Siap menerima instruksi.",
      greeting: "Halo Bos! Ada yang bisa kubantu?",
      listening: "Mendengarkan...",
      sleep: "Zzz... melayang dalam mimpi...",
      loading: "Menyesuaikan posisi terbang...",
      confused: "Eh? Maksudnya gimana Bos?",
      processing: "Menghitung lintasan optimal...",
      speaking: "Suara jernih dan stabil!",
      waiting: "Patroli layar aktif...",
      updating: "Pembaruan aerodinamika roket..."
    };

    const text = dialogues[randomAction];
    setSpeechBubble(text);
    onAvatarInteract(text);
    setShowMenu(prev => !prev);
  };

  return (
    <div
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseLeave}
      style={{ 
        left: `${pos.x}px`, 
        top: `${pos.y + bobOffset}px` 
      }}
      className="fixed z-50 cursor-grab active:cursor-grabbing select-none transition-transform duration-75 ease-out"
    >
      {/* Speech Bubble Popup */}
      {speechBubble && (
        <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-72 p-3.5 rounded-2xl bg-slate-900/95 border border-cyan-400/60 shadow-[0_0_30px_rgba(6,182,212,0.4)] text-xs text-white font-mono text-center pointer-events-auto backdrop-blur-md animate-fade-in">
          <div className="relative">
            <span className="text-cyan-400 font-bold block mb-1">ZERO ANIME FLIGHT // {actionState.toUpperCase()}</span>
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

      {/* Fluid Anime Floating Container */}
      <div 
        ref={avatarRef}
        onMouseDown={handleMouseDown}
        onClick={handleAvatarClick}
        style={{
          transform: `perspective(800px) rotateX(${rotation.x}deg) rotateY(${rotation.y}deg) scaleX(${facingLeft ? -1 : 1})`,
          transformStyle: 'preserve-3d'
        }}
        className="relative w-44 h-44 flex items-center justify-center transition-transform duration-150 ease-out group"
      >
        {/* Soft Energy Trail / Thruster Glow Below */}
        <div className="absolute -bottom-3 w-20 h-5 bg-cyan-400/40 blur-lg rounded-full animate-pulse pointer-events-none"></div>

        {/* Floating Holographic Rings */}
        <div className="absolute inset-2 rounded-full border border-cyan-500/40 animate-spin pointer-events-none" style={{ animationDuration: '14s' }}></div>
        <div className="absolute inset-6 rounded-full border border-blue-400/30 animate-spin pointer-events-none" style={{ animationDuration: '8s', animationDirection: 'reverse' }}></div>

        {/* Ultra-Crisp Transparent Avatar Image */}
        <TransparentAvatarImage 
          src={avatarImages[actionState]} 
          alt={`ZERO Anime Flight - ${actionState}`} 
          className="w-full h-full object-contain pointer-events-none filter drop-shadow-[0_20px_30px_rgba(6,182,212,0.6)] transition-all duration-300 scale-125"
        />

        {/* Quick Actions Menu when clicked */}
        {showMenu && (
          <div 
            style={{ transform: `scaleX(${facingLeft ? -1 : 1})` }}
            className="absolute left-44 top-0 bg-slate-900/95 border border-cyan-500/50 rounded-2xl p-2.5 shadow-[0_0_25px_rgba(6,182,212,0.3)] flex flex-col gap-2 w-52 z-50 pointer-events-auto backdrop-blur-md"
          >
            <div className="text-[10px] font-mono text-cyan-400 px-2 py-1 border-b border-slate-800 flex items-center justify-between">
              <span>ZERO ANIME PANEL</span>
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
            <button 
              onClick={(e) => {
                e.stopPropagation();
                const margin = 100;
                setTargetPos({
                  x: margin + Math.random() * (window.innerWidth - margin * 2),
                  y: margin + Math.random() * (window.innerHeight - margin * 2)
                });
                setSpeechBubble("Terbang ke koordinat baru!");
                setShowMenu(false);
              }}
              className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800 rounded-xl transition-colors text-left"
            >
              <Cpu className="w-3.5 h-3.5 text-purple-400" /> Pindahkan Tujuan Terbang
            </button>
            <button 
              onClick={(e) => {
                e.stopPropagation();
                setActionState('greeting');
                setSpeechBubble("Halo Bos!");
                setShowMenu(false);
              }}
              className="flex items-center gap-2 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-800 rounded-xl transition-colors text-left"
            >
              <Smile className="w-3.5 h-3.5 text-emerald-400" /> Sapa ZERO
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
