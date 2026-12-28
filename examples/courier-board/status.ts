type Job = { id: string; after?: string; deadline: number; place: string; person: string; item: string; count: number };
type Progress = { accepted: string[]; done: string[]; elapsed: number };
type Visit = { place: string | null; present: { id: string }[] };
type Stack = { id: string; count: number; equipped: boolean };

export function status(job: Job, progress: Progress, scene: Visit, bag: Stack[]) {
  if (progress.done.includes(job.id)) return "done";
  if (job.after && !progress.done.includes(job.after)) return "hidden";
  if (job.deadline < progress.elapsed) return "late";
  if (!progress.accepted.includes(job.id)) return "open";
  if (scene.place !== job.place) return "away";
  if (!scene.present.some((p) => p.id === job.person)) return "absent";
  const item = bag.find((i) => i.id === job.item);
  if (!item || item.count < job.count) return "short";
  return item.equipped ? "worn" : "ready";
}
