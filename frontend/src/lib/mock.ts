import { addDays, subDays, subHours, subMinutes } from "date-fns";

export type Role = "manager" | "member";
export type TaskStatus = "todo" | "in_progress" | "in_review" | "done" | "blocked";
export type Priority = "low" | "medium" | "high" | "urgent";
export type MeetingStatus = "scheduled" | "live" | "ended";

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  avatar: string;
  skills: string[];
}

export interface Workspace {
  id: string;
  name: string;
  inviteCode: string;
  ownerId: string;
  memberCount: number;
  role: Role;
}

export interface Task {
  id: string;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: Priority;
  assignee?: { id: string; name: string; avatar: string };
  dueDate?: Date;
  aiGenerated?: boolean;
  meetingId?: string;
  githubRef?: { repo: string; pr: number; ci: "passing" | "failing" | "pending" };
}

export interface Meeting {
  id: string;
  title: string;
  status: MeetingStatus;
  startTime: Date;
  duration?: number;
  participants: Array<{ id: string; name: string; avatar: string }>;
  jitsiUrl?: string;
  summary?: string;
}

export interface Member {
  id: string;
  name: string;
  email: string;
  role: string;
  avatar: string;
  skills: string[];
  tasksAssigned: number;
  tasksCompleted: number;
}

export type DocumentType = "prd" | "brief" | "architecture" | "meeting" | "research";

export interface Document {
  id: string;
  title: string;
  type: DocumentType;
  updatedAt: Date;
  author: string;
  size: string;
}

export interface RoadmapPhase {
  id: string;
  name: string;
  status: "done" | "active" | "planned";
  milestones: { name: string; status: "done" | "active" | "planned"; taskCount: number }[];
  q: string;
  progress: number;
}

const avatar = (seed: string) =>
  `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(seed)}`;

export const AVATAR_OPTIONS = [
  "Alex", "Jordan", "Sam", "Taylor", "Riley", "Casey", "Morgan", "Avery",
  "Quinn", "Drew", "Sage", "River",
].map((s) => ({ seed: s, url: avatar(s) }));

export const MOCK_MEMBERS: Member[] = [
  { id: "u1", name: "Ada Lovelace", email: "ada@consilium.ai", role: "Tech Lead", avatar: avatar("Ada"), skills: ["TypeScript", "Architecture", "AI"], tasksAssigned: 12, tasksCompleted: 9 },
  { id: "u2", name: "Leo Chen", email: "leo@consilium.ai", role: "Frontend Engineer", avatar: avatar("Leo"), skills: ["React", "CSS", "Animation"], tasksAssigned: 8, tasksCompleted: 6 },
  { id: "u3", name: "Maya Patel", email: "maya@consilium.ai", role: "Designer", avatar: avatar("Maya"), skills: ["Figma", "UX", "Brand"], tasksAssigned: 6, tasksCompleted: 5 },
  { id: "u4", name: "Noah Park", email: "noah@consilium.ai", role: "Backend Engineer", avatar: avatar("Noah"), skills: ["Go", "PostgreSQL", "Kafka"], tasksAssigned: 10, tasksCompleted: 7 },
  { id: "u5", name: "Ivy Romero", email: "ivy@consilium.ai", role: "PM", avatar: avatar("Ivy"), skills: ["Product", "Roadmap", "Research"], tasksAssigned: 5, tasksCompleted: 4 },
];

export const MOCK_TASKS: Task[] = [
  { id: "t1", title: "Add OAuth flow for GitHub integration", status: "in_progress", priority: "high", assignee: MOCK_MEMBERS[0], dueDate: addDays(new Date(), 2), aiGenerated: true, meetingId: "m1", githubRef: { repo: "consilium/web", pr: 124, ci: "passing" } },
  { id: "t2", title: "Refactor transcript websocket client", status: "todo", priority: "medium", assignee: MOCK_MEMBERS[3], dueDate: addDays(new Date(), 5) },
  { id: "t3", title: "Design empty states for Kanban", status: "in_review", priority: "low", assignee: MOCK_MEMBERS[2], dueDate: addDays(new Date(), 1), aiGenerated: true },
  { id: "t4", title: "Ship PRD generator v2", status: "done", priority: "high", assignee: MOCK_MEMBERS[4], dueDate: subDays(new Date(), 2) },
  { id: "t5", title: "Fix race condition in task extractor", status: "blocked", priority: "urgent", assignee: MOCK_MEMBERS[1], dueDate: subDays(new Date(), 1), githubRef: { repo: "consilium/agent", pr: 88, ci: "failing" } },
  { id: "t6", title: "Write onboarding email sequence", status: "todo", priority: "medium", assignee: MOCK_MEMBERS[4], dueDate: addDays(new Date(), 7), aiGenerated: true },
  { id: "t7", title: "Implement velocity chart", status: "in_progress", priority: "medium", assignee: MOCK_MEMBERS[1], dueDate: addDays(new Date(), 3) },
  { id: "t8", title: "User auth: password reset emails", status: "in_review", priority: "high", assignee: MOCK_MEMBERS[3], dueDate: addDays(new Date(), 1) },
  { id: "t9", title: "Deploy preview environment per PR", status: "done", priority: "medium", assignee: MOCK_MEMBERS[0], dueDate: subDays(new Date(), 4) },
  { id: "t10", title: "Add agent health monitoring dashboard", status: "todo", priority: "high", assignee: MOCK_MEMBERS[0], dueDate: addDays(new Date(), 6), aiGenerated: true, meetingId: "m1" },
];

