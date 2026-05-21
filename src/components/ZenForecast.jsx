import React from 'react';
import { motion } from 'framer-motion';
import { HiArrowRight, HiLightningBolt, HiMoon, HiSparkles, HiSun } from 'react-icons/hi';
import './ZenForecast.css';

const energyIconMap = {
  high: HiSun,
  medium: HiSparkles,
  low: HiMoon,
};

const ZenForecast = ({ forecast, currentEnergy, onPrimaryAction }) => {
  const safeForecast = {
    auraClass: forecast?.auraClass || 'zen-forecast--clear',
    weather: forecast?.weather || 'Clear',
    phase: forecast?.phase || 'Steady Flow',
    score: Number.isFinite(forecast?.score) ? forecast.score : 60,
    mantra: forecast?.mantra || 'Stay deliberate. One well-finished block beats scattered effort.',
    nextTaskTitle: forecast?.nextTaskTitle || 'No clear task yet',
    pulseLabel: forecast?.pulseLabel || 'Balanced energy',
    pulseDetail: forecast?.pulseDetail || 'You have enough fuel for steady progress.',
    bestMove: forecast?.bestMove || 'Start the highest-impact task in your schedule.',
    windowLabel: forecast?.windowLabel || 'Open canvas',
    windowDetail: forecast?.windowDetail || 'No hard stops on your radar yet.',
    protect: forecast?.protect || 'Limit context switching for the next block.',
  };
  const EnergyIcon = energyIconMap[currentEnergy] || HiSparkles;

  return (
    <motion.section
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.05, duration: 0.45 }}
      className={`zen-forecast ${safeForecast.auraClass}`}
    >
      <div className="zen-forecast__backdrop" />
      <div className="zen-forecast__grid">
        <div className="zen-forecast__hero">
          <div className="zen-forecast__eyebrow">
            <span className="zen-forecast__eyebrow-badge">Signature mode</span>
            <span className="zen-forecast__eyebrow-weather">{safeForecast.weather} weather</span>
          </div>

          <div className="zen-forecast__headline-row">
            <div>
              <p className="zen-forecast__kicker">Zen Forecast</p>
              <h2 className="zen-forecast__title">{safeForecast.phase}</h2>
            </div>
            <div className="zen-forecast__score-ring" aria-label={`Focus score ${safeForecast.score} out of 100`}>
              <span>{safeForecast.score}</span>
            </div>
          </div>

          <p className="zen-forecast__mantra">{safeForecast.mantra}</p>

          <div className="zen-forecast__actions">
            <button className="zen-forecast__primary" onClick={onPrimaryAction}>
              <HiLightningBolt />
              Follow the forecast
            </button>
            <div className="zen-forecast__next-task">
              <span>Prime target</span>
              <strong>{safeForecast.nextTaskTitle}</strong>
            </div>
          </div>
        </div>

        <div className="zen-forecast__signals">
          <div className="zen-forecast__signal-card">
            <div className="zen-forecast__signal-icon">
              <EnergyIcon />
            </div>
            <div>
              <p>{safeForecast.pulseLabel}</p>
              <strong>{safeForecast.pulseDetail}</strong>
            </div>
          </div>

          <div className="zen-forecast__signal-card">
            <div className="zen-forecast__signal-icon">
              <HiArrowRight />
            </div>
            <div>
              <p>Best move</p>
              <strong>{safeForecast.bestMove}</strong>
            </div>
          </div>

          <div className="zen-forecast__signal-card">
            <div className="zen-forecast__signal-icon">
              <HiSparkles />
            </div>
            <div>
              <p>{safeForecast.windowLabel}</p>
              <strong>{safeForecast.windowDetail}</strong>
            </div>
          </div>

          <div className="zen-forecast__signal-card">
            <div className="zen-forecast__signal-icon">
              <HiMoon />
            </div>
            <div>
              <p>Protect</p>
              <strong>{safeForecast.protect}</strong>
            </div>
          </div>
        </div>
      </div>
      <span style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' }}>
        Guidance only. Execution and scheduling are managed by centralized state.
      </span>
    </motion.section>
  );
};

export default ZenForecast;
