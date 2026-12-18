// Messages d'aide affichés quand le micro ne démarre pas (adaptés de Holy Pitch! pour Chrome Android).
import type { MicErrorCode } from "../audio/mic";

export const MIC_HELP: Record<MicErrorCode, { title: string; steps: string[] }> = {
  iframe: {
    title: "Cet aperçu bloque le micro.",
    steps: [
      "Ouvrez l’appli directement dans Chrome, à son adresse : jahnitoo.github.io/What-The-Freq",
      "Touchez « Écouter mon son », puis « Autoriser ».",
    ],
  },
  insecure: {
    title: "Le micro n’est disponible qu’en HTTPS.",
    steps: [
      "La page est ouverte en file:// ou dans un aperçu (Fichiers, messagerie).",
      "Ouvrez-la dans Chrome à son adresse https://jahnitoo.github.io/What-The-Freq",
    ],
  },
  denied: {
    title: "Chrome a bloqué le micro pour cette page.",
    steps: [
      "Touchez l’icône à gauche de l’adresse, en haut de l’écran.",
      "Touchez « Autorisations » puis « Micro », et choisissez « Autoriser ».",
      "Rechargez la page, puis touchez de nouveau « Écouter mon son ».",
    ],
  },
  system: {
    title: "Android empêche Chrome d’utiliser le micro.",
    steps: [
      "Ouvrez Paramètres → Applications → Chrome → Autorisations → Micro.",
      "Choisissez « Autoriser uniquement si l’appli est en cours d’utilisation ».",
      "Vérifiez aussi Paramètres → Sécurité et confidentialité → Confidentialité : l’accès au micro doit être activé.",
      "Revenez dans Chrome et rechargez la page.",
    ],
  },
  notfound: {
    title: "Aucun micro détecté.",
    steps: ["Débranchez le casque ou l’adaptateur éventuel pour utiliser le micro du téléphone.", "Rechargez la page et réessayez."],
  },
  busy: {
    title: "Le micro est déjà utilisé par une autre appli.",
    steps: [
      "Fermez l’appli qui l’utilise (appel en cours, dictaphone, autre accordeur, autre onglet).",
      "Revenez ici et touchez de nouveau « Écouter mon son ».",
    ],
  },
  unknown: {
    title: "Le micro n’a pas pu démarrer.",
    steps: ["Rechargez la page et réessayez.", "Si ça persiste, fermez complètement Chrome puis rouvrez-le."],
  },
};