export const MOCK_MEETINGS: Meeting[] = [
  { id: "m1", title: "Q4 Planning Sync", status: "live", startTime: subMinutes(new Date(), 14), participants: MOCK_MEMBERS.slice(0, 4), jitsiUrl: "https://meet.jit.si/consilium-q4", summary: "Discussing OAuth, transcript pipeline, and Q4 deliverables." },
  { id: "m2", title: "Design Critique — Kanban v3", status: "scheduled", startTime: addDays(new Date(), 1), participants: [MOCK_MEMBERS[2], MOCK_MEMBERS[1]] },
  { id: "m3", title: "Engineering Standup", status: "ended", startTime: subHours(new Date(), 5), duration: 25, participants: MOCK_MEMBERS.slice(0, 5), summary: "Reviewed sprint progress; 6 tasks moved to In Review." },
  { id: "m4", title: "Customer Discovery — Acme Co.", status: "ended", startTime: subDays(new Date(), 1), duration: 45, participants: [MOCK_MEMBERS[4], MOCK_MEMBERS[0]], summary: "Validated need for GitHub auto-sync. Roadmap implications captured." },
  { id: "m5", title: "All Hands", status: "scheduled", startTime: addDays(new Date(), 3), participants: MOCK_MEMBERS },
];

export const MOCK_TRANSCRIPT = [
  { speaker: "Ada", text: "Let's start with the OAuth flow — Leo, where are we on PR 124?", t: 0 },
  { speaker: "Leo", text: "It's passing CI. I need one more review then we can merge.", t: 6 },
  { speaker: "Maya", text: "Heads up: I redesigned the connect screen. Pushing it to Figma now.", t: 12 },
  { speaker: "Noah", text: "Backend webhook handler is ready. I'll add the signature verification today.", t: 19 },
  { speaker: "Ivy", text: "Great. Anything blocking? Let's surface risks early.", t: 25 },
  { speaker: "Ada", text: "The task extractor has a race condition under load. Marking it urgent.", t: 31 },
  { speaker: "Leo", text: "Action item — I'll write a velocity chart for the analytics page this week.", t: 38 },
];

export const MOCK_RISKS = [
  { id: "r1", title: "Race condition in task extractor under load", severity: "high" as const, owner: "Ada", impact: "Tasks may be duplicated or dropped during high-volume meetings." },
  { id: "r2", title: "GitHub OAuth rate limits not handled", severity: "medium" as const, owner: "Noah", impact: "Sync may fail silently for users with many repos." },
  { id: "r3", title: "Dark mode contrast on Kanban cards", severity: "low" as const, owner: "Maya", impact: "Accessibility audit flagged minor contrast issues." },
];

export const MOCK_DOCUMENTS: Document[] = [
  { id: "d1", title: "PRD — Meeting Intelligence v2", type: "prd", updatedAt: subDays(new Date(), 2), author: "Ivy Romero", size: "24 KB" },
  { id: "d2", title: "Requirements brief — Q4", type: "brief", updatedAt: subDays(new Date(), 5), author: "Ada Lovelace", size: "8 KB" },
  { id: "d3", title: "Architecture overview", type: "architecture", updatedAt: subDays(new Date(), 14), author: "Noah Park", size: "42 KB" },
  { id: "d4", title: "Q4 Planning Sync — transcript", type: "meeting", updatedAt: subMinutes(new Date(), 14), author: "Planning Agent", size: "156 KB" },
  { id: "d5", title: "Competitor analysis — Notion AI", type: "research", updatedAt: subDays(new Date(), 3), author: "Requirements Agent", size: "18 KB" },
  { id: "d6", title: "Engineering Standup notes", type: "meeting", updatedAt: subHours(new Date(), 5), author: "Planning Agent", size: "12 KB" },
  { id: "d7", title: "OAuth integration spec", type: "architecture", updatedAt: subDays(new Date(), 1), author: "Noah Park", size: "31 KB" },
  { id: "d8", title: "Onboarding email sequence", type: "brief", updatedAt: subDays(new Date(), 4), author: "Ivy Romero", size: "6 KB" },
  { id: "d9", title: "Agent health monitoring RFC", type: "architecture", updatedAt: subDays(new Date(), 7), author: "Ada Lovelace", size: "19 KB" },
  { id: "d10", title: "Customer discovery — Acme Co.", type: "meeting", updatedAt: subDays(new Date(), 1), author: "Planning Agent", size: "89 KB" },
];

