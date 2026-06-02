import type { AppStateStore } from '../app/user-store.js';

export interface DetectedPreferenceUpdate {
  responseStyle?: 'concise' | 'detailed';
  instructionNote?: string;
}

export function detectPreferenceUpdate(text: string): DetectedPreferenceUpdate | undefined {
  const trimmed = text.trim();
  if (!trimmed) {
    return undefined;
  }

  const style = detectStyle(trimmed);
  const note = detectInstructionNote(trimmed);

  if (!style && !note) {
    return undefined;
  }

  return {
    responseStyle: style,
    instructionNote: note,
  };
}

export async function applyDetectedPreferenceUpdate(
  store: AppStateStore,
  userId: string,
  text: string,
  nowIso = new Date().toISOString(),
): Promise<DetectedPreferenceUpdate | undefined> {
  const detected = detectPreferenceUpdate(text);
  if (!detected) {
    return undefined;
  }

  await store.updatePreferences(
    userId,
    (previous) => {
      const nextNotes = detected.instructionNote
        ? dedupeNotes([...previous.instructionNotes, detected.instructionNote])
        : previous.instructionNotes;

      return {
        ...previous,
        responseStyle: detected.responseStyle ?? previous.responseStyle,
        instructionNotes: nextNotes,
      };
    },
    nowIso,
  );

  return detected;
}

function detectStyle(text: string): 'concise' | 'detailed' | undefined {
  if (/\b(concise|brief|short|to the point)\b/i.test(text)) {
    return 'concise';
  }

  if (/\b(detailed|more detail|explain|verbose|longer)\b/i.test(text)) {
    return 'detailed';
  }

  return undefined;
}

function detectInstructionNote(text: string): string | undefined {
  const match = /^(remember|please always|always)\s+(.{3,240})$/i.exec(text);
  if (!match) {
    return undefined;
  }

  return `${match[1]} ${match[2]}`.trim();
}

function dedupeNotes(notes: string[]): string[] {
  const unique = new Set<string>();
  for (const note of notes) {
    unique.add(note);
  }
  return [...unique].slice(-25);
}