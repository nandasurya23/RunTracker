#!/usr/bin/env node
/**
 * PACELINE Offline Audio Coach Generator (ElevenLabs TTS)
 *
 * Generates pre-recorded MP3 voice clips for `public/audio/id/` and `public/audio/en/`
 * and updates `public/audio/manifest.json` automatically.
 *
 * Usage:
 *   # 1. Check exact character count & credit estimate (0 credits spent):
 *   node scripts/generate-elevenlabs-audio.mjs --dry-run
 *
 *   # 2. List voices available in your ElevenLabs account:
 *   ELEVENLABS_API_KEY=sk_... node scripts/generate-elevenlabs-audio.mjs --list-voices
 *
 *   # 3. Generate 3 sample clips to test voice quality (~100 credits) into public/audio/_sample/:
 *   ELEVENLABS_API_KEY=sk_... ELEVENLABS_VOICE_ID_ID=<id> node scripts/generate-elevenlabs-audio.mjs --lang=id --sample
 *
 *   # 4. Generate full voice pack (id, en, or all):
 *   ELEVENLABS_API_KEY=sk_... ELEVENLABS_VOICE_ID_ID=<id> ELEVENLABS_VOICE_ID_EN=<en> node scripts/generate-elevenlabs-audio.mjs --lang=all
 *
 *   # 5. Regenerate specific clips only (e.g. to tweak pronunciation):
 *   ELEVENLABS_API_KEY=sk_... ELEVENLABS_VOICE_ID_ID=<id> node scripts/generate-elevenlabs-audio.mjs --lang=id --only=ev_start,ev_km_done
 *
 * Optional env vars (can also be placed in local `.env` — never commit API keys):
 *   ELEVENLABS_API_KEY        Required for API calls (--list-voices, --sample, generate)
 *   ELEVENLABS_VOICE_ID       Default Voice ID for both ID and EN if per-lang IDs are not set
 *   ELEVENLABS_VOICE_ID_ID    Voice ID for Indonesian clips
 *   ELEVENLABS_VOICE_ID_EN    Voice ID for English clips
 *   ELEVENLABS_VOICE_NAME_ID  Friendly label stored in manifest.json (auto-fetched if omitted)
 *   ELEVENLABS_VOICE_NAME_EN  Friendly label stored in manifest.json (auto-fetched if omitted)
 *   ELEVENLABS_MODEL_ID       Default: eleven_multilingual_v2 (alternatives: eleven_flash_v2_5, eleven_turbo_v2_5)
 *   ELEVENLABS_OUTPUT_FORMAT  Default: mp3_44100_64 (compact & crisp for PWA offline cache)
 */

import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const AUDIO_DIR = path.resolve(ROOT_DIR, 'public/audio');
const MANIFEST_PATH = path.resolve(AUDIO_DIR, 'manifest.json');

