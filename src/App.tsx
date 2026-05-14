/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Wind, 
  Settings, 
  Activity, 
  Zap, 
  RotateCw, 
  AlertCircle,
  Gauge,
  TrendingUp,
  Info
} from 'lucide-react';

// --- Types & Constants ---
interface TurbineState {
  label: string;
  color: string;
  glow: string;
  description: string;
}

const AIR_DENSITY = 1.225; // kg/m3
const GEARBOX_RATIO = 105; // Ajustado para alcanzar modo supersincrónico
const SYNCHRONOUS_RPM = 1200; // 6 polos, 60Hz
const NOMINAL_RPM = 13.4;

export default function App() {
  // --- State ---
  const [windSpeed, setWindSpeed] = useState(12);
  const [diameter, setDiameter] = useState(100);
  const [maxCp, setMaxCp] = useState(0.45);
  const [isAutoPitch, setIsAutoPitch] = useState(true);

  // --- Calculations ---
  const { 
    rpm, 
    generatorRpm, 
    slip, 
    slipMode, 
    capturedPower, 
    statorPower,
    rotorPower,
    pWindTotal,
    activePitch,
    activeCp,
    turbineState,
    bladePixels
  } = useMemo(() => {
    const radius = diameter / 2;
    const sweptArea = Math.PI * Math.pow(radius, 2);
    const cutIn = 3.5;
    const cutOut = 22;
    const ratedPower = 2000; // 2MW
    const ratedWindSpeed = 11.5;

    // 1. Velocidad de rotación (RPM del rotor)
    // Para operar un DFIG, la velocidad debe estar en un rango específico (típicamente +/- 30% síncrona).
    // Con Gearbox 105 y síncrona 1200, genRpm debe estar entre 840 y 1560 RPM.
    // Esto significa que el rotor debe girar entre 8.0 y 14.8 RPM.
    let calculatedRpm = 0;
    const minOperatingRpm = 9.2; 

    if (windSpeed > 0 && windSpeed < cutIn) {
      // Rotación por arrastre (giro libre antes de sincronización)
      calculatedRpm = (windSpeed / cutIn) * minOperatingRpm;
    } else if (windSpeed >= cutIn && windSpeed <= cutOut) {
      // Rampa de velocidad operativa: partimos de una velocidad mínima operativa segura (9.2 RPM)
      if (windSpeed < ratedWindSpeed) {
        calculatedRpm = minOperatingRpm + (windSpeed - cutIn) * (NOMINAL_RPM - minOperatingRpm) / (ratedWindSpeed - cutIn);
      } else {
        // En zona de potencia nominal, mantenemos la velocidad nominal de diseño.
        calculatedRpm = NOMINAL_RPM;
      }
    } else if (windSpeed > cutOut) {
      // Frenado aerodinámico y mecánico (Parada por seguridad)
      calculatedRpm = 0;
    }

    const genRpm = calculatedRpm * GEARBOX_RATIO;
    const currentSlip = (SYNCHRONOUS_RPM - genRpm) / SYNCHRONOUS_RPM;
    const mode = currentSlip >= 0 ? 'Subsincrónico' : 'Supersincrónico';

    // 2. Lógica del Regulador (Pitch Control)
    let currentPitch = 0;
    let currentCp = maxCp;

    // 3. Potencia Bruta y calculo de Pitch
    const pWindTotal = 0.5 * AIR_DENSITY * sweptArea * Math.pow(windSpeed, 3) / 1000;
    
    if (isAutoPitch) {
      const potentialPower = pWindTotal * maxCp;
      if (potentialPower > ratedPower && windSpeed >= cutIn) {
        currentCp = ratedPower / pWindTotal;
        const ratio = Math.min(1, currentCp / maxCp);
        currentPitch = Math.acos(Math.sqrt(ratio)) * (180 / Math.PI);
      } else {
        currentPitch = 0;
        currentCp = maxCp;
      }
    } else {
      // Si el auto-pitch está apagado, simplemente forzamos Pitch 0 para este modo simplificado DFIG
      currentPitch = 0;
      currentCp = maxCp;
    }

    // 4. Potencia Final con restricción de deslizamiento (+/- 0.3)
    let pMech = 0;
    const isSlipValid = Math.abs(currentSlip) <= 0.3;

    if (windSpeed >= cutIn && windSpeed <= cutOut && isSlipValid) {
      pMech = pWindTotal * currentCp;
      // Clavar el límite nominal de 2.0 MW
      pMech = Math.min(ratedPower, pMech);
    } else {
      pMech = 0; // Desconexión si el viento está fuera de rango o el deslizamiento es excesivo
    }

    // 5. Flujo de Potencia DFIG (Balance Energético)
    // P_mech = P_ag * (1 - s) => P_ag = P_mech / (1 - s)
    // P_stator = P_ag
    // P_rotor = -s * P_ag
    const pAirGap = isSlipValid ? pMech / (1 - currentSlip) : 0;
    const pStator = pAirGap;
    const pRotor = -currentSlip * pAirGap;

    // 6. Definición de Estados Visuales
    let state: TurbineState = {
      label: 'Turbina Parada',
      color: '#6b7280',
      glow: '0 0 20px rgba(107,114,128,0.3)',
      description: 'Sin viento suficiente para movimiento'
    };

    if (windSpeed > 0 && windSpeed < cutIn) {
      state = {
        label: 'Giro Libre (Arranque)',
        color: '#94a3b8',
        glow: '0 0 20px rgba(148,163,184,0.4)',
        description: 'Arrastre mecánico parásito'
      };
    } else if (!isSlipValid && windSpeed >= cutIn && windSpeed <= cutOut) {
      state = {
        label: 'Desconexión por Escapes',
        color: '#f97316',
        glow: '0 0 30px rgba(249,115,22,0.8)',
        description: 'Deslizamiento fuera de límites operativos (±0.3)'
      };
    } else if (windSpeed >= cutIn && windSpeed < ratedWindSpeed) {
      state = {
        label: 'Generación parcial',
        color: '#22c55e',
        glow: '0 0 25px rgba(34,197,94,0.8)',
        description: 'MPPT: Optimizando captura'
      };
    } else if (windSpeed >= ratedWindSpeed && windSpeed < cutOut) {
      const isLimited = pMech >= ratedPower * 0.98;
      state = {
        label: isLimited ? 'Potencia Nominal (Supersinc.)' : 'Potencia Nominal',
        color: '#38bdf8',
        glow: '0 0 30px rgba(56,189,248,0.9)',
        description: isAutoPitch ? 'Control de Pitch activo (2.0 MW)' : 'Línea de potencia nominal manual'
      };
    } else if (windSpeed >= cutOut) {
      state = {
        label: 'Parada (Cut-out)',
        color: '#ef4444',
        glow: '0 0 35px rgba(239,68,68,1.0)',
        description: 'Protección por alta velocidad'
      };
    }

    return {
      rpm: calculatedRpm,
      generatorRpm: genRpm,
      slip: currentSlip,
      slipMode: mode,
      capturedPower: pMech,
      statorPower: pStator,
      rotorPower: pRotor,
      pWindTotal: pWindTotal,
      activePitch: currentPitch,
      activeCp: currentCp,
      turbineState: state,
      bladePixels: (radius) * 2.2
    };
  }, [windSpeed, diameter, maxCp, isAutoPitch]);

  // Animación del rotor
  const rotationDuration = rpm > 0 ? (60 / rpm) : 0;

  return (
    <div className="min-h-screen bg-[#0a0f18] text-slate-100 font-sans selection:bg-sky-500/30">
      {/* Background Ambient Effect */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] rounded-full bg-sky-500/5 blur-[120px]" />
        <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] rounded-full bg-emerald-500/5 blur-[120px]" />
      </div>

      <main className="relative z-10 max-w-7xl mx-auto px-6 py-8">
        {/* Header */}
        <header className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-4xl font-black tracking-tight bg-gradient-to-r from-white to-slate-400 bg-clip-text text-transparent uppercase">
              Simulador DFIG V100
            </h1>
            <p className="text-slate-400 font-medium">Análisis de Potencia y Regulación de Pitch</p>
          </div>
          <div className="flex items-center gap-3 bg-slate-900/50 backdrop-blur-md border border-white/5 rounded-2xl px-5 py-3 shadow-xl">
            <div className="flex flex-col items-end">
              <span className="text-[10px] font-bold text-slate-500 uppercase">Frecuencia del Sistema</span>
              <span className="text-sm font-mono font-black text-sky-400 tracking-wider">60.00 Hz</span>
            </div>
            <Activity className="w-5 h-5 text-sky-400 ml-2" />
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          
          {/* LEFT: Controls Panel */}
          <section className="lg:col-span-4 space-y-6">
            <div className="bg-[#111827] border border-white/5 rounded-[2rem] p-8 shadow-2xl space-y-8">
              <div className="flex items-center justify-between gap-3 mb-2">
                <div className="flex items-center gap-3">
                  <Settings className="w-6 h-6 text-slate-400" />
                  <h2 className="text-xl font-bold">Configuración</h2>
                </div>
                <div className="flex items-center gap-2 bg-slate-800/50 px-3 py-1.5 rounded-full border border-white/5">
                  <span className="text-[10px] font-bold text-slate-400 uppercase">Auto Pitch</span>
                  <button 
                    onClick={() => setIsAutoPitch(!isAutoPitch)}
                    className={`w-10 h-5 rounded-full relative transition-colors ${isAutoPitch ? 'bg-sky-500' : 'bg-slate-700'}`}
                  >
                    <div className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${isAutoPitch ? 'left-6' : 'left-1'}`} />
                  </button>
                </div>
              </div>

              {/* Slider Wind Speed */}
              <div className="space-y-4">
                <div className="flex justify-between items-end">
                  <label className="text-sm font-bold uppercase tracking-widest text-slate-400 flex items-center gap-2">
                    <Wind className="w-4 h-4" /> Velocidad Viento
                  </label>
                  <span className="text-2xl font-mono text-sky-400 font-black">{windSpeed.toFixed(1)} <span className="text-sm">m/s</span></span>
                </div>
                <input 
                  type="range" min="0" max="30" step="0.5"
                  value={windSpeed}
                  onChange={(e) => setWindSpeed(Number(e.target.value))}
                  className="w-full accent-sky-500 h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                />
              </div>

              {/* Slider Diameter */}
              <div className="space-y-4">
                <div className="flex justify-between items-end">
                  <label className="text-sm font-bold uppercase tracking-widest text-slate-400 flex items-center gap-2">
                    <TrendingUp className="w-4 h-4" /> Diámetro Rotor
                  </label>
                  <span className="text-2xl font-mono text-emerald-400 font-black">{diameter} <span className="text-sm">m</span></span>
                </div>
                <input 
                  type="range" min="30" max="150"
                  value={diameter}
                  onChange={(e) => setDiameter(Number(e.target.value))}
                  className="w-full accent-emerald-500 h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                />
              </div>

              {/* Slider Cp Max */}
              <div className="space-y-4">
                <div className="flex justify-between items-end">
                  <label className="text-sm font-bold uppercase tracking-widest text-slate-400 flex items-center gap-2">
                    <Zap className="w-4 h-4" /> Coef. Potencia (Max Cp)
                  </label>
                  <span className="text-2xl font-mono text-pink-400 font-black">{maxCp.toFixed(3)}</span>
                </div>
                <input 
                  type="range" min="0.2" max="0.59" step="0.01"
                  value={maxCp}
                  onChange={(e) => setMaxCp(Number(e.target.value))}
                  className="w-full accent-pink-500 h-2 bg-slate-800 rounded-lg appearance-none cursor-pointer"
                />
                <p className="text-[10px] text-slate-500 font-bold text-right italic leading-none">Límite de Betz: 0.593</p>
              </div>
            </div>

            {/* Power Breakdown Monitor */}
            <div className="space-y-4">
              <div className="bg-slate-900/40 p-5 rounded-3xl border border-white/5 backdrop-blur-sm">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[10px] font-bold text-slate-500 uppercase">Potencia Estator</p>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">Entrehierro</span>
                </div>
                <p className="text-2xl font-black text-white">{statorPower.toFixed(1)} <span className="text-xs text-slate-400 font-medium tracking-tight">kW</span></p>
              </div>

              <div className="bg-slate-900/40 p-5 rounded-3xl border border-white/5 backdrop-blur-sm">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[10px] font-bold text-slate-500 uppercase">Potencia Rotor</p>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full border ${rotorPower >= 0 ? 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20' : 'bg-amber-500/10 text-amber-400 border-amber-500/20'}`}>
                    {rotorPower >= 0 ? 'Entregada a Red' : 'Absorbida (Inyección)'}
                  </span>
                </div>
                <p className={`text-2xl font-black ${rotorPower >= 0 ? 'text-cyan-400' : 'text-amber-400'}`}>
                  {Math.abs(rotorPower).toFixed(1)} <span className="text-xs text-slate-400 font-medium tracking-tight">kW</span>
                </p>
              </div>
            </div>
          </section>

          {/* MAIN: Visualizer */}
          <section className="lg:col-span-8 flex flex-col gap-6">
            
            <div className="relative bg-[#0f172a] rounded-[2.5rem] border border-white/10 shadow-2xl overflow-hidden min-h-[600px] flex items-center justify-center">
              {/* Sky Background */}
              <div className={`absolute inset-0 transition-colors duration-1000 ${windSpeed > 25 ? 'bg-slate-900/80' : 'bg-gradient-to-b from-sky-900/20 to-slate-950'}`} />
              
              {/* Land */}
              <div className="absolute bottom-0 left-0 right-0 h-32 bg-gradient-to-t from-slate-950 via-slate-900/50 to-transparent border-t border-white/5" />

              {/* Turbine Visualization Group */}
              <div className="relative mt-12 w-full h-[480px] z-0">
                
                {/* Tower - Centered exactly on the hub axis */}
                <div 
                  className="absolute left-1/2 bottom-0 -translate-x-1/2 w-5 bg-gradient-to-r from-slate-400 via-slate-100 to-slate-400 shadow-2xl z-10"
                  style={{ height: '380px', borderRadius: '4px 4px 0 0' }}
                />

                {/* Hub Axis Point (The origin for blades) */}
                <div className="absolute left-1/2 top-[100px] -translate-x-1/2 -translate-y-1/2 z-20 w-16 h-16">
                  <motion.div 
                    className="absolute inset-0"
                    key={rpm > 0 ? `spinning-${rotationDuration.toFixed(1)}` : 'stopped'}
                    animate={rpm > 0 ? { rotate: 360 } : { rotate: 0 }}
                    transition={{
                      duration: rpm > 0 ? rotationDuration : 0.1,
                      repeat: rpm > 0 ? Infinity : 0,
                      ease: "linear"
                    }}
                  >
                    {/* Blades Group */}
                    <div className="relative w-full h-full">
                      {[0, 120, 240].map((angle) => (
                        <div 
                          key={angle}
                          className="absolute origin-top left-1/2 top-1/2"
                          style={{
                            height: bladePixels,
                            width: 14,
                            transform: `translateX(-50%) rotate(${angle}deg)`,
                            background: 'linear-gradient(to bottom, #f8fafc, #94a3b8)',
                            clipPath: 'polygon(20% 0%, 80% 0%, 100% 100%, 0% 100%)',
                            borderRadius: '0 0 100% 100%'
                          }}
                        >
                          {/* Blade pitch visual cue */}
                          <div 
                            className="absolute inset-0 bg-amber-400/20 mix-blend-overlay transition-opacity duration-300" 
                            style={{ opacity: activePitch / 90 }}
                          />
                        </div>
                      ))}
                    </div>
                  </motion.div>
                  
                  {/* Hub Nose Cone */}
                  <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-gradient-to-tr from-slate-200 to-white shadow-lg border border-white/50 z-30 flex items-center justify-center">
                    <div className="w-2 h-2 rounded-full bg-slate-400/30" />
                  </div>
                </div>
              </div>

              {/* Stats Layout (SCADA style) */}
              <div className="absolute top-8 left-8 space-y-4 z-40">
                <div className="bg-black/40 backdrop-blur-xl p-4 rounded-2xl border border-white/10 flex items-center gap-4">
                  <div className="relative">
                    <div 
                      className="w-4 h-4 rounded-full animate-pulse" 
                      style={{ backgroundColor: turbineState.color, boxShadow: turbineState.glow }} 
                    />
                  </div>
                  <div>
                    <h3 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest leading-none mb-1">Status</h3>
                    <p className="text-lg font-black" style={{ color: turbineState.color }}>{turbineState.label}</p>
                  </div>
                </div>

                <div className="bg-black/40 backdrop-blur-xl p-4 rounded-2xl border border-white/10 flex flex-col gap-1 min-w-[160px]">
                  <h3 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Pitch Regulado</h3>
                  <div className="flex items-center justify-between">
                    <p className={`text-2xl font-mono font-black ${isAutoPitch ? 'text-amber-400' : 'text-slate-300'}`}>
                      {activePitch.toFixed(1)}°
                    </p>
                    <div className="flex gap-0.5">
                      {[...Array(5)].map((_, i) => (
                        <div key={i} className={`w-1 h-3 rounded-full ${activePitch > (i * 15) ? 'bg-amber-400' : 'bg-slate-700'}`} />
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Side Monitor: Total DFIG Power Gauge */}
              <div className="absolute top-8 right-8 z-40 bg-black/40 backdrop-blur-xl p-6 rounded-3xl border border-white/10 min-w-[200px]">
                <div className="flex flex-col items-center gap-2">
                   <h3 className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Potencia Total a Red</h3>
                   <div className="relative w-32 h-32 flex items-center justify-center">
                      <svg className="w-full h-full rotate-[-90deg]">
                        <circle cx="64" cy="64" r="58" fill="transparent" stroke="rgba(255,255,255,0.05)" strokeWidth="8" />
                        <circle 
                          cx="64" cy="64" r="58" fill="transparent" stroke="#0ea5e9" strokeWidth="8" 
                          strokeDasharray={364}
                          strokeDashoffset={364 - (364 * Math.min(1, (statorPower + rotorPower) / 2000))}
                          className="transition-all duration-1000"
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-2xl font-black text-sky-400">{((statorPower + rotorPower)/1000).toFixed(2)}</span>
                        <span className="text-[10px] font-bold text-slate-500 uppercase">MW</span>
                      </div>
                   </div>
                   <div className="w-full h-1 bg-slate-800 rounded-full mt-2 overflow-hidden">
                      <div 
                        className="h-full bg-sky-500" 
                        style={{ width: `${Math.min(100, ((statorPower + rotorPower)/2000)*100)}%` }} 
                      />
                   </div>
                </div>
              </div>

              {/* Bottom Dashboards */}
              <div className="absolute bottom-8 left-8 right-8 grid grid-cols-1 md:grid-cols-3 gap-4 z-40">
                
                {/* RPM Monitor */}
                <div className="bg-black/60 backdrop-blur-xl rounded-[1.5rem] p-5 border border-white/10">
                  <div className="flex items-center gap-2 mb-3">
                    <Gauge className="w-4 h-4 text-sky-400" />
                    <h4 className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Rotación</h4>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <div>
                      <p className="text-2xl font-black">{rpm.toFixed(1)} <span className="text-xs text-slate-500">RPM</span></p>
                      <p className="text-[10px] text-sky-400 font-bold uppercase mt-1">Rotor (Eje lento)</p>
                    </div>
                    <div className="text-right">
                      <p className="text-xl font-bold text-slate-300">{generatorRpm.toFixed(0)} <span className="text-[10px]">RPM</span></p>
                      <p className="text-[10px] text-slate-500 font-bold uppercase mt-1">Generador</p>
                    </div>
                  </div>
                </div>

                {/* Captured Power Monitor */}
                <div className="bg-black/60 backdrop-blur-xl rounded-[1.5rem] p-5 border border-white/10">
                  <div className="flex items-center gap-2 mb-3">
                    <TrendingUp className="w-4 h-4 text-emerald-400" />
                    <h4 className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Potencia de Captura</h4>
                  </div>
                  <div className="space-y-3">
                    <div className="flex justify-between items-center text-slate-400">
                      <span className="text-[10px] uppercase font-bold tracking-tight">Viento Total</span>
                      <span className="text-lg font-mono font-black">{pWindTotal.toFixed(0)} <span className="text-[10px]">kW</span></span>
                    </div>
                    <div className="flex justify-between items-center border-t border-white/5 pt-2 text-emerald-400">
                        <span className="text-[10px] uppercase font-bold tracking-tight">Mecánica Atrapada</span>
                        <span className="text-lg font-mono font-black">{capturedPower.toFixed(0)} <span className="text-[10px]">kW</span></span>
                    </div>
                  </div>
                </div>

                {/* DFIG Slip */}
                <div className="bg-black/60 backdrop-blur-xl rounded-[1.5rem] p-5 border border-white/10">
                  <div className="flex items-center gap-2 mb-3">
                    <Activity className={`w-4 h-4 ${slip >= 0 ? 'text-amber-400' : 'text-cyan-400'}`} />
                    <h4 className="text-[10px] font-black uppercase text-slate-400 tracking-widest">Deslizamiento</h4>
                  </div>
                  <div className="space-y-1">
                    <p className={`text-2xl font-black ${slip >= 0 ? 'text-amber-400' : 'text-cyan-400'}`}>
                      {slip.toFixed(3)}
                    </p>
                    <div className="flex justify-between items-center">
                      <span className="text-[10px] text-slate-500 font-bold uppercase">{slipMode}</span>
                      <div className="flex gap-1">
                        <div className={`w-1.5 h-1.5 rounded-full ${slip >= 0 ? 'bg-amber-400 shadow-[0_0_8px_#fbbf24]' : 'bg-slate-800'}`} />
                        <div className={`w-1.5 h-1.5 rounded-full ${slip < 0 ? 'bg-cyan-400 shadow-[0_0_8px_#22d3ee]' : 'bg-slate-800'}`} />
                      </div>
                    </div>
                  </div>
                </div>

              </div>
            </div>

            {/* Bottom Info Bar */}
            <div className="bg-slate-900 shadow-xl rounded-3xl p-6 border border-white/5 flex flex-wrap items-center justify-between gap-6">
              <div className="flex items-center gap-4">
                <div className="w-10 h-10 rounded-full bg-sky-500/10 flex items-center justify-center text-sky-400">
                  <Info className="w-5 h-5" />
                </div>
                <div className="max-w-md">
                  <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-1">Nota Técnica: Cero Pérdidas</p>
                  <p className="text-xs text-slate-400/80 leading-relaxed">
                    V100 2.0MW (@11.5 m/s). Este simulador asume un tren de potencia ideal. La potencia capturada se limita a 2000kW mediante regulación de pitch para evitar saturación.
                  </p>
                </div>
              </div>
              <button 
                onClick={() => { setWindSpeed(11.5); setIsAutoPitch(true); }}
                className="bg-white text-black px-6 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition-transform hover:scale-105 active:scale-95 shadow-lg"
              >
                Reset Nominal
              </button>
            </div>
          </section>

        </div>
      </main>
    </div>
  );
}
