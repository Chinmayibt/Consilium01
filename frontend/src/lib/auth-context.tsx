import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { AVATAR_OPTIONS, type Role } from "./mock";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role | null;
  avatar: string;
  skills: string[];
}

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (data: Omit<AuthUser, "id"> & { password: string }) => Promise<AuthUser>;
  logout: () => void;
  updateUser: (patch: Partial<AuthUser>) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const STORAGE_KEY = "consilium.auth.user";
const TOKEN_KEY = "consilium.auth.token";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    try {
      const raw = typeof window !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
      if (raw) setUser(JSON.parse(raw));
    } catch {}
    setIsLoading(false);
  }, []);

  const persist = (u: AuthUser | null) => {
    setUser(u);
    if (typeof window === "undefined") return;
    if (u) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(u));
      localStorage.setItem(TOKEN_KEY, `mock-${u.id}-${Date.now()}`);
    } else {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(TOKEN_KEY);
    }
  };

  const login: AuthContextValue["login"] = async (email) => {
    await new Promise((r) => setTimeout(r, 400));
    const u: AuthUser = {
      id: `u-${Date.now()}`,
      name: email.split("@")[0].replace(/^\w/, (c) => c.toUpperCase()),
      email,
      role: null,
      avatar: AVATAR_OPTIONS[0].url,
      skills: [],
    };
    persist(u);
    return u;
  };

  const register: AuthContextValue["register"] = async (data) => {
    await new Promise((r) => setTimeout(r, 500));
    const u: AuthUser = {
      id: `u-${Date.now()}`,
      name: data.name,
      email: data.email,
      role: data.role,
      avatar: data.avatar,
      skills: data.skills,
    };
    persist(u);
    return u;
  };

  const logout = () => persist(null);
  const updateUser = (patch: Partial<AuthUser>) => {
    if (!user) return;
    persist({ ...user, ...patch });
  };

  return (
    <AuthContext.Provider value={{ user, isLoading, login, register, logout, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