export const MOCK_ROADMAP: RoadmapPhase[] = [
  {
    id: "p1", name: "Phase 1 · Foundations", status: "done", q: "Q3", progress: 100,
    milestones: [
      { name: "Auth", status: "done", taskCount: 8 },
      { name: "Workspaces", status: "done", taskCount: 12 },
      { name: "Kanban v1", status: "done", taskCount: 15 },
    ],
  },
  {
    id: "p2", name: "Phase 2 · Meeting Intelligence", status: "active", q: "Q4", progress: 62,
    milestones: [
      { name: "Live transcription", status: "done", taskCount: 6 },
      { name: "Task extraction", status: "active", taskCount: 9 },
      { name: "GitHub sync", status: "active", taskCount: 7 },
    ],
  },
  {
    id: "p3", name: "Phase 3 · Agentic PM", status: "planned", q: "Q1", progress: 15,
    milestones: [
      { name: "PRD agent", status: "active", taskCount: 4 },
      { name: "Risk radar", status: "planned", taskCount: 0 },
      { name: "Monitoring", status: "planned", taskCount: 3 },
    ],
  },
  {
    id: "p4", name: "Phase 4 · Enterprise", status: "planned", q: "Q2", progress: 0,
    milestones: [
      { name: "SSO", status: "planned", taskCount: 0 },
      { name: "Audit logs", status: "planned", taskCount: 0 },
      { name: "Private VPC", status: "planned", taskCount: 0 },
    ],
  },
];

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  prd: "PRD",
  brief: "Brief",
  architecture: "Architecture",
  meeting: "Meeting",
  research: "Research",
};

export const MOCK_BURNDOWN = [
  { week: "W1", planned: 40, completed: 8 },
  { week: "W2", planned: 40, completed: 18 },
  { week: "W3", planned: 40, completed: 24 },
  { week: "W4", planned: 40, completed: 31 },
  { week: "W5", planned: 40, completed: 35 },
];

export const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "To Do",
  in_progress: "In Progress",
  in_review: "In Review",
  done: "Done",
  blocked: "Blockers",
};

export const STATUS_ORDER: TaskStatus[] = ["todo", "in_progress", "in_review", "done", "blocked"];

export const STATUS_ACCENT: Record<TaskStatus, string> = {
  todo: "bg-muted-foreground",
  in_progress: "bg-primary",
  in_review: "bg-warning",
  done: "bg-success",
  blocked: "bg-destructive",
};

export const PRIORITY_COLOR: Record<Priority, string> = {
  low: "bg-muted text-muted-foreground",
  medium: "bg-accent text-accent-foreground",
  high: "bg-warning/15 text-warning",
  urgent: "bg-destructive/15 text-destructive",
};

/** Match tasks to a logged-in user by name (first name or full name). Falls back to Leo Chen demo tasks. */
export function getTasksForUser(userName: string): Task[] {
  const normalized = userName.toLowerCase().trim();
  const matched = MOCK_TASKS.filter((t) => {
    if (!t.assignee) return false;
    const assigneeName = t.assignee.name.toLowerCase();
    return assigneeName.includes(normalized) || normalized.includes(assigneeName.split(" ")[0]);
  });
  return matched.length > 0 ? matched : MOCK_TASKS.filter((t) => t.assignee?.id === "u2");
}

/** Meetings where the user is a participant, or all upcoming if no match. */
export function getMeetingsForUser(userName: string): Meeting[] {
  const normalized = userName.toLowerCase().trim();
  const matched = MOCK_MEETINGS.filter((m) =>
    m.participants.some((p) => p.name.toLowerCase().includes(normalized.split(" ")[0])),
  );
  return matched.length > 0 ? matched : MOCK_MEETINGS.slice(0, 4);
}