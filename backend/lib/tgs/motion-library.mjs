// Runtime catalog for the TGS motion/effects library.
// This file is metadata only; actual rendering lives in lottie-builder.mjs.
// The intent is to expose stable IDs to the product UI/API while keeping every
// generated sticker pure vector and Telegram-safe.

export const TGS_MOTION_LIBRARY_VERSION = "0.1.0";

export const MOTION_PRESETS = Object.freeze([
  {
    id: "wave",
    label: "Wave",
    tags: ["hand_gesture_or_wave", "jump_or_bounce", "drawn_motion_lines"],
    description: "Friendly arm swing with a soft body bounce.",
  },
  {
    id: "bounce",
    label: "Bounce",
    tags: ["jump_or_bounce", "squash_stretch", "side_motion"],
    description: "Looping squash-and-stretch hop for energetic stickers.",
  },
  {
    id: "laugh",
    label: "Laugh",
    tags: ["laugh", "tears", "facial_or_shape_morph"],
    description: "Squashy laugh with tear drops.",
  },
  {
    id: "thumbs_up",
    label: "Thumbs Up",
    tags: ["approve", "hand_gesture_or_wave", "sparkles"],
    description: "Positive approval gesture with optional shine effects.",
  },
  {
    id: "angry_puff",
    label: "Angry Puff",
    tags: ["angry", "steam", "shake"],
    description: "Small horizontal shake with puff/steam accents.",
  },
  {
    id: "heart_hug",
    label: "Heart Hug",
    tags: ["love", "heart_effect", "pulse"],
    description: "Warm pulsing love pose with heart accents.",
  },
  {
    id: "sleepy_hug",
    label: "Sleepy Hug",
    tags: ["sleep", "zzz", "breathing"],
    description: "Slow breathing loop with sleepy Z marks.",
  },
  {
    id: "idle",
    label: "Idle",
    tags: ["idle_or_unknown", "breathing"],
    description: "Quiet breathing motion for neutral stickers.",
  },
  {
    id: "roll_unroll",
    label: "Roll / Unroll",
    tags: ["object", "path_morph", "paper", "ticket", "card", "coupon"],
    description: "Morphs SVG paths so flat objects bend, curl, and return to their original silhouette.",
  },
  {
    id: "edge_curl_wave",
    label: "Edge Curl Wave",
    tags: ["object", "path_morph", "paper", "ticket", "card", "coupon", "localized_motion", "top_edge"],
    description: "Keeps the object body stable while one chosen edge curls and waves like a living part.",
  },
  {
    id: "top_curl_flap",
    label: "Top Curl Flap",
    tags: ["object", "pseudo_rig", "paper", "ticket", "card", "localized_motion", "top_edge"],
    description: "Splits a curled top area into a pseudo-part and animates it around a hinge while the object body stays stable.",
  },
  {
    id: "open_reveal",
    label: "Open Reveal",
    tags: ["object", "container", "chest", "reveal", "glow"],
    description: "Two-part object reveal motion for chests, boxes, doors, envelopes, and portals.",
  },
]);

export const EFFECT_PRESETS = Object.freeze([
  {
    id: "auto",
    label: "Auto",
    tags: ["recommended"],
    description: "Builder chooses the safest matching effect for the selected action and mood.",
  },
  {
    id: "none",
    label: "None",
    tags: [],
    description: "No extra decorative effect layers.",
  },
  {
    id: "hearts",
    label: "Hearts",
    tags: ["heart_effect", "love"],
    description: "Floating pulsing hearts that do not depend on character geometry.",
  },
  {
    id: "sparkles",
    label: "Sparkles",
    tags: ["star", "celebrate", "approve"],
    description: "Small shine bursts around the character silhouette.",
  },
  {
    id: "motion_lines",
    label: "Motion Lines",
    tags: ["drawn_motion_lines", "wave", "jump_or_bounce"],
    description: "Short animated strokes that make simple poses feel faster.",
  },
  {
    id: "tears",
    label: "Tears",
    tags: ["cry", "laugh"],
    description: "Looping tear drops for laughing or sad stickers.",
  },
  {
    id: "zzz",
    label: "Zzz",
    tags: ["sleep"],
    description: "Floating sleep marks for slow breathing loops.",
  },
  {
    id: "steam",
    label: "Steam",
    tags: ["angry", "fire_hot"],
    description: "Small puff clouds for angry/shock reactions.",
  },
]);

export function getTgsMotionLibrary() {
  return {
    version: TGS_MOTION_LIBRARY_VERSION,
    constraints: {
      canvas: [512, 512],
      fps: 60,
      maxSeconds: 3,
      targetSeconds: 2,
      telegramMaxBytes: 64 * 1024,
      safeLayerTypes: ["shape"],
      forbidden: ["image", "text", "audio", "precomp", "3d", "mask", "effect", "expression"],
    },
    motions: MOTION_PRESETS,
    effects: EFFECT_PRESETS,
  };
}
