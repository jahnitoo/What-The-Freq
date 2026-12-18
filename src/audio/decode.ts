// Décodage d'un fichier audio importé, sans geste utilisateur nécessaire : OfflineAudioContext à 44,1 kHz
// (le navigateur rééchantillonne). La bande utile s'arrête à 16 kHz, 44,1 kHz suffit et coûte moins de mémoire.
import { toMono } from "../dsp/segment";

export const IMPORT_RATE = 44100;
/** Taille maximale d'un fichier importé (Mo) : un MP3 de 4 min fait ~10 Mo, décodé il en occupe ~45 en mono. */
export const MAX_FILE_MB = 60;

export interface Decoded {
  samples: Float32Array;
  sampleRate: number;
  duration: number;
}

export async function decodeFile(file: File): Promise<Decoded> {
  if (file.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`Fichier trop lourd (${Math.round(file.size / 1048576)} Mo, ${MAX_FILE_MB} Mo au plus).`);
  const data = await file.arrayBuffer();
  const ctx = new OfflineAudioContext(1, 1, IMPORT_RATE);
  let buf: AudioBuffer;
  try {
    buf = await ctx.decodeAudioData(data);
  } catch {
    throw new Error("Format non lu par le navigateur. Essayez un MP3, un WAV, un M4A ou un OGG.");
  }
  const chans: Float32Array[] = [];
  for (let c = 0; c < buf.numberOfChannels; c++) chans.push(buf.getChannelData(c));
  const samples = toMono(chans);
  return { samples, sampleRate: buf.sampleRate, duration: buf.duration };
}