// Load local .env if present (without overriding existing process.env)
function loadDotEnv() {
  const envPath = path.resolve(ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadDotEnv();

const CLIPS = {
  id: {
    // Session Arc
    arc_finish_cooldown: 'Kerja bagus! Lakukan jalan santai untuk pendinginan.',
    arc_milestone_75: 'Tiga perempat selesai, jaga postur dan langkahmu.',
    arc_start_easy: 'Mulai dengan santai, temukan ritme napasmu.',
    arc_start_interval: 'Fokus dan terkontrol, siapkan tenagamu untuk interval.',
    arc_start_runwalk: 'Ikuti panduan lari dan jalan dengan rileks.',
    arc_start_tempo: 'Jaga ritme stabil, nyaman namun menantang.',

    // Coaching Cues
    coach_cadence_light: 'Jaga langkah tetap ringan dan cepat.',
    coach_hill_effort: 'Tanjakan terdeteksi, fokus pada usaha bukan pace.',
    coach_posture_tall: 'Tegakkan badan, pandangan lurus ke depan.',
    coach_push_phase: 'Waktunya naikkan pace secara bertahap.',
    coach_relax_shoulders: 'Rilekskan bahu dan tanganmu.',
    coach_split_drift: 'Pace mulai melambat, fokus jaga irama.',
    coach_split_negative: 'Lebih cepat dari kilometer sebelumnya, mantap.',
    coach_split_steady: 'Pace sangat stabil, pertahankan.',
    coach_start_easy: 'Awal santai dulu, jangan terpancing ngebut.',
    coach_steady_rhythm: 'Ritme bagus, jaga tetap konsisten.',
    coach_strong_finish: 'Sedikit lagi, tuntaskan dengan kuat.',
    coach_talk_test: 'Cek napasmu, pastikan masih bisa bicara santai.',

    // Events
    ev_ahead: 'meter di depan target.',
    ev_auto_paused: 'Berhenti otomatis.',
    ev_auto_resumed: 'Lanjut otomatis.',
    ev_avg_pace: 'Kecepatan rata-rata,',
    ev_behind: 'meter di belakang target.',
    ev_breath: 'Cek napas. Masih bisa bicara santai?',
    ev_complete: 'Sesi panduan selesai. Kerja bagus!',
    ev_cooldown: 'Pendinginan.',
    ev_eta: 'Perkiraan finis,',
    ev_faster: 'Lebih cepat dari kilometer sebelumnya.',
    ev_final_kick: 'Dua ratus meter terakhir, tuntaskan dengan mantap!',
    ev_finished: 'Sesi selesai.',
    ev_get_ready: 'Bersiap.',
    ev_goal_done: 'Target tercapai! Kerja bagus!',
    ev_halfway: 'Setengah perjalanan tercapai.',
    ev_halfway_time: 'Setengah waktu tercapai.',
    ev_hydration: 'Waktunya minum. Minum sedikit air.',
    ev_km_done: 'selesai.',
    ev_lap: 'Lap',
    ev_last_round: 'Ronde terakhir.',
    ev_on_pace: 'Kecepatan sudah pas. Pertahankan.',
    ev_pace: 'Kecepatan,',
    ev_paused: 'Sesi berhenti sementara.',
    ev_recovery: 'Pemulihan.',
    ev_resumed: 'Sesi dilanjutkan.',
    ev_round: 'Putaran',
    ev_run: 'Lari.',
    ev_slower: 'Lebih pelan dari kilometer sebelumnya.',
    ev_start: 'Sesi dimulai.',
    ev_tempo: 'Blok tempo.',
    ev_time_elapsed: 'Waktu berjalan,',
    ev_too_fast: 'Terlalu cepat. Pelankan sedikit.',
    ev_too_slow: 'Terlalu pelan. Percepat sedikit.',
    ev_total_dist: 'Total jarak,',
    ev_walk: 'Jalan.',
    ev_walk_start: 'Jalan dimulai.',
    ev_warmup: 'Pemanasan.',
    ev_work: 'Lari cepat.',

    // Numbers
    num_0: 'nol',
    num_1: 'satu',
    num_2: 'dua',
    num_3: 'tiga',
    num_4: 'empat',
    num_5: 'lima',
    num_6: 'enam',
    num_7: 'tujuh',
    num_8: 'delapan',
    num_9: 'sembilan',
    num_10: 'sepuluh',
    num_11: 'sebelas',
    num_12: 'dua belas',
    num_13: 'tiga belas',
    num_14: 'empat belas',
    num_15: 'lima belas',
    num_16: 'enam belas',
    num_17: 'tujuh belas',
    num_18: 'delapan belas',
    num_19: 'sembilan belas',
    num_20: 'dua puluh',
    num_30: 'tiga puluh',
    num_40: 'empat puluh',
    num_50: 'lima puluh',
    num_60: 'enam puluh',
    num_70: 'tujuh puluh',
    num_80: 'delapan puluh',
    num_90: 'sembilan puluh',
    num_100: 'seratus',
    num_200: 'dua ratus',
    num_400: 'empat ratus',
    num_500: 'lima ratus',
    num_800: 'delapan ratus',

    // Units
    u_hour: 'jam',
    u_hour_pl: 'jam',
    u_km: 'kilometer',
    u_km_pl: 'kilometer',
    u_m: 'meter',
    u_min: 'menit',
    u_min_pl: 'menit',
    u_per_km: 'per kilometer.',
    u_point: 'koma',
    u_sec: 'detik',
    u_sec_pl: 'detik',
  },
  en: {
    // Session Arc
    arc_finish_cooldown: 'Great job! Walk easy to cool down.',
    arc_milestone_75: 'Three quarters done, hold your form and posture.',
    arc_start_easy: 'Start easy and find your breathing rhythm.',
    arc_start_interval: 'Stay focused and controlled, save your energy for the intervals.',
    arc_start_runwalk: 'Follow the run and walk cues at a relaxed effort.',
    arc_start_tempo: 'Hold a steady rhythm, comfortably hard.',

    // Coaching Cues
    coach_cadence_light: 'Keep your steps light and quick.',
    coach_hill_effort: 'Uphill detected, focus on effort not pace.',
    coach_posture_tall: 'Run tall, eyes forward.',
    coach_push_phase: 'Time to gradually pick up the pace.',
    coach_relax_shoulders: 'Relax your shoulders and hands.',
    coach_split_drift: 'Pace is drifting, focus on your rhythm.',
    coach_split_negative: 'Negative split, nicely done.',
    coach_split_steady: 'Very steady pace, hold it.',
    coach_start_easy: "Start easy, don't go out too fast.",
    coach_steady_rhythm: 'Great rhythm, keep it steady.',
    coach_strong_finish: 'Almost there, finish strong.',
    coach_talk_test: 'Check your breathing, keep it conversational.',

    // Events
    ev_ahead: 'meters ahead of target.',
    ev_auto_paused: 'Auto paused.',
    ev_auto_resumed: 'Auto resumed.',
    ev_avg_pace: 'Average pace,',
    ev_behind: 'meters behind target.',
    ev_breath: 'Breath check. Can you talk easy?',
    ev_complete: 'Guided session complete. Great work!',
    ev_cooldown: 'Cool down.',
    ev_eta: 'Estimated finish,',
    ev_faster: 'Faster than the last kilometer.',
    ev_final_kick: 'Two hundred meters left, finish strong!',
    ev_finished: 'Workout finished.',
    ev_get_ready: 'Get ready.',
    ev_goal_done: 'Goal reached! Great work!',
    ev_halfway: 'Halfway there.',
    ev_halfway_time: 'Halfway through your time goal.',
    ev_hydration: 'Hydration reminder. Take a sip of water.',
    ev_km_done: 'completed.',
    ev_lap: 'Lap',
    ev_last_round: 'Final round.',
    ev_on_pace: 'Right on pace. Keep it steady.',
    ev_pace: 'Pace,',
    ev_paused: 'Workout paused.',
    ev_recovery: 'Recovery.',
    ev_resumed: 'Workout resumed.',
    ev_round: 'Round',
    ev_run: 'Run.',
    ev_slower: 'Slower than the last kilometer.',
    ev_start: 'Workout started.',
    ev_tempo: 'Tempo block.',
    ev_time_elapsed: 'Time elapsed,',
    ev_too_fast: 'Too fast. Ease back slightly.',
    ev_too_slow: 'Too slow. Pick it up slightly.',
    ev_total_dist: 'Total distance,',
    ev_walk: 'Walk.',
    ev_walk_start: 'Walk started.',
    ev_warmup: 'Warm up.',
    ev_work: 'Fast interval.',

    // Numbers
    num_0: 'zero',
    num_1: 'one',
    num_2: 'two',
    num_3: 'three',
    num_4: 'four',
    num_5: 'five',
    num_6: 'six',
    num_7: 'seven',
    num_8: 'eight',
    num_9: 'nine',
    num_10: 'ten',
    num_11: 'eleven',
    num_12: 'twelve',
    num_13: 'thirteen',
    num_14: 'fourteen',
    num_15: 'fifteen',
    num_16: 'sixteen',
    num_17: 'seventeen',
    num_18: 'eighteen',
    num_19: 'nineteen',
    num_20: 'twenty',
    num_30: 'thirty',
    num_40: 'forty',
    num_50: 'fifty',
    num_60: 'sixty',
    num_70: 'seventy',
    num_80: 'eighty',
    num_90: 'ninety',
    num_100: 'one hundred',
    num_200: 'two hundred',
    num_400: 'four hundred',
    num_500: 'five hundred',
    num_800: 'eight hundred',

    // Units
    u_hour: 'hour',
    u_hour_pl: 'hours',
    u_km: 'kilometer',
    u_km_pl: 'kilometers',
    u_m: 'meters',
    u_min: 'minute',
    u_min_pl: 'minutes',
    u_per_km: 'per kilometer.',
    u_point: 'point',
    u_sec: 'second',
    u_sec_pl: 'seconds',
  },
};

// In Indonesian, plural units are identical to singular units — copy the MP3 to save credits & keep exact tone
const ID_ALIASES = {
  u_hour_pl: 'u_hour',
  u_km_pl: 'u_km',
  u_min_pl: 'u_min',
  u_sec_pl: 'u_sec',
};

const SAMPLE_CLIPS = ['ev_start', 'ev_km_done', 'coach_relax_shoulders', 'ev_too_fast', 'num_5'];

function parseArgs(argv) {
  const args = {
    dryRun: false,
    listVoices: false,
    sample: false,
    lang: 'all',
    only: null,
  };
  for (const arg of argv) {
    if (arg === '--dry-run') args.dryRun = true;
    else if (arg === '--list-voices') args.listVoices = true;
    else if (arg === '--sample') args.sample = true;
    else if (arg.startsWith('--lang=')) args.lang = arg.slice('--lang='.length);
    else if (arg.startsWith('--only=')) {
      args.only = arg
        .slice('--only='.length)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  return args;
}

function getTargetLangs(langArg) {
  if (langArg === 'id') return ['id'];
  if (langArg === 'en') return ['en'];
  if (langArg === 'all') return ['id', 'en'];
  throw new Error(`Invalid --lang="${langArg}". Use id, en, or all.`);
}

function getClipIdsForLang(lang, args) {
  const allIds = Object.keys(CLIPS[lang]).sort();
  if (args.only && args.only.length > 0) {
    for (const id of args.only) {
      if (!(id in CLIPS[lang])) {
        throw new Error(`Unknown clip ID "${id}" for lang "${lang}".`);
      }
    }
    return args.only;
  }
  if (args.sample) return SAMPLE_CLIPS;
  return allIds;
}

async function listVoices(apiKey) {
  const res = await fetch('https://api.elevenlabs.io/v1/voices', {
    headers: { 'xi-api-key': apiKey },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`ElevenLabs /v1/voices failed (${res.status}): ${body}`);
  }
  const data = await res.json();
  const voices = Array.isArray(data.voices) ? data.voices : [];
  console.log(`\nFound ${voices.length} voices in your ElevenLabs account:\n`);
  for (const v of voices) {
    const labels = v.labels
      ? Object.entries(v.labels)
          .map(([k, val]) => `${k}:${val}`)
          .join(', ')
      : '';
    console.log(`- ${v.name}  |  ID: ${v.voice_id}  |  category: ${v.category || '-'}  ${labels ? `| ${labels}` : ''}`);
  }
  console.log('');
}

async function fetchVoiceName(apiKey, voiceId) {
  try {
    const res = await fetch(`https://api.elevenlabs.io/v1/voices/${encodeURIComponent(voiceId)}`, {
      headers: { 'xi-api-key': apiKey },
    });
    if (!res.ok) return `elevenlabs:${voiceId}`;
    const data = await res.json();
    return data?.name ? `ElevenLabs - ${data.name} (${voiceId})` : `elevenlabs:${voiceId}`;
  } catch {
    return `elevenlabs:${voiceId}`;
  }
}

async function synthesizeClip({ apiKey, voiceId, modelId, outputFormat, text, lang }) {
  const url = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}?output_format=${encodeURIComponent(outputFormat)}`;
  const body = {
    text,
    model_id: modelId,
    voice_settings: {
      stability: 0.62,
      similarity_boost: 0.78,
      style: 0.15,
      use_speaker_boost: true,
    },
  };
  // language_code is supported on Flash/Turbo v2.5 models
  if (modelId.includes('2_5')) {
    body.language_code = lang;
  }

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 256) {
        throw new Error(`Audio response unexpectedly small (${buf.length} bytes)`);
      }
      return buf;
    }
    const errText = await res.text();
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      const waitMs = attempt * 1500;
      console.warn(`  [retry ${attempt}/3] HTTP ${res.status}, waiting ${waitMs}ms...`);
      await new Promise((r) => setTimeout(r, waitMs));
      continue;
    }
    throw new Error(`ElevenLabs TTS failed (${res.status}): ${errText}`);
  }
  throw new Error('Failed after 3 attempts');
}

function updateManifest(lang, voiceLabel) {
  const manifest = fs.existsSync(MANIFEST_PATH)
    ? JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf-8'))
    : {};

  const langDir = path.resolve(AUDIO_DIR, lang);
  const clipIds = Object.keys(CLIPS[lang]).sort();
  let totalBytes = 0;
  for (const id of clipIds) {
    const filePath = path.resolve(langDir, `${id}.mp3`);
    if (fs.existsSync(filePath)) {
      totalBytes += fs.statSync(filePath).size;
    }
  }

  manifest[lang] = {
    voice: voiceLabel,
    clips: clipIds,
    totalBytes,
  };

  fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf-8');
  return totalBytes;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim() || '';
  const modelId = process.env.ELEVENLABS_MODEL_ID?.trim() || 'eleven_multilingual_v2';
  const outputFormat = process.env.ELEVENLABS_OUTPUT_FORMAT?.trim() || 'mp3_44100_64';

  if (args.listVoices) {
    if (!apiKey) {
      console.error('Error: Set ELEVENLABS_API_KEY first.');
      process.exit(1);
    }
    await listVoices(apiKey);
    return;
  }

  const langs = getTargetLangs(args.lang);

  // Verify script matches existing manifest.json clip keys
  if (fs.existsSync(MANIFEST_PATH)) {
    const currentManifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf-8'));
    for (const lang of langs) {
      const expected = [...(currentManifest[lang]?.clips || [])].sort();
      const actual = Object.keys(CLIPS[lang]).sort();
      const missing = expected.filter((k) => !actual.includes(k));
      if (missing.length > 0) {
        throw new Error(`Script is missing clip IDs for "${lang}": ${missing.join(', ')}`);
      }
    }
  }

  // Calculate exact character & credit usage
  let grandTotalChars = 0;
  console.log(`\nModel: ${modelId} | Format: ${outputFormat} | Mode: ${args.dryRun ? 'DRY RUN' : args.sample ? 'SAMPLE' : 'GENERATE'}`);
  for (const lang of langs) {
    const clipIds = getClipIdsForLang(lang, args);
    let langChars = 0;
    let apiCalls = 0;
    for (const id of clipIds) {
      if (lang === 'id' && ID_ALIASES[id] && clipIds.includes(ID_ALIASES[id])) {
        continue; // copied from singular clip
      }
      langChars += CLIPS[lang][id].length;
      apiCalls += 1;
    }
    grandTotalChars += langChars;
    console.log(`- [${lang.toUpperCase()}] ${clipIds.length} clips (${apiCalls} API calls) -> ${langChars} characters`);
  }

  const creditMultiplier = modelId.includes('2_5') ? 0.5 : 1.0;
  const estCredits = Math.ceil(grandTotalChars * creditMultiplier);
  console.log(`Total: ${grandTotalChars} characters | Estimated credits: ~${estCredits} (${creditMultiplier} credit/char)\n`);

  if (args.dryRun) {
    console.log('Dry run complete. No API calls made and 0 credits spent.');
    return;
  }

  if (!apiKey) {
    console.error('Error: ELEVENLABS_API_KEY is not set.');
    process.exit(1);
  }

  for (const lang of langs) {
    const voiceId =
      (lang === 'id' ? process.env.ELEVENLABS_VOICE_ID_ID : process.env.ELEVENLABS_VOICE_ID_EN)?.trim() ||
      process.env.ELEVENLABS_VOICE_ID?.trim() ||
      '';
    if (!voiceId) {
      console.error(`Error: Missing Voice ID for "${lang}". Set ELEVENLABS_VOICE_ID_${lang.toUpperCase()} or ELEVENLABS_VOICE_ID.`);
      process.exit(1);
    }

    const outDir = args.sample
      ? path.resolve(AUDIO_DIR, '_sample', lang)
      : path.resolve(AUDIO_DIR, lang);
    fs.mkdirSync(outDir, { recursive: true });

    const clipIds = getClipIdsForLang(lang, args);
    const voiceLabel =
      (lang === 'id' ? process.env.ELEVENLABS_VOICE_NAME_ID : process.env.ELEVENLABS_VOICE_NAME_EN)?.trim() ||
      (await fetchVoiceName(apiKey, voiceId));

    console.log(`\nGenerating [${lang.toUpperCase()}] using ${voiceLabel} -> ${path.relative(ROOT_DIR, outDir)}/`);

    const deferredAliases = [];
    for (let i = 0; i < clipIds.length; i += 1) {
      const id = clipIds[i];
      if (lang === 'id' && ID_ALIASES[id] && clipIds.includes(ID_ALIASES[id])) {
        deferredAliases.push([id, ID_ALIASES[id]]);
        continue;
      }
      const text = CLIPS[lang][id];
      const buf = await synthesizeClip({
        apiKey,
        voiceId,
        modelId,
        outputFormat,
        text,
        lang,
      });
      fs.writeFileSync(path.resolve(outDir, `${id}.mp3`), buf);
      console.log(`  [${i + 1}/${clipIds.length}] ${id}.mp3 (${(buf.length / 1024).toFixed(1)} KB) <- "${text}"`);
      // Gentle pacing to avoid hitting Starter concurrency limits
      await new Promise((r) => setTimeout(r, 150));
    }

    for (const [aliasId, sourceId] of deferredAliases) {
      const src = path.resolve(outDir, `${sourceId}.mp3`);
      const dst = path.resolve(outDir, `${aliasId}.mp3`);
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, dst);
        console.log(`  [alias] ${aliasId}.mp3 <- copied from ${sourceId}.mp3`);
      }
    }

    if (!args.sample) {
      const totalBytes = updateManifest(lang, voiceLabel);
      console.log(`Updated manifest.json [${lang}]: ${(totalBytes / 1024 / 1024).toFixed(2)} MB`);
    }
  }

  console.log('\nDone!');
  if (args.sample) {
    console.log('Play the files in public/audio/_sample/ to check quality, then delete public/audio/_sample/ when finished.');
  } else {
    console.log('Next step: bump AUDIO_CACHE_NAME in public/sw.js and OFFLINE_AUDIO_CACHE_NAME in src/engines/audio-voice-pack.ts, then run npm test.');
  }
}

main().catch((err) => {
  console.error(`\nError: ${err.message}`);
  process.exit(1);
});
