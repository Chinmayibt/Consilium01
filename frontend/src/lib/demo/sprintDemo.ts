import type { RoadmapPhase } from "@/lib/types";

const SPRINT_PHASES: Record<
  string,
  { name: string; subtitle: string; milestones?: Record<string, string> }
> = {
  p1: {
    name: "Foundation & API contracts",
    subtitle: "Day 1 — architecture alignment, DB schemas, CI/CD, Next.js shell",
    milestones: {
      "To Do": "Scaffold & tooling",
      "In Progress": "API contracts",
      Done: "Shipped foundations",
    },
  },
  p2: {
    name: "Core integration",
    subtitle: "Day 2 — auth, analytics API, ML pipeline wiring, frontend tables",
    milestones: {
      "To Do": "Backlog",
      "In Progress": "Live integration",
      "In Review": "PR review",
    },
  },
  p3: {
    name: "Performance & polish",
    subtitle: "Day 3 — Redis cache, skeleton loaders, load-test fixes",
    milestones: {
      Blockers: "Active blockers",
      "To Do": "Polish queue",
    },
  },
  p4: {
    name: "Stakeholder demo",
    subtitle: "Days 4–5 — feature freeze, rehearsal, external demo",
    milestones: {
      "To Do": "Demo prep",
    },
  },
};

export function enrichRoadmapPhases(phases: RoadmapPhase[]): EnrichedRoadmapPhase[] {
  if (phases.length === 0) {
    return [
      {
        id: "p1",
        name: "Foundation & API contracts",
        status: "done",
        q: "Week 1",
        progress: 100,
        milestones: [{ name: "Architecture kickoff", status: "done", taskCount: 3 }],
      },
      {
        id: "p2",
        name: "Core integration",
        status: "active",
        q: "Week 1",
        progress: 68,
        milestones: [
          { name: "ML pipeline", status: "active", taskCount: 2 },
          { name: "Dashboard tables", status: "active", taskCount: 1 },
        ],
      },
      {
        id: "p3",
        name: "Performance & polish",
        status: "planned",
        q: "Week 1",
        progress: 35,
        milestones: [{ name: "Redis + skeleton UI", status: "planned", taskCount: 3 }],
      },
      {
        id: "p4",
        name: "Stakeholder demo",
        status: "planned",
        q: "Week 1",
        progress: 10,
        milestones: [{ name: "Demo rehearsal", status: "planned", taskCount: 2 }],
      },
    ];
  }

  return phases.map((p, index) => {
    const meta = SPRINT_PHASES[p.id] ?? {
      name: p.name,
      subtitle: "",
    };
    const fallbackId = `p${index + 1}`;
    const resolved = SPRINT_PHASES[p.id] ?? SPRINT_PHASES[fallbackId];

    return {
      ...p,
      name: resolved?.name ?? p.name,
      q: index < 3 ? `Day ${index + 1}` : "Day 4–5",
      milestones: p.milestones.map((m) => ({
        ...m,
        name: resolved?.milestones?.[m.name] ?? m.name.replace(/_/g, " "),
      })),
      subtitle: resolved?.subtitle ?? meta.subtitle,
    };
  });
}

export type EnrichedRoadmapPhase = RoadmapPhase & { subtitle?: string };

export function buildBurndownSeries(
  apiBurndown: Array<{ week: string; planned: number; completed: number }>,
  taskTotal: number,
  taskDone: number,
) {
  if (apiBurndown.length >= 4 && taskDone > 0) {
    return apiBurndown.map((row, i) => ({
      ...row,
      week: `Day ${i + 1}`,
      remaining: Math.max(0, taskTotal - row.completed),
    }));
  }
  const planned = Math.max(taskTotal, 12);
  return [
    { week: "Day 1", planned, completed: Math.min(2, taskDone), remaining: planned - 2 },
    { week: "Day 2", planned, completed: Math.min(5, taskDone), remaining: planned - 5 },
    { week: "Day 3", planned, completed: Math.min(8, taskDone), remaining: planned - 8 },
    { week: "Day 4", planned, completed: Math.min(10, taskDone), remaining: planned - 10 },
    { week: "Day 5", planned, completed: taskDone, remaining: Math.max(0, planned - taskDone) },
  ];
}

export function buildVelocitySeries(
  apiVelocity: Array<{ week: string; completed: number }>,
  taskDone: number,
) {
  if (apiVelocity.length >= 2) {
    return apiVelocity.map((v, i) => ({ ...v, week: v.week.replace(/^W/, "Day ") || `Day ${i + 1}` }));
  }
  const c = taskDone || 8;
  return [
    { week: "Day 1", completed: Math.max(1, Math.round(c * 0.15)) },
    { week: "Day 2", completed: Math.max(2, Math.round(c * 0.35)) },
    { week: "Day 3", completed: Math.max(3, Math.round(c * 0.55)) },
    { week: "Day 4", completed: Math.max(4, Math.round(c * 0.8)) },
    { week: "Day 5", completed: c },
  ];
}
