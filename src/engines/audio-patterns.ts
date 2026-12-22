/**
 * Audio & Haptic Manager (Web Audio API, SpeechSynthesis API, Vibration API)
 * Handles 5 core workout events + Run-Walk / Cool Down / Talk Test interval events.
 * Supports independent toggles and graceful visual fallbacks when APIs are unsupported.
 */


export const WORKOUT_EVENTS = Object.freeze({
  WORKOUT_STARTED: 'WORKOUT_STARTED',
  KILOMETER_COMPLETED: 'KILOMETER_COMPLETED',
  WORKOUT_PAUSED: 'WORKOUT_PAUSED',
  WORKOUT_RESUMED: 'WORKOUT_RESUMED',
  WORKOUT_FINISHED: 'WORKOUT_FINISHED',
  PHASE_RUN: 'PHASE_RUN',
  PHASE_WALK: 'PHASE_WALK',
  PHASE_COOLDOWN: 'PHASE_COOLDOWN',
  COOLDOWN_HALFWAY: 'COOLDOWN_HALFWAY',
  COOLDOWN_COMPLETE: 'COOLDOWN_COMPLETE',
  GUIDE_COMPLETE: 'GUIDE_COMPLETE',
  BREATH_CHECK: 'BREATH_CHECK',
  AUTO_PAUSED: 'AUTO_PAUSED',
  AUTO_RESUMED: 'AUTO_RESUMED',
  PHASE_WARMUP: 'PHASE_WARMUP',
  PHASE_WORK: 'PHASE_WORK',
  PHASE_RECOVERY: 'PHASE_RECOVERY',
  PHASE_TEMPO: 'PHASE_TEMPO',
  TEMPO_PACE_ON: 'TEMPO_PACE_ON',
  TEMPO_PACE_FAST: 'TEMPO_PACE_FAST',
  TEMPO_PACE_SLOW: 'TEMPO_PACE_SLOW',
  MANUAL_LAP: 'MANUAL_LAP',
  PACER_UPDATE: 'PACER_UPDATE',
  HYDRATION_REMINDER: 'HYDRATION_REMINDER',
  PACE_GUARDRAIL_ON: 'PACE_GUARDRAIL_ON',
  PACE_GUARDRAIL_FAST: 'PACE_GUARDRAIL_FAST',
  PACE_GUARDRAIL_SLOW: 'PACE_GUARDRAIL_SLOW',
  HALFWAY_TURNAROUND: 'HALFWAY_TURNAROUND',
  FINAL_KICK: 'FINAL_KICK',
  GOAL_COMPLETED: 'GOAL_COMPLETED',
  TIME_CHECKIN: 'TIME_CHECKIN',
  COACH_FORM_CUE: 'COACH_FORM_CUE',
  PHASE_PRE_SWITCH: 'PHASE_PRE_SWITCH',
  HILL_EFFORT_CUE: 'HILL_EFFORT_CUE',
  MILESTONE_75: 'MILESTONE_75',
  GPS_SIGNAL_LOST: 'GPS_SIGNAL_LOST',
  GPS_SIGNAL_RECOVERED: 'GPS_SIGNAL_RECOVERED',
} as const);

export type WorkoutEvent = (typeof WORKOUT_EVENTS)[keyof typeof WORKOUT_EVENTS];

export type VoiceCoachLanguage = 'auto' | 'id' | 'en';
export type AudioCoachStyle = 'chime_only' | 'effort_only' | 'standard' | 'race';
export type TwsAudioMode = 'with_music' | 'hands_free';
export type CoachVolumeLevel = 'normal' | 'boost';

export interface FeedbackPreferences {
  audioEnabled: boolean;
  voiceEnabled: boolean;
  hapticEnabled: boolean;
  voiceLanguage?: VoiceCoachLanguage;
  coachStyle?: AudioCoachStyle;
  splitCueMeters?: 500 | 1000 | 2000;
  twsMode?: TwsAudioMode;
  coachVolume?: CoachVolumeLevel;
  coPilotCheckInMinutes?: 0 | 5 | 10 | 15;
  formCuesEnabled?: boolean;
}

export type AudioHealthState = 'ready' | 'suspended' | 'interrupted' | 'unsupported';

export interface FeedbackCapabilities {
  audioSupported: boolean;
  speechSupported: boolean;
  vibrationSupported: boolean;
  audioUnlocked: boolean;
  audioHealth?: AudioHealthState;
}

