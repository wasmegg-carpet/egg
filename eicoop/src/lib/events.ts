import eventsRaw from './events.json';

export interface GameEvent {
  id: string;
  message: string;
  type: string;
  multiplier: number;
  startTimestamp: number;
  endTimestamp: number;
  ultra: boolean;
}

export const events: GameEvent[] = [...(eventsRaw as GameEvent[])].sort((a, b) => a.startTimestamp - b.startTimestamp);
