"use client";

import { create } from "zustand";

type WorkspaceState = {
  mobileNavigationOpen: boolean;
  setMobileNavigationOpen: (open: boolean) => void;
};

// UI state only. Business data and authorization are always owned by the server.
export const useWorkspaceStore = create<WorkspaceState>()((set) => ({
  mobileNavigationOpen: false,
  setMobileNavigationOpen: (open) => set({ mobileNavigationOpen: open }),
}));