export interface SpeechPayload {
  activityMode?: string;
  initialPhase?: string | null;
  durationSec?: number;
  round?: number;
  remainingSec?: number;
  lapNumber?: number;
  splitPaceSecPerKm?: number | null;
  splitPaceLabel?: string | null;
  distanceMeters?: number;
  averagePaceSecPerKm?: number | null;
  pacerDeltaMeters?: number;
  pacerStatus?: 'ahead' | 'on_target' | 'behind';
  splitDeltaSec?: number | null;
  etaFinishSec?: number | null;
  distanceTargetMeters?: number | null;
  goalLabel?: string | null;
  elapsedSec?: number;
  formCueId?: string;
  splitTrend?: 'negative' | 'steady' | 'drift' | null;
  raceStrategyCue?: 'coach_start_easy' | 'coach_push_phase' | 'coach_strong_finish' | null;
  isFinalRound?: boolean;
}

export interface VisualNotice {
  eventType: WorkoutEvent | 'TEST_FEEDBACK' | 'LIVE_STATUS' | 'RECOVERED' | 'SAVED' | 'INFO' | string;
  tone: 'good' | 'warning' | 'danger';
  title: string;
  detail: string;
}

export interface DispatchResult {
  audioPlayed: boolean;
  voiceSpoken: boolean;
  vibrated: boolean;
  visualNotice: VisualNotice | null;
}

export interface LiveStatusInput {
  distanceMeters?: number;
  currentPaceSecPerKm?: number | null;
  averagePaceSecPerKm?: number | null;
  isPaused?: boolean;
  activityMode?: string;
  intervalPhase?: string | null;
  phaseRemainingSec?: number | null;
  steps?: number | null;
}

export interface LiveStatusResult {
  audioPlayed: boolean;
  voiceSpoken: boolean;
  visualNotice: VisualNotice;
}

export interface VoiceLike {
  name: string;
  lang: string;
  localService?: boolean;
  default?: boolean;
  voiceURI?: string;
}

export interface AudioNote {
  readonly freq: number;
  readonly durationSec: number;
  readonly delaySec: number;
  readonly gain: number;
}

export interface SpeechQueueItem {
  text: string;
  delayMs: number;
}

export type AudioContextCtor = typeof AudioContext;

export interface InternalCapabilities {
  audioSupported: boolean;
  speechSupported: boolean;
  vibrationSupported: boolean;
  AudioCtx: AudioContextCtor | null;
}

export type WindowWithWebkitAudio = Window & {
  AudioContext?: AudioContextCtor;
  webkitAudioContext?: AudioContextCtor;
};

