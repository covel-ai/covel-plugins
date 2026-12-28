type Alarm = { id: string; label: string; due: number; interval: number };

/** A long jump produces one notice per alarm. Keep repeats aligned with the original deadline. */
export function advance(alarms: Alarm[], elapsed: number) {
  const ring: { label: string; times: number }[] = [];
  const pending: Alarm[] = [];
  for (const alarm of alarms) {
    if (alarm.due > elapsed) {
      pending.push(alarm);
      continue;
    }
    const times = alarm.interval ? 1 + Math.floor((elapsed - alarm.due) / alarm.interval) : 1;
    ring.push({ label: alarm.label, times });
    if (alarm.interval) pending.push({ ...alarm, due: alarm.due + times * alarm.interval });
  }
  return { ring, pending };
}

export function distance(parts: string[], current: string, target: string) {
  if (!parts.includes(current) || !parts.includes(target)) return 0;
  return (parts.indexOf(target) - parts.indexOf(current) + parts.length) % parts.length || parts.length;
}
