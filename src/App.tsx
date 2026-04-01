/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useRef, useEffect } from 'react';
import { GoogleGenAI } from '@google/genai';
import { Play, Square, Loader2, Volume2, Sparkles, Heart, ListMusic, Trash2, X, Bookmark, Download, UserCircle2, Settings2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface SavedSpeech {
  id: string;
  text: string;
  audioBase64: string;
  timestamp: number;
  persona: string;
}

type PersonaType = 'Indah' | 'Bella';

const PERSONAS = {
  Indah: {
    name: 'Indah',
    voice: 'Kore',
    image: 'https://images.unsplash.com/photo-1531746020798-e6953c6e8e04?auto=format&fit=crop&w=800&q=80',
    defaultText: 'Halo. Namaku Indah. Aku siap membacakan cerita atau pesan apa saja untukmu dengan suara yang lembut dan menenangkan. Silakan ketik sesuatu di bawah ini.',
    color: 'rose'
  },
  Bella: {
    name: 'Bella',
    voice: 'Zephyr',
    image: 'https://images.unsplash.com/photo-1524504388940-b1c1722653e1?auto=format&fit=crop&w=800&q=80',
    defaultText: 'Hai! Aku Bella. Aku bisa membacakan teks apa saja dengan suara yang ceria. Tuliskan pesanmu di sini ya!',
    color: 'indigo'
  }
};

const writeString = (view: DataView, offset: number, string: string) => {
  for (let i = 0; i < string.length; i++) {
    view.setUint8(offset + i, string.charCodeAt(i));
  }
};

const downloadWav = (base64Data: string, filename: string) => {
  try {
    const binaryString = atob(base64Data);
    const len = binaryString.length;
    const pcmBytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      pcmBytes[i] = binaryString.charCodeAt(i);
    }

    const sampleRate = 24000;
    const numChannels = 1;
    const bitsPerSample = 16;
    const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
    const blockAlign = numChannels * (bitsPerSample / 8);
    const dataSize = pcmBytes.length;

    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);

    // RIFF chunk descriptor
    writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeString(view, 8, 'WAVE');

    // "fmt " sub-chunk
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true); // Subchunk1Size (16 for PCM)
    view.setUint16(20, 1, true); // AudioFormat (1 for PCM)
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitsPerSample, true);

    // "data" sub-chunk
    writeString(view, 36, 'data');
    view.setUint32(40, dataSize, true);

    // Write PCM data
    const pcmData = new Uint8Array(buffer, 44);
    pcmData.set(pcmBytes);

    const blob = new Blob([buffer], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filename}.wav`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch (err) {
    console.error("Error downloading WAV:", err);
    alert("Gagal mengunduh file audio.");
  }
};

export default function App() {
  const [activePersona, setActivePersona] = useState<PersonaType>('Indah');
  const [text, setText] = useState(PERSONAS['Indah'].defaultText);
  const [isLoading, setIsLoading] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentAudioBase64, setCurrentAudioBase64] = useState<string | null>(null);
  const [savedSpeeches, setSavedSpeeches] = useState<SavedSpeech[]>([]);
  const [isShowingSaved, setIsShowingSaved] = useState(false);
  const [isShowingPersonaSelect, setIsShowingPersonaSelect] = useState(false);
  const [isShowingSettings, setIsShowingSettings] = useState(false);
  
  const [volume, setVolume] = useState(1);
  const [pitch, setPitch] = useState(1);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);

  useEffect(() => {
    const saved = localStorage.getItem('indah_saved_speeches');
    if (saved) {
      try {
        setSavedSpeeches(JSON.parse(saved));
      } catch (e) {
        console.error("Failed to parse saved speeches", e);
      }
    }
  }, []);

  useEffect(() => {
    if (gainNodeRef.current) {
      gainNodeRef.current.gain.value = volume;
    }
  }, [volume]);

  useEffect(() => {
    if (sourceNodeRef.current) {
      sourceNodeRef.current.playbackRate.value = pitch;
    }
  }, [pitch]);

  const handlePersonaChange = (persona: PersonaType) => {
    setActivePersona(persona);
    setIsShowingPersonaSelect(false);
    setCurrentAudioBase64(null);
    stopAudio();
    
    // Only change text if it's currently the default text of the other persona
    const otherPersona = persona === 'Indah' ? 'Bella' : 'Indah';
    if (text === PERSONAS[otherPersona].defaultText || text.trim() === '') {
      setText(PERSONAS[persona].defaultText);
    }
  };

  const handlePlay = async () => {
    if (!text.trim()) return;

    try {
      setIsLoading(true);
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash-preview-tts",
        contents: [{ parts: [{ text }] }],
        config: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: PERSONAS[activePersona].voice },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

      if (base64Audio) {
        setCurrentAudioBase64(base64Audio);
        await playPCM(base64Audio);
      } else {
        throw new Error("Tidak ada data audio yang dikembalikan.");
      }
    } catch (error) {
      console.error("TTS Error:", error);
      alert("Maaf, terjadi kesalahan saat menghasilkan suara.");
    } finally {
      setIsLoading(false);
    }
  };

  const playPCM = async (base64Data: string) => {
    stopAudio();

    try {
      const binaryString = atob(base64Data);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      const float32Data = new Float32Array(bytes.length / 2);
      const dataView = new DataView(bytes.buffer);
      for (let i = 0; i < float32Data.length; i++) {
        const int16 = dataView.getInt16(i * 2, true);
        float32Data[i] = int16 / 32768.0;
      }

      const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      audioCtxRef.current = audioCtx;

      const audioBuffer = audioCtx.createBuffer(1, float32Data.length, 24000);
      audioBuffer.getChannelData(0).set(float32Data);

      const source = audioCtx.createBufferSource();
      source.buffer = audioBuffer;
      source.playbackRate.value = pitch;
      
      const gainNode = audioCtx.createGain();
      gainNode.gain.value = volume;

      source.connect(gainNode);
      gainNode.connect(audioCtx.destination);

      source.onended = () => {
        setIsPlaying(false);
      };

      sourceNodeRef.current = source;
      gainNodeRef.current = gainNode;
      
      source.start();
      setIsPlaying(true);
    } catch (err) {
      console.error("Error playing audio:", err);
      alert("Gagal memutar suara.");
      setIsPlaying(false);
    }
  };

  const stopAudio = () => {
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.stop();
        sourceNodeRef.current.disconnect();
      } catch (e) {
        // Ignore errors if already stopped
      }
      sourceNodeRef.current = null;
    }
    setIsPlaying(false);
  };

  const handleSave = () => {
    if (!currentAudioBase64 || !text.trim()) return;

    if (isCurrentlySaved) {
      const newSpeeches = savedSpeeches.filter(s => !(s.text === text.trim() && s.audioBase64 === currentAudioBase64));
      setSavedSpeeches(newSpeeches);
      localStorage.setItem('indah_saved_speeches', JSON.stringify(newSpeeches));
      return;
    }

    const newItem: SavedSpeech = {
      id: Date.now().toString(),
      text: text.trim(),
      audioBase64: currentAudioBase64,
      timestamp: Date.now(),
      persona: activePersona
    };

    try {
      const newSpeeches = [newItem, ...savedSpeeches];
      localStorage.setItem('indah_saved_speeches', JSON.stringify(newSpeeches));
      setSavedSpeeches(newSpeeches);
    } catch (e) {
      console.error("Storage error:", e);
      alert("Penyimpanan penuh! Silakan hapus beberapa suara yang tersimpan terlebih dahulu.");
    }
  };

  const handleDelete = (id: string) => {
    const newSpeeches = savedSpeeches.filter(s => s.id !== id);
    setSavedSpeeches(newSpeeches);
    localStorage.setItem('indah_saved_speeches', JSON.stringify(newSpeeches));
  };

  const playSaved = (item: SavedSpeech) => {
    setText(item.text);
    setCurrentAudioBase64(item.audioBase64);
    if (item.persona && (item.persona === 'Indah' || item.persona === 'Bella')) {
      setActivePersona(item.persona as PersonaType);
    }
    playPCM(item.audioBase64);
    setIsShowingSaved(false);
  };

  const isCurrentlySaved = savedSpeeches.some(s => s.text === text.trim() && s.audioBase64 === currentAudioBase64);
  const persona = PERSONAS[activePersona];

  return (
    <div className="min-h-screen flex items-center justify-center p-4 sm:p-8">
      <div className="max-w-md w-full bg-white rounded-[2rem] shadow-2xl overflow-hidden border border-warm-100 relative">
        {/* Header Image / Avatar */}
        <div className="relative h-72 overflow-hidden">
          <AnimatePresence mode="wait">
            <motion.img
              key={activePersona}
              initial={{ opacity: 0, scale: 1.05 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.4 }}
              src={persona.image}
              alt={persona.name}
              className="w-full h-full object-cover absolute inset-0"
              referrerPolicy="no-referrer"
            />
          </AnimatePresence>
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
          
          <div className="absolute bottom-6 left-6 text-white z-10">
            <h1 className="text-4xl font-serif font-medium tracking-wide">{persona.name}</h1>
            <p className="text-white/90 text-sm mt-2 flex items-center gap-2 font-medium">
              <Sparkles className={`w-4 h-4 text-${persona.color}-400`} />
              Asisten Suara Pribadi
            </p>
          </div>
          
          <div className="absolute top-6 right-6 flex gap-2 z-20">
            <button 
              onClick={() => {
                setIsShowingSettings(!isShowingSettings);
                setIsShowingPersonaSelect(false);
              }} 
              className="bg-black/30 hover:bg-black/50 text-white p-2.5 rounded-full backdrop-blur-md transition-all shadow-lg"
              title="Pengaturan Suara"
            >
              <Settings2 className="w-5 h-5" />
            </button>
            <button 
              onClick={() => {
                setIsShowingPersonaSelect(!isShowingPersonaSelect);
                setIsShowingSettings(false);
              }} 
              className="bg-black/30 hover:bg-black/50 text-white p-2.5 rounded-full backdrop-blur-md transition-all shadow-lg"
              title="Ganti Suara"
            >
              <UserCircle2 className="w-5 h-5" />
            </button>
            {!isShowingSaved && (
              <button 
                onClick={() => {
                  setIsShowingSaved(true);
                  setIsShowingSettings(false);
                  setIsShowingPersonaSelect(false);
                }} 
                className="bg-black/30 hover:bg-black/50 text-white p-2.5 rounded-full backdrop-blur-md transition-all shadow-lg"
                title="Lihat Suara Tersimpan"
              >
                <ListMusic className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Persona Selection Dropdown */}
          <AnimatePresence>
            {isShowingPersonaSelect && (
              <motion.div 
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="absolute top-20 right-6 bg-white/90 backdrop-blur-md rounded-2xl shadow-xl overflow-hidden z-30 border border-white/20"
              >
                <div className="flex flex-col">
                  {(Object.keys(PERSONAS) as PersonaType[]).map((p) => (
                    <button
                      key={p}
                      onClick={() => handlePersonaChange(p)}
                      className={`px-6 py-3 text-sm font-medium transition-colors text-left ${
                        activePersona === p 
                          ? `bg-${PERSONAS[p].color}-500 text-white` 
                          : 'text-warm-900 hover:bg-warm-50'
                      }`}
                    >
                      Suara {p}
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Settings Dropdown */}
          <AnimatePresence>
            {isShowingSettings && (
              <motion.div 
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                className="absolute top-20 right-6 w-64 bg-white/95 backdrop-blur-md rounded-2xl shadow-xl overflow-hidden z-30 border border-warm-200 p-5"
              >
                <div className="space-y-5">
                  <div>
                    <div className="flex justify-between mb-2">
                      <label className="text-sm font-semibold text-warm-900">Volume</label>
                      <span className="text-xs font-medium text-warm-900/60 bg-warm-100 px-2 py-0.5 rounded-md">{Math.round(volume * 100)}%</span>
                    </div>
                    <input 
                      type="range" 
                      min="0" max="2" step="0.1" 
                      value={volume} 
                      onChange={(e) => setVolume(parseFloat(e.target.value))}
                      className={`w-full h-1.5 bg-warm-200 rounded-lg appearance-none cursor-pointer accent-${persona.color}-500`}
                    />
                  </div>
                  <div>
                    <div className="flex justify-between mb-2">
                      <label className="text-sm font-semibold text-warm-900">Kecepatan & Nada</label>
                      <span className="text-xs font-medium text-warm-900/60 bg-warm-100 px-2 py-0.5 rounded-md">{pitch.toFixed(1)}x</span>
                    </div>
                    <input 
                      type="range" 
                      min="0.5" max="2" step="0.1" 
                      value={pitch} 
                      onChange={(e) => setPitch(parseFloat(e.target.value))}
                      className={`w-full h-1.5 bg-warm-200 rounded-lg appearance-none cursor-pointer accent-${persona.color}-500`}
                    />
                    <p className="text-[10px] text-warm-900/40 mt-1.5 leading-tight">Mempengaruhi kecepatan dan tinggi rendahnya suara.</p>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Content */}
        {isShowingSaved ? (
          <div className="p-6 sm:p-8 space-y-4 bg-white h-[340px] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-warm-100">
              <h2 className="font-serif font-semibold text-xl text-warm-900">Suara Tersimpan</h2>
              <button onClick={() => setIsShowingSaved(false)} className="text-warm-900/50 hover:text-warm-900 transition-colors p-1">
                <X className="w-6 h-6" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-3 pr-2">
              {savedSpeeches.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-warm-900/40 space-y-3">
                  <Bookmark className="w-12 h-12 stroke-[1.5]" />
                  <p className="text-sm text-center">Belum ada suara yang tersimpan.</p>
                </div>
              ) : (
                savedSpeeches.map(item => (
                  <div key={item.id} className="p-3 bg-warm-50 rounded-xl border border-warm-100 flex gap-3 items-center group transition-all hover:border-rose-200 hover:shadow-sm">
                    <button 
                      onClick={() => playSaved(item)} 
                      className="flex-shrink-0 w-10 h-10 bg-rose-100 text-rose-600 rounded-full flex items-center justify-center hover:bg-rose-200 transition-colors"
                    >
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    </button>
                    <div className="flex-1 min-w-0 cursor-pointer" onClick={() => playSaved(item)}>
                      <p className="text-sm text-warm-900 font-medium truncate">{item.text}</p>
                      <div className="flex items-center gap-2 mt-1">
                        <span className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-md ${item.persona === 'Bella' ? 'bg-indigo-100 text-indigo-600' : 'bg-rose-100 text-rose-600'}`}>
                          {item.persona || 'Indah'}
                        </span>
                        <p className="text-xs text-warm-900/50">{new Date(item.timestamp).toLocaleDateString()}</p>
                      </div>
                    </div>
                    <div className="flex items-center">
                      <button 
                        onClick={() => downloadWav(item.audioBase64, `${item.persona || 'Indah'}_Audio_${item.id}`)} 
                        className="flex-shrink-0 p-2 text-warm-900/30 hover:text-rose-500 hover:bg-rose-50 rounded-lg transition-all"
                        title="Unduh WAV"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      <button 
                        onClick={() => handleDelete(item.id)} 
                        className="flex-shrink-0 p-2 text-warm-900/30 hover:text-rose-500 hover:bg-rose-50 rounded-lg transition-all"
                        title="Hapus"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <div className="p-6 sm:p-8 space-y-6 h-[340px] flex flex-col">
            <div className="space-y-3 flex-1">
              <label className="text-sm font-semibold text-warm-900 ml-1">
                Apa yang ingin Anda dengar dari {persona.name}?
              </label>
              <textarea
                value={text}
                onChange={(e) => { setText(e.target.value); setCurrentAudioBase64(null); }}
                className={`w-full h-32 p-4 bg-warm-50 rounded-2xl border border-warm-200 focus:border-${persona.color}-400 focus:ring-2 focus:ring-${persona.color}-400/20 outline-none resize-none text-warm-900 placeholder:text-warm-900/40 transition-all leading-relaxed`}
                placeholder="Ketik sesuatu di sini..."
              />
            </div>

            {/* Controls */}
            <div className="flex items-center justify-between pt-2">
              <div className="flex items-center gap-3">
                {isPlaying ? (
                  <div className="flex gap-1 items-center h-8 px-2">
                    <motion.div animate={{ height: [8, 16, 8] }} transition={{ repeat: Infinity, duration: 0.8 }} className={`w-1.5 bg-${persona.color}-500 rounded-full`} />
                    <motion.div animate={{ height: [8, 24, 8] }} transition={{ repeat: Infinity, duration: 0.8, delay: 0.2 }} className={`w-1.5 bg-${persona.color}-500 rounded-full`} />
                    <motion.div animate={{ height: [8, 12, 8] }} transition={{ repeat: Infinity, duration: 0.8, delay: 0.4 }} className={`w-1.5 bg-${persona.color}-500 rounded-full`} />
                    <span className={`text-sm font-medium text-${persona.color}-600 ml-3`}>Sedang berbicara...</span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2 text-warm-900/50 px-2">
                    <Volume2 className="w-5 h-5" />
                    <span className="text-sm font-medium">Siap membacakan</span>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1">
                {/* Download Button */}
                {currentAudioBase64 && (
                  <button
                    onClick={() => downloadWav(currentAudioBase64, `${persona.name}_Audio`)}
                    className={`p-3 rounded-full text-warm-900/40 hover:text-${persona.color}-500 hover:bg-${persona.color}-50 transition-all duration-300`}
                    title="Unduh sebagai WAV"
                  >
                    <Download className="w-6 h-6" />
                  </button>
                )}

                {/* Save Button */}
                {currentAudioBase64 && (
                  <button
                    onClick={handleSave}
                    className={`p-3 rounded-full transition-all duration-300 ${isCurrentlySaved ? `text-${persona.color}-500 bg-${persona.color}-50` : `text-warm-900/40 hover:text-${persona.color}-500 hover:bg-${persona.color}-50`}`}
                    title={isCurrentlySaved ? "Hapus dari tersimpan" : "Simpan suara ini"}
                  >
                    <Heart className={`w-6 h-6 ${isCurrentlySaved ? 'fill-current' : ''}`} />
                  </button>
                )}

                <button
                  onClick={isPlaying ? stopAudio : (currentAudioBase64 ? () => playPCM(currentAudioBase64) : handlePlay)}
                  disabled={isLoading || !text.trim()}
                  className={`flex items-center justify-center w-16 h-16 rounded-full text-white shadow-lg transition-all duration-300 ml-2 ${
                    isLoading 
                      ? `bg-${persona.color}-400 cursor-not-allowed shadow-none` 
                      : isPlaying
                        ? 'bg-warm-900 hover:bg-black hover:scale-105 active:scale-95'
                        : `bg-${persona.color}-500 hover:bg-${persona.color}-600 hover:scale-105 active:scale-95 shadow-${persona.color}-500/30`
                  }`}
                >
                  {isLoading ? (
                    <Loader2 className="w-7 h-7 animate-spin" />
                  ) : isPlaying ? (
                    <Square className="w-6 h-6 fill-current" />
                  ) : (
                    <Play className="w-7 h-7 fill-current ml-1.5" />
                  )}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
