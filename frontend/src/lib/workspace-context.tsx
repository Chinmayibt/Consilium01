import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Role, Workspace } from "./mock";

interface WorkspaceContextValue {
  workspaces: Workspace[];
  currentWorkspace: Workspace | null;
  setCurrentWorkspaceById: (id: string) => void;
  createWorkspace: (name: string, role: Role) => Workspace;
  joinWorkspace: (code: string) => Workspace | null;
  deleteWorkspace: (id: string) => void;
  deleteAll: () => void;
}

const Ctx = createContext<WorkspaceContextValue | null>(null);
const STORAGE_KEY = "consilium.workspaces";
const CURRENT_KEY = "consilium.workspace.current";

const DEFAULTS: Workspace[] = [
  { id: "ws-demo", name: "Acme Product Team", inviteCode: "ACME-7K2X", ownerId: "u-demo", memberCount: 8, role: "manager" },
  { id: "ws-side", name: "Side Project — Helios", inviteCode: "HELIOS-99", ownerId: "u-demo", memberCount: 3, role: "manager" },
];

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = typeof window !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
      const list: Workspace[] = raw ? JSON.parse(raw) : DEFAULTS;
      setWorkspaces(list);
      const cur = typeof window !== "undefined" ? localStorage.getItem(CURRENT_KEY) : null;
      setCurrentId(cur || list[0]?.id || null);
    } catch {
      setWorkspaces(DEFAULTS);
    }
  }, []);

  const persist = (list: Workspace[]) => {
    setWorkspaces(list);
    if (typeof window !== "undefined") localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  };

  const setCurrentWorkspaceById = useCallback((id: string) => {
    setCurrentId(id);
    if (typeof window !== "undefined") localStorage.setItem(CURRENT_KEY, id);
  }, []);

  const createWorkspace: WorkspaceContextValue["createWorkspace"] = (name, role) => {
    const ws: Workspace = {
      id: `ws-${Date.now()}`,
      name,
      inviteCode: `${name.slice(0, 4).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      ownerId: "current",
      memberCount: 1,
      role,
    };
    persist([...workspaces, ws]);
    return ws;
  };

  const joinWorkspace: WorkspaceContextValue["joinWorkspace"] = (code) => {
    const existing = workspaces.find((w) => w.inviteCode.toLowerCase() === code.toLowerCase());
    if (existing) return existing;
    const ws: Workspace = {
      id: `ws-${Date.now()}`,
      name: `Joined: ${code}`,
      inviteCode: code,
      ownerId: "other",
      memberCount: 5,
      role: "member",
    };
    persist([...workspaces, ws]);
    return ws;
  };

  const deleteWorkspace = (id: string) => persist(workspaces.filter((w) => w.id !== id));
  const deleteAll = () => persist([]);

  const currentWorkspace = workspaces.find((w) => w.id === currentId) || workspaces[0] || null;

  return (
    <Ctx.Provider value={{ workspaces, currentWorkspace, setCurrentWorkspaceById, createWorkspace, joinWorkspace, deleteWorkspace, deleteAll }}>
      {children}
    </Ctx.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useWorkspace must be used within WorkspaceProvider");
  return ctx;
}