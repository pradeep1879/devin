import { createContext, useContext } from "react";
import type { Project } from "@/features/projects/services/projects-api";
import type { Conversation } from "@/features/conversations/api";
import type { useConversations } from "@/features/conversations/hooks";
export type WorkspaceState = {
  project?: Project;
  projects: Project[];
  conversation?: Conversation;
  threads: ReturnType<typeof useConversations>;
  choose: (id: string) => void;
  openProject: (mode?: "github" | "empty") => void;
  newChat: () => void;
  search: () => void;
  account: () => void;
  shortcuts: () => void;
  toggleNav: () => void;
  navHidden: boolean;
  name: string;
  email: string;
  loading: boolean;
};
export const WorkspaceContext = createContext<WorkspaceState | null>(null);
export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error("Workspace context unavailable");
  return value;
}