export const AUDIO_PATTERNS: Readonly<Record<WorkoutEvent, readonly AudioNote[]>> = Object.freeze({
  [WORKOUT_EVENTS.WORKOUT_STARTED]: [
    { freq: 587.33, durationSec: 0.09, delaySec: 0, gain: 0.22 },
    { freq: 880.0, durationSec: 0.14, delaySec: 0.11, gain: 0.25 },
  ],
  [WORKOUT_EVENTS.KILOMETER_COMPLETED]: [
    { freq: 783.99, durationSec: 0.1, delaySec: 0, gain: 0.24 },
    { freq: 1046.5, durationSec: 0.16, delaySec: 0.13, gain: 0.28 },
  ],
  [WORKOUT_EVENTS.WORKOUT_PAUSED]: [
    { freq: 659.25, durationSec: 0.11, delaySec: 0, gain: 0.2 },
    { freq: 440.0, durationSec: 0.16, delaySec: 0.13, gain: 0.2 },
  ],
  [WORKOUT_EVENTS.WORKOUT_RESUMED]: [
    { freq: 440.0, durationSec: 0.09, delaySec: 0, gain: 0.2 },
    { freq: 659.25, durationSec: 0.14, delaySec: 0.11, gain: 0.24 },
  ],
  [WORKOUT_EVENTS.WORKOUT_FINISHED]: [
    { freq: 523.25, durationSec: 0.1, delaySec: 0, gain: 0.22 },
    { freq: 659.25, durationSec: 0.1, delaySec: 0.12, gain: 0.22 },
    { freq: 783.99, durationSec: 0.12, delaySec: 0.24, gain: 0.25 },
    { freq: 1046.5, durationSec: 0.24, delaySec: 0.38, gain: 0.28 },
  ],
  [WORKOUT_EVENTS.PHASE_RUN]: [
    { freq: 587.33, durationSec: 0.08, delaySec: 0, gain: 0.22 },
    { freq: 880.0, durationSec: 0.14, delaySec: 0.1, gain: 0.25 },
  ],
  [WORKOUT_EVENTS.PHASE_WALK]: [
    { freq: 659.25, durationSec: 0.1, delaySec: 0, gain: 0.2 },
    { freq: 523.25, durationSec: 0.16, delaySec: 0.12, gain: 0.22 },
  ],
  [WORKOUT_EVENTS.PHASE_COOLDOWN]: [
    { freq: 523.25, durationSec: 0.11, delaySec: 0, gain: 0.18 },
    { freq: 659.25, durationSec: 0.12, delaySec: 0.13, gain: 0.18 },
    { freq: 783.99, durationSec: 0.2, delaySec: 0.27, gain: 0.2 },
  ],
  [WORKOUT_EVENTS.COOLDOWN_HALFWAY]: [
    { freq: 659.25, durationSec: 0.14, delaySec: 0, gain: 0.18 },
  ],
  [WORKOUT_EVENTS.COOLDOWN_COMPLETE]: [
    { freq: 523.25, durationSec: 0.09, delaySec: 0, gain: 0.22 },
    { freq: 659.25, durationSec: 0.09, delaySec: 0.11, gain: 0.22 },
    { freq: 783.99, durationSec: 0.2, delaySec: 0.22, gain: 0.25 },
  ],
  [WORKOUT_EVENTS.GUIDE_COMPLETE]: [
    { freq: 523.25, durationSec: 0.09, delaySec: 0, gain: 0.22 },
    { freq: 659.25, durationSec: 0.09, delaySec: 0.11, gain: 0.22 },
    { freq: 783.99, durationSec: 0.2, delaySec: 0.22, gain: 0.25 },
  ],
  [WORKOUT_EVENTS.BREATH_CHECK]: [
    { freq: 523.25, durationSec: 0.09, delaySec: 0, gain: 0.17 },
    { freq: 659.25, durationSec: 0.13, delaySec: 0.12, gain: 0.17 },
  ],
  [WORKOUT_EVENTS.AUTO_PAUSED]: [
    { freq: 659.25, durationSec: 0.1, delaySec: 0, gain: 0.2 },
    { freq: 440.0, durationSec: 0.14, delaySec: 0.12, gain: 0.2 },
  ],
  [WORKOUT_EVENTS.AUTO_RESUMED]: [
    { freq: 440.0, durationSec: 0.08, delaySec: 0, gain: 0.2 },
    { freq: 659.25, durationSec: 0.13, delaySec: 0.1, gain: 0.23 },
  ],
  [WORKOUT_EVENTS.PHASE_WARMUP]: [
    { freq: 440.0, durationSec: 0.1, delaySec: 0, gain: 0.18 },
    { freq: 587.33, durationSec: 0.14, delaySec: 0.12, gain: 0.2 },
  ],
  [WORKOUT_EVENTS.PHASE_WORK]: [
    { freq: 783.99, durationSec: 0.08, delaySec: 0, gain: 0.24 },
    { freq: 1046.5, durationSec: 0.15, delaySec: 0.1, gain: 0.28 },
  ],
  [WORKOUT_EVENTS.PHASE_RECOVERY]: [
    { freq: 659.25, durationSec: 0.1, delaySec: 0, gain: 0.2 },
    { freq: 493.88, durationSec: 0.16, delaySec: 0.12, gain: 0.2 },
  ],
  [WORKOUT_EVENTS.PHASE_TEMPO]: [
    { freq: 587.33, durationSec: 0.09, delaySec: 0, gain: 0.22 },
    { freq: 880.0, durationSec: 0.16, delaySec: 0.11, gain: 0.26 },
  ],
  [WORKOUT_EVENTS.TEMPO_PACE_ON]: [
    { freq: 659.25, durationSec: 0.1, delaySec: 0, gain: 0.18 },
  ],
  [WORKOUT_EVENTS.TEMPO_PACE_FAST]: [
    { freq: 880.0, durationSec: 0.08, delaySec: 0, gain: 0.2 },
    { freq: 659.25, durationSec: 0.12, delaySec: 0.1, gain: 0.2 },
  ],
  [WORKOUT_EVENTS.TEMPO_PACE_SLOW]: [
    { freq: 523.25, durationSec: 0.08, delaySec: 0, gain: 0.2 },
    { freq: 783.99, durationSec: 0.12, delaySec: 0.1, gain: 0.22 },
  ],
  [WORKOUT_EVENTS.MANUAL_LAP]: [
    { freq: 880.0, durationSec: 0.08, delaySec: 0, gain: 0.24 },
    { freq: 1174.66, durationSec: 0.14, delaySec: 0.1, gain: 0.26 },
  ],
  [WORKOUT_EVENTS.PACER_UPDATE]: [
    { freq: 659.25, durationSec: 0.09, delaySec: 0, gain: 0.18 },
  ],
  [WORKOUT_EVENTS.HYDRATION_REMINDER]: [
    { freq: 523.25, durationSec: 0.08, delaySec: 0, gain: 0.18 },
    { freq: 659.25, durationSec: 0.08, delaySec: 0.1, gain: 0.18 },
    { freq: 783.99, durationSec: 0.14, delaySec: 0.2, gain: 0.2 },
  ],
  [WORKOUT_EVENTS.PACE_GUARDRAIL_ON]: [
    { freq: 659.25, durationSec: 0.1, delaySec: 0, gain: 0.18 },
  ],
  [WORKOUT_EVENTS.PACE_GUARDRAIL_FAST]: [
    { freq: 987.77, durationSec: 0.08, delaySec: 0, gain: 0.21 },
    { freq: 739.99, durationSec: 0.13, delaySec: 0.1, gain: 0.21 },
  ],
  [WORKOUT_EVENTS.PACE_GUARDRAIL_SLOW]: [
    { freq: 440.0, durationSec: 0.08, delaySec: 0, gain: 0.21 },
    { freq: 659.25, durationSec: 0.13, delaySec: 0.1, gain: 0.23 },
  ],
  [WORKOUT_EVENTS.HALFWAY_TURNAROUND]: [
    { freq: 659.25, durationSec: 0.09, delaySec: 0, gain: 0.22 },
    { freq: 880.0, durationSec: 0.1, delaySec: 0.11, gain: 0.24 },
    { freq: 659.25, durationSec: 0.16, delaySec: 0.23, gain: 0.22 },
  ],
  [WORKOUT_EVENTS.FINAL_KICK]: [
    { freq: 659.25, durationSec: 0.08, delaySec: 0, gain: 0.24 },
    { freq: 783.99, durationSec: 0.08, delaySec: 0.1, gain: 0.25 },
    { freq: 1046.5, durationSec: 0.18, delaySec: 0.2, gain: 0.28 },
  ],
  [WORKOUT_EVENTS.GOAL_COMPLETED]: [
    { freq: 523.25, durationSec: 0.09, delaySec: 0, gain: 0.22 },
    { freq: 659.25, durationSec: 0.09, delaySec: 0.1, gain: 0.24 },
    { freq: 783.99, durationSec: 0.1, delaySec: 0.2, gain: 0.26 },
    { freq: 1046.5, durationSec: 0.24, delaySec: 0.32, gain: 0.28 },
  ],
  [WORKOUT_EVENTS.TIME_CHECKIN]: [
    { freq: 587.33, durationSec: 0.08, delaySec: 0, gain: 0.18 },
    { freq: 783.99, durationSec: 0.1, delaySec: 0.09, gain: 0.2 },
  ],
  [WORKOUT_EVENTS.COACH_FORM_CUE]: [
    { freq: 659.25, durationSec: 0.08, delaySec: 0, gain: 0.16 },
  ],
  [WORKOUT_EVENTS.PHASE_PRE_SWITCH]: [
    { freq: 659.25, durationSec: 0.07, delaySec: 0, gain: 0.18 },
    { freq: 880.0, durationSec: 0.09, delaySec: 0.08, gain: 0.2 },
  ],
  [WORKOUT_EVENTS.HILL_EFFORT_CUE]: [
    { freq: 440.0, durationSec: 0.09, delaySec: 0, gain: 0.16 },
    { freq: 554.37, durationSec: 0.11, delaySec: 0.1, gain: 0.18 },
  ],
  [WORKOUT_EVENTS.MILESTONE_75]: [
    { freq: 587.33, durationSec: 0.09, delaySec: 0, gain: 0.2 },
    { freq: 783.99, durationSec: 0.09, delaySec: 0.1, gain: 0.22 },
    { freq: 987.77, durationSec: 0.14, delaySec: 0.2, gain: 0.24 },
  ],
  [WORKOUT_EVENTS.GPS_SIGNAL_LOST]: [
    { freq: 523.25, durationSec: 0.11, delaySec: 0, gain: 0.19 },
    { freq: 392.0, durationSec: 0.16, delaySec: 0.13, gain: 0.19 },
  ],
  [WORKOUT_EVENTS.GPS_SIGNAL_RECOVERED]: [
    { freq: 392.0, durationSec: 0.09, delaySec: 0, gain: 0.18 },
    { freq: 587.33, durationSec: 0.14, delaySec: 0.11, gain: 0.22 },
  ],
});

