import { TranscriptBubble } from './TranscriptBubble';
import type { TranscriptMessage } from '@/types/session';

export function StaticTranscript({ messages, studentLabel }: { messages: TranscriptMessage[]; studentLabel?: string }) {
  const sorted = [...messages].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  return (
    <div className="space-y-5">
      {sorted.map((m, i) => (
        <TranscriptBubble key={m.id ?? m._id ?? m.providerEventId ?? i} speaker={m.speaker} text={m.text} timestamp={m.timestamp} studentLabel={studentLabel} />
      ))}
    </div>
  );
}
