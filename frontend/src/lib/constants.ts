import type { DocumentType, Priority, TaskStatus } from "./types";

const avatar = (seed: string) =>
  `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(seed)}`;

export const AVATAR_OPTIONS = [
  "Alex", "Jordan", "Sam", "Taylor", "Riley", "Casey", "Morgan", "Avery",
  "Quinn", "Drew", "Sage", "River",
].map((s) => ({ seed: s, url: avatar(s) }));

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  prd: "PRD",
  brief: "Brief",
  architecture: "Architecture",
  meeting: "Meeting",
  research: "Research",
};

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