export const HAPTIC_PATTERNS: Readonly<Record<WorkoutEvent, number[]>> = Object.freeze({
  [WORKOUT_EVENTS.WORKOUT_STARTED]: [80],
  [WORKOUT_EVENTS.KILOMETER_COMPLETED]: [90, 70, 90],
  [WORKOUT_EVENTS.WORKOUT_PAUSED]: [140],
  [WORKOUT_EVENTS.WORKOUT_RESUMED]: [70],
  [WORKOUT_EVENTS.WORKOUT_FINISHED]: [120, 80, 220],
  [WORKOUT_EVENTS.PHASE_RUN]: [70, 50, 70],
  [WORKOUT_EVENTS.PHASE_WALK]: [180],
  [WORKOUT_EVENTS.PHASE_COOLDOWN]: [120, 80, 120],
  [WORKOUT_EVENTS.COOLDOWN_HALFWAY]: [60],
  [WORKOUT_EVENTS.COOLDOWN_COMPLETE]: [100, 70, 180],
  [WORKOUT_EVENTS.GUIDE_COMPLETE]: [100, 70, 180],
  [WORKOUT_EVENTS.BREATH_CHECK]: [50],
  [WORKOUT_EVENTS.AUTO_PAUSED]: [120],
  [WORKOUT_EVENTS.AUTO_RESUMED]: [70],
  [WORKOUT_EVENTS.PHASE_WARMUP]: [70],
  [WORKOUT_EVENTS.PHASE_WORK]: [80, 50, 120],
  [WORKOUT_EVENTS.PHASE_RECOVERY]: [150],
  [WORKOUT_EVENTS.PHASE_TEMPO]: [90, 60, 120],
  [WORKOUT_EVENTS.TEMPO_PACE_ON]: [50],
  [WORKOUT_EVENTS.TEMPO_PACE_FAST]: [90, 50, 90],
  [WORKOUT_EVENTS.TEMPO_PACE_SLOW]: [70, 50, 70],
  [WORKOUT_EVENTS.MANUAL_LAP]: [90, 50, 90],
  [WORKOUT_EVENTS.PACER_UPDATE]: [50],
  [WORKOUT_EVENTS.HYDRATION_REMINDER]: [60, 60, 60],
  [WORKOUT_EVENTS.PACE_GUARDRAIL_ON]: [50],
  [WORKOUT_EVENTS.PACE_GUARDRAIL_FAST]: [90, 50, 90],
  [WORKOUT_EVENTS.PACE_GUARDRAIL_SLOW]: [70, 50, 70],
  [WORKOUT_EVENTS.HALFWAY_TURNAROUND]: [100, 60, 100],
  [WORKOUT_EVENTS.FINAL_KICK]: [80, 50, 80, 50, 140],
  [WORKOUT_EVENTS.GOAL_COMPLETED]: [100, 70, 100, 70, 220],
  [WORKOUT_EVENTS.TIME_CHECKIN]: [50, 40, 50],
  [WORKOUT_EVENTS.COACH_FORM_CUE]: [40],
  [WORKOUT_EVENTS.PHASE_PRE_SWITCH]: [60, 40, 60],
  [WORKOUT_EVENTS.HILL_EFFORT_CUE]: [50],
  [WORKOUT_EVENTS.MILESTONE_75]: [70, 50, 90],
  [WORKOUT_EVENTS.GPS_SIGNAL_LOST]: [110, 60, 110],
  [WORKOUT_EVENTS.GPS_SIGNAL_RECOVERED]: [60, 40, 80],
});

export const NOVELTY_VOICE_NAMES = new Set<string>([
  'albert',
  'bad news',
  'bahh',
  'bells',
  'boing',
  'bubbles',
  'cellos',
  'eddy',
  'flo',
  'fred',
  'good news',
  'grandma',
  'grandpa',
  'jester',
  'junior',
  'kathy',
  'organ',
  'princess',
  'ralph',
  'reed',
  'rocko',
  'sandy',
  'shelley',
  'superstar',
  'trinoids',
  'whisper',
  'wobble',
  'zarvox',
]);

export const PREFERRED_ENGLISH_VOICE_PATTERNS: readonly string[] = [
  'siri',
  'enhanced',
  'premium',
  'natural',
  'samantha',
  'ava',
  'allison',
  'alex',
  'daniel',
  'karen',
  'moira',
  'tessa',
  'google us english',
  'google uk english',
  'aria',
  'guy',
  'jenny',
];

